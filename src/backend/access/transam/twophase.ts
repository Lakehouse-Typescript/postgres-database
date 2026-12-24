// twophase.c
//   Two-phase commit support functions.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/transam/twophase.c
//
// NOTES
//   Each global transaction is associated with a global transaction
//   identifier (GID). The client assigns a GID to a postgres
//   transaction with the PREPARE TRANSACTION command.
//
//   We keep all active global transactions in a shared memory array.
//   When the PREPARE TRANSACTION command is issued, the GID is
//   reserved for the transaction in the array. This is done before
//   a WAL entry is made, because the reservation checks for duplicate
//   GIDs and aborts the transaction if there already is a global
//   transaction in prepared state with the same GID.
//
//   A global transaction (gxact) also has dummy PGPROC; this is what keeps
//   the XID considered running by TransactionIdIsInProgress.  It is also
//   convenient as a PGPROC to hook the gxact's locks to.
//
//   Information to recover prepared transactions in case of crash is
//   now stored in WAL for the common case. In some cases there will be
//   an extended period between preparing a GXACT and commit/abort, in
//   which case we need to separately record prepared transaction data
//   in permanent storage. This includes locking information, pending
//   notifications etc. All that state information is written to the
//   per-transaction state file in the pg_twophase directory.
//   All prepared transactions will be written prior to shutdown.
//
//   Life track of state data is following:
//
//   * On PREPARE TRANSACTION backend writes state data only to the WAL and
//     stores pointer to the start of the WAL record in
//     gxact->prepare_start_lsn.
//   * If COMMIT occurs before checkpoint then backend reads data from WAL
//     using prepare_start_lsn.
//   * On checkpoint state data copied to files in pg_twophase directory and
//     fsynced
//   * If COMMIT happens after checkpoint then backend reads state data from
//     files
//
//   During replay and replication, TwoPhaseState also holds information
//   about active prepared transactions that haven't been moved to disk yet.
//
//   Replay of twophase records happens by the following rules:
//
//   * At the beginning of recovery, pg_twophase is scanned once, filling
//     TwoPhaseState with entries marked with gxact->inredo and
//     gxact->ondisk.  Two-phase file data older than the XID horizon of
//     the redo position are discarded.
//   * On PREPARE redo, the transaction is added to TwoPhaseState->prepXacts.
//     gxact->inredo is set to true for such entries.
//   * On Checkpoint we iterate through TwoPhaseState->prepXacts entries
//     that have gxact->inredo set and are behind the redo_horizon. We
//     save them to disk and then switch gxact->ondisk to true.
//   * On COMMIT/ABORT we delete the entry from TwoPhaseState->prepXacts.
//     If gxact->ondisk is true, the corresponding entry from the disk
//     is additionally deleted.
//   * RecoverPreparedTransactions(), StandbyRecoverPreparedTransactions()
//     and PrescanPreparedTransactions() have been modified to go through
//     gxact->inredo entries that have not made it to disk.
import { heap_form_tuple } from '../common/heaptuple.ts';
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitEntry } from '../common/tupdesc.ts';
import { TransactionTreeSetCommitTsData } from './commit_ts.ts';
import { SubTransSetParent } from './subtrans.ts';
import { TransactionIdAbortTree, TransactionIdCommitTree, TransactionIdDidAbort, TransactionIdDidCommit, TransactionIdLatest } from './transam.ts';
import { twophase_postabort_callbacks, twophase_postcommit_callbacks, twophase_recover_callbacks } from './twophase_rmgr.ts';
import { AdvanceNextFullTransactionIdPastXid, ReadNextFullTransactionId, TransamVariables } from './varsup.ts';
import { MyXactFlags, XactLogAbortRecord, XactLogCommitRecord, xactGetCommittedChildren } from './xact.ts';
import { ProcLastRecPtr, XLogFlush, XactLastRecEnd, log_checkpoints, wal_segment_size } from './xlog.ts';
import { XLogBeginInsert, XLogEnsureRecordSpace, XLogInsert, XLogRegisterData, XLogSetRecordFlags } from './xloginsert.ts';
import { XLogBeginRead, XLogReadRecord, XLogReaderAllocate, XLogReaderFree } from './xlogreader.ts';
import { reachedConsistency } from './xlogrecovery.ts';
import { read_local_xlog_page, standbyState, wal_segment_close, wal_segment_open } from './xlogutils.ts';
import { smgrGetPendingDeletes } from '../../catalog/storage.ts';
import { BlessTupleDesc } from '../../executor/execTuples.ts';
import { replorigin_advance, replorigin_session_advance, replorigin_xact_state } from '../../replication/logical/origin.ts';
import { SyncRepWaitForLSN } from '../../replication/syncrep.ts';
import { AllocateDir, CloseTransientFile, FreeDir, OpenTransientFile, ReadDir, fsync_fname, pg_fsync } from '../../storage/file/fd.ts';
import { before_shmem_exit } from '../../storage/ipc/ipc.ts';
import { ProcArrayAdd, ProcArrayRemove } from '../../storage/ipc/procarray.ts';
import { ShmemRequestStructWithOpts } from '../../storage/ipc/shmem.ts';
import { SendSharedInvalidMessages } from '../../storage/ipc/sinval.ts';
import { StandbyReleaseLockTree } from '../../storage/ipc/standby.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { PredicateLockTwoPhaseFinish } from '../../storage/lmgr/predicate.ts';
import { MyProc, PreparedXactProcs, ProcGlobal } from '../../storage/lmgr/proc.ts';
import { DropRelationFiles } from '../../storage/smgr/md.ts';
import { AtEOXact_PgStat, pgstat_execute_transactional_drops, pgstat_get_transactional_drops } from '../../utils/activity/pgstat_xact.ts';
import { GetCurrentTimestamp } from '../../utils/adt/timestamp.ts';
import { cstring_to_text } from '../../utils/adt/varlena.ts';
import { xactGetCommittedInvalidationMessages } from '../../utils/cache/inval.ts';
import { RelationCacheInitFilePostInvalidate, RelationCacheInitFilePreInvalidate } from '../../utils/cache/relcache.ts';
import { errcode, errcode_for_file_access, errdetail, errhint, errmsg, errmsg_internal, errmsg_plural } from '../../utils/error/elog.ts';
import { end_MultiFuncCall, init_MultiFuncCall, per_MultiFuncCall } from '../../utils/fmgr/funcapi.ts';
import { CritSectionCount, InterruptHoldoffCount, MyDatabaseId, MyProcNumber, set_CritSectionCount, set_InterruptHoldoffCount } from '../../utils/init/globals.ts';
import { GetUserId } from '../../utils/init/miscinit.ts';
import { InjectionPointCached, InjectionPointLoad } from '../../utils/misc/injection_point.ts';
import { superuser_arg } from '../../utils/misc/superuser.ts';
import { add_size, mul_size } from '../../utils/mmgr/mcxt.ts';
import { pg_str_endswith } from '../../../common/string.ts';
import { RM_XACT_ID } from '../../../include/access/rmgr.ts';
import { FullTransactionId, InvalidTransactionId } from '../../../include/access/transam.ts';
import { FullTransactionIdFromAllowableAt, FullTransactionIdFromU64, TransactionIdPrecedes } from '../../../include/access/transam.inline.ts';
import { TWOPHASE_RM_END_ID } from '../../../include/access/twophase_rmgr.ts';
import { GIDSIZE, XACT_FLAGS_ACQUIREDACCESSEXCLUSIVELOCK, XLOG_XACT_OPMASK, XLOG_XACT_PREPARE, xl_xact_prepare, xl_xact_stats_item } from '../../../include/access/xact.ts';
import { XLOG_INCLUDE_ORIGIN } from '../../../include/access/xlog.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { XLogReaderRoutine } from '../../../include/access/xlogreader.ts';
import { STANDBY_SNAPSHOT_PENDING } from '../../../include/access/xlogutils.ts';
import { PG_BINARY } from '../../../include/c.ts';
import { OIDOID, TEXTOID, TIMESTAMPTZOID, XIDOID } from '../../../include/catalog/pg_type_d.ts';
import { HeapTupleGetDatum } from '../../../include/funcapi.inline.ts';
import { dlist_init, dlist_node_init } from '../../../include/lib/ilist.inline.ts';
import { B_INVALID } from '../../../include/miscadmin.ts';
import { ExprEndResult, ExprMultipleResult } from '../../../include/nodes/execnodes.ts';
import { MAXPGPATH } from '../../../include/pg_config_manual.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { DoNotReplicateId, InvalidReplOriginId } from '../../../include/replication/origin.ts';
import { VirtualTransactionId } from '../../../include/storage/lock.ts';
import { LWLockPadded, LW_EXCLUSIVE, LW_SHARED, LW_WS_NOT_WAITING, NUM_LOCK_PARTITIONS } from '../../../include/storage/lwlock.ts';
import { DELAY_CHKPT_IN_COMMIT, DELAY_CHKPT_START, PGPROC, PGPROC_MAX_CACHED_SUBXIDS, PROC_WAIT_STATUS_OK } from '../../../include/storage/proc.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { SharedInvalidationMessage } from '../../../include/storage/sinval.ts';
import { ENOENT, ENOSPC, F_OK, O_CREAT, O_RDONLY, O_TRUNC, O_WRONLY, stat_ } from '../../../include/system.ts';
import { MaxAllocSize } from '../../../include/utils/memutils.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { TimestampTzGetDatum } from '../../../include/utils/timestamp.inline.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_TWOPHASE_FILE_READ, WAIT_EVENT_TWOPHASE_FILE_SYNC, WAIT_EVENT_TWOPHASE_FILE_WRITE } from '../../../include/utils/wait_event_types.ts';
import { pg_atomic_init_u64 } from '../../../runtime/atomics.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, alignDown, allocator, arrAt, arrIn, asView, copyAs, copyNumbers, elemAt, fieldBox, getPtr, globalRef, memOf, memcpy, memset, newArray, newBytes, numbers, offOf, padArray, ptrTo, readU32, reallocArr, refAt, reserve, reserved, samePtr, scalarBox, setArr, setPlain, setPtr, shr64, signed64, struct, typed, viewRef } from '../../../runtime/c.ts';
import { ObjectIdGetDatum, TransactionIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { access, fstat, read, rename, unlink, write } from '../../../runtime/io.ts';
import { errno, set_errno, strcmp, strcpy, strlen, strspn, strtoul, strtoull } from '../../../runtime/libc.ts';
import { palloc, palloc_mul, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf, sscanf } from '../../../runtime/printf.ts';
import { pg_write_barrier } from '../../../runtime/process.ts';
import { pg_comp_crc32c_sb8 } from '../../../runtime/sums.ts';
import { testing } from '../../../runtime/testing.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { TwoPhaseCallback, TwoPhaseRmgrId } from '../../../include/access/twophase_rmgr.ts';
import type { ReplOriginId, XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { XLogRecord } from '../../../include/access/xlogrecord.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { FuncCallContext } from '../../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { pg_crc32c } from '../../../include/port/pg_crc32c.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { ProcNumber } from '../../../include/storage/procnumber.ts';
import type { DIR, dirent } from '../../../include/system.ts';

export const TWOPHASE_MAGIC = 1475953972;

export class GlobalTransactionData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** list link for free list */
  get next(): GlobalTransactionData { return getPtr(this.$m, this.$o, GlobalTransactionData) as any; }
  set next(v: GlobalTransactionData) { setPtr(this.$m, this.$o, v); }
  /** ID of associated dummy PGPROC */
  get pgprocno(): number { return this.$m.getI32(this.$o + 8); }
  set pgprocno(v: number) { this.$m.setI32(this.$o + 8, v); }
  /** time of preparation */
  get prepared_at(): TimestampTz { return this.$m.getI64(this.$o + 16); }
  set prepared_at(v: TimestampTz) { this.$m.setI64(this.$o + 16, v); }
  /** XLOG offset of prepare record start */
  get prepare_start_lsn(): XLogRecPtr { return this.$m.getUn64(this.$o + 24); }
  set prepare_start_lsn(v: XLogRecPtr) { this.$m.setUn64(this.$o + 24, v); }
  /** XLOG offset of prepare record end */
  get prepare_end_lsn(): XLogRecPtr { return this.$m.getUn64(this.$o + 32); }
  set prepare_end_lsn(v: XLogRecPtr) { this.$m.setUn64(this.$o + 32, v); }
  /** The GXACT full xid */
  get fxid(): FullTransactionId { return new FullTransactionId(this.$m, this.$o + 40); }
  set fxid(v: FullTransactionId) { this.fxid.$set(v); }
  /** ID of user that executed the xact */
  get owner(): Oid { return this.$m.getU32(this.$o + 48); }
  set owner(v: Oid) { this.$m.setU32(this.$o + 48, v); }
  /** backend currently working on the xact */
  get locking_backend(): ProcNumber { return this.$m.getI32(this.$o + 52); }
  set locking_backend(v: ProcNumber) { this.$m.setI32(this.$o + 52, v); }
  /** true if PGPROC entry is in proc array */
  get valid(): boolean { return this.$m.getBool(this.$o + 56); }
  set valid(v: boolean) { this.$m.setBool(this.$o + 56, v); }
  /** true if prepare state file is on disk */
  get ondisk(): boolean { return this.$m.getBool(this.$o + 57); }
  set ondisk(v: boolean) { this.$m.setBool(this.$o + 57, v); }
  /** true if entry was added via xlog_redo */
  get inredo(): boolean { return this.$m.getBool(this.$o + 58); }
  set inredo(v: boolean) { this.$m.setBool(this.$o + 58, v); }
  /** The GID assigned to the prepared xact */
  gid$at(i: number): number { return this.$m.getI8(this.$o + 59 + i); }
  gid$put(i: number, v: number): number { this.$m.setI8(this.$o + 59 + i, v); return v; }
  get gid(): Ptr { return new Ptr(this.$m, this.$o + 59); }
  set gid(v: Ptr) { setArr(this.gid, v, 200); }
  static of(p: any): GlobalTransactionData { return p === null || p.constructor === GlobalTransactionData ? p : p.$m !== undefined ? new GlobalTransactionData(p.$m, p.$o) : asView(GlobalTransactionData, p); }
  static at(p: Ptr, i: number): GlobalTransactionData { return new GlobalTransactionData(p.$m, p.$o + i * 264); }
  static from(p: Ptr, n: number): GlobalTransactionData { return new GlobalTransactionData(p.$m, p.$o + n); }
  static alloc(n: number = 264): GlobalTransactionData { const o = reserve(n); return new GlobalTransactionData(reserved, o); }
  static palloc(n: number = 264): GlobalTransactionData { const o = allocator.take(allocator.current(), n); return new GlobalTransactionData(reserved, o); }
  static $size = 264;
}

/**
 * Two Phase Commit shared state.  Access to this struct is protected
 * by TwoPhaseStateLock.
 */
export class TwoPhaseStateData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get freeGXacts(): GlobalTransactionData { return getPtr(this.$m, this.$o, GlobalTransactionData) as any; }
  set freeGXacts(v: GlobalTransactionData) { setPtr(this.$m, this.$o, v); }
  get numPrepXacts(): number { return this.$m.getI32(this.$o + 8); }
  set numPrepXacts(v: number) { this.$m.setI32(this.$o + 8, v); }
  get prepXacts(): Arr<GlobalTransactionData> { return arrIn(this.$m, this.$o + 16, "ptr", -1, GlobalTransactionData) as any; }
  set prepXacts(v: Arr<GlobalTransactionData>) { setArr(this.prepXacts, v, -1); }
  static of(p: any): TwoPhaseStateData { return p === null || p.constructor === TwoPhaseStateData ? p : p.$m !== undefined ? new TwoPhaseStateData(p.$m, p.$o) : asView(TwoPhaseStateData, p); }
  static at(p: Ptr, i: number): TwoPhaseStateData { return new TwoPhaseStateData(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): TwoPhaseStateData { return new TwoPhaseStateData(p.$m, p.$o + n); }
  static alloc(n: number = 16): TwoPhaseStateData { const o = reserve(n); return new TwoPhaseStateData(reserved, o); }
  static palloc(n: number = 16): TwoPhaseStateData { const o = allocator.take(allocator.current(), n); return new TwoPhaseStateData(reserved, o); }
  static $size = 16;
}

/** Working status for pg_prepared_xact */
export class Working_State extends Struct {
  array$v: GlobalTransactionData = null;
  array$p: Arr<GlobalTransactionData> = null;
  get array(): GlobalTransactionData { const p = this.array$p; return p === null ? this.array$v : p[0]; }
  set array(v: GlobalTransactionData) { const p = this.array$p; if (p === null) this.array$v = v; else p[0] = v; }
  get array$(): Arr<GlobalTransactionData> { return (this.array$p ??= fieldBox(this.array$v, "ptr")); }
  ngxacts: number = 0;
  currIdx: number = 0;
  $copy(s: any): void { this.array = s.array; this.ngxacts = s.ngxacts; this.currIdx = s.currIdx; }
  $clear(): void { this.array = null; this.ngxacts = 0; this.currIdx = 0; }
  static at(p: Working_State, i: number): Working_State { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["array", 0, "ptr", 0], ["ngxacts", 8, "i32", 0], ["currIdx", 12, "i32", 0]];
}

/**
 * Header for each record in a state file
 *
 * NOTE: len counts only the rmgr data, not the TwoPhaseRecordOnDisk header.
 * The rmgr data will be stored starting on a MAXALIGN boundary.
 */
export class TwoPhaseRecordOnDisk extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** length of rmgr data */
  get len(): number { return this.$m.getU32(this.$o); }
  set len(v: number) { this.$m.setU32(this.$o, v); }
  /** resource manager for this record */
  get rmid(): TwoPhaseRmgrId { return this.$m.getU8(this.$o + 4); }
  set rmid(v: TwoPhaseRmgrId) { this.$m.setU8(this.$o + 4, v); }
  /** flag bits for use by rmgr */
  get info(): number { return this.$m.getU16(this.$o + 6); }
  set info(v: number) { this.$m.setU16(this.$o + 6, v); }
  static of(p: any): TwoPhaseRecordOnDisk { return p === null || p.constructor === TwoPhaseRecordOnDisk ? p : p.$m !== undefined ? new TwoPhaseRecordOnDisk(p.$m, p.$o) : asView(TwoPhaseRecordOnDisk, p); }
  static at(p: Ptr, i: number): TwoPhaseRecordOnDisk { return new TwoPhaseRecordOnDisk(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): TwoPhaseRecordOnDisk { return new TwoPhaseRecordOnDisk(p.$m, p.$o + n); }
  static alloc(n: number = 8): TwoPhaseRecordOnDisk { const o = reserve(n); return new TwoPhaseRecordOnDisk(reserved, o); }
  static palloc(n: number = 8): TwoPhaseRecordOnDisk { const o = allocator.take(allocator.current(), n); return new TwoPhaseRecordOnDisk(reserved, o); }
  static $size = 8;
}

/**
 * During prepare, the state file is assembled in memory before writing it
 * to WAL and the actual state file.  We use a chain of StateFileChunk blocks
 * for that.
 */
export class StateFileChunk extends Struct {
  data: Ptr = null;
  len: number = 0;
  next: StateFileChunk = null;
  $copy(s: any): void { this.data = s.data; this.len = s.len; this.next = s.next; }
  $clear(): void { this.data = null; this.len = 0; this.next = null; }
  static at(p: StateFileChunk, i: number): StateFileChunk { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["data", 0, "ptr", 0], ["len", 8, "u32", 0], ["next", 16, "ptr", 0]];
}

export class xllist extends Struct {
  /** first data block in the chain */
  head: StateFileChunk = null;
  /** last block in chain */
  tail: StateFileChunk = null;
  num_chunks: number = 0;
  /** free bytes left in tail block */
  bytes_free: number = 0;
  /** total data bytes in chain */
  total_len: number = 0;
  $copy(s: any): void { this.head = s.head; this.tail = s.tail; this.num_chunks = s.num_chunks; this.bytes_free = s.bytes_free; this.total_len = s.total_len; }
  $clear(): void { this.head = null; this.tail = null; this.num_chunks = 0; this.bytes_free = 0; this.total_len = 0; }
  static at(p: xllist, i: number): xllist { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["head", 0, "ptr", 0], ["tail", 8, "ptr", 0], ["num_chunks", 16, "u32", 0], ["bytes_free", 20, "u32", 0], ["total_len", 24, "u32", 0]];
}

/** For error reports. */
const $c = 'twophase.c';

// Directory where Two-phase commit files reside within PGDATA
// GUC variable, can't be changed after startup
export let max_prepared_xacts: number = 0;
export function set_max_prepared_xacts(v: number): number { return (max_prepared_xacts = v); }

// This struct describes one global transaction that is in prepared state
// or attempting to become prepared.
//
// The lifecycle of a global transaction is:
//
// 1. After checking that the requested GID is not in use, set up an entry in
// the TwoPhaseState->prepXacts array with the correct GID and valid = false,
// and mark it as locked by my backend.
//
// 2. After successfully completing prepare, set valid = true and enter the
// referenced PGPROC into the global ProcArray.
//
// 3. To begin COMMIT PREPARED or ROLLBACK PREPARED, check that the entry is
// valid and not locked, then mark the entry as locked by storing my current
// proc number into locking_backend.  This prevents concurrent attempts to
// commit or rollback the same prepared xact.
//
// 4. On completion of COMMIT PREPARED or ROLLBACK PREPARED, remove the entry
// from the ProcArray and the TwoPhaseState->prepXacts array and return it to
// the freelist.
//
// Note that if the preparing transaction fails between steps 1 and 2, the
// entry must be removed so that the GID and the GlobalTransaction struct
// can be reused.  See AtAbort_Twophase().
//
// typedef struct GlobalTransactionData *GlobalTransaction appears in
// twophase.h
// list link for free list
// ID of associated dummy PGPROC
// time of preparation
// Note that we need to keep track of two LSNs for each GXACT. We keep
// track of the start LSN because this is the address we must use to read
// state data back from WAL when committing a prepared GXACT. We keep
// track of the end LSN because that is the LSN we need to wait for prior
// to commit.
// XLOG offset of prepare record start
// XLOG offset of prepare record end
// The GXACT full xid
// ID of user that executed the xact
// backend currently working on the xact
// true if PGPROC entry is in proc array
// true if prepare state file is on disk
// true if entry was added via xlog_redo
// The GID assigned to the prepared xact
// Two Phase Commit shared state.  Access to this struct is protected
// by TwoPhaseStateLock.
// Head of linked list of free GlobalTransactionData structs
// Number of valid prepXacts entries.
// There are max_prepared_xacts items in this array
export let TwoPhaseState: TwoPhaseStateData = null;
export function set_TwoPhaseState(v: TwoPhaseStateData): TwoPhaseStateData { return (TwoPhaseState = v); }

export const TwoPhaseShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: TwoPhaseShmemRequest, init_fn: TwoPhaseShmemInit });

// Global transaction entry currently locked by us, if any.  Note that any
// access to the entry pointed to by this variable must be protected by
// TwoPhaseStateLock, though obviously the pointer itself doesn't need to be
// (since it's just local memory).
export let MyLockedGxact: GlobalTransactionData = null;
export function set_MyLockedGxact(v: GlobalTransactionData): GlobalTransactionData { return (MyLockedGxact = v); }

export let twophaseExitRegistered: boolean = false;
export function set_twophaseExitRegistered(v: boolean): boolean { return (twophaseExitRegistered = v); }

/** Register shared memory for two-phase state. */
export function TwoPhaseShmemRequest(arg: any): void {
  let size: number = 0;
  // Need the fixed struct, the array of pointers, and the GTD structs
  size = 16 /* prepXacts */;
  size = add_size(size, mul_size(max_prepared_xacts, 8));
  size = alignDown(size + 7, 8);
  size = add_size(size, mul_size(max_prepared_xacts, GlobalTransactionData.$size));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Prepared Transaction Table"), size: signed64(size), ptr: viewRef(globalRef(() => TwoPhaseState, (v) => { TwoPhaseState = v; }, "ptr"), TwoPhaseStateData) }));
}

/** Initialize shared memory for two-phase state. */
export function TwoPhaseShmemInit(arg: any): void {
  let gxacts: GlobalTransactionData = null;
  let i: number = 0;
  TwoPhaseState.freeGXacts = null;
  TwoPhaseState.numPrepXacts = 0;
  // Initialize the linked list of free GlobalTransactionData structs
  gxacts = GlobalTransactionData.from(TwoPhaseState, alignDown(16 /* prepXacts */ + 8 * max_prepared_xacts + 7, 8));
  for (i = 0; i < max_prepared_xacts; i++) {
    // insert into linked list
    GlobalTransactionData.at(gxacts, i).next = TwoPhaseState.freeGXacts;
    TwoPhaseState.freeGXacts = GlobalTransactionData.at(gxacts, i);
    // associate it with a PGPROC assigned by ProcGlobalShmemInit
    GlobalTransactionData.at(gxacts, i).pgprocno = (PGPROC.at(PreparedXactProcs, i).$o - ProcGlobal.allProcs.$o) / 896 | 0;
  }
}

/** Exit hook to unlock the global transaction entry we're working on. */
export function AtProcExit_Twophase(code: number, arg: Datum): void {
  // same logic as abort
  AtAbort_Twophase();
}

/** Abort hook to unlock the global transaction entry we're working on. */
export function AtAbort_Twophase(): void {
  if (MyLockedGxact === null) {
    return;
  }
  // What to do with the locked global transaction entry?  If we were in the
  // process of preparing the transaction, but haven't written the WAL
  // record and state file yet, the transaction must not be considered as
  // prepared.  Likewise, if we are in the process of finishing an
  // already-prepared transaction, and fail after having already written the
  // 2nd phase commit or rollback record to the WAL, the transaction should
  // not be considered as prepared anymore.  In those cases, just remove the
  // entry from shared memory.
  //
  // Otherwise, the entry must be left in place so that the transaction can
  // be finished later, so just unlock it.
  //
  // If we abort during prepare, after having written the WAL record, we
  // might not have transferred all locks and other state to the prepared
  // transaction yet.  Likewise, if we abort during commit or rollback,
  // after having written the WAL record, we might not have released all the
  // resources held by the transaction yet.  In those cases, the in-memory
  // state can be wrong, but it's too late to back out.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 18).lock, LW_EXCLUSIVE);
  if (!MyLockedGxact.valid) {
    RemoveGXact(MyLockedGxact);
  } else {
    MyLockedGxact.locking_backend = -1;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
  MyLockedGxact = null;
}

/**
 * This is called after we have finished transferring state to the prepared
 * PGPROC entry.
 */
export function PostPrepare_Twophase(): void {
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 18).lock, LW_EXCLUSIVE);
  MyLockedGxact.locking_backend = -1;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
  MyLockedGxact = null;
}

/**
 * MarkAsPreparing
 *   Reserve the GID for the given transaction.
 */
export function MarkAsPreparing(fxid: FullTransactionId, gid: Ptr, prepared_at: TimestampTz, owner: Oid, databaseid: Oid): GlobalTransactionData {
  let gxact: GlobalTransactionData = null;
  let i: number = 0;
  if (strlen(gid) >= GIDSIZE) {
    throw ereport(21, $c, 373, 'MarkAsPreparing')(errcode(50856066), errmsg("transaction identifier \"%s\" is too long", gid));
  }
  // fail immediately if feature is disabled
  if (max_prepared_xacts === 0) {
    throw ereport(21, $c, 380, 'MarkAsPreparing')(errcode(325), errmsg("prepared transactions are disabled"), errhint("Set \"max_prepared_transactions\" to a nonzero value."));
  }
  // on first call, register the exit hook
  if (!twophaseExitRegistered) {
    before_shmem_exit(AtProcExit_Twophase, 0);
    twophaseExitRegistered = true;
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 18).lock, LW_EXCLUSIVE);
  // Check for conflicting GID
  for (i = 0; i < TwoPhaseState.numPrepXacts; i++) {
    gxact = TwoPhaseState.prepXacts[i];
    if (strcmp(gxact.gid, gid) === 0) {
      throw ereport(21, $c, 400, 'MarkAsPreparing')(errcode(290948), errmsg("transaction identifier \"%s\" is already in use", gid));
    }
  }
  // Get a free gxact from the freelist
  if (TwoPhaseState.freeGXacts === null) {
    throw ereport(21, $c, 409, 'MarkAsPreparing')(errcode(8389), errmsg("maximum number of prepared transactions reached"), errhint("Increase \"max_prepared_transactions\" (currently %d).", max_prepared_xacts));
  }
  gxact = TwoPhaseState.freeGXacts;
  TwoPhaseState.freeGXacts = gxact.next;
  MarkAsPreparingGuts(gxact, setPlain(FullTransactionId.alloc(), fxid, 8), gid, prepared_at, owner, databaseid);
  gxact.ondisk = false;
  // And insert it into the active array
  TwoPhaseState.prepXacts[TwoPhaseState.numPrepXacts++] = gxact;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
  return gxact;
}

/**
 * MarkAsPreparingGuts
 *
 * This uses a gxact struct and puts it into the active array.
 * NOTE: this is also used when reloading a gxact after a crash; so avoid
 * assuming that we can use very much backend context.
 *
 * Note: This function should be called with appropriate locks held.
 */
export function MarkAsPreparingGuts(gxact: GlobalTransactionData, fxid: FullTransactionId, gid: Ptr, prepared_at: TimestampTz, owner: Oid, databaseid: Oid): void {
  let proc: PGPROC = null;
  let i: number = 0;
  const xid: TransactionId = Number(BigInt.asUintN(32, fxid.value));
  proc = PGPROC.at(ProcGlobal.allProcs, gxact.pgprocno);
  // Initialize the PGPROC entry
  memset(proc, 0, PGPROC.$size);
  proc.waitStatus = PROC_WAIT_STATUS_OK;
  if (MyProc.$m.getU32(MyProc.$o + 56 /* vxid.lxid */) !== 0) {
    // clone VXID, for TwoPhaseGetXidByVirtualXID() to find
    proc.$m.setU32(proc.$o + 56 /* vxid.lxid */, MyProc.$m.getU32(MyProc.$o + 56 /* vxid.lxid */));
    proc.$m.setI32(proc.$o + 52 /* vxid.procNumber */, MyProcNumber);
  } else {
    // GetLockConflicts() uses this to specify a wait on the XID
    proc.$m.setU32(proc.$o + 56 /* vxid.lxid */, xid);
    proc.$m.setI32(proc.$o + 52 /* vxid.procNumber */, -1);
  }
  proc.xid = xid;
  proc.delayChkptFlags = 0;
  proc.statusFlags = 0;
  proc.pid = 0;
  proc.databaseId = databaseid;
  proc.roleId = owner;
  proc.tempNamespaceId = InvalidOid;
  proc.backendType = B_INVALID;
  proc.lwWaiting = LW_WS_NOT_WAITING;
  proc.lwWaitMode = 0;
  proc.waitLock = null;
  dlist_node_init(proc.waitLink);
  proc.waitProcLock = null;
  pg_atomic_init_u64(proc.waitStart, 0n);
  for (i = 0; i < NUM_LOCK_PARTITIONS; i++) {
    dlist_init(proc.myProcLocks$at(i));
  }
  // subxid data must be filled later by GXactLoadSubxactData
  proc.$m.setBool(proc.$o + 69 /* subxidStatus.overflowed */, false);
  proc.$m.setU8(proc.$o + 68 /* subxidStatus.count */, 0);
  gxact.prepared_at = prepared_at;
  setPlain(gxact.fxid, fxid, 8);
  gxact.owner = owner;
  gxact.locking_backend = MyProcNumber;
  gxact.valid = false;
  gxact.inredo = false;
  strcpy(gxact.gid, gid);
  // Remember that we have this GlobalTransaction entry locked for us. If we
  // abort after this, we must release it.
  MyLockedGxact = gxact;
}

/**
 * GXactLoadSubxactData
 *
 * If the transaction being persisted had any subtransactions, this must
 * be called before MarkAsPrepared() to load information into the dummy
 * PGPROC.
 */
export function GXactLoadSubxactData(gxact: GlobalTransactionData, nsubxacts: number, children: Arr<TransactionId>): void {
  const proc: PGPROC = PGPROC.at(ProcGlobal.allProcs, gxact.pgprocno);
  // We need no extra lock since the GXACT isn't valid yet
  if (nsubxacts > PGPROC_MAX_CACHED_SUBXIDS) {
    proc.$m.setBool(proc.$o + 69 /* subxidStatus.overflowed */, true);
    nsubxacts = PGPROC_MAX_CACHED_SUBXIDS;
  }
  if (nsubxacts > 0) {
    copyNumbers(proc.subxids.xids, 0, children, 0, "u32", nsubxacts * 4);
    proc.$m.setU8(proc.$o + 68 /* subxidStatus.count */, nsubxacts & 0xff);
  }
}

/**
 * MarkAsPrepared
 *   Mark the GXACT as fully valid, and enter it into the global ProcArray.
 *
 * lock_held indicates whether caller already holds TwoPhaseStateLock.
 */
export function MarkAsPrepared(gxact: GlobalTransactionData, lock_held: boolean): void {
  // Lock here may be overkill, but I'm not convinced of that ...
  if (!lock_held) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 18).lock, LW_EXCLUSIVE);
  }
  gxact.valid = true;
  if (!lock_held) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
  }
  // Put it into the global ProcArray so TransactionIdIsInProgress considers
  // the XID as still running.
  ProcArrayAdd(PGPROC.at(ProcGlobal.allProcs, gxact.pgprocno));
}

/**
 * LockGXact
 *   Locate the prepared transaction and mark it busy for COMMIT or PREPARE.
 */
export function LockGXact(gid: Ptr, user: Oid): GlobalTransactionData {
  let i: number = 0;
  // on first call, register the exit hook
  if (!twophaseExitRegistered) {
    before_shmem_exit(AtProcExit_Twophase, 0);
    twophaseExitRegistered = true;
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 18).lock, LW_EXCLUSIVE);
  for (i = 0; i < TwoPhaseState.numPrepXacts; i++) {
    const gxact: GlobalTransactionData = TwoPhaseState.prepXacts[i];
    const proc: PGPROC = PGPROC.at(ProcGlobal.allProcs, gxact.pgprocno);
    // Ignore not-yet-valid GIDs
    if (!gxact.valid) {
      continue;
    }
    if (strcmp(gxact.gid, gid) !== 0) {
      continue;
    }
    // Found it, but has someone else got it locked?
    if (gxact.locking_backend !== -1) {
      throw ereport(21, $c, 587, 'LockGXact')(errcode(325), errmsg("prepared transaction with identifier \"%s\" is busy", gid));
    }
    if (user !== gxact.owner && !superuser_arg(user)) {
      throw ereport(21, $c, 593, 'LockGXact')(errcode(16797828), errmsg("permission denied to finish prepared transaction"), errhint("Must be superuser or the user that prepared the transaction."));
    }
    // Note: it probably would be possible to allow committing from
    // another database; but at the moment NOTIFY is known not to work and
    // there may be some other issues as well.  Hence disallow until
    // someone gets motivated to make it work.
    if (MyDatabaseId !== proc.databaseId) {
      throw ereport(21, $c, 605, 'LockGXact')(errcode(1088), errmsg("prepared transaction belongs to another database"), errhint("Connect to the database where the transaction was prepared to finish it."));
    }
    // OK for me to lock it
    gxact.locking_backend = MyProcNumber;
    MyLockedGxact = gxact;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
    return gxact;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
  throw ereport(21, $c, 621, 'LockGXact')(errcode(67137668), errmsg("prepared transaction with identifier \"%s\" does not exist", gid));
  // NOTREACHED
  return null;
}

/**
 * RemoveGXact
 *   Remove the prepared transaction from the shared memory array.
 *
 * NB: caller should have already removed it from ProcArray
 */
export function RemoveGXact(gxact: GlobalTransactionData): void {
  let i: number = 0;
  for (i = 0; i < TwoPhaseState.numPrepXacts; i++) {
    if (samePtr(gxact, TwoPhaseState.prepXacts[i])) {
      // remove from the active array
      TwoPhaseState.numPrepXacts--;
      TwoPhaseState.prepXacts[i] = TwoPhaseState.prepXacts[TwoPhaseState.numPrepXacts];
      // and put it back in the freelist
      gxact.next = TwoPhaseState.freeGXacts;
      TwoPhaseState.freeGXacts = gxact;
      return;
    }
  }
  throw elog(21, $c, 659, 'RemoveGXact')("failed to find %p in GlobalTransaction array", gxact);
}

/**
 * Returns an array of all prepared transactions for the user-level
 * function pg_prepared_xact.
 *
 * The returned array and all its elements are copies of internal data
 * structures, to minimize the time we need to hold the TwoPhaseStateLock.
 *
 * WARNING -- we return even those transactions that are not fully prepared
 * yet.  The caller should filter them out if he doesn't want them.
 *
 * The returned array is palloc'd.
 */
export function GetPreparedTransactionList(gxacts: Arr<GlobalTransactionData>): number {
  let array: GlobalTransactionData = null;
  let num: number = 0;
  let i: number = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 18).lock, LW_SHARED);
  if (TwoPhaseState.numPrepXacts === 0) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
    gxacts[0] = null;
    return 0;
  }
  num = TwoPhaseState.numPrepXacts;
  array = GlobalTransactionData.palloc(GlobalTransactionData.$size * num);
  gxacts[0] = array;
  for (i = 0; i < num; i++) {
    memcpy(GlobalTransactionData.at(array, i), TwoPhaseState.prepXacts[i], GlobalTransactionData.$size);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
  return num;
}

// Working status for pg_prepared_xact

/**
 * pg_prepared_xact
 *   Produce a view with one row per prepared transaction.
 *
 * This function is here so we don't have to export the
 * GlobalTransactionData struct definition.
 */
export function pg_prepared_xact(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let status: Working_State = null;
  if (fcinfo.flinfo.fn_extra === null) {
    let tupdesc: TupleDescData = null;
    let oldcontext: MemoryContextData = null;
    // create a function context for cross-call persistence
    funcctx = init_MultiFuncCall(fcinfo);
    // Switch to memory context appropriate for multiple function calls
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    // build tupdesc for result tuples
    // this had better match pg_prepared_xacts view in system_views.sql
    tupdesc = CreateTemplateTupleDesc(5);
    TupleDescInitEntry(tupdesc, 1, $("transaction"), XIDOID, -1, 0);
    TupleDescInitEntry(tupdesc, 2, $("gid"), TEXTOID, -1, 0);
    TupleDescInitEntry(tupdesc, 3, $("prepared"), TIMESTAMPTZOID, -1, 0);
    TupleDescInitEntry(tupdesc, 4, $("ownerid"), OIDOID, -1, 0);
    TupleDescInitEntry(tupdesc, 5, $("dbid"), OIDOID, -1, 0);
    TupleDescFinalize(tupdesc);
    funcctx.tuple_desc = BlessTupleDesc(tupdesc);
    // Collect all the 2PC status information that we will format and send
    // out as a result set.
    status = new Working_State();
    funcctx.user_fctx = status;
    status.ngxacts = GetPreparedTransactionList(status.array$);
    status.currIdx = 0;
    MemoryContextSwitchTo(oldcontext);
  }
  funcctx = per_MultiFuncCall(fcinfo);
  status = funcctx.user_fctx;
  while (status.array !== null && status.currIdx < status.ngxacts) {
    const gxact: GlobalTransactionData = GlobalTransactionData.at(status.array, status.currIdx++);
    const proc: PGPROC = PGPROC.at(ProcGlobal.allProcs, gxact.pgprocno);
    let tuple: HeapTupleData = null;
    let result: Datum = 0;
    if (!gxact.valid) {
      continue;
    }
    const values = padArray(newArray<Datum>(5, 0), [0]);
    // Form tuple with appropriate data.
    values[0] = TransactionIdGetDatum(proc.xid);
    values[1] = cstring_to_text(gxact.gid) ?? 0;
    values[2] = TimestampTzGetDatum(gxact.prepared_at);
    values[3] = ObjectIdGetDatum(gxact.owner);
    values[4] = ObjectIdGetDatum(proc.databaseId);
    const nulls = padArray(newArray(5, false), [false]);
    tuple = heap_form_tuple(funcctx.tuple_desc, values, nulls);
    result = HeapTupleGetDatum(tuple);
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return result;
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funcctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

/**
 * TwoPhaseGetGXact
 *   Get the GlobalTransaction struct for a prepared transaction
 *   specified by XID
 *
 * If lock_held is set to true, TwoPhaseStateLock will not be taken, so the
 * caller had better hold it.
 */
let TwoPhaseGetGXact$cached_fxid: FullTransactionId = struct(FullTransactionId, { value: 0n });
let TwoPhaseGetGXact$cached_gxact: GlobalTransactionData = null;

export function TwoPhaseGetGXact(fxid: FullTransactionId, lock_held: boolean): GlobalTransactionData {
  let result: GlobalTransactionData = null;
  let i: number = 0;
  // During a recovery, COMMIT PREPARED, or ABORT PREPARED, we'll be called
  // repeatedly for the same XID.  We can save work with a simple cache.
  if (fxid.value === TwoPhaseGetGXact$cached_fxid.value) {
    return TwoPhaseGetGXact$cached_gxact;
  }
  if (!lock_held) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 18).lock, LW_SHARED);
  }
  for (i = 0; i < TwoPhaseState.numPrepXacts; i++) {
    const gxact: GlobalTransactionData = TwoPhaseState.prepXacts[i];
    if (gxact.$m.getU64(gxact.$o + 40 /* fxid.value */) === fxid.value) {
      result = gxact;
      break;
    }
  }
  if (!lock_held) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
  }
  if (result === null) {
    // should not happen
    throw elog(21, $c, 845, 'TwoPhaseGetGXact')("failed to find GlobalTransaction for xid %u", Number(BigInt.asUintN(32, fxid.value)));
  }
  setPlain(TwoPhaseGetGXact$cached_fxid, fxid, 8);
  TwoPhaseGetGXact$cached_gxact = result;
  return result;
}

/**
 * TwoPhaseGetXidByVirtualXID
 *   Lookup VXID among xacts prepared since last startup.
 *
 * (This won't find recovered xacts.)  If more than one matches, return any
 * and set "have_more" to true.  To witness multiple matches, a single
 * proc number must consume 2^32 LXIDs, with no intervening database restart.
 */
export function TwoPhaseGetXidByVirtualXID(vxid: VirtualTransactionId, have_more: Arr<boolean>): TransactionId {
  let i: number = 0;
  let result: TransactionId = InvalidTransactionId;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 18).lock, LW_SHARED);
  for (i = 0; i < TwoPhaseState.numPrepXacts; i++) {
    const gxact: GlobalTransactionData = TwoPhaseState.prepXacts[i];
    let proc: PGPROC = null;
    if (!gxact.valid) {
      continue;
    }
    proc = PGPROC.at(ProcGlobal.allProcs, gxact.pgprocno);
    const proc_vxid = VirtualTransactionId.alloc();
    proc_vxid.procNumber = proc.$m.getI32(proc.$o + 52 /* vxid.procNumber */), proc_vxid.localTransactionId = proc.$m.getU32(proc.$o + 56 /* vxid.lxid */);
    if (vxid.procNumber === proc_vxid.procNumber && vxid.localTransactionId === proc_vxid.localTransactionId) {
      // Startup process sets proc->vxid.procNumber to
      // INVALID_PROC_NUMBER.
      if (result !== InvalidTransactionId) {
        have_more[0] = true;
        break;
      }
      result = Number(BigInt.asUintN(32, gxact.$m.getU64(gxact.$o + 40 /* fxid.value */)));
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
  return result;
}

/**
 * TwoPhaseGetDummyProcNumber
 *   Get the dummy proc number for prepared transaction
 *
 * Dummy proc numbers are similar to proc numbers of real backends.  They
 * start at FIRST_PREPARED_XACT_PROC_NUMBER, and are unique across all
 * currently active real backends and prepared transactions.  If lock_held is
 * set to true, TwoPhaseStateLock will not be taken, so the caller had better
 * hold it.
 */
export function TwoPhaseGetDummyProcNumber(fxid: FullTransactionId, lock_held: boolean): number {
  const gxact: GlobalTransactionData = TwoPhaseGetGXact(setPlain(FullTransactionId.alloc(), fxid, 8), lock_held);
  return gxact.pgprocno;
}

/**
 * TwoPhaseGetDummyProc
 *   Get the PGPROC that represents a prepared transaction
 *
 * If lock_held is set to true, TwoPhaseStateLock will not be taken, so the
 * caller had better hold it.
 */
export function TwoPhaseGetDummyProc(fxid: FullTransactionId, lock_held: boolean): PGPROC {
  const gxact: GlobalTransactionData = TwoPhaseGetGXact(setPlain(FullTransactionId.alloc(), fxid, 8), lock_held);
  return PGPROC.at(ProcGlobal.allProcs, gxact.pgprocno);
}

// /

// State file support

// /

/**
 * Compute the FullTransactionId for the given TransactionId.
 *
 * This is safe if the xid has not yet reached COMMIT PREPARED or ROLLBACK
 * PREPARED.  After those commands, concurrent vac_truncate_clog() may make
 * the xid cease to qualify as allowable.  XXX Not all callers limit their
 * calls accordingly.
 */
export function AdjustToFullTransactionId(xid: TransactionId): FullTransactionId {
  return FullTransactionIdFromAllowableAt(ReadNextFullTransactionId(), xid);
}

export function TwoPhaseFilePath(path: Ptr, fxid: FullTransactionId): number {
  return pg_snprintf(path, MAXPGPATH, "pg_twophase/%08X%08X", Number(BigInt.asUintN(32, fxid.value >> 32n)), Number(BigInt.asUintN(32, fxid.value)));
}

// 2PC state file format:
//
// 1. TwoPhaseFileHeader
// 2. TransactionId[] (subtransactions)
// 3. RelFileLocator[] (files to be deleted at commit)
// 4. RelFileLocator[] (files to be deleted at abort)
// 5. SharedInvalidationMessage[] (inval messages to be sent at commit)
// 6. TwoPhaseRecordOnDisk
// 7. ...
// 8. TwoPhaseRecordOnDisk (end sentinel, rmid == TWOPHASE_RM_END_ID)
// 9. checksum (CRC-32C)
//
// Each segment except the final checksum is MAXALIGN'd.
// Header for a 2PC state file
// format identifier
// Header for each record in a state file
//
// NOTE: len counts only the rmgr data, not the TwoPhaseRecordOnDisk header.
// The rmgr data will be stored starting on a MAXALIGN boundary.
// length of rmgr data
// resource manager for this record
// flag bits for use by rmgr
// During prepare, the state file is assembled in memory before writing it
// to WAL and the actual state file.  We use a chain of StateFileChunk blocks
// for that.
// first data block in the chain
// last block in chain
// free bytes left in tail block
// total data bytes in chain
export const records: xllist = new xllist();

/**
 * Append a block of data to records data structure.
 *
 * NB: each block is padded to a MAXALIGN multiple.  This must be
 * accounted for when the file is later read!
 *
 * The data is copied, so the caller is free to modify it afterwards.
 */
export function save_state_data(data: any, len: number): void {
  const padlen: number = alignDown(len + 7, 8) >>> 0;
  if (padlen > records.bytes_free) {
    records.tail.next = new StateFileChunk();
    records.tail = records.tail.next;
    records.tail.len = 0;
    records.tail.next = null;
    records.num_chunks = (records.num_chunks + 1) >>> 0;
    records.bytes_free = padlen > 512 ? padlen : 512;
    records.tail.data = palloc(records.bytes_free);
  }
  copyAs(records.tail.data.$add(records.tail.len), "mem", data, "any", len);
  records.tail.len = (records.tail.len + padlen) >>> 0;
  records.bytes_free = (records.bytes_free - padlen) >>> 0;
  records.total_len = (records.total_len + padlen) >>> 0;
}

/**
 * Start preparing a state file.
 *
 * Initializes data structure and inserts the 2PC file header record.
 */
export function StartPrepare(gxact: GlobalTransactionData): void {
  const proc: PGPROC = PGPROC.at(ProcGlobal.allProcs, gxact.pgprocno);
  const xid: TransactionId = Number(BigInt.asUintN(32, gxact.$m.getU64(gxact.$o + 40 /* fxid.value */)));
  const children = [null] as Arr<Arr<TransactionId>>;
  const commitrels = [null] as Arr<RelFileLocator>;
  const abortrels = [null] as Arr<RelFileLocator>;
  const abortstats = [null] as Arr<xl_xact_stats_item>;
  const commitstats = [null] as Arr<xl_xact_stats_item>;
  const invalmsgs = [null] as Arr<SharedInvalidationMessage>;
  // Initialize linked list
  records.head = new StateFileChunk();
  records.head.len = 0;
  records.head.next = null;
  records.bytes_free = 512;
  records.head.data = palloc(records.bytes_free);
  records.tail = records.head;
  records.num_chunks = 1;
  records.total_len = 0;
  const hdr = xl_xact_prepare.alloc();
  // Create header
  hdr.magic = TWOPHASE_MAGIC;
  hdr.total_len = 0; // EndPrepare will fill this in
  hdr.xid = xid;
  hdr.database = proc.databaseId;
  hdr.prepared_at = gxact.prepared_at;
  hdr.owner = gxact.owner;
  hdr.nsubxacts = xactGetCommittedChildren(children);
  hdr.ncommitrels = smgrGetPendingDeletes(true, commitrels);
  hdr.nabortrels = smgrGetPendingDeletes(false, abortrels);
  hdr.ncommitstats = pgstat_get_transactional_drops(true, commitstats);
  hdr.nabortstats = pgstat_get_transactional_drops(false, abortstats);
  hdr.ninvalmsgs = xactGetCommittedInvalidationMessages(invalmsgs, refAt(hdr, 52, "bool"));
  hdr.gidlen = strlen(gxact.gid) + 1 & 0xffff; // Include '\0'
  // EndPrepare will fill the origin data, if necessary
  hdr.origin_lsn = InvalidXLogRecPtr;
  hdr.origin_timestamp = 0n;
  save_state_data(hdr, xl_xact_prepare.$size);
  save_state_data(gxact.gid, hdr.gidlen);
  // Add the additional info about subxacts, deletable files and cache
  // invalidation messages.
  if (hdr.nsubxacts > 0) {
    save_state_data(children[0], hdr.nsubxacts * 4 >>> 0);
    // While we have the child-xact data, stuff it in the gxact too
    GXactLoadSubxactData(gxact, hdr.nsubxacts, children[0]);
  }
  if (hdr.ncommitrels > 0) {
    save_state_data(commitrels[0], hdr.ncommitrels * RelFileLocator.$size >>> 0);
    pfree(commitrels[0]);
  }
  if (hdr.nabortrels > 0) {
    save_state_data(abortrels[0], hdr.nabortrels * RelFileLocator.$size >>> 0);
    pfree(abortrels[0]);
  }
  if (hdr.ncommitstats > 0) {
    save_state_data(commitstats[0], hdr.ncommitstats * xl_xact_stats_item.$size >>> 0);
    pfree(commitstats[0]);
  }
  if (hdr.nabortstats > 0) {
    save_state_data(abortstats[0], hdr.nabortstats * xl_xact_stats_item.$size >>> 0);
    pfree(abortstats[0]);
  }
  if (hdr.ninvalmsgs > 0) {
    save_state_data(invalmsgs[0], hdr.ninvalmsgs * SharedInvalidationMessage.$size >>> 0);
    pfree(invalmsgs[0]);
  }
}

/** Finish preparing state data and writing it to WAL. */
export function EndPrepare(gxact: GlobalTransactionData): void {
  let hdr: xl_xact_prepare = null;
  let record: StateFileChunk = null;
  let replorigin: boolean = false;
  // Add the end sentinel to the list of 2PC records
  RegisterTwoPhaseRecord(TWOPHASE_RM_END_ID, 0, null, 0);
  // Go back and fill in total_len in the file header record
  hdr = xl_xact_prepare.of(records.head.data);
  hdr.total_len = records.total_len + 4 >>> 0;
  replorigin = replorigin_xact_state.origin !== InvalidReplOriginId && replorigin_xact_state.origin !== DoNotReplicateId;
  if (replorigin) {
    hdr.origin_lsn = replorigin_xact_state.origin_lsn;
    hdr.origin_timestamp = replorigin_xact_state.origin_timestamp;
  }
  // If the data size exceeds MaxAllocSize, we won't be able to read it in
  // ReadTwoPhaseFile. Check for that now, rather than fail in the case
  // where we write data to file and then re-read at commit time.
  if (hdr.total_len > MaxAllocSize) {
    throw ereport(21, $c, 1182, 'EndPrepare')(errcode(261), errmsg("two-phase state file maximum length exceeded"));
  }
  // Now writing 2PC state data to WAL. We let the WAL's CRC protection
  // cover us, so no need to calculate a separate CRC.
  //
  // We have to set DELAY_CHKPT_START here, too; otherwise a checkpoint
  // starting immediately after the WAL record is inserted could complete
  // without fsync'ing our state file.  (This is essentially the same kind
  // of race condition as the COMMIT-to-clog-write case that
  // RecordTransactionCommit uses DELAY_CHKPT_IN_COMMIT for; see notes
  // there.) Note that DELAY_CHKPT_IN_COMMIT is used to find transactions in
  // the critical commit section. We need to know about such transactions
  // for conflict detection in logical replication. See
  // GetOldestActiveTransactionId(true, false) and its use.
  //
  // We save the PREPARE record's location in the gxact for later use by
  // CheckPointTwoPhase.
  XLogEnsureRecordSpace(0, records.num_chunks | 0);
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  MyProc.delayChkptFlags |= DELAY_CHKPT_START;
  XLogBeginInsert();
  for (record = records.head; record !== null; record = record.next) {
    XLogRegisterData(record.data, record.len);
  }
  XLogSetRecordFlags(XLOG_INCLUDE_ORIGIN);
  gxact.prepare_end_lsn = XLogInsert(RM_XACT_ID, XLOG_XACT_PREPARE);
  if (replorigin) {
    // Move LSNs forward for this replication origin
    replorigin_session_advance(replorigin_xact_state.origin_lsn, gxact.prepare_end_lsn);
  }
  XLogFlush(gxact.prepare_end_lsn);
  // If we crash now, we have prepared: WAL replay will fix things
  // Store record's start location to read that later on Commit
  gxact.prepare_start_lsn = ProcLastRecPtr;
  // Mark the prepared transaction as valid.  As soon as xact.c marks MyProc
  // as not running our XID (which it will do immediately after this
  // function returns), others can commit/rollback the xact.
  //
  // NB: a side effect of this is to make a dummy ProcArray entry for the
  // prepared XID.  This must happen before we clear the XID from MyProc /
  // ProcGlobal->xids[], else there is a window where the XID is not running
  // according to TransactionIdIsInProgress, and onlookers would be entitled
  // to assume the xact crashed.  Instead we have a window where the same
  // XID appears twice in ProcArray, which is OK.
  MarkAsPrepared(gxact, false);
  // Now we can mark ourselves as out of the commit critical section: a
  // checkpoint starting after this will certainly see the gxact as a
  // candidate for fsyncing.
  MyProc.delayChkptFlags &= ~DELAY_CHKPT_START;
  // Remember that we have this GlobalTransaction entry locked for us.  If
  // we crash after this point, it's too late to abort, but we must unlock
  // it so that the prepared transaction can be committed or rolled back.
  MyLockedGxact = gxact;
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // Wait for synchronous replication, if required.
  //
  // Note that at this stage we have marked the prepare, but still show as
  // running in the procarray (twice!) and continue to hold locks.
  SyncRepWaitForLSN(gxact.prepare_end_lsn, false);
  records.tail = records.head = null;
  records.num_chunks = 0;
}

/** Register a 2PC record to be written to state file. */
export function RegisterTwoPhaseRecord(rmid: TwoPhaseRmgrId, info: number, data: any, len: number): void {
  const record = TwoPhaseRecordOnDisk.alloc();
  record.rmid = rmid;
  record.info = info;
  record.len = len;
  save_state_data(record, TwoPhaseRecordOnDisk.$size);
  if (len > 0) {
    save_state_data(data, len);
  }
}

/**
 * Read and validate the state file for xid.
 *
 * If it looks OK (has a valid magic number and CRC), return the palloc'd
 * contents of the file, issuing an error when finding corrupted data.  If
 * missing_ok is true, which indicates that missing files can be safely
 * ignored, then return NULL.  This state can be reached when doing recovery
 * after discarding two-phase files from frozen epochs.
 */
export function ReadTwoPhaseFile(fxid: FullTransactionId, missing_ok: boolean): Ptr {
  let buf: Ptr = null;
  let hdr: xl_xact_prepare = null;
  let fd: number = 0;
  let crc_offset: number = 0;
  let calc_crc: pg_crc32c = 0;
  let file_crc: pg_crc32c = 0;
  let r: number = 0;
  const path = newBytes(1024);
  TwoPhaseFilePath(path, setPlain(FullTransactionId.alloc(), fxid, 8));
  fd = OpenTransientFile(path, O_RDONLY | PG_BINARY);
  if (fd < 0) {
    if (missing_ok && errno === ENOENT) {
      return null;
    }
    throw ereport(21, $c, 1322, 'ReadTwoPhaseFile')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", path));
  }
  const stat = new stat_();
  // Check file length.  We can determine a lower bound pretty easily. We
  // set an upper bound to avoid palloc() failure on a corrupt file, though
  // we can't guarantee that we won't get an out of memory error anyway,
  // even on a valid file.
  if (fstat(fd, stat)) {
    throw ereport(21, $c, 1334, 'ReadTwoPhaseFile')(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", path));
  }
  if (stat.st_size < 84 || stat.st_size > MaxAllocSize) {
    throw ereport(21, $c, 1342, 'ReadTwoPhaseFile')(errcode(16779816), errmsg_plural($("incorrect size of file \"%s\": %lld byte"), $("incorrect size of file \"%s\": %lld bytes"), stat.st_size, path, stat.st_size));
  }
  crc_offset = stat.st_size - 4 >>> 0;
  if (crc_offset !== alignDown(crc_offset + 7, 8)) {
    throw ereport(21, $c, 1351, 'ReadTwoPhaseFile')(errcode(16779816), errmsg("incorrect alignment of CRC offset for file \"%s\"", path));
  }
  // OK, slurp in the file.
  buf = palloc(stat.st_size);
  pgstat_report_wait_start(WAIT_EVENT_TWOPHASE_FILE_READ);
  r = read(fd, buf, stat.st_size) | 0;
  if (r !== stat.st_size) {
    if (r < 0) {
      throw ereport(21, $c, 1366, 'ReadTwoPhaseFile')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", path));
    } else {
      throw ereport(21, $c, 1370, 'ReadTwoPhaseFile')(errmsg("could not read file \"%s\": read %d of %lld", path, r, stat.st_size));
    }
  }
  pgstat_report_wait_end();
  if (CloseTransientFile(fd) !== 0) {
    throw ereport(21, $c, 1378, 'ReadTwoPhaseFile')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", path));
  }
  hdr = xl_xact_prepare.of(buf);
  if (hdr.magic !== TWOPHASE_MAGIC) {
    throw ereport(21, $c, 1384, 'ReadTwoPhaseFile')(errcode(16779816), errmsg("invalid magic number stored in file \"%s\"", path));
  }
  if (hdr.total_len !== stat.st_size) {
    throw ereport(21, $c, 1390, 'ReadTwoPhaseFile')(errcode(16779816), errmsg("invalid size stored in file \"%s\"", path));
  }
  calc_crc = 0xffffffff;
  calc_crc = pg_comp_crc32c_sb8(calc_crc, buf, crc_offset);
  calc_crc = (calc_crc ^ 0xffffffff) >>> 0;
  file_crc = readU32(buf.$add(crc_offset));
  if (calc_crc !== file_crc) {
    throw ereport(21, $c, 1402, 'ReadTwoPhaseFile')(errcode(16779816), errmsg("calculated CRC checksum does not match value stored in file \"%s\"", path));
  }
  return buf;
}

/**
 * Reads 2PC data from xlog. During checkpoint this data will be moved to
 * twophase files and ReadTwoPhaseFile should be used instead.
 *
 * Note clearly that this function can access WAL during normal operation,
 * similarly to the way WALSender or Logical Decoding would do.
 */
export function XlogReadTwoPhaseData(lsn: XLogRecPtr, buf: Arr<Ptr>, len: Arr<number>): void {
  let record: XLogRecord = null;
  let xlogreader: XLogReaderState = null;
  const errormsg = [null] as Arr<Ptr>;
  xlogreader = XLogReaderAllocate(wal_segment_size, null, struct(XLogReaderRoutine, { page_read: read_local_xlog_page, segment_open: wal_segment_open, segment_close: wal_segment_close }), null);
  if (xlogreader === null) {
    throw ereport(21, $c, 1431, 'XlogReadTwoPhaseData')(errcode(8389), errmsg("out of memory"), errdetail("Failed while allocating a WAL reading processor."));
  }
  XLogBeginRead(xlogreader, lsn);
  record = XLogReadRecord(xlogreader, errormsg);
  if (record === null) {
    if (errormsg[0]) {
      throw ereport(21, $c, 1442, 'XlogReadTwoPhaseData')(errcode_for_file_access(), errmsg("could not read two-phase state from WAL at %X/%08X: %s", shr64(lsn, 32) >>> 0, lsn >>> 0, errormsg[0]));
    } else {
      throw ereport(21, $c, 1447, 'XlogReadTwoPhaseData')(errcode_for_file_access(), errmsg("could not read two-phase state from WAL at %X/%08X", shr64(lsn, 32) >>> 0, lsn >>> 0));
    }
  }
  if (xlogreader.record.header.xl_rmid !== RM_XACT_ID || (xlogreader.record.header.xl_info & XLOG_XACT_OPMASK) !== XLOG_XACT_PREPARE) {
    throw ereport(21, $c, 1455, 'XlogReadTwoPhaseData')(errcode_for_file_access(), errmsg("expected two-phase state data is not present in WAL at %X/%08X", shr64(lsn, 32) >>> 0, lsn >>> 0));
  }
  if (len !== null) {
    len[0] = xlogreader.record.main_data_len | 0;
  }
  buf[0] = palloc_mul(1, xlogreader.record.main_data_len);
  memcpy(buf[0], xlogreader.record.main_data, 1 * xlogreader.record.main_data_len);
  XLogReaderFree(xlogreader);
}

/** Confirms an xid is prepared, during recovery */
export function StandbyTransactionIdIsPrepared(xid: TransactionId): boolean {
  let buf: Ptr = null;
  let hdr: xl_xact_prepare = null;
  let result: boolean = false;
  if (max_prepared_xacts <= 0) {
    return false; // nothing to do
  }
  let fxid = FullTransactionId.alloc();
  // Read and validate file
  setPlain(fxid, AdjustToFullTransactionId(xid), 8);
  buf = ReadTwoPhaseFile(setPlain(FullTransactionId.alloc(), fxid, 8), true);
  if (buf === null) {
    return false;
  }
  // Check header also
  hdr = xl_xact_prepare.of(buf);
  result = hdr.xid === xid;
  pfree(buf);
  return result;
}

/** FinishPreparedTransaction: execute COMMIT PREPARED or ROLLBACK PREPARED */
export function FinishPreparedTransaction(gid: Ptr, isCommit: boolean): void {
  let $tmp: Ptr;
  let gxact: GlobalTransactionData = null;
  let proc: PGPROC = null;
  let xid: TransactionId = 0;
  let ondisk: boolean = false;
  const buf = [null] as Arr<Ptr>;
  let bufptr$: Mem = null, bufptr = 0;
  let hdr: xl_xact_prepare = null;
  let latestXid: TransactionId = 0;
  let children: Arr<TransactionId> = null;
  let commitrels: RelFileLocator = null;
  let abortrels: RelFileLocator = null;
  let delrels: RelFileLocator = null;
  let ndelrels: number = 0;
  let commitstats: xl_xact_stats_item = null;
  let abortstats: xl_xact_stats_item = null;
  let invalmsgs: SharedInvalidationMessage = null;
  // Validate the GID, and lock the GXACT to ensure that two backends do not
  // try to commit the same GID at once.
  gxact = LockGXact(gid, GetUserId());
  proc = PGPROC.at(ProcGlobal.allProcs, gxact.pgprocno);
  let fxid = FullTransactionId.alloc();
  setPlain(fxid, gxact.fxid, 8);
  xid = Number(BigInt.asUintN(32, fxid.value));
  // Read and validate 2PC state data. State data will typically be stored
  // in WAL files if the LSN is after the last checkpoint record, or moved
  // to disk if for some reason they have lived for a long time.
  if (gxact.ondisk) {
    buf[0] = ReadTwoPhaseFile(setPlain(FullTransactionId.alloc(), fxid, 8), false);
  } else {
    XlogReadTwoPhaseData(gxact.prepare_start_lsn, buf, null);
  }
  // Disassemble the header area
  hdr = xl_xact_prepare.of(buf[0]);
  bufptr$ = memOf($tmp = buf[0].$add(72)), bufptr = offOf($tmp);
  bufptr += alignDown(hdr.gidlen + 7, 8);
  children = arrAt(ptrTo(bufptr$, bufptr), "u32");
  bufptr += alignDown(hdr.nsubxacts * 4 + 7, 8);
  commitrels = RelFileLocator.of(ptrTo(bufptr$, bufptr));
  bufptr += alignDown(hdr.ncommitrels * RelFileLocator.$size + 7, 8);
  abortrels = RelFileLocator.of(ptrTo(bufptr$, bufptr));
  bufptr += alignDown(hdr.nabortrels * RelFileLocator.$size + 7, 8);
  commitstats = xl_xact_stats_item.of(ptrTo(bufptr$, bufptr));
  bufptr += alignDown(hdr.ncommitstats * xl_xact_stats_item.$size + 7, 8);
  abortstats = xl_xact_stats_item.of(ptrTo(bufptr$, bufptr));
  bufptr += alignDown(hdr.nabortstats * xl_xact_stats_item.$size + 7, 8);
  invalmsgs = SharedInvalidationMessage.of(ptrTo(bufptr$, bufptr));
  bufptr += alignDown(hdr.ninvalmsgs * SharedInvalidationMessage.$size + 7, 8);
  // compute latestXid among all children
  latestXid = TransactionIdLatest(xid, hdr.nsubxacts, children);
  // Prevent cancel/die interrupt while cleaning up
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  // The order of operations here is critical: make the XLOG entry for
  // commit or abort, then mark the transaction committed or aborted in
  // pg_xact, then remove its PGPROC from the global ProcArray (which means
  // TransactionIdIsInProgress will stop saying the prepared xact is in
  // progress), then run the post-commit or post-abort callbacks. The
  // callbacks will release the locks the transaction held.
  if (isCommit) {
    RecordTransactionCommitPrepared(xid, hdr.nsubxacts, children, hdr.ncommitrels, commitrels, hdr.ncommitstats, commitstats, hdr.ninvalmsgs, invalmsgs, hdr.initfileinval, gid);
  } else {
    RecordTransactionAbortPrepared(xid, hdr.nsubxacts, children, hdr.nabortrels, abortrels, hdr.nabortstats, abortstats, gid);
  }
  ProcArrayRemove(proc, latestXid);
  // In case we fail while running the callbacks, mark the gxact invalid so
  // no one else will try to commit/rollback, and so it will be recycled if
  // we fail after this point.  It is still locked by our backend so it
  // won't go away yet.
  //
  // (We assume it's safe to do this without taking TwoPhaseStateLock.)
  gxact.valid = false;
  // We have to remove any files that were supposed to be dropped. For
  // consistency with the regular xact.c code paths, must do this before
  // releasing locks, so do it before running the callbacks.
  //
  // NB: this code knows that we couldn't be dropping any temp rels ...
  if (isCommit) {
    delrels = commitrels;
    ndelrels = hdr.ncommitrels;
  } else {
    delrels = abortrels;
    ndelrels = hdr.nabortrels;
  }
  // Make sure files supposed to be dropped are dropped
  DropRelationFiles(delrels, ndelrels, false);
  if (isCommit) {
    pgstat_execute_transactional_drops(hdr.ncommitstats, commitstats, false);
  } else {
    pgstat_execute_transactional_drops(hdr.nabortstats, abortstats, false);
  }
  // Handle cache invalidation messages.
  //
  // Relcache init file invalidation requires processing both before and
  // after we send the SI messages, only when committing.  See
  // AtEOXact_Inval().
  if (isCommit) {
    if (hdr.initfileinval) {
      RelationCacheInitFilePreInvalidate();
    }
    SendSharedInvalidMessages(invalmsgs, hdr.ninvalmsgs);
    if (hdr.initfileinval) {
      RelationCacheInitFilePostInvalidate();
    }
  }
  // Acquire the two-phase lock.  We want to work on the two-phase callbacks
  // while holding it to avoid potential conflicts with other transactions
  // attempting to use the same GID, so the lock is released once the shared
  // memory state is cleared.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 18).lock, LW_EXCLUSIVE);
  // And now do the callbacks
  if (isCommit) {
    ProcessRecords(ptrTo(bufptr$, bufptr), setPlain(FullTransactionId.alloc(), fxid, 8), twophase_postcommit_callbacks);
  } else {
    ProcessRecords(ptrTo(bufptr$, bufptr), setPlain(FullTransactionId.alloc(), fxid, 8), twophase_postabort_callbacks);
  }
  PredicateLockTwoPhaseFinish(setPlain(FullTransactionId.alloc(), fxid, 8), isCommit);
  // Read this value while holding the two-phase lock, as the on-disk 2PC
  // file is physically removed after the lock is released.
  ondisk = gxact.ondisk;
  // Clear shared memory state
  RemoveGXact(gxact);
  // Release the lock as all callbacks are called and shared memory cleanup
  // is done.
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
  // Count the prepared xact as committed or aborted
  AtEOXact_PgStat(isCommit, false);
  // And now we can clean up any files we may have left.
  if (ondisk) {
    RemoveTwoPhaseFile(setPlain(FullTransactionId.alloc(), fxid, 8), true);
  }
  MyLockedGxact = null;
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
  pfree(buf[0]);
}

/** Scan 2PC state data in memory and call the indicated callbacks for each 2PC record. */
export function ProcessRecords(bufptr_in: Ptr, fxid: FullTransactionId, callbacks: Arr<TwoPhaseCallback>): void {
  let bufptr$ = memOf(bufptr_in), bufptr = offOf(bufptr_in);
  for (;;) {
    const record: TwoPhaseRecordOnDisk = TwoPhaseRecordOnDisk.of(ptrTo(bufptr$, bufptr));
    if (record.rmid === TWOPHASE_RM_END_ID) {
      break;
    }
    bufptr += 8;
    if (callbacks[record.rmid] !== null) {
      callbacks[record.rmid](setPlain(FullTransactionId.alloc(), fxid, 8), record.info, ptrTo(bufptr$, bufptr), record.len);
    }
    bufptr += alignDown(record.len + 7, 8);
  }
}

/**
 * Remove the 2PC file.
 *
 * If giveWarning is false, do not complain about file-not-present;
 * this is an expected case during WAL replay.
 *
 * This routine is used at early stages at recovery where future and
 * past orphaned files are checked, hence the FullTransactionId to build
 * a complete file name fit for the removal.
 */
export function RemoveTwoPhaseFile(fxid: FullTransactionId, giveWarning: boolean): void {
  const path = newBytes(1024);
  TwoPhaseFilePath(path, setPlain(FullTransactionId.alloc(), fxid, 8));
  if (unlink(path)) {
    if (errno !== ENOENT || giveWarning) {
      ereport(19, $c, 1737, 'RemoveTwoPhaseFile')?.(errcode_for_file_access(), errmsg("could not remove file \"%s\": %m", path));
    }
  }
}

/**
 * Recreates a state file. This is used in WAL replay and during
 * checkpoint creation.
 *
 * Note: content and len don't include CRC.
 */
export function RecreateTwoPhaseFile(fxid: FullTransactionId, content: any, len: number): void {
  const statefile_crc = scalarBox("u32", 0);
  let fd: number = 0;
  // Recompute CRC
  statefile_crc[0] = 0xffffffff;
  statefile_crc[0] = pg_comp_crc32c_sb8(statefile_crc[0], content, len);
  statefile_crc[0] = (statefile_crc[0] ^ 0xffffffff) >>> 0;
  const path = newBytes(1024);
  TwoPhaseFilePath(path, setPlain(FullTransactionId.alloc(), fxid, 8));
  const tmppath = newBytes(1024);
  // Write to a temp file and rename it into place
  pg_snprintf(tmppath, 1024, "%s.tmp", path);
  fd = OpenTransientFile(tmppath, O_CREAT | O_TRUNC | O_WRONLY | PG_BINARY);
  if (fd < 0) {
    throw ereport(21, $c, 1769, 'RecreateTwoPhaseFile')(errcode_for_file_access(), errmsg("could not recreate file \"%s\": %m", tmppath));
  }
  // Write content and CRC
  set_errno(0);
  pgstat_report_wait_start(WAIT_EVENT_TWOPHASE_FILE_WRITE);
  if (write(fd, content, len) !== len) {
    // if write didn't set errno, assume problem is no disk space
    if (errno === 0) {
      set_errno(ENOSPC);
    }
    throw ereport(21, $c, 1781, 'RecreateTwoPhaseFile')(errcode_for_file_access(), errmsg("could not write file \"%s\": %m", tmppath));
  }
  if (write(fd, typed(statefile_crc, "u32"), 4) !== 4) {
    // if write didn't set errno, assume problem is no disk space
    if (errno === 0) {
      set_errno(ENOSPC);
    }
    throw ereport(21, $c, 1790, 'RecreateTwoPhaseFile')(errcode_for_file_access(), errmsg("could not write file \"%s\": %m", tmppath));
  }
  pgstat_report_wait_end();
  // We must fsync the file because the end-of-replay checkpoint will not do
  // so, there being no GXACT in shared memory yet to tell it to.
  pgstat_report_wait_start(WAIT_EVENT_TWOPHASE_FILE_SYNC);
  if (pg_fsync(fd) !== 0) {
    throw ereport(21, $c, 1802, 'RecreateTwoPhaseFile')(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", tmppath));
  }
  pgstat_report_wait_end();
  if (CloseTransientFile(fd) !== 0) {
    throw ereport(21, $c, 1808, 'RecreateTwoPhaseFile')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", tmppath));
  }
  // No durable_rename(), as CheckPointTwoPhase() fsyncs the parent
  // directory.
  if (rename(tmppath, path) !== 0) {
    throw ereport(21, $c, 1817, 'RecreateTwoPhaseFile')(errcode_for_file_access(), errmsg("could not rename file \"%s\" to \"%s\": %m", tmppath, path));
  }
}

/**
 * CheckPointTwoPhase -- handle 2PC component of checkpointing.
 *
 * We must fsync the state file of any GXACT that is valid or has been
 * generated during redo and has a PREPARE LSN <= the checkpoint's redo
 * horizon.  (If the gxact isn't valid yet, has not been generated in
 * redo, or has a later LSN, this checkpoint is not responsible for
 * fsyncing it.)
 *
 * This is deliberately run as late as possible in the checkpoint sequence,
 * because GXACTs ordinarily have short lifespans, and so it is quite
 * possible that GXACTs that were valid at checkpoint start will no longer
 * exist if we wait a little bit. With typical checkpoint settings this
 * will be about 3 minutes for an online checkpoint, so as a result we
 * expect that there will be no GXACTs that need to be copied to disk.
 *
 * If a GXACT remains valid across multiple checkpoints, it will already
 * be on disk so we don't bother to repeat that write.
 */
export function CheckPointTwoPhase(redo_horizon: XLogRecPtr): void {
  let i: number = 0;
  let serialized_xacts: number = 0;
  if (max_prepared_xacts <= 0) {
    return; // nothing to do
  }
  // We are expecting there to be zero GXACTs that need to be copied to
  // disk, so we perform all I/O while holding TwoPhaseStateLock for
  // simplicity. This prevents any new xacts from preparing while this
  // occurs, which shouldn't be a problem since the presence of long-lived
  // prepared xacts indicates the transaction manager isn't active.
  //
  // It's also possible to move I/O out of the lock, but on every error we
  // should check whether somebody committed our transaction in different
  // backend. Let's leave this optimization for future, if somebody will
  // spot that this place cause bottleneck.
  //
  // Note that it isn't possible for there to be a GXACT with a
  // prepare_end_lsn set prior to the last checkpoint yet is marked invalid,
  // because of the efforts with delayChkptFlags.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 18).lock, LW_SHARED);
  for (i = 0; i < TwoPhaseState.numPrepXacts; i++) {
    // Note that we are using gxact not PGPROC so this works in recovery
    // also
    const gxact: GlobalTransactionData = TwoPhaseState.prepXacts[i];
    if ((gxact.valid || gxact.inredo) && !gxact.ondisk && gxact.prepare_end_lsn <= redo_horizon) {
      const buf = [null] as Arr<Ptr>;
      const len = [0];
      XlogReadTwoPhaseData(gxact.prepare_start_lsn, buf, len);
      RecreateTwoPhaseFile(setPlain(FullTransactionId.alloc(), gxact.fxid, 8), buf[0], len[0]);
      gxact.ondisk = true;
      gxact.prepare_start_lsn = InvalidXLogRecPtr;
      gxact.prepare_end_lsn = InvalidXLogRecPtr;
      pfree(buf[0]);
      serialized_xacts++;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
  // Flush unconditionally the parent directory to make any information
  // durable on disk.  Two-phase files could have been removed and those
  // removals need to be made persistent as well as any files newly created
  // previously since the last checkpoint.
  fsync_fname($("pg_twophase"), true);
  if (log_checkpoints && serialized_xacts > 0) {
    ereport(15, $c, 1907, 'CheckPointTwoPhase')?.(errmsg_plural($("%u two-phase state file was written for a long-running prepared transaction"), $("%u two-phase state files were written for long-running prepared transactions"), serialized_xacts, serialized_xacts));
  }
}

/**
 * restoreTwoPhaseData
 *
 * Scan pg_twophase and fill TwoPhaseState depending on the on-disk data.
 * This is called once at the beginning of recovery, saving any extra
 * lookups in the future.  Two-phase files that are newer than the
 * minimum XID horizon are discarded on the way.
 */
export function restoreTwoPhaseData(): void {
  let cldir: DIR = null;
  let clde: dirent = null;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 18).lock, LW_EXCLUSIVE);
  cldir = AllocateDir($("pg_twophase"));
  while ((clde = ReadDir(cldir, $("pg_twophase"))) !== null) {
    // Ignore temp files created by RecreateTwoPhaseFile().
    if (pg_str_endswith(clde.d_name, $(".tmp"))) {
      const path = newBytes(1024);
      pg_snprintf(path, MAXPGPATH, "pg_twophase/%s", clde.d_name);
      if (unlink(path) < 0) {
        ereport(19, $c, 1941, 'restoreTwoPhaseData')?.(errcode_for_file_access(), errmsg("could not remove file \"%s\": %m", path));
      }
      continue;
    }
    if (strlen(clde.d_name) === 16 && strspn(clde.d_name, $("0123456789ABCDEF")) === 16) {
      let buf: Ptr = null;
      let fxid = FullTransactionId.alloc();
      setPlain(fxid, FullTransactionIdFromU64(strtoull(clde.d_name, null, 16)), 8);
      buf = ProcessTwoPhaseBuffer(setPlain(FullTransactionId.alloc(), fxid, 8), InvalidXLogRecPtr, true, false, false);
      if (buf === null) {
        continue;
      }
      PrepareRedoAdd(setPlain(FullTransactionId.alloc(), fxid, 8), buf, InvalidXLogRecPtr, InvalidXLogRecPtr, InvalidReplOriginId);
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
  FreeDir(cldir);
}

/**
 * PrescanPreparedTransactions
 *
 * Scan the shared memory entries of TwoPhaseState and determine the range
 * of valid XIDs present.  This is run during database startup, after we
 * have completed reading WAL.  TransamVariables->nextXid has been set to
 * one more than the highest XID for which evidence exists in WAL.
 *
 * We throw away any prepared xacts with main XID beyond nextXid --- if any
 * are present, it suggests that the DBA has done a PITR recovery to an
 * earlier point in time without cleaning out pg_twophase.  We dare not
 * try to recover such prepared xacts since they likely depend on database
 * state that doesn't exist now.
 *
 * However, we will advance nextXid beyond any subxact XIDs belonging to
 * valid prepared xacts.  We need to do this since subxact commit doesn't
 * write a WAL entry, and so there might be no evidence in WAL of those
 * subxact XIDs.
 *
 * On corrupted two-phase files, fail immediately.  Keeping around broken
 * entries and let replay continue causes harm on the system, and a new
 * backup should be rolled in.
 *
 * Our other responsibility is to determine and return the oldest valid XID
 * among the prepared xacts (if none, return TransamVariables->nextXid).
 * This is needed to synchronize pg_subtrans startup properly.
 *
 * If xids_p and nxids_p are not NULL, pointer to a palloc'd array of all
 * top-level xids is stored in *xids_p. The number of entries in the array
 * is returned in *nxids_p.
 */
export function PrescanPreparedTransactions(xids_p: Arr<Arr<TransactionId>>, nxids_p: Arr<number>): TransactionId {
  const nextXid = setPlain(FullTransactionId.alloc(), TransamVariables.nextXid, 8);
  const origNextXid: TransactionId = Number(BigInt.asUintN(32, nextXid.value));
  let result: TransactionId = origNextXid;
  let xids: Arr<TransactionId> = null;
  let nxids: number = 0;
  let allocsize: number = 0;
  let i: number = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 18).lock, LW_EXCLUSIVE);
  for (i = 0; i < TwoPhaseState.numPrepXacts; i++) {
    let xid: TransactionId = 0;
    let buf: Ptr = null;
    const gxact: GlobalTransactionData = TwoPhaseState.prepXacts[i];
    buf = ProcessTwoPhaseBuffer(setPlain(FullTransactionId.alloc(), gxact.fxid, 8), gxact.prepare_start_lsn, gxact.ondisk, false, true);
    if (buf === null) {
      continue;
    }
    // OK, we think this file is valid.  Incorporate xid into the
    // running-minimum result.
    xid = Number(BigInt.asUintN(32, gxact.$m.getU64(gxact.$o + 40 /* fxid.value */)));
    if (TransactionIdPrecedes(xid, result)) {
      result = xid;
    }
    if (xids_p) {
      if (nxids === allocsize) {
        if (nxids === 0) {
          allocsize = 10;
          xids = numbers(Uint32Array, allocsize);
        } else {
          allocsize = allocsize * 2;
          xids = reallocArr(xids, "u32", allocsize * 4);
        }
      }
      xids[nxids++] = xid;
    }
    pfree(buf);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
  if (xids_p) {
    xids_p[0] = xids;
    nxids_p[0] = nxids;
  }
  return result;
}

/**
 * StandbyRecoverPreparedTransactions
 *
 * Scan the shared memory entries of TwoPhaseState and setup all the required
 * information to allow standby queries to treat prepared transactions as still
 * active.
 *
 * This is never called at the end of recovery - we use
 * RecoverPreparedTransactions() at that point.
 *
 * This updates pg_subtrans, so that any subtransactions will be correctly
 * seen as in-progress in snapshots taken during recovery.
 */
export function StandbyRecoverPreparedTransactions(): void {
  let i: number = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 18).lock, LW_EXCLUSIVE);
  for (i = 0; i < TwoPhaseState.numPrepXacts; i++) {
    let buf: Ptr = null;
    const gxact: GlobalTransactionData = TwoPhaseState.prepXacts[i];
    buf = ProcessTwoPhaseBuffer(setPlain(FullTransactionId.alloc(), gxact.fxid, 8), gxact.prepare_start_lsn, gxact.ondisk, true, false);
    if (buf !== null) {
      pfree(buf);
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
}

/**
 * RecoverPreparedTransactions
 *
 * Scan the shared memory entries of TwoPhaseState and reload the state for
 * each prepared transaction (reacquire locks, etc).
 *
 * This is run at the end of recovery, but before we allow backends to write
 * WAL.
 *
 * At the end of recovery the way we take snapshots will change. We now need
 * to mark all running transactions with their full SubTransSetParent() info
 * to allow normal snapshots to work correctly if snapshots overflow.
 * We do this here because by definition prepared transactions are the only
 * type of write transaction still running, so this is necessary and
 * complete.
 */
export function RecoverPreparedTransactions(): void {
  let $tmp: Ptr;
  let i: number = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 18).lock, LW_EXCLUSIVE);
  for (i = 0; i < TwoPhaseState.numPrepXacts; i++) {
    let buf: Ptr = null;
    const gxact: GlobalTransactionData = TwoPhaseState.prepXacts[i];
    const fxid = setPlain(FullTransactionId.alloc(), gxact.fxid, 8);
    let bufptr$: Mem = null, bufptr = 0;
    let hdr: xl_xact_prepare = null;
    let subxids: Arr<TransactionId> = null;
    let gid: Ptr = null;
    // Reconstruct subtrans state for the transaction --- needed because
    // pg_subtrans is not preserved over a restart.  Note that we are
    // linking all the subtransactions directly to the top-level XID;
    // there may originally have been a more complex hierarchy, but
    // there's no need to restore that exactly. It's possible that
    // SubTransSetParent has been set before, if the prepared transaction
    // generated xid assignment records.
    buf = ProcessTwoPhaseBuffer(setPlain(FullTransactionId.alloc(), gxact.fxid, 8), gxact.prepare_start_lsn, gxact.ondisk, true, false);
    if (buf === null) {
      continue;
    }
    ereport(15, $c, 2147, 'RecoverPreparedTransactions')?.(errmsg("recovering prepared transaction %u of epoch %u from shared memory", Number(BigInt.asUintN(32, gxact.$m.getU64(gxact.$o + 40 /* fxid.value */))), Number(BigInt.asUintN(32, gxact.$m.getU64(gxact.$o + 40 /* fxid.value */) >> 32n))));
    hdr = xl_xact_prepare.of(buf);
    bufptr$ = memOf($tmp = buf.$add(72)), bufptr = offOf($tmp);
    gid = ptrTo(bufptr$, bufptr);
    bufptr += alignDown(hdr.gidlen + 7, 8);
    subxids = arrAt(ptrTo(bufptr$, bufptr), "u32");
    bufptr += alignDown(hdr.nsubxacts * 4 + 7, 8);
    bufptr += alignDown(hdr.ncommitrels * RelFileLocator.$size + 7, 8);
    bufptr += alignDown(hdr.nabortrels * RelFileLocator.$size + 7, 8);
    bufptr += alignDown(hdr.ncommitstats * xl_xact_stats_item.$size + 7, 8);
    bufptr += alignDown(hdr.nabortstats * xl_xact_stats_item.$size + 7, 8);
    bufptr += alignDown(hdr.ninvalmsgs * SharedInvalidationMessage.$size + 7, 8);
    // Recreate its GXACT and dummy PGPROC. But, check whether it was
    // added in redo and already has a shmem entry for it.
    MarkAsPreparingGuts(gxact, setPlain(FullTransactionId.alloc(), gxact.fxid, 8), gid, hdr.prepared_at, hdr.owner, hdr.database);
    // recovered, so reset the flag for entries generated by redo
    gxact.inredo = false;
    GXactLoadSubxactData(gxact, hdr.nsubxacts, subxids);
    MarkAsPrepared(gxact, true);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
    // Recover other state (notably locks) using resource managers.
    ProcessRecords(ptrTo(bufptr$, bufptr), setPlain(FullTransactionId.alloc(), fxid, 8), twophase_recover_callbacks);
    // Release locks held by the standby process after we process each
    // prepared transaction. As a result, we don't need too many
    // additional locks at any one time.
    if (standbyState >= STANDBY_SNAPSHOT_PENDING) {
      StandbyReleaseLockTree(hdr.xid, hdr.nsubxacts, subxids);
    }
    // We're done with recovering this transaction. Clear MyLockedGxact,
    // like we do in PrepareTransaction() during normal operation.
    PostPrepare_Twophase();
    pfree(buf);
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 18).lock, LW_EXCLUSIVE);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
}

/**
 * ProcessTwoPhaseBuffer
 *
 * Given a FullTransactionId, read it either from disk or read it directly
 * via shmem xlog record pointer using the provided "prepare_start_lsn".
 *
 * If setParent is true, set up subtransaction parent linkages.
 *
 * If setNextXid is true, set TransamVariables->nextXid to the newest
 * value scanned.
 */
export function ProcessTwoPhaseBuffer(fxid: FullTransactionId, prepare_start_lsn: XLogRecPtr, fromdisk: boolean, setParent: boolean, setNextXid: boolean): Ptr {
  const nextXid = setPlain(FullTransactionId.alloc(), TransamVariables.nextXid, 8);
  let subxids: Arr<TransactionId> = null;
  const buf = [null] as Arr<Ptr>;
  let hdr: xl_xact_prepare = null;
  let i: number = 0;
  if (!fromdisk) {
  }
  // Already processed?
  if (TransactionIdDidCommit(Number(BigInt.asUintN(32, fxid.value))) || TransactionIdDidAbort(Number(BigInt.asUintN(32, fxid.value)))) {
    if (fromdisk) {
      ereport(19, $c, 2243, 'ProcessTwoPhaseBuffer')?.(errmsg("removing stale two-phase state file for transaction %u of epoch %u", Number(BigInt.asUintN(32, fxid.value)), Number(BigInt.asUintN(32, fxid.value >> 32n))));
      RemoveTwoPhaseFile(setPlain(FullTransactionId.alloc(), fxid, 8), true);
    } else {
      ereport(19, $c, 2251, 'ProcessTwoPhaseBuffer')?.(errmsg("removing stale two-phase state from memory for transaction %u of epoch %u", Number(BigInt.asUintN(32, fxid.value)), Number(BigInt.asUintN(32, fxid.value >> 32n))));
      PrepareRedoRemoveFull(setPlain(FullTransactionId.alloc(), fxid, 8), true);
    }
    return null;
  }
  // Reject XID if too new
  if (fxid.value >= nextXid.value) {
    if (fromdisk) {
      ereport(19, $c, 2265, 'ProcessTwoPhaseBuffer')?.(errmsg("removing future two-phase state file for transaction %u of epoch %u", Number(BigInt.asUintN(32, fxid.value)), Number(BigInt.asUintN(32, fxid.value >> 32n))));
      RemoveTwoPhaseFile(setPlain(FullTransactionId.alloc(), fxid, 8), true);
    } else {
      ereport(19, $c, 2273, 'ProcessTwoPhaseBuffer')?.(errmsg("removing future two-phase state from memory for transaction %u of epoch %u", Number(BigInt.asUintN(32, fxid.value)), Number(BigInt.asUintN(32, fxid.value >> 32n))));
      PrepareRedoRemoveFull(setPlain(FullTransactionId.alloc(), fxid, 8), true);
    }
    return null;
  }
  if (fromdisk) {
    // Read and validate file
    buf[0] = ReadTwoPhaseFile(setPlain(FullTransactionId.alloc(), fxid, 8), false);
  } else {
    // Read xlog data
    XlogReadTwoPhaseData(prepare_start_lsn, buf, null);
  }
  // Deconstruct header
  hdr = xl_xact_prepare.of(buf[0]);
  if (!(hdr.xid === Number(BigInt.asUintN(32, fxid.value)))) {
    if (fromdisk) {
      throw ereport(21, $c, 2298, 'ProcessTwoPhaseBuffer')(errcode(16779816), errmsg("corrupted two-phase state file for transaction %u of epoch %u", Number(BigInt.asUintN(32, fxid.value)), Number(BigInt.asUintN(32, fxid.value >> 32n))));
    } else {
      throw ereport(21, $c, 2304, 'ProcessTwoPhaseBuffer')(errcode(16779816), errmsg("corrupted two-phase state in memory for transaction %u of epoch %u", Number(BigInt.asUintN(32, fxid.value)), Number(BigInt.asUintN(32, fxid.value >> 32n))));
    }
  }
  // Examine subtransaction XIDs ... they should all follow main XID, and
  // they may force us to advance nextXid.
  subxids = arrAt(buf[0].$add(72 + alignDown(hdr.gidlen + 7, 8)), "u32");
  for (i = 0; i < hdr.nsubxacts; i++) {
    const subxid: TransactionId = subxids[i];
    // update nextXid if needed
    if (setNextXid) {
      AdvanceNextFullTransactionIdPastXid(subxid);
    }
    if (setParent) {
      SubTransSetParent(subxid, Number(BigInt.asUintN(32, fxid.value)));
    }
  }
  return buf[0];
}

/**
 * RecordTransactionCommitPrepared
 *
 * This is basically the same as RecordTransactionCommit (q.v. if you change
 * this function): in particular, we must set DELAY_CHKPT_IN_COMMIT to avoid a
 * race condition.
 *
 * We know the transaction made at least one XLOG entry (its PREPARE),
 * so it is never possible to optimize out the commit record.
 */
export function RecordTransactionCommitPrepared(xid: TransactionId, nchildren: number, children: Arr<TransactionId>, nrels: number, rels: RelFileLocator, nstats: number, stats: xl_xact_stats_item, ninvalmsgs: number, invalmsgs: SharedInvalidationMessage, initfileinval: boolean, gid: Ptr): void {
  let recptr: XLogRecPtr = 0;
  let committs: TimestampTz = 0n;
  let replorigin: boolean = false;
  // Are we using the replication origins feature?  Or, in other words, are
  // we replaying remote actions?
  replorigin = replorigin_xact_state.origin !== InvalidReplOriginId && replorigin_xact_state.origin !== DoNotReplicateId;
  // Load the injection point before entering the critical section
  if (testing) {
    InjectionPointLoad($("commit-after-delay-checkpoint"));
  }
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // See notes in RecordTransactionCommit
  MyProc.delayChkptFlags |= DELAY_CHKPT_IN_COMMIT;
  if (testing) {
    InjectionPointCached($("commit-after-delay-checkpoint"), null);
  }
  // Ensures the DELAY_CHKPT_IN_COMMIT flag write is globally visible before
  // commit time is written.
  pg_write_barrier();
  // Note it is important to set committs value after marking ourselves as
  // in the commit critical section (DELAY_CHKPT_IN_COMMIT). This is because
  // we want to ensure all transactions that have acquired commit timestamp
  // are finished before we allow the logical replication client to advance
  // its xid which is used to hold back dead rows for conflict detection.
  // See comments atop worker.c.
  committs = GetCurrentTimestamp();
  // Emit the XLOG commit record. Note that we mark 2PC commits as
  // potentially having AccessExclusiveLocks since we don't know whether or
  // not they do.
  recptr = XactLogCommitRecord(committs, nchildren, children, nrels, rels, nstats, stats, ninvalmsgs, invalmsgs, initfileinval, (MyXactFlags >>> 0 | XACT_FLAGS_ACQUIREDACCESSEXCLUSIVELOCK) >>> 0 | 0, xid, gid);
  if (replorigin) {
    // Move LSNs forward for this replication origin
    replorigin_session_advance(replorigin_xact_state.origin_lsn, XactLastRecEnd);
  }
  // Record commit timestamp.  The value comes from plain commit timestamp
  // if replorigin is not enabled, or replorigin already set a value for us
  // in replorigin_xact_state.origin_timestamp otherwise.
  //
  // We don't need to WAL-log anything here, as the commit record written
  // above already contains the data.
  if (!replorigin || replorigin_xact_state.origin_timestamp === 0n) {
    replorigin_xact_state.origin_timestamp = committs;
  }
  TransactionTreeSetCommitTsData(xid, nchildren, children, replorigin_xact_state.origin_timestamp, replorigin_xact_state.origin);
  // We don't currently try to sleep before flush here ... nor is there any
  // support for async commit of a prepared xact (the very idea is probably
  // a contradiction)
  // Flush XLOG to disk
  XLogFlush(recptr);
  // Mark the transaction committed in pg_xact
  TransactionIdCommitTree(xid, nchildren, children);
  // Checkpoint can proceed now
  MyProc.delayChkptFlags &= ~DELAY_CHKPT_IN_COMMIT;
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // Wait for synchronous replication, if required.
  //
  // Note that at this stage we have marked clog, but still show as running
  // in the procarray and continue to hold locks.
  SyncRepWaitForLSN(recptr, true);
}

/**
 * RecordTransactionAbortPrepared
 *
 * This is basically the same as RecordTransactionAbort.
 *
 * We know the transaction made at least one XLOG entry (its PREPARE),
 * so it is never possible to optimize out the abort record.
 */
export function RecordTransactionAbortPrepared(xid: TransactionId, nchildren: number, children: Arr<TransactionId>, nrels: number, rels: RelFileLocator, nstats: number, stats: xl_xact_stats_item, gid: Ptr): void {
  let recptr: XLogRecPtr = 0;
  let replorigin: boolean = false;
  // Are we using the replication origins feature?  Or, in other words, are
  // we replaying remote actions?
  replorigin = replorigin_xact_state.origin !== InvalidReplOriginId && replorigin_xact_state.origin !== DoNotReplicateId;
  // Catch the scenario where we aborted partway through
  // RecordTransactionCommitPrepared ...
  if (TransactionIdDidCommit(xid)) {
    throw elog(24, $c, 2490, 'RecordTransactionAbortPrepared')("cannot abort transaction %u, it was already committed", xid);
  }
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // We have to set DELAY_CHKPT_START here, too; otherwise a checkpoint
  // starting immediately after the WAL record is inserted could complete
  // without flushing our pg_xact update, while the 2PC state file is on
  // disk.  The abort record would not be replayed after a crash and the
  // transaction would be recovered as prepared.  (This is essentially the
  // same kind of race condition as the COMMIT-to-clog-write case that
  // RecordTransactionCommit uses DELAY_CHKPT_IN_COMMIT for; see notes
  // there.)
  MyProc.delayChkptFlags |= DELAY_CHKPT_START;
  // Emit the XLOG commit record. Note that we mark 2PC aborts as
  // potentially having AccessExclusiveLocks since we don't know whether or
  // not they do.
  recptr = XactLogAbortRecord(GetCurrentTimestamp(), nchildren, children, nrels, rels, nstats, stats, (MyXactFlags >>> 0 | XACT_FLAGS_ACQUIREDACCESSEXCLUSIVELOCK) >>> 0 | 0, xid, gid);
  if (replorigin) {
    // Move LSNs forward for this replication origin
    replorigin_session_advance(replorigin_xact_state.origin_lsn, XactLastRecEnd);
  }
  // Always flush, since we're about to remove the 2PC state file
  XLogFlush(recptr);
  // Mark the transaction aborted in clog
  TransactionIdAbortTree(xid, nchildren, children);
  // Checkpoint can proceed now
  MyProc.delayChkptFlags &= ~DELAY_CHKPT_START;
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // Wait for synchronous replication, if required.
  //
  // Note that at this stage we have marked clog, but still show as running
  // in the procarray and continue to hold locks.
  SyncRepWaitForLSN(recptr, false);
}

/**
 * PrepareRedoAdd
 *
 * Store pointers to the start/end of the WAL record along with the xid in
 * a gxact entry in shared memory TwoPhaseState structure.  If caller
 * specifies InvalidXLogRecPtr as WAL location to fetch the two-phase
 * data, the entry is marked as located on disk.
 */
export function PrepareRedoAdd(fxid: FullTransactionId, buf: Ptr, start_lsn: XLogRecPtr, end_lsn: XLogRecPtr, origin_id: ReplOriginId): void {
  const hdr: xl_xact_prepare = xl_xact_prepare.of(buf);
  let bufptr: Ptr = null;
  let gid: Ptr = null;
  let gxact: GlobalTransactionData = null;
  if (!(Number(BigInt.asUintN(32, fxid.value)) !== 0)) {
    setPlain(fxid, FullTransactionIdFromAllowableAt(setPlain(FullTransactionId.alloc(), TransamVariables.nextXid, 8), hdr.xid), 8);
  }
  bufptr = buf.$add(72);
  gid = bufptr;
  // Reserve the GID for the given transaction in the redo code path.
  //
  // This creates a gxact struct and puts it into the active array.
  //
  // In redo, this struct is mainly used to track PREPARE/COMMIT entries in
  // shared memory. Hence, we only fill up the bare minimum contents here.
  // The gxact also gets marked with gxact->inredo set to true to indicate
  // that it got added in the redo phase
  // In the event of a crash while a checkpoint was running, it may be
  // possible that some two-phase data found its way to disk while its
  // corresponding record needs to be replayed in the follow-up recovery. As
  // the 2PC data was on disk, it has already been restored at the beginning
  // of recovery with restoreTwoPhaseData(), so skip this record to avoid
  // duplicates in TwoPhaseState.  If a consistent state has been reached,
  // the record is added to TwoPhaseState and it should have no
  // corresponding file in pg_twophase.
  if (start_lsn !== 0) {
    const path = newBytes(1024);
    TwoPhaseFilePath(path, setPlain(FullTransactionId.alloc(), fxid, 8));
    if (access(path, F_OK) === 0) {
      ereport(reachedConsistency ? 21 : 19, $c, 2606, 'PrepareRedoAdd')?.(errmsg("could not recover two-phase state file for transaction %u", hdr.xid), errdetail("Two-phase state file has been found in WAL record %X/%08X, but this transaction has already been restored from disk.", shr64(start_lsn, 32) >>> 0, start_lsn >>> 0));
      return;
    }
    if (errno !== ENOENT) {
      throw ereport(21, $c, 2615, 'PrepareRedoAdd')(errcode_for_file_access(), errmsg("could not access file \"%s\": %m", path));
    }
  }
  // Get a free gxact from the freelist
  if (TwoPhaseState.freeGXacts === null) {
    throw ereport(21, $c, 2622, 'PrepareRedoAdd')(errcode(8389), errmsg("maximum number of prepared transactions reached"), errhint("Increase \"max_prepared_transactions\" (currently %d).", max_prepared_xacts));
  }
  gxact = TwoPhaseState.freeGXacts;
  TwoPhaseState.freeGXacts = gxact.next;
  gxact.prepared_at = hdr.prepared_at;
  gxact.prepare_start_lsn = start_lsn;
  gxact.prepare_end_lsn = end_lsn;
  setPlain(gxact.fxid, fxid, 8);
  gxact.owner = hdr.owner;
  gxact.locking_backend = -1;
  gxact.valid = false;
  gxact.ondisk = start_lsn === 0;
  gxact.inredo = true; // yes, added in redo
  strcpy(gxact.gid, gid);
  // And insert it into the active array
  TwoPhaseState.prepXacts[TwoPhaseState.numPrepXacts++] = gxact;
  if (origin_id !== InvalidReplOriginId) {
    // recover apply progress
    replorigin_advance(origin_id, hdr.origin_lsn, end_lsn, false, false); // backward
    // WAL
  }
  elog(13, $c, 2652, 'PrepareRedoAdd')?.("added 2PC data in shared memory for transaction %u of epoch %u", Number(BigInt.asUintN(32, gxact.$m.getU64(gxact.$o + 40 /* fxid.value */))), Number(BigInt.asUintN(32, gxact.$m.getU64(gxact.$o + 40 /* fxid.value */) >> 32n)));
}

/**
 * PrepareRedoRemoveFull
 *
 * Remove the corresponding gxact entry from TwoPhaseState. Also remove
 * the 2PC file if a prepared transaction was saved via an earlier checkpoint.
 *
 * Caller must hold TwoPhaseStateLock in exclusive mode, because TwoPhaseState
 * is updated.
 */
export function PrepareRedoRemoveFull(fxid: FullTransactionId, giveWarning: boolean): void {
  let gxact: GlobalTransactionData = null;
  let i: number = 0;
  let found: boolean = false;
  for (i = 0; i < TwoPhaseState.numPrepXacts; i++) {
    gxact = TwoPhaseState.prepXacts[i];
    if (gxact.$m.getU64(gxact.$o + 40 /* fxid.value */) === fxid.value) {
      found = true;
      break;
    }
  }
  // Just leave if there is nothing, this is expected during WAL replay.
  if (!found) {
    return;
  }
  // And now we can clean up any files we may have left.
  elog(13, $c, 2697, 'PrepareRedoRemoveFull')?.("removing 2PC data for transaction %u of epoch %u ", Number(BigInt.asUintN(32, fxid.value)), Number(BigInt.asUintN(32, fxid.value >> 32n)));
  if (gxact.ondisk) {
    RemoveTwoPhaseFile(setPlain(FullTransactionId.alloc(), fxid, 8), giveWarning);
  }
  RemoveGXact(gxact);
}

/** Wrapper of PrepareRedoRemoveFull(), for TransactionIds. */
export function PrepareRedoRemove(xid: TransactionId, giveWarning: boolean): void {
  const fxid = FullTransactionIdFromAllowableAt(setPlain(FullTransactionId.alloc(), TransamVariables.nextXid, 8), xid);
  PrepareRedoRemoveFull(setPlain(FullTransactionId.alloc(), fxid, 8), giveWarning);
}

/**
 * LookupGXact
 *   Check if the prepared transaction with the given GID, lsn and timestamp
 *   exists.
 *
 * Note that we always compare with the LSN where prepare ends because that is
 * what is stored as origin_lsn in the 2PC file.
 *
 * This function is primarily used to check if the prepared transaction
 * received from the upstream (remote node) already exists. Checking only GID
 * is not sufficient because a different prepared xact with the same GID can
 * exist on the same node. So, we are ensuring to match origin_lsn and
 * origin_timestamp of prepared xact to avoid the possibility of a match of
 * prepared xact from two different nodes.
 */
export function LookupGXact(gid: Ptr, prepare_end_lsn: XLogRecPtr, origin_prepare_timestamp: TimestampTz): boolean {
  let i: number = 0;
  let found: boolean = false;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 18).lock, LW_SHARED);
  for (i = 0; i < TwoPhaseState.numPrepXacts; i++) {
    const gxact: GlobalTransactionData = TwoPhaseState.prepXacts[i];
    // Ignore not-yet-valid GIDs.
    if (gxact.valid && strcmp(gxact.gid, gid) === 0) {
      const buf = [null] as Arr<Ptr>;
      let hdr: xl_xact_prepare = null;
      // We are not expecting collisions of GXACTs (same gid) between
      // publisher and subscribers, so we perform all I/O while holding
      // TwoPhaseStateLock for simplicity.
      //
      // To move the I/O out of the lock, we need to ensure that no
      // other backend commits the prepared xact in the meantime. We can
      // do this optimization if we encounter many collisions in GID
      // between publisher and subscriber.
      if (gxact.ondisk) {
        buf[0] = ReadTwoPhaseFile(setPlain(FullTransactionId.alloc(), gxact.fxid, 8), false);
      } else {
        XlogReadTwoPhaseData(gxact.prepare_start_lsn, buf, null);
      }
      hdr = xl_xact_prepare.of(buf[0]);
      if (hdr.origin_lsn === prepare_end_lsn && hdr.origin_timestamp === origin_prepare_timestamp) {
        found = true;
        pfree(buf[0]);
        break;
      }
      pfree(buf[0]);
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
  return found;
}

/**
 * TwoPhaseTransactionGid
 *   Form the prepared transaction GID for two_phase transactions.
 *
 * Return the GID in the supplied buffer.
 */
export function TwoPhaseTransactionGid(subid: Oid, xid: TransactionId, gid_res: Ptr, szgid: number): void {
  if (xid === 0) {
    throw ereport(21, $c, 2799, 'TwoPhaseTransactionGid')(errcode(16908800), errmsg_internal("invalid two-phase transaction ID"));
  }
  pg_snprintf(gid_res, szgid, "pg_gid_%u_%u", subid, xid);
}

/**
 * IsTwoPhaseTransactionGidForSubid
 *   Check whether the given GID (as formed by TwoPhaseTransactionGid) is
 *   for the specified 'subid'.
 */
export function IsTwoPhaseTransactionGidForSubid(subid: Oid, gid: Ptr): boolean {
  let ret: number = 0;
  const subid_from_gid = [0];
  const xid_from_gid = [0];
  // Extract the subid and xid from the given GID
  ret = sscanf(gid, "pg_gid_%u_%u", subid_from_gid, xid_from_gid);
  // Check that the given GID has expected format, and at least the subid
  // matches.
  if (ret !== 2 || subid !== subid_from_gid[0]) {
    return false;
  }
  const gid_tmp = newBytes(200);
  // Reconstruct a temporary GID based on the subid and xid extracted from
  // the given GID and check whether the temporary GID and the given GID
  // match.
  TwoPhaseTransactionGid(subid, xid_from_gid[0], gid_tmp, 200);
  return strcmp(gid, gid_tmp) === 0;
}

/**
 * LookupGXactBySubid
 *   Check if the prepared transaction done by apply worker exists.
 */
export function LookupGXactBySubid(subid: Oid): boolean {
  let found: boolean = false;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 18).lock, LW_SHARED);
  for (let i: number = 0; i < TwoPhaseState.numPrepXacts; i++) {
    const gxact: GlobalTransactionData = TwoPhaseState.prepXacts[i];
    // Ignore not-yet-valid GIDs.
    if (gxact.valid && IsTwoPhaseTransactionGidForSubid(subid, gxact.gid)) {
      found = true;
      break;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
  return found;
}

/**
 * TwoPhaseGetOldestXidInCommit
 *   Return the oldest transaction ID from prepared transactions that are
 *   currently in the commit critical section.
 *
 * This function only considers transactions in the currently connected
 * database. If no matching transactions are found, it returns
 * InvalidTransactionId.
 */
export function TwoPhaseGetOldestXidInCommit(): TransactionId {
  let oldestRunningXid: TransactionId = InvalidTransactionId;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 18).lock, LW_SHARED);
  for (let i: number = 0; i < TwoPhaseState.numPrepXacts; i++) {
    const gxact: GlobalTransactionData = TwoPhaseState.prepXacts[i];
    let commitproc: PGPROC = null;
    let xid: TransactionId = 0;
    if (!gxact.valid) {
      continue;
    }
    if (gxact.locking_backend === -1) {
      continue;
    }
    // Get the backend that is handling the transaction. It's safe to
    // access this backend while holding TwoPhaseStateLock, as the backend
    // can only be destroyed after either removing or unlocking the
    // current global transaction, both of which require an exclusive
    // TwoPhaseStateLock.
    commitproc = PGPROC.at(ProcGlobal.allProcs, gxact.locking_backend);
    if (MyDatabaseId !== commitproc.databaseId) {
      continue;
    }
    if ((commitproc.delayChkptFlags & DELAY_CHKPT_IN_COMMIT) === 0) {
      continue;
    }
    xid = Number(BigInt.asUintN(32, gxact.$m.getU64(gxact.$o + 40 /* fxid.value */)));
    if (oldestRunningXid === 0 || TransactionIdPrecedes(xid, oldestRunningXid)) {
      oldestRunningXid = xid;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 18).lock);
  return oldestRunningXid;
}

// procarray.c
//   POSTGRES process array code.
//
//
// This module maintains arrays of PGPROC substructures, as well as associated
// arrays in ProcGlobal, for all active backends.  Although there are several
// uses for this, the principal one is as a means of determining the set of
// currently running transactions.
//
// Because of various subtle race conditions it is critical that a backend
// hold the correct locks while setting or clearing its xid (in
// ProcGlobal->xids[]/MyProc->xid).  See notes in
// src/backend/access/transam/README.
//
// The process arrays now also include structures representing prepared
// transactions.  The xid and subxids fields of these are valid, as are the
// myProcLocks lists.  They can be distinguished from regular backend PGPROCs
// at need by checking for pid == 0.
//
// During hot standby, we also keep a list of XIDs representing transactions
// that are known to be running on the primary (or more precisely, were running
// as of the current point in the WAL stream).  This list is kept in the
// KnownAssignedXids array, and is updated by watching the sequence of
// arriving XIDs.  This is necessary because if we leave those XIDs out of
// snapshots taken for standby queries, then they will appear to be already
// complete, leading to MVCC failures.  Note that in hot standby, the PGPROC
// array represents standby processes, which by definition are not running
// transactions that have XIDs.
//
// It is perhaps possible for a backend on the primary to terminate without
// writing an abort record for its transaction.  While that shouldn't really
// happen, it would tie up KnownAssignedXids indefinitely, so we protect
// ourselves by pruning the array when a valid list of running XIDs arrives.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/ipc/procarray.c
import { ExtendSUBTRANS, SubTransGetTopmostTransaction, SubTransSetParent } from '../../access/transam/subtrans.ts';
import { TransactionIdDidAbort, TransactionIdDidCommit, TransactionIdLatest } from '../../access/transam/transam.ts';
import { StandbyTransactionIdIsPrepared, max_prepared_xacts } from '../../access/transam/twophase.ts';
import { AdvanceNextFullTransactionIdPastXid, TransamVariables } from '../../access/transam/varsup.ts';
import { GetCurrentCommandId, TransactionIdIsCurrentTransactionId } from '../../access/transam/xact.ts';
import { EnableHotStandby, RecoveryInProgress, wal_level } from '../../access/transam/xlog.ts';
import { set_standbyState, standbyState } from '../../access/transam/xlogutils.ts';
import { IsCatalogRelation } from '../../catalog/catalog.ts';
import { lappend_int } from '../../nodes/list.ts';
import { TerminateBackgroundWorkersForDatabase } from '../../postmaster/bgworker.ts';
import { XLogLogicalInfo } from '../../replication/logical/logicalctl.ts';
import { SendProcSignal } from './procsignal.ts';
import { ShmemRequestStructWithOpts } from './shmem.ts';
import { StandbyReleaseOldLocks } from './standby.ts';
import { LWLockAcquire, LWLockConditionalAcquire, LWLockRelease, MainLWLockArray } from '../lmgr/lwlock.ts';
import { MyProc, ProcGlobal } from '../lmgr/proc.ts';
import { has_privs_of_role } from '../../utils/adt/acl.ts';
import { GetCurrentTimestamp } from '../../utils/adt/timestamp.ts';
import { xidLogicalComparator } from '../../utils/adt/xid.ts';
import { get_database_name } from '../../utils/cache/lsyscache.ts';
import { errcode, errdetail, errdetail_plural, errmsg } from '../../utils/error/elog.ts';
import { MaxBackends, MyDatabaseId } from '../../utils/init/globals.ts';
import { GetUserId } from '../../utils/init/miscinit.ts';
import { IsInjectionPointAttached } from '../../utils/misc/injection_point.ts';
import { superuser, superuser_arg } from '../../utils/misc/superuser.ts';
import { add_size, mul_size } from '../../utils/mmgr/mcxt.ts';
import { RecentXmin, set_RecentXmin, set_TransactionXmin } from '../../utils/time/snapmgr.ts';
import { appendStringInfo, initStringInfo } from '../../../common/stringinfo.ts';
import { FullTransactionId, InvalidTransactionId } from '../../../include/access/transam.ts';
import { FullTransactionIdAdvance, FullTransactionIdFromU64, FullTransactionIdNewer, FullTransactionIdRetreat, TransactionIdFollows, TransactionIdFollowsOrEquals, TransactionIdOlder, TransactionIdPrecedes, TransactionIdPrecedesOrEquals } from '../../../include/access/transam.inline.ts';
import { WAL_LEVEL_LOGICAL, WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { STANDBY_INITIALIZED, STANDBY_SNAPSHOT_PENDING, STANDBY_SNAPSHOT_READY } from '../../../include/access/xlogutils.ts';
import { ROLE_PG_SIGNAL_BACKEND } from '../../../include/catalog/pg_authid_d.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { B_BACKEND } from '../../../include/miscadmin.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { pg_lfind32 } from '../../../include/port/pg_lfind.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { InvalidLocalTransactionId, VirtualTransactionId } from '../../../include/storage/lock.ts';
import { LWLockPadded, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { DELAY_CHKPT_IN_COMMIT, PGPROC, PROC_AFFECTS_ALL_HORIZONS, PROC_IN_LOGICAL_DECODING, PROC_IN_VACUUM, PROC_IS_AUTOVACUUM, PROC_VACUUM_STATE_MASK, PROC_XMIN_FLAGS, XidCacheStatus } from '../../../include/storage/proc.ts';
import { PROCSIG_RECOVERY_CONFLICT } from '../../../include/storage/procsignal.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { RunningTransactionsData, SUBXIDS_IN_ARRAY, SUBXIDS_IN_SUBTRANS, SUBXIDS_MISSING } from '../../../include/storage/standby.ts';
import { SIGTERM } from '../../../include/system.ts';
import { DEBUG3, LOG } from '../../../include/utils/elog.ts';
import { StdRdOptions } from '../../../include/utils/rel.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_PROCARRAY_GROUP_UPDATE } from '../../../include/utils/wait_event_types.ts';
import { pg_atomic_compare_exchange_u32, pg_atomic_exchange_u32, pg_atomic_fetch_or_u32, pg_atomic_read_u32, pg_atomic_write_u32 } from '../../../runtime/atomics.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, View, allocator, arrIn, arrRef, asView, copyNumbers, elemAt, globalRef, memmove, memset, numbers, refAt, reserve, reserved, samePtr, setArr, setPlain, struct, subArr, toInt8, typed, viewRef } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { free } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS, PGSemaphoreLock, PGSemaphoreUnlock, kill, pg_read_barrier, pg_usleep, pg_write_barrier } from '../../../runtime/process.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import { testing } from '../../../runtime/testing.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { PROC_HDR } from '../../../include/storage/proc.ts';
import type { ProcNumber } from '../../../include/storage/procnumber.ts';
import type { RecoveryConflictReason } from '../../../include/storage/standby.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { SnapshotData } from '../../../include/utils/snapshot.ts';

export const MAXAUTOVACPIDS = 10;
export const KAX_COMPRESS_FREQUENCY = 128;

/** Return value for GlobalVisHorizonKindForRel(). */

export const VISHORIZON_SHARED: number = 0;
export const VISHORIZON_CATALOG: number = 1;
export const VISHORIZON_DATA: number = 2;
export const VISHORIZON_TEMP: number = 3;

/** Reason codes for KnownAssignedXidsCompress(). */

export const KAX_NO_SPACE: number = 0;
export const KAX_PRUNE: number = 1;
export const KAX_TRANSACTION_END: number = 2;
export const KAX_STARTUP_PROCESS_IDLE: number = 3;

export type GlobalVisHorizonKind = number;

export type KAXCompressReason = number;

/** Our shared memory area */
export class ProcArrayStruct extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** number of valid procs entries */
  get numProcs(): number { return this.$m.getI32(this.$o); }
  set numProcs(v: number) { this.$m.setI32(this.$o, v); }
  /** allocated size of procs array */
  get maxProcs(): number { return this.$m.getI32(this.$o + 4); }
  set maxProcs(v: number) { this.$m.setI32(this.$o + 4, v); }
  /** allocated size of array */
  get maxKnownAssignedXids(): number { return this.$m.getI32(this.$o + 8); }
  set maxKnownAssignedXids(v: number) { this.$m.setI32(this.$o + 8, v); }
  /** current # of valid entries */
  get numKnownAssignedXids(): number { return this.$m.getI32(this.$o + 12); }
  set numKnownAssignedXids(v: number) { this.$m.setI32(this.$o + 12, v); }
  /** index of oldest valid element */
  get tailKnownAssignedXids(): number { return this.$m.getI32(this.$o + 16); }
  set tailKnownAssignedXids(v: number) { this.$m.setI32(this.$o + 16, v); }
  /** index of newest element, + 1 */
  get headKnownAssignedXids(): number { return this.$m.getI32(this.$o + 20); }
  set headKnownAssignedXids(v: number) { this.$m.setI32(this.$o + 20, v); }
  get lastOverflowedXid(): TransactionId { return this.$m.getU32(this.$o + 24); }
  set lastOverflowedXid(v: TransactionId) { this.$m.setU32(this.$o + 24, v); }
  get replication_slot_xmin(): TransactionId { return this.$m.getU32(this.$o + 28); }
  set replication_slot_xmin(v: TransactionId) { this.$m.setU32(this.$o + 28, v); }
  get replication_slot_catalog_xmin(): TransactionId { return this.$m.getU32(this.$o + 32); }
  set replication_slot_catalog_xmin(v: TransactionId) { this.$m.setU32(this.$o + 32, v); }
  pgprocnos$at(i: number): number { return this.$m.getI32(this.$o + 36 + i * 4); }
  pgprocnos$put(i: number, v: number): number { this.$m.setI32(this.$o + 36 + i * 4, v); return v; }
  get pgprocnos(): Arr<number> { return arrIn(this.$m, this.$o + 36, "i32", -1) as any; }
  set pgprocnos(v: Arr<number>) { setArr(this.pgprocnos, v, -1); }
  static of(p: any): ProcArrayStruct { return p === null || p.constructor === ProcArrayStruct ? p : p.$m !== undefined ? new ProcArrayStruct(p.$m, p.$o) : asView(ProcArrayStruct, p); }
  static at(p: Ptr, i: number): ProcArrayStruct { return new ProcArrayStruct(p.$m, p.$o + i * 36); }
  static from(p: Ptr, n: number): ProcArrayStruct { return new ProcArrayStruct(p.$m, p.$o + n); }
  static alloc(n: number = 36): ProcArrayStruct { const o = reserve(n); return new ProcArrayStruct(reserved, o); }
  static palloc(n: number = 36): ProcArrayStruct { const o = allocator.take(allocator.current(), n); return new ProcArrayStruct(reserved, o); }
  static $size = 36;
}

/**
 * State for the GlobalVisTest* family of functions. Those functions can
 * e.g. be used to decide if a deleted row can be removed without violating
 * MVCC semantics: If the deleted row's xmax is not considered to be running
 * by anyone, the row can be removed.
 *
 * To avoid slowing down GetSnapshotData(), we don't calculate a precise
 * cutoff XID while building a snapshot (looking at the frequently changing
 * xmins scales badly). Instead we compute two boundaries while building the
 * snapshot:
 *
 * 1) definitely_needed, indicating that rows deleted by XIDs >=
 *    definitely_needed are definitely still visible.
 *
 * 2) maybe_needed, indicating that rows deleted by XIDs < maybe_needed can
 *    definitely be removed
 *
 * When testing an XID that falls in between the two (i.e. XID >= maybe_needed
 * && XID < definitely_needed), the boundaries can be recomputed (using
 * ComputeXidHorizons()) to get a more accurate answer. This is cheaper than
 * maintaining an accurate value all the time.
 *
 * As it is not cheap to compute accurate boundaries, we limit the number of
 * times that happens in short succession. See GlobalVisTestShouldUpdate().
 *
 *
 * There are three backend lifetime instances of this struct, optimized for
 * different types of relations. As e.g. a normal user defined table in one
 * database is inaccessible to backends connected to another database, a test
 * specific to a relation can be more aggressive than a test for a shared
 * relation.  Currently we track four different states:
 *
 * 1) GlobalVisSharedRels, which only considers an XID's
 *    effects visible-to-everyone if neither snapshots in any database, nor a
 *    replication slot's xmin, nor a replication slot's catalog_xmin might
 *    still consider XID as running.
 *
 * 2) GlobalVisCatalogRels, which only considers an XID's
 *    effects visible-to-everyone if neither snapshots in the current
 *    database, nor a replication slot's xmin, nor a replication slot's
 *    catalog_xmin might still consider XID as running.
 *
 *    I.e. the difference to GlobalVisSharedRels is that
 *    snapshot in other databases are ignored.
 *
 * 3) GlobalVisDataRels, which only considers an XID's
 *    effects visible-to-everyone if neither snapshots in the current
 *    database, nor a replication slot's xmin consider XID as running.
 *
 *    I.e. the difference to GlobalVisCatalogRels is that
 *    replication slot's catalog_xmin is not taken into account.
 *
 * 4) GlobalVisTempRels, which only considers the current session, as temp
 *    tables are not visible to other sessions.
 *
 * GlobalVisTestFor(relation) returns the appropriate state
 * for the relation.
 *
 * The boundaries are FullTransactionIds instead of TransactionIds to avoid
 * wraparound dangers. There e.g. would otherwise exist no procarray state to
 * prevent maybe_needed to become old enough after the GetSnapshotData()
 * call.
 *
 * The typedef is in the header.
 */
export class GlobalVisState extends Struct {
  definitely_needed: FullTransactionId = FullTransactionId.alloc();
  maybe_needed: FullTransactionId = FullTransactionId.alloc();
  $copy(s: any): void { this.definitely_needed.$set(s.definitely_needed); this.maybe_needed.$set(s.maybe_needed); }
  $clear(): void { memset(this.definitely_needed, 0, FullTransactionId.$size); memset(this.maybe_needed, 0, FullTransactionId.$size); }
  static at(p: GlobalVisState, i: number): GlobalVisState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["definitely_needed", 0, "mem", 0, () => FullTransactionId], ["maybe_needed", 8, "mem", 0, () => FullTransactionId]];
}

/** Result of ComputeXidHorizons(). */
export class ComputeXidHorizonsResult extends Struct {
  latest_completed: FullTransactionId = FullTransactionId.alloc();
  slot_xmin: TransactionId = 0;
  slot_catalog_xmin: TransactionId = 0;
  oldest_considered_running: TransactionId = 0;
  shared_oldest_nonremovable: TransactionId = 0;
  shared_oldest_nonremovable_raw: TransactionId = 0;
  catalog_oldest_nonremovable: TransactionId = 0;
  data_oldest_nonremovable: TransactionId = 0;
  temp_oldest_nonremovable: TransactionId = 0;
  $copy(s: any): void { this.latest_completed.$set(s.latest_completed); this.slot_xmin = s.slot_xmin; this.slot_catalog_xmin = s.slot_catalog_xmin; this.oldest_considered_running = s.oldest_considered_running; this.shared_oldest_nonremovable = s.shared_oldest_nonremovable; this.shared_oldest_nonremovable_raw = s.shared_oldest_nonremovable_raw; this.catalog_oldest_nonremovable = s.catalog_oldest_nonremovable; this.data_oldest_nonremovable = s.data_oldest_nonremovable; this.temp_oldest_nonremovable = s.temp_oldest_nonremovable; }
  $clear(): void { memset(this.latest_completed, 0, FullTransactionId.$size); this.slot_xmin = 0; this.slot_catalog_xmin = 0; this.oldest_considered_running = 0; this.shared_oldest_nonremovable = 0; this.shared_oldest_nonremovable_raw = 0; this.catalog_oldest_nonremovable = 0; this.data_oldest_nonremovable = 0; this.temp_oldest_nonremovable = 0; }
  static at(p: ComputeXidHorizonsResult, i: number): ComputeXidHorizonsResult { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["latest_completed", 0, "mem", 0, () => FullTransactionId], ["slot_xmin", 8, "u32", 0], ["slot_catalog_xmin", 12, "u32", 0], ["oldest_considered_running", 16, "u32", 0], ["shared_oldest_nonremovable", 20, "u32", 0], ["shared_oldest_nonremovable_raw", 24, "u32", 0], ["catalog_oldest_nonremovable", 28, "u32", 0], ["data_oldest_nonremovable", 32, "u32", 0], ["temp_oldest_nonremovable", 36, "u32", 0]];
}

/** For error reports. */
const $c = 'procarray.c';

// Our shared memory area
// number of valid procs entries
// allocated size of procs array
// Known assigned XIDs handling
// allocated size of array
// current # of valid entries
// index of oldest valid element
// index of newest element, + 1
// Highest subxid that has been removed from KnownAssignedXids array to
// prevent overflow; or InvalidTransactionId if none.  We track this for
// similar reasons to tracking overflowing cached subxids in PGPROC
// entries.  Must hold exclusive ProcArrayLock to change this, and shared
// lock to read it.
// oldest xmin of any replication slot
// oldest catalog xmin of any replication slot
// indexes into allProcs[], has PROCARRAY_MAXPROCS entries
export let procArray: ProcArrayStruct = null;
export function set_procArray(v: ProcArrayStruct): ProcArrayStruct { return (procArray = v); }

export const ProcArrayShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: ProcArrayShmemRequest, init_fn: ProcArrayShmemInit, attach_fn: ProcArrayShmemAttach });

// State for the GlobalVisTest* family of functions. Those functions can
// e.g. be used to decide if a deleted row can be removed without violating
// MVCC semantics: If the deleted row's xmax is not considered to be running
// by anyone, the row can be removed.
//
// To avoid slowing down GetSnapshotData(), we don't calculate a precise
// cutoff XID while building a snapshot (looking at the frequently changing
// xmins scales badly). Instead we compute two boundaries while building the
// snapshot:
//
// 1) definitely_needed, indicating that rows deleted by XIDs >=
//    definitely_needed are definitely still visible.
//
// 2) maybe_needed, indicating that rows deleted by XIDs < maybe_needed can
//    definitely be removed
//
// When testing an XID that falls in between the two (i.e. XID >= maybe_needed
// && XID < definitely_needed), the boundaries can be recomputed (using
// ComputeXidHorizons()) to get a more accurate answer. This is cheaper than
// maintaining an accurate value all the time.
//
// As it is not cheap to compute accurate boundaries, we limit the number of
// times that happens in short succession. See GlobalVisTestShouldUpdate().
//
//
// There are three backend lifetime instances of this struct, optimized for
// different types of relations. As e.g. a normal user defined table in one
// database is inaccessible to backends connected to another database, a test
// specific to a relation can be more aggressive than a test for a shared
// relation.  Currently we track four different states:
//
// 1) GlobalVisSharedRels, which only considers an XID's
//    effects visible-to-everyone if neither snapshots in any database, nor a
//    replication slot's xmin, nor a replication slot's catalog_xmin might
//    still consider XID as running.
//
// 2) GlobalVisCatalogRels, which only considers an XID's
//    effects visible-to-everyone if neither snapshots in the current
//    database, nor a replication slot's xmin, nor a replication slot's
//    catalog_xmin might still consider XID as running.
//
//    I.e. the difference to GlobalVisSharedRels is that
//    snapshot in other databases are ignored.
//
// 3) GlobalVisDataRels, which only considers an XID's
//    effects visible-to-everyone if neither snapshots in the current
//    database, nor a replication slot's xmin consider XID as running.
//
//    I.e. the difference to GlobalVisCatalogRels is that
//    replication slot's catalog_xmin is not taken into account.
//
// 4) GlobalVisTempRels, which only considers the current session, as temp
//    tables are not visible to other sessions.
//
// GlobalVisTestFor(relation) returns the appropriate state
// for the relation.
//
// The boundaries are FullTransactionIds instead of TransactionIds to avoid
// wraparound dangers. There e.g. would otherwise exist no procarray state to
// prevent maybe_needed to become old enough after the GetSnapshotData()
// call.
//
// The typedef is in the header.
// XIDs >= are considered running by some backend
// XIDs < are not considered to be running by any backend
// Result of ComputeXidHorizons().
// The value of TransamVariables->latestCompletedXid when
// ComputeXidHorizons() held ProcArrayLock.
// The same for procArray->replication_slot_xmin and
// procArray->replication_slot_catalog_xmin.
// Oldest xid that any backend might still consider running. This needs to
// include processes running VACUUM, in contrast to the normal visibility
// cutoffs, as vacuum needs to be able to perform pg_subtrans lookups when
// determining visibility, but doesn't care about rows above its xmin to
// be removed.
//
// This likely should only be needed to determine whether pg_subtrans can
// be truncated. It currently includes the effects of replication slots,
// for historical reasons. But that could likely be changed.
// Oldest xid for which deleted tuples need to be retained in shared
// tables.
//
// This includes the effects of replication slots. If that's not desired,
// look at shared_oldest_nonremovable_raw;
// Oldest xid that may be necessary to retain in shared tables. This is
// the same as shared_oldest_nonremovable, except that is not affected by
// replication slot's catalog_xmin.
//
// This is mainly useful to be able to send the catalog_xmin to upstream
// streaming replication servers via hot_standby_feedback, so they can
// apply the limit only when accessing catalog tables.
// Oldest xid for which deleted tuples need to be retained in non-shared
// catalog tables.
// Oldest xid for which deleted tuples need to be retained in normal user
// defined tables.
// Oldest xid for which deleted tuples need to be retained in this
// session's temporary tables.
// Return value for GlobalVisHorizonKindForRel().
// Reason codes for KnownAssignedXidsCompress().
// need to free up space at array end
// we just pruned old entries
// we just committed/removed some XIDs
// startup process is about to sleep
export let allProcs: PGPROC = null;
export function set_allProcs(v: PGPROC): PGPROC { return (allProcs = v); }

// Cache to reduce overhead of repeated calls to TransactionIdIsInProgress()
export let cachedXidIsNotInProgress: TransactionId = InvalidTransactionId;
export function set_cachedXidIsNotInProgress(v: TransactionId): TransactionId { return (cachedXidIsNotInProgress = v); }

// Bookkeeping for tracking emulated transactions in recovery
export let KnownAssignedXids: Arr<TransactionId> = null;
export function set_KnownAssignedXids(v: Arr<TransactionId>): Arr<TransactionId> { return (KnownAssignedXids = v); }

export let KnownAssignedXidsValid: Arr<boolean> = null;
export function set_KnownAssignedXidsValid(v: Arr<boolean>): Arr<boolean> { return (KnownAssignedXidsValid = v); }

export let latestObservedXid: TransactionId = InvalidTransactionId;
export function set_latestObservedXid(v: TransactionId): TransactionId { return (latestObservedXid = v); }

// If we're in STANDBY_SNAPSHOT_PENDING state, standbySnapshotPendingXmin is
// the highest xid that might still be running that we don't have in
// KnownAssignedXids.
export let standbySnapshotPendingXmin: TransactionId = 0;
export function set_standbySnapshotPendingXmin(v: TransactionId): TransactionId { return (standbySnapshotPendingXmin = v); }

// State for visibility checks on different types of relations. See struct
// GlobalVisState for details. As shared, catalog, normal and temporary
// relations can have different horizons, one such state exists for each.
export const GlobalVisSharedRels: GlobalVisState = new GlobalVisState();
export const GlobalVisCatalogRels: GlobalVisState = new GlobalVisState();
export const GlobalVisDataRels: GlobalVisState = new GlobalVisState();
export const GlobalVisTempRels: GlobalVisState = new GlobalVisState();

// This backend's RecentXmin at the last time the accurate xmin horizon was
// recomputed, or InvalidTransactionId if it has not. Used to limit how many
// times accurate horizons are recomputed. See GlobalVisTestShouldUpdate().
export let ComputeXidHorizonsResultLastXmin: TransactionId = 0;
export function set_ComputeXidHorizonsResultLastXmin(v: TransactionId): TransactionId { return (ComputeXidHorizonsResultLastXmin = v); }

// !XIDCACHE_DEBUG

// XIDCACHE_DEBUG

// Primitives for KnownAssignedXids array handling for standby

/** Register the shared PGPROC array during postmaster startup. */
export function ProcArrayShmemRequest(arg: any): void {
  // During Hot Standby processing we have a data structure called
  // KnownAssignedXids, created in shared memory. Local data structures are
  // also created in various backends during GetSnapshotData(),
  // TransactionIdIsInProgress() and GetRunningTransactionData(). All of the
  // main structures created in those functions must be identically sized,
  // since we may at times copy the whole of the data structures around. We
  // refer to this size as TOTAL_MAX_CACHED_SUBXIDS.
  //
  // Ideally we'd only create this structure if we were actually doing hot
  // standby in the current run, but we don't know that yet at the time
  // shared memory is being set up.
  if (EnableHotStandby) {
    ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("KnownAssignedXids"), size: mul_size(4, 65 * (MaxBackends + max_prepared_xacts)), ptr: arrRef(globalRef(() => KnownAssignedXids, (v) => { KnownAssignedXids = v; }, "ptr"), "u32") }));
    ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("KnownAssignedXidsValid"), size: mul_size(1, 65 * (MaxBackends + max_prepared_xacts)), ptr: arrRef(globalRef(() => KnownAssignedXidsValid, (v) => { KnownAssignedXidsValid = v; }, "ptr"), "bool") }));
  }
  // Register the ProcArray shared structure
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Proc Array"), size: add_size(36 /* pgprocnos */, mul_size(4, MaxBackends + max_prepared_xacts)), ptr: viewRef(globalRef(() => procArray, (v) => { procArray = v; }, "ptr"), ProcArrayStruct) }));
}

/** Initialize the shared PGPROC array during postmaster startup. */
export function ProcArrayShmemInit(arg: any): void {
  procArray.numProcs = 0;
  procArray.maxProcs = MaxBackends + max_prepared_xacts;
  procArray.maxKnownAssignedXids = 65 * (MaxBackends + max_prepared_xacts);
  procArray.numKnownAssignedXids = 0;
  procArray.tailKnownAssignedXids = 0;
  procArray.headKnownAssignedXids = 0;
  procArray.lastOverflowedXid = InvalidTransactionId;
  procArray.replication_slot_xmin = InvalidTransactionId;
  procArray.replication_slot_catalog_xmin = InvalidTransactionId;
  TransamVariables.xactCompletionCount = 1n;
  allProcs = ProcGlobal.allProcs;
}

export function ProcArrayShmemAttach(arg: any): void {
  allProcs = ProcGlobal.allProcs;
}

/** Add the specified PGPROC to the shared array. */
export function ProcArrayAdd(proc: PGPROC): void {
  const pgprocno: number = (proc.$o - ProcGlobal.allProcs.$o) / 896 | 0;
  const arrayP: ProcArrayStruct = procArray;
  let index: number = 0;
  let movecount: number = 0;
  // See ProcGlobal comment explaining why both locks are held
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 3).lock, LW_EXCLUSIVE);
  if (arrayP.numProcs >= arrayP.maxProcs) {
    // Oops, no room.  (This really shouldn't happen, since there is a
    // fixed supply of PGPROC structs too, and so we should have failed
    // earlier.)
    throw ereport(22, $c, 482, 'ProcArrayAdd')(errcode(12485), errmsg("sorry, too many clients already"));
  }
  // Keep the procs array sorted by (PGPROC *) so that we can utilize
  // locality of references much better. This is useful while traversing the
  // ProcArray because there is an increased likelihood of finding the next
  // PGPROC structure in the cache.
  //
  // Since the occurrence of adding/removing a proc is much lower than the
  // access to the ProcArray itself, the overhead should be marginal
  for (index = 0; index < arrayP.numProcs; index++) {
    const this_procno: number = arrayP.pgprocnos$at(index);
    // If we have found our right position in the array, break
    if (this_procno > pgprocno) {
      break;
    }
  }
  movecount = arrayP.numProcs - index;
  copyNumbers(arrayP.pgprocnos, index + 1, arrayP.pgprocnos, index, "i32", movecount * 4);
  copyNumbers(ProcGlobal.xids, index + 1, ProcGlobal.xids, index, "u32", movecount * 4);
  memmove(XidCacheStatus.at(ProcGlobal.subxidStates, index + 1), XidCacheStatus.at(ProcGlobal.subxidStates, index), movecount * XidCacheStatus.$size);
  memmove(ProcGlobal.statusFlags.$add(index + 1), ProcGlobal.statusFlags.$add(index), movecount * 1);
  arrayP.pgprocnos$put(index, (proc.$o - ProcGlobal.allProcs.$o) / 896 | 0);
  proc.pgxactoff = index;
  ProcGlobal.xids[index] = proc.xid;
  setPlain(XidCacheStatus.at(ProcGlobal.subxidStates, index), proc.subxidStatus, 2);
  ProcGlobal.statusFlags.$put(index, proc.statusFlags);
  arrayP.numProcs++;
  // adjust pgxactoff for all following PGPROCs
  index++;
  for (; index < arrayP.numProcs; index++) {
    const procno: number = arrayP.pgprocnos$at(index);
    PGPROC.at(allProcs, procno).pgxactoff = index;
  }
  // Release in reversed acquisition order, to reduce frequency of having to
  // wait for XidGenLock while holding ProcArrayLock.
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 3).lock);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
}

/**
 * Remove the specified PGPROC from the shared array.
 *
 * When latestXid is a valid XID, we are removing a live 2PC gxact from the
 * array, and thus causing it to appear as "not running" anymore.  In this
 * case we must advance latestCompletedXid.  (This is essentially the same
 * as ProcArrayEndTransaction followed by removal of the PGPROC, but we take
 * the ProcArrayLock only once, and don't damage the content of the PGPROC;
 * twophase.c depends on the latter.)
 */
export function ProcArrayRemove(proc: PGPROC, latestXid: TransactionId): void {
  const arrayP: ProcArrayStruct = procArray;
  let myoff: number = 0;
  let movecount: number = 0;
  // See ProcGlobal comment explaining why both locks are held
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 3).lock, LW_EXCLUSIVE);
  myoff = proc.pgxactoff;
  if (latestXid !== 0) {
    // Advance global latestCompletedXid while holding the lock
    MaintainLatestCompletedXid(latestXid);
    // Same with xactCompletionCount
    TransamVariables.xactCompletionCount++;
    ProcGlobal.xids[myoff] = InvalidTransactionId;
    XidCacheStatus.at(ProcGlobal.subxidStates, myoff).overflowed = false;
    XidCacheStatus.at(ProcGlobal.subxidStates, myoff).count = 0;
  } else {
    // Shouldn't be trying to remove a live transaction here
  }
  ProcGlobal.statusFlags.$put(myoff, 0);
  // Keep the PGPROC array sorted. See notes above
  movecount = arrayP.numProcs - myoff - 1;
  copyNumbers(arrayP.pgprocnos, myoff, arrayP.pgprocnos, myoff + 1, "i32", movecount * 4);
  copyNumbers(ProcGlobal.xids, myoff, ProcGlobal.xids, myoff + 1, "u32", movecount * 4);
  memmove(XidCacheStatus.at(ProcGlobal.subxidStates, myoff), XidCacheStatus.at(ProcGlobal.subxidStates, myoff + 1), movecount * XidCacheStatus.$size);
  memmove(ProcGlobal.statusFlags.$add(myoff), ProcGlobal.statusFlags.$add(myoff + 1), movecount * 1);
  arrayP.pgprocnos$put(arrayP.numProcs - 1, -1); // for debugging
  arrayP.numProcs--;
  // Adjust pgxactoff of following procs for removed PGPROC (note that
  // numProcs already has been decremented).
  for (let index: number = myoff; index < arrayP.numProcs; index++) {
    const procno: number = arrayP.pgprocnos$at(index);
    PGPROC.at(allProcs, procno).pgxactoff = index;
  }
  // Release in reversed acquisition order, to reduce frequency of having to
  // wait for XidGenLock while holding ProcArrayLock.
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 3).lock);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
}

/**
 * ProcArrayEndTransaction -- mark a transaction as no longer running
 *
 * This is used interchangeably for commit and abort cases.  The transaction
 * commit/abort must already be reported to WAL and pg_xact.
 *
 * proc is currently always MyProc, but we pass it explicitly for flexibility.
 * latestXid is the latest Xid among the transaction's main XID and
 * subtransactions, or InvalidTransactionId if it has no XID.  (We must ask
 * the caller to pass latestXid, instead of computing it from the PGPROC's
 * contents, because the subxid information in the PGPROC might be
 * incomplete.)
 */
export function ProcArrayEndTransaction(proc: PGPROC, latestXid: TransactionId): void {
  if (latestXid !== 0) {
    // We must lock ProcArrayLock while clearing our advertised XID, so
    // that we do not exit the set of "running" transactions while someone
    // else is taking a snapshot.  See discussion in
    // src/backend/access/transam/README.
    // If we can immediately acquire ProcArrayLock, we clear our own XID
    // and release the lock.  If not, use group XID clearing to improve
    // efficiency.
    if (LWLockConditionalAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE)) {
      ProcArrayEndTransactionInternal(proc, latestXid);
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
    } else {
      ProcArrayGroupClearXid(proc, latestXid);
    }
  } else {
    // If we have no XID, we don't need to lock, since we won't affect
    // anyone else's calculation of a snapshot.  We might change their
    // estimate of global xmin, but that's OK.
    proc.$m.setU32(proc.$o + 56 /* vxid.lxid */, InvalidLocalTransactionId);
    proc.xmin = InvalidTransactionId;
    // be sure this is cleared in abort
    proc.delayChkptFlags = 0;
    // must be cleared with xid/xmin:
    // avoid unnecessarily dirtying shared cachelines
    if (proc.statusFlags & PROC_VACUUM_STATE_MASK) {
      LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
      proc.statusFlags &= ~PROC_VACUUM_STATE_MASK;
      ProcGlobal.statusFlags.$put(proc.pgxactoff, proc.statusFlags);
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
    }
  }
}

/**
 * Mark a write transaction as no longer running.
 *
 * We don't do any locking here; caller must handle that.
 */
export function ProcArrayEndTransactionInternal(proc: PGPROC, latestXid: TransactionId): void {
  const pgxactoff: number = proc.pgxactoff;
  // Note: we need exclusive lock here because we're going to change other
  // processes' PGPROC entries.
  ProcGlobal.xids[pgxactoff] = InvalidTransactionId;
  proc.xid = InvalidTransactionId;
  proc.$m.setU32(proc.$o + 56 /* vxid.lxid */, InvalidLocalTransactionId);
  proc.xmin = InvalidTransactionId;
  // be sure this is cleared in abort
  proc.delayChkptFlags = 0;
  // must be cleared with xid/xmin:
  // avoid unnecessarily dirtying shared cachelines
  if (proc.statusFlags & PROC_VACUUM_STATE_MASK) {
    proc.statusFlags &= ~PROC_VACUUM_STATE_MASK;
    ProcGlobal.statusFlags.$put(proc.pgxactoff, proc.statusFlags);
  }
  // Clear the subtransaction-XID cache too while holding the lock
  if (proc.$m.getU8(proc.$o + 68 /* subxidStatus.count */) > 0 || proc.$m.getBool(proc.$o + 69 /* subxidStatus.overflowed */)) {
    XidCacheStatus.at(ProcGlobal.subxidStates, pgxactoff).count = 0;
    XidCacheStatus.at(ProcGlobal.subxidStates, pgxactoff).overflowed = false;
    proc.$m.setU8(proc.$o + 68 /* subxidStatus.count */, 0);
    proc.$m.setBool(proc.$o + 69 /* subxidStatus.overflowed */, false);
  }
  // Also advance global latestCompletedXid while holding the lock
  MaintainLatestCompletedXid(latestXid);
  // Same with xactCompletionCount
  TransamVariables.xactCompletionCount++;
}

/**
 * ProcArrayGroupClearXid -- group XID clearing
 *
 * When we cannot immediately acquire ProcArrayLock in exclusive mode at
 * commit time, add ourselves to a list of processes that need their XIDs
 * cleared.  The first process to add itself to the list will acquire
 * ProcArrayLock in exclusive mode and perform ProcArrayEndTransactionInternal
 * on behalf of all group members.  This avoids a great deal of contention
 * around ProcArrayLock when many processes are trying to commit at once,
 * since the lock need not be repeatedly handed off from one committing
 * process to the next.
 */
export function ProcArrayGroupClearXid(proc: PGPROC, latestXid: TransactionId): void {
  const pgprocno: number = (proc.$o - ProcGlobal.allProcs.$o) / 896 | 0;
  const procglobal: PROC_HDR = ProcGlobal;
  const nextidx = [0];
  let wakeidx: number = 0;
  // We should definitely have an XID to clear.
  // Add ourselves to the list of processes needing a group XID clear.
  proc.procArrayGroupMember = true;
  proc.procArrayGroupMemberXid = latestXid;
  nextidx[0] = pg_atomic_read_u32(procglobal.procArrayGroupFirst);
  while (true) {
    pg_atomic_write_u32(proc.procArrayGroupNext, nextidx[0]);
    if (pg_atomic_compare_exchange_u32(procglobal.procArrayGroupFirst, nextidx, pgprocno >>> 0)) {
      break;
    }
  }
  // If the list was not empty, the leader will clear our XID.  It is
  // impossible to have followers without a leader because the first process
  // that has added itself to the list will always have nextidx as
  // INVALID_PROC_NUMBER.
  if (nextidx[0] !== 4294967295) {
    let extraWaits: number = 0;
    // Sleep until the leader clears our XID.
    pgstat_report_wait_start(WAIT_EVENT_PROCARRAY_GROUP_UPDATE);
    for (;;) {
      // acts as a read barrier
      PGSemaphoreLock(proc.sem);
      if (!proc.procArrayGroupMember) {
        break;
      }
      extraWaits++;
    }
    pgstat_report_wait_end();
    // Fix semaphore count for any absorbed wakeups
    while (extraWaits-- > 0) {
      PGSemaphoreUnlock(proc.sem);
    }
    return;
  }
  // We are the leader.  Acquire the lock on behalf of everyone.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
  // Now that we've got the lock, clear the list of processes waiting for
  // group XID clearing, saving a pointer to the head of the list.  Trying
  // to pop elements one at a time could lead to an ABA problem.
  nextidx[0] = pg_atomic_exchange_u32(procglobal.procArrayGroupFirst, 4294967295);
  // Remember head of list so we can perform wakeups after dropping lock.
  wakeidx = nextidx[0];
  // Walk the list and clear all XIDs.
  while (nextidx[0] !== 4294967295) {
    const nextproc: PGPROC = PGPROC.at(allProcs, nextidx[0]);
    ProcArrayEndTransactionInternal(nextproc, nextproc.procArrayGroupMemberXid);
    // Move to next proc in list.
    nextidx[0] = pg_atomic_read_u32(nextproc.procArrayGroupNext);
  }
  // We're done with the lock now.
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  // Now that we've released the lock, go back and wake everybody up.  We
  // don't do this under the lock so as to keep lock hold times to a
  // minimum.  The system calls we need to perform to wake other processes
  // up are probably much slower than the simple memory writes we did while
  // holding the lock.
  while (wakeidx !== 4294967295) {
    const nextproc: PGPROC = PGPROC.at(allProcs, wakeidx);
    wakeidx = pg_atomic_read_u32(nextproc.procArrayGroupNext);
    pg_atomic_write_u32(nextproc.procArrayGroupNext, 4294967295);
    // ensure all previous writes are visible before follower continues.
    pg_write_barrier();
    nextproc.procArrayGroupMember = false;
    if (!samePtr(nextproc, MyProc)) {
      PGSemaphoreUnlock(nextproc.sem);
    }
  }
}

/**
 * ProcArrayClearTransaction -- clear the transaction fields
 *
 * This is used after successfully preparing a 2-phase transaction.  We are
 * not actually reporting the transaction's XID as no longer running --- it
 * will still appear as running because the 2PC's gxact is in the ProcArray
 * too.  We just have to clear out our own PGPROC.
 */
export function ProcArrayClearTransaction(proc: PGPROC): void {
  let pgxactoff: number = 0;
  // Currently we need to lock ProcArrayLock exclusively here, as we
  // increment xactCompletionCount below. We also need it at least in shared
  // mode for pgproc->pgxactoff to stay the same below.
  //
  // We could however, as this action does not actually change anyone's view
  // of the set of running XIDs (our entry is duplicate with the gxact that
  // has already been inserted into the ProcArray), lower the lock level to
  // shared if we were to make xactCompletionCount an atomic variable. But
  // that doesn't seem worth it currently, as a 2PC commit is heavyweight
  // enough for this not to be the bottleneck.  If it ever becomes a
  // bottleneck it may also be worth considering to combine this with the
  // subsequent ProcArrayRemove()
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
  pgxactoff = proc.pgxactoff;
  ProcGlobal.xids[pgxactoff] = InvalidTransactionId;
  proc.xid = InvalidTransactionId;
  proc.$m.setU32(proc.$o + 56 /* vxid.lxid */, InvalidLocalTransactionId);
  proc.xmin = InvalidTransactionId;
  // Need to increment completion count even though transaction hasn't
  // really committed yet. The reason for that is that GetSnapshotData()
  // omits the xid of the current transaction, thus without the increment we
  // otherwise could end up reusing the snapshot later. Which would be bad,
  // because it might not count the prepared transaction as running.
  TransamVariables.xactCompletionCount++;
  // Clear the subtransaction-XID cache too
  if (proc.$m.getU8(proc.$o + 68 /* subxidStatus.count */) > 0 || proc.$m.getBool(proc.$o + 69 /* subxidStatus.overflowed */)) {
    XidCacheStatus.at(ProcGlobal.subxidStates, pgxactoff).count = 0;
    XidCacheStatus.at(ProcGlobal.subxidStates, pgxactoff).overflowed = false;
    proc.$m.setU8(proc.$o + 68 /* subxidStatus.count */, 0);
    proc.$m.setBool(proc.$o + 69 /* subxidStatus.overflowed */, false);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
}

/**
 * Update TransamVariables->latestCompletedXid to point to latestXid if
 * currently older.
 */
export function MaintainLatestCompletedXid(latestXid: TransactionId): void {
  const cur_latest = setPlain(FullTransactionId.alloc(), TransamVariables.latestCompletedXid, 8);
  if (TransactionIdPrecedes(Number(BigInt.asUintN(32, cur_latest.value)), latestXid)) {
    setPlain(TransamVariables.latestCompletedXid, FullXidRelativeTo(setPlain(FullTransactionId.alloc(), cur_latest, 8), latestXid), 8);
  }
}

/** Same as MaintainLatestCompletedXid, except for use during WAL replay. */
export function MaintainLatestCompletedXidRecovery(latestXid: TransactionId): void {
  const cur_latest = setPlain(FullTransactionId.alloc(), TransamVariables.latestCompletedXid, 8);
  let rel = FullTransactionId.alloc();
  // Need a FullTransactionId to compare latestXid with. Can't rely on
  // latestCompletedXid to be initialized in recovery. But in recovery it's
  // safe to access nextXid without a lock for the startup process.
  setPlain(rel, TransamVariables.nextXid, 8);
  if (!(Number(BigInt.asUintN(32, cur_latest.value)) !== 0) || TransactionIdPrecedes(Number(BigInt.asUintN(32, cur_latest.value)), latestXid)) {
    setPlain(TransamVariables.latestCompletedXid, FullXidRelativeTo(setPlain(FullTransactionId.alloc(), rel, 8), latestXid), 8);
  }
}

/**
 * ProcArrayInitRecovery -- initialize recovery xid mgmt environment
 *
 * Remember up to where the startup process initialized the CLOG and subtrans
 * so we can ensure it's initialized gaplessly up to the point where necessary
 * while in recovery.
 */
export function ProcArrayInitRecovery(initializedUptoXID: TransactionId): void {
  // we set latestObservedXid to the xid SUBTRANS has been initialized up
  // to, so we can extend it from that point onwards in
  // RecordKnownAssignedTransactionIds, and when we get consistent in
  // ProcArrayApplyRecoveryInfo().
  latestObservedXid = initializedUptoXID;
  do {
    latestObservedXid = (latestObservedXid - 1) >>> 0;
  } while (latestObservedXid < 3);
}

/**
 * ProcArrayApplyRecoveryInfo -- apply recovery info about xids
 *
 * Takes us through 3 states: Initialized, Pending and Ready.
 * Normal case is to go all the way to Ready straight away, though there
 * are atypical cases where we need to take it in steps.
 *
 * Use the data about running transactions on the primary to create the initial
 * state of KnownAssignedXids. We also use these records to regularly prune
 * KnownAssignedXids because we know it is possible that some transactions
 * with FATAL errors fail to write abort records, which could cause eventual
 * overflow.
 *
 * See comments for LogStandbySnapshot().
 */
export function ProcArrayApplyRecoveryInfo(running: RunningTransactionsData): void {
  let xids: Arr<TransactionId> = null;
  let advanceNextXid: TransactionId = 0;
  let nxids: number = 0;
  let i: number = 0;
  // Remove stale transactions, if any.
  ExpireOldKnownAssignedTransactionIds(running.oldestRunningXid);
  // Adjust TransamVariables->nextXid before StandbyReleaseOldLocks(),
  // because we will need it up to date for accessing two-phase transactions
  // in StandbyReleaseOldLocks().
  advanceNextXid = running.nextXid;
  do {
    advanceNextXid = (advanceNextXid - 1) >>> 0;
  } while (advanceNextXid < 3);
  AdvanceNextFullTransactionIdPastXid(advanceNextXid);
  // Remove stale locks, if any.
  StandbyReleaseOldLocks(running.oldestRunningXid);
  // If our snapshot is already valid, nothing else to do...
  if (standbyState === STANDBY_SNAPSHOT_READY) {
    return;
  }
  // If our initial RunningTransactionsData had an overflowed snapshot then
  // we knew we were missing some subxids from our snapshot. If we continue
  // to see overflowed snapshots then we might never be able to start up, so
  // we make another test to see if our snapshot is now valid. We know that
  // the missing subxids are equal to or earlier than nextXid. After we
  // initialise we continue to apply changes during recovery, so once the
  // oldestRunningXid is later than the nextXid from the initial snapshot we
  // know that we no longer have missing information and can mark the
  // snapshot as valid.
  if (standbyState === STANDBY_SNAPSHOT_PENDING) {
    // If the snapshot isn't overflowed or if its empty we can reset our
    // pending state and use this snapshot instead.
    if (running.subxid_status !== SUBXIDS_MISSING || running.xcnt === 0) {
      // If we have already collected known assigned xids, we need to
      // throw them away before we apply the recovery snapshot.
      KnownAssignedXidsReset();
      set_standbyState(STANDBY_INITIALIZED);
    } else {
      if (TransactionIdPrecedes(standbySnapshotPendingXmin, running.oldestRunningXid)) {
        set_standbyState(STANDBY_SNAPSHOT_READY);
        elog(14, $c, 1115, 'ProcArrayApplyRecoveryInfo')?.("recovery snapshots are now enabled");
      } else {
        elog(14, $c, 1119, 'ProcArrayApplyRecoveryInfo')?.("recovery snapshot waiting for non-overflowed snapshot or until oldest active xid on standby is at least %u (now %u)", standbySnapshotPendingXmin, running.oldestRunningXid);
      }
      return;
    }
  }
  // NB: this can be reached at least twice, so make sure new code can deal
  // with that.
  // Nobody else is running yet, but take locks anyhow
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
  // KnownAssignedXids is sorted so we cannot just add the xids, we have to
  // sort them first.
  //
  // Some of the new xids are top-level xids and some are subtransactions.
  // We don't call SubTransSetParent because it doesn't matter yet. If we
  // aren't overflowed then all xids will fit in snapshot and so we don't
  // need subtrans. If we later overflow, an xid assignment record will add
  // xids to subtrans. If RunningTransactionsData is overflowed then we
  // don't have enough information to correctly update subtrans anyway.
  // Allocate a temporary array to avoid modifying the array passed as
  // argument.
  xids = numbers(Uint32Array, running.xcnt + running.subxcnt);
  // Add to the temp array any xids which have not already completed.
  nxids = 0;
  for (i = 0; i < running.xcnt + running.subxcnt; i++) {
    const xid: TransactionId = running.xids[i];
    // The running-xacts snapshot can contain xids that were still visible
    // in the procarray when the snapshot was taken, but were already
    // WAL-logged as completed. They're not running anymore, so ignore
    // them.
    if (TransactionIdDidCommit(xid) || TransactionIdDidAbort(xid)) {
      continue;
    }
    xids[nxids++] = xid;
  }
  if (nxids > 0) {
    if (procArray.numKnownAssignedXids !== 0) {
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
      throw elog(21, $c, 1183, 'ProcArrayApplyRecoveryInfo')("KnownAssignedXids is not empty");
    }
    // Sort the array so that we can add them safely into
    // KnownAssignedXids.
    //
    // We have to sort them logically, because in KnownAssignedXidsAdd we
    // call TransactionIdFollowsOrEquals and so on. But we know these XIDs
    // come from RUNNING_XACTS, which means there are only normal XIDs
    // from the same epoch, so this is safe.
    pg_qsort(typed(xids, "u32"), nxids, 4, xidLogicalComparator);
    // Add the sorted snapshot into KnownAssignedXids.  The running-xacts
    // snapshot may include duplicated xids because of prepared
    // transactions, so ignore them.
    for (i = 0; i < nxids; i++) {
      if (i > 0 && xids[i - 1] === xids[i]) {
        elog(14, $c, 1206, 'ProcArrayApplyRecoveryInfo')?.("found duplicated transaction %u for KnownAssignedXids insertion", xids[i]);
        continue;
      }
      KnownAssignedXidsAdd(xids[i], xids[i], true);
    }
    KnownAssignedXidsDisplay(DEBUG3);
  }
  pfree(typed(xids, "u32"));
  // latestObservedXid is at least set to the point where SUBTRANS was
  // started up to (cf. ProcArrayInitRecovery()) or to the biggest xid
  // RecordKnownAssignedTransactionIds() was called for.  Initialize
  // subtrans from thereon, up to nextXid - 1.
  //
  // We need to duplicate parts of RecordKnownAssignedTransactionId() here,
  // because we've just added xids to the known assigned xids machinery that
  // haven't gone through RecordKnownAssignedTransactionId().
  latestObservedXid = (latestObservedXid + 1) >>> 0;
  if (latestObservedXid < 3) {
    latestObservedXid = 3;
  }
  while (TransactionIdPrecedes(latestObservedXid, running.nextXid)) {
    ExtendSUBTRANS(latestObservedXid);
    latestObservedXid = (latestObservedXid + 1) >>> 0;
    if (latestObservedXid < 3) {
      latestObservedXid = 3;
    }
  }
  do {
    latestObservedXid = (latestObservedXid - 1) >>> 0; // = running->nextXid - 1
  } while (latestObservedXid < 3);
  // Now we've got the running xids we need to set the global values that
  // are used to track snapshots as they evolve further.
  //
  // - latestCompletedXid which will be the xmax for snapshots
  // - lastOverflowedXid which shows whether snapshots overflow
  // - nextXid
  //
  // If the snapshot overflowed, then we still initialise with what we know,
  // but the recovery snapshot isn't fully valid yet because we know there
  // are some subxids missing. We don't know the specific subxids that are
  // missing, so conservatively assume the last one is latestObservedXid.
  if (running.subxid_status === SUBXIDS_MISSING) {
    set_standbyState(STANDBY_SNAPSHOT_PENDING);
    standbySnapshotPendingXmin = latestObservedXid;
    procArray.lastOverflowedXid = latestObservedXid;
  } else {
    set_standbyState(STANDBY_SNAPSHOT_READY);
    standbySnapshotPendingXmin = InvalidTransactionId;
    // If the 'xids' array didn't include all subtransactions, we have to
    // mark any snapshots taken as overflowed.
    if (running.subxid_status === SUBXIDS_IN_SUBTRANS) {
      procArray.lastOverflowedXid = latestObservedXid;
    } else {
      procArray.lastOverflowedXid = InvalidTransactionId;
    }
  }
  // If a transaction wrote a commit record in the gap between taking and
  // logging the snapshot then latestCompletedXid may already be higher than
  // the value from the snapshot, so check before we use the incoming value.
  // It also might not yet be set at all.
  MaintainLatestCompletedXidRecovery(running.latestCompletedXid);
  // NB: No need to increment TransamVariables->xactCompletionCount here,
  // nobody can see it yet.
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  KnownAssignedXidsDisplay(DEBUG3);
  if (standbyState === STANDBY_SNAPSHOT_READY) {
    elog(14, $c, 1295, 'ProcArrayApplyRecoveryInfo')?.("recovery snapshots are now enabled");
  } else {
    elog(14, $c, 1297, 'ProcArrayApplyRecoveryInfo')?.("recovery snapshot waiting for non-overflowed snapshot or until oldest active xid on standby is at least %u (now %u)", standbySnapshotPendingXmin, running.oldestRunningXid);
  }
}

/**
 * ProcArrayApplyXidAssignment
 *   Process an XLOG_XACT_ASSIGNMENT WAL record
 */
export function ProcArrayApplyXidAssignment(topxid: TransactionId, nsubxids: number, subxids: Arr<TransactionId>): void {
  let max_xid: TransactionId = 0;
  let i: number = 0;
  max_xid = TransactionIdLatest(topxid, nsubxids, subxids);
  // Mark all the subtransactions as observed.
  //
  // NOTE: This will fail if the subxid contains too many previously
  // unobserved xids to fit into known-assigned-xids. That shouldn't happen
  // as the code stands, because xid-assignment records should never contain
  // more than PGPROC_MAX_CACHED_SUBXIDS entries.
  RecordKnownAssignedTransactionIds(max_xid);
  // Notice that we update pg_subtrans with the top-level xid, rather than
  // the parent xid. This is a difference between normal processing and
  // recovery, yet is still correct in all cases. The reason is that
  // subtransaction commit is not marked in clog until commit processing, so
  // all aborted subtransactions have already been clearly marked in clog.
  // As a result we are able to refer directly to the top-level
  // transaction's state rather than skipping through all the intermediate
  // states in the subtransaction tree. This should be the first time we
  // have attempted to SubTransSetParent().
  for (i = 0; i < nsubxids; i++) {
    SubTransSetParent(subxids[i], topxid);
  }
  // KnownAssignedXids isn't maintained yet, so we're done for now
  if (standbyState === STANDBY_INITIALIZED) {
    return;
  }
  // Uses same locking as transaction commit
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
  // Remove subxids from known-assigned-xacts.
  KnownAssignedXidsRemoveTree(InvalidTransactionId, nsubxids, subxids);
  // Advance lastOverflowedXid to be at least the last of these subxids.
  if (TransactionIdPrecedes(procArray.lastOverflowedXid, max_xid)) {
    procArray.lastOverflowedXid = max_xid;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
}

/**
 * TransactionIdIsInProgress -- is given transaction running in some backend
 *
 * Aside from some shortcuts such as checking RecentXmin and our own Xid,
 * there are four possibilities for finding a running transaction:
 *
 * 1. The given Xid is a main transaction Id.  We will find this out cheaply
 * by looking at ProcGlobal->xids.
 *
 * 2. The given Xid is one of the cached subxact Xids in the PGPROC array.
 * We can find this out cheaply too.
 *
 * 3. In Hot Standby mode, we must search the KnownAssignedXids list to see
 * if the Xid is running on the primary.
 *
 * 4. Search the SubTrans tree to find the Xid's topmost parent, and then see
 * if that is running according to ProcGlobal->xids[] or KnownAssignedXids.
 * This is the slowest way, but sadly it has to be done always if the others
 * failed, unless we see that the cached subxact sets are complete (none have
 * overflowed).
 *
 * ProcArrayLock has to be held while we do 1, 2, 3.  If we save the top Xids
 * while doing 1 and 3, we can release the ProcArrayLock while we do 4.
 * This buys back some concurrency (and we can't retrieve the main Xids from
 * ProcGlobal->xids[] again anyway; see GetNewTransactionId).
 */
let TransactionIdIsInProgress$xids: Arr<TransactionId> = null;
let TransactionIdIsInProgress$other_xids: Arr<TransactionId> = null;

export function TransactionIdIsInProgress(xid: TransactionId): boolean {
  let other_subxidstates: XidCacheStatus = null;
  let nxids: number = 0;
  const arrayP: ProcArrayStruct = procArray;
  let topxid: TransactionId = 0;
  let latestCompletedXid: TransactionId = 0;
  let mypgxactoff: number = 0;
  let numProcs: number = 0;
  let j: number = 0;
  // Don't bother checking a transaction older than RecentXmin; it could not
  // possibly still be running.  (Note: in particular, this guarantees that
  // we reject InvalidTransactionId, FrozenTransactionId, etc as not
  // running.)
  if (TransactionIdPrecedes(xid, RecentXmin)) {
    return false;
  }
  // We may have just checked the status of this transaction, so if it is
  // already known to be completed, we can fall out without any access to
  // shared memory.
  if (cachedXidIsNotInProgress === xid) {
    return false;
  }
  // Also, we can handle our own transaction (and subtransactions) without
  // any access to shared memory.
  if (TransactionIdIsCurrentTransactionId(xid)) {
    return true;
  }
  // If first time through, get workspace to remember main XIDs in. We
  // malloc it permanently to avoid repeated palloc/pfree overhead.
  if (TransactionIdIsInProgress$xids === null) {
    // In hot standby mode, reserve enough space to hold all xids in the
    // known-assigned list. If we later finish recovery, we no longer need
    // the bigger array, but we don't bother to shrink it.
    const maxxids: number = RecoveryInProgress() ? 65 * (MaxBackends + max_prepared_xacts) : arrayP.maxProcs;
    TransactionIdIsInProgress$xids = numbers(Uint32Array, maxxids);
    if (TransactionIdIsInProgress$xids === null) {
      throw ereport(21, $c, 1454, 'TransactionIdIsInProgress')(errcode(8389), errmsg("out of memory"));
    }
  }
  TransactionIdIsInProgress$other_xids = ProcGlobal.xids;
  other_subxidstates = ProcGlobal.subxidStates;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
  // Now that we have the lock, we can check latestCompletedXid; if the
  // target Xid is after that, it's surely still running.
  latestCompletedXid = Number(BigInt.asUintN(32, TransamVariables.$m.getU64(TransamVariables.$o + 48 /* latestCompletedXid.value */)));
  if (TransactionIdPrecedes(latestCompletedXid, xid)) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
    return true;
  }
  // No shortcuts, gotta grovel through the array
  mypgxactoff = MyProc.pgxactoff;
  numProcs = arrayP.numProcs;
  for (let pgxactoff: number = 0; pgxactoff < numProcs; pgxactoff++) {
    let pgprocno: number = 0;
    let proc: PGPROC = null;
    let pxid: TransactionId = 0;
    let pxids: number = 0;
    // Ignore ourselves --- dealt with it above
    if (pgxactoff === mypgxactoff) {
      continue;
    }
    // Fetch xid just once - see GetNewTransactionId
    pxid = subArr(TransactionIdIsInProgress$other_xids, pgxactoff)[0];
    if (pxid === 0) {
      continue;
    }
    // Step 1: check the main Xid
    if (pxid === xid) {
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
      return true;
    }
    // We can ignore main Xids that are younger than the target Xid, since
    // the target could not possibly be their child.
    if (TransactionIdPrecedes(xid, pxid)) {
      continue;
    }
    // Step 2: check the cached child-Xids arrays
    pxids = XidCacheStatus.at(other_subxidstates, pgxactoff).count;
    pg_read_barrier(); // pairs with barrier in GetNewTransactionId()
    pgprocno = arrayP.pgprocnos$at(pgxactoff);
    proc = PGPROC.at(allProcs, pgprocno);
    for (j = pxids - 1; j >= 0; j--) {
      // Fetch xid just once - see GetNewTransactionId
      const cxid: TransactionId = subArr(proc.subxids.xids, j)[0];
      if (cxid === xid) {
        LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
        return true;
      }
    }
    // Save the main Xid for step 4.  We only need to remember main Xids
    // that have uncached children.  (Note: there is no race condition
    // here because the overflowed flag cannot be cleared, only set, while
    // we hold ProcArrayLock.  So we can't miss an Xid that we need to
    // worry about.)
    if (XidCacheStatus.at(other_subxidstates, pgxactoff).overflowed) {
      TransactionIdIsInProgress$xids[nxids++] = pxid;
    }
  }
  // Step 3: in hot standby mode, check the known-assigned-xids list.  XIDs
  // in the list must be treated as running.
  if (RecoveryInProgress()) {
    // none of the PGPROC entries should have XIDs in hot standby mode
    if (KnownAssignedXidExists(xid)) {
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
      return true;
    }
    // If the KnownAssignedXids overflowed, we have to check pg_subtrans
    // too.  Fetch all xids from KnownAssignedXids that are lower than
    // xid, since if xid is a subtransaction its parent will always have a
    // lower value.  Note we will collect both main and subXIDs here, but
    // there's no help for it.
    if (TransactionIdPrecedesOrEquals(xid, procArray.lastOverflowedXid)) {
      nxids = KnownAssignedXidsGet(TransactionIdIsInProgress$xids, xid);
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  // If none of the relevant caches overflowed, we know the Xid is not
  // running without even looking at pg_subtrans.
  if (nxids === 0) {
    cachedXidIsNotInProgress = xid;
    return false;
  }
  // Step 4: have to check pg_subtrans.
  //
  // At this point, we know it's either a subtransaction of one of the Xids
  // in xids[], or it's not running.  If it's an already-failed
  // subtransaction, we want to say "not running" even though its parent may
  // still be running.  So first, check pg_xact to see if it's been aborted.
  if (TransactionIdDidAbort(xid)) {
    cachedXidIsNotInProgress = xid;
    return false;
  }
  // It isn't aborted, so check whether the transaction tree it belongs to
  // is still running (or, more precisely, whether it was running when we
  // held ProcArrayLock).
  topxid = SubTransGetTopmostTransaction(xid);
  if (topxid !== xid && pg_lfind32(topxid, TransactionIdIsInProgress$xids, nxids >>> 0)) {
    return true;
  }
  cachedXidIsNotInProgress = xid;
  return false;
}

/**
 * Determine XID horizons.
 *
 * This is used by wrapper functions like GetOldestNonRemovableTransactionId()
 * (for VACUUM), GetReplicationHorizons() (for hot_standby_feedback), etc as
 * well as "internally" by GlobalVisUpdate() (see comment above struct
 * GlobalVisState).
 *
 * See the definition of ComputeXidHorizonsResult for the various computed
 * horizons.
 *
 * For VACUUM separate horizons (used to decide which deleted tuples must
 * be preserved), for shared and non-shared tables are computed.  For shared
 * relations backends in all databases must be considered, but for non-shared
 * relations that's not required, since only backends in my own database could
 * ever see the tuples in them. Also, we can ignore concurrently running lazy
 * VACUUMs because (a) they must be working on other tables, and (b) they
 * don't need to do snapshot-based lookups.
 *
 * This also computes a horizon used to truncate pg_subtrans. For that
 * backends in all databases have to be considered, and concurrently running
 * lazy VACUUMs cannot be ignored, as they still may perform pg_subtrans
 * accesses.
 *
 * Note: we include all currently running xids in the set of considered xids.
 * This ensures that if a just-started xact has not yet set its snapshot,
 * when it does set the snapshot it cannot set xmin less than what we compute.
 * See notes in src/backend/access/transam/README.
 *
 * Note: despite the above, it's possible for the calculated values to move
 * backwards on repeated calls. The calculated values are conservative, so
 * that anything older is definitely not considered as running by anyone
 * anymore, but the exact values calculated depend on a number of things. For
 * example, if there are no transactions running in the current database, the
 * horizon for normal tables will be latestCompletedXid. If a transaction
 * begins after that, its xmin will include in-progress transactions in other
 * databases that started earlier, so another call will return a lower value.
 * Nonetheless it is safe to vacuum a table in the current database with the
 * first result.  There are also replication-related effects: a walsender
 * process can set its xmin based on transactions that are no longer running
 * on the primary but are still being replayed on the standby, thus possibly
 * making the values go backwards.  In this case there is a possibility that
 * we lose data that the standby would like to have, but unless the standby
 * uses a replication slot to make its xmin persistent there is little we can
 * do about that --- data is only protected if the walsender runs continuously
 * while queries are executed on the standby.  (The Hot Standby code deals
 * with such cases by failing standby queries that needed to access
 * already-removed data, so there's no integrity bug.)
 *
 * Note: the approximate horizons (see definition of GlobalVisState) are
 * updated by the computations done here. That's currently required for
 * correctness and a small optimization. Without doing so it's possible that
 * heap vacuum's call to heap_page_prune_and_freeze() uses a more conservative
 * horizon than later when deciding which tuples can be removed - which the
 * code doesn't expect (breaking HOT).
 */
export function ComputeXidHorizons(h: ComputeXidHorizonsResult): void {
  const arrayP: ProcArrayStruct = procArray;
  let kaxmin: TransactionId = 0;
  const in_recovery: boolean = RecoveryInProgress();
  const other_xids: Arr<TransactionId> = ProcGlobal.xids;
  // inferred after ProcArrayLock is released
  h.catalog_oldest_nonremovable = InvalidTransactionId;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
  setPlain(h.latest_completed, TransamVariables.latestCompletedXid, 8);
  {
    // We initialize the MIN() calculation with latestCompletedXid + 1. This
    // is a lower bound for the XIDs that might appear in the ProcArray later,
    // and so protects us against overestimating the result due to future
    // additions.
    let initial: TransactionId = 0;
    initial = Number(BigInt.asUintN(32, h.latest_completed.value));
    initial = (initial + 1) >>> 0;
    if (initial < 3) {
      initial = 3;
    }
    h.oldest_considered_running = initial;
    h.shared_oldest_nonremovable = initial;
    h.data_oldest_nonremovable = initial;
    // Only modifications made by this backend affect the horizon for
    // temporary relations. Instead of a check in each iteration of the
    // loop over all PGPROCs it is cheaper to just initialize to the
    // current top-level xid any.
    //
    // Without an assigned xid we could use a horizon as aggressive as
    // GetNewTransactionId(), but we can get away with the much cheaper
    // latestCompletedXid + 1: If this backend has no xid there, by
    // definition, can't be any newer changes in the temp table than
    // latestCompletedXid.
    if (MyProc.xid !== 0) {
      h.temp_oldest_nonremovable = MyProc.xid;
    } else {
      h.temp_oldest_nonremovable = initial;
    }
  }
  // Fetch slot horizons while ProcArrayLock is held - the
  // LWLockAcquire/LWLockRelease are a barrier, ensuring this happens inside
  // the lock.
  h.slot_xmin = procArray.replication_slot_xmin;
  h.slot_catalog_xmin = procArray.replication_slot_catalog_xmin;
  for (let index: number = 0; index < arrayP.numProcs; index++) {
    const pgprocno: number = arrayP.pgprocnos$at(index);
    const proc: PGPROC = PGPROC.at(allProcs, pgprocno);
    const statusFlags: number = toInt8(ProcGlobal.statusFlags.$u8(index));
    let xid: TransactionId = 0;
    let xmin: TransactionId = 0;
    // Fetch xid just once - see GetNewTransactionId
    xid = subArr(other_xids, index)[0];
    xmin = refAt(proc, 64, "u32")[0];
    // Consider both the transaction's Xmin, and its Xid.
    //
    // We must check both because a transaction might have an Xmin but not
    // (yet) an Xid; conversely, if it has an Xid, that could determine
    // some not-yet-set Xmin.
    xmin = TransactionIdOlder(xmin, xid);
    // if neither is set, this proc doesn't influence the horizon
    if (xmin === 0) {
      continue;
    }
    // Don't ignore any procs when determining which transactions might be
    // considered running.  While slots should ensure logical decoding
    // backends are protected even without this check, it can't hurt to
    // include them here as well..
    h.oldest_considered_running = TransactionIdOlder(h.oldest_considered_running, xmin);
    // Skip over backends either vacuuming (which is ok with rows being
    // removed, as long as pg_subtrans is not truncated) or doing logical
    // decoding (which manages xmin separately, check below).
    if (statusFlags & (PROC_IN_VACUUM | PROC_IN_LOGICAL_DECODING)) {
      continue;
    }
    // shared tables need to take backends in all databases into account
    h.shared_oldest_nonremovable = TransactionIdOlder(h.shared_oldest_nonremovable, xmin);
    // Normally sessions in other databases are ignored for anything but
    // the shared horizon.
    //
    // However, include them when MyDatabaseId is not (yet) set.  A
    // backend in the process of starting up must not compute a "too
    // aggressive" horizon, otherwise we could end up using it to prune
    // still-needed data away.  If the current backend never connects to a
    // database this is harmless, because data_oldest_nonremovable will
    // never be utilized.
    //
    // Also, sessions marked with PROC_AFFECTS_ALL_HORIZONS should always
    // be included.  (This flag is used for hot standby feedback, which
    // can't be tied to a specific database.)
    //
    // Also, while in recovery we cannot compute an accurate per-database
    // horizon, as all xids are managed via the KnownAssignedXids
    // machinery.
    if (proc.databaseId === MyDatabaseId || MyDatabaseId === InvalidOid || (statusFlags & PROC_AFFECTS_ALL_HORIZONS) !== 0 || in_recovery) {
      h.data_oldest_nonremovable = TransactionIdOlder(h.data_oldest_nonremovable, xmin);
    }
  }
  // If in recovery fetch oldest xid in KnownAssignedXids, will be applied
  // after lock is released.
  if (in_recovery) {
    kaxmin = KnownAssignedXidsGetOldestXmin();
  }
  // No other information from shared state is needed, release the lock
  // immediately. The rest of the computations can be done without a lock.
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  if (in_recovery) {
    h.oldest_considered_running = TransactionIdOlder(h.oldest_considered_running, kaxmin);
    h.shared_oldest_nonremovable = TransactionIdOlder(h.shared_oldest_nonremovable, kaxmin);
    h.data_oldest_nonremovable = TransactionIdOlder(h.data_oldest_nonremovable, kaxmin);
    // temp relations cannot be accessed in recovery
  }
  // Check whether there are replication slots requiring an older xmin.
  h.shared_oldest_nonremovable = TransactionIdOlder(h.shared_oldest_nonremovable, h.slot_xmin);
  h.data_oldest_nonremovable = TransactionIdOlder(h.data_oldest_nonremovable, h.slot_xmin);
  // The only difference between catalog / data horizons is that the slot's
  // catalog xmin is applied to the catalog one (so catalogs can be accessed
  // for logical decoding). Initialize with data horizon, and then back up
  // further if necessary. Have to back up the shared horizon as well, since
  // that also can contain catalogs.
  h.shared_oldest_nonremovable_raw = h.shared_oldest_nonremovable;
  h.shared_oldest_nonremovable = TransactionIdOlder(h.shared_oldest_nonremovable, h.slot_catalog_xmin);
  h.catalog_oldest_nonremovable = h.data_oldest_nonremovable;
  h.catalog_oldest_nonremovable = TransactionIdOlder(h.catalog_oldest_nonremovable, h.slot_catalog_xmin);
  // It's possible that slots backed up the horizons further than
  // oldest_considered_running. Fix.
  h.oldest_considered_running = TransactionIdOlder(h.oldest_considered_running, h.shared_oldest_nonremovable);
  h.oldest_considered_running = TransactionIdOlder(h.oldest_considered_running, h.catalog_oldest_nonremovable);
  h.oldest_considered_running = TransactionIdOlder(h.oldest_considered_running, h.data_oldest_nonremovable);
  // shared horizons have to be at least as old as the oldest visible in
  // current db
  // Horizons need to ensure that pg_subtrans access is still possible for
  // the relevant backends.
  // update approximate horizons with the computed horizons
  GlobalVisUpdateApply(h);
}

/**
 * Determine what kind of visibility horizon needs to be used for a
 * relation. If rel is NULL, the most conservative horizon is used.
 */
export function GlobalVisHorizonKindForRel(rel: RelationData): number {
  // Other relkinds currently don't contain xids, nor always the necessary
  // logical decoding markers.
  if (rel === null || rel.rd_rel.relisshared || RecoveryInProgress()) {
    return VISHORIZON_SHARED;
  } else if (IsCatalogRelation(rel) || (wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) && (IsCatalogRelation(rel) || (rel.rd_options !== null && (rel.rd_rel.relkind === 114 /* 'r' */ || rel.rd_rel.relkind === 109 /* 'm' */) ? +StdRdOptions.of(rel.rd_options).user_catalog_table : 0) !== 0)) {
    return VISHORIZON_CATALOG;
  } else if (!(rel.rd_islocaltemp || rel.rd_createSubid !== 0)) {
    return VISHORIZON_DATA;
  } else {
    return VISHORIZON_TEMP;
  }
}

/**
 * Return the oldest XID for which deleted tuples must be preserved in the
 * passed table.
 *
 * If rel is not NULL the horizon may be considerably more recent than
 * otherwise (i.e. fewer tuples will be removable). In the NULL case a horizon
 * that is correct (but not optimal) for all relations will be returned.
 *
 * This is used by VACUUM to decide which deleted tuples must be preserved in
 * the passed in table.
 */
export function GetOldestNonRemovableTransactionId(rel: RelationData): TransactionId {
  const horizons = new ComputeXidHorizonsResult();
  ComputeXidHorizons(horizons);
  switch (GlobalVisHorizonKindForRel(rel)) {
    case VISHORIZON_SHARED:
      return horizons.shared_oldest_nonremovable;
    case VISHORIZON_CATALOG:
      return horizons.catalog_oldest_nonremovable;
    case VISHORIZON_DATA:
      return horizons.data_oldest_nonremovable;
    case VISHORIZON_TEMP:
      return horizons.temp_oldest_nonremovable;
  }
  // just to prevent compiler warnings
  return InvalidTransactionId;
}

/**
 * Return the oldest transaction id any currently running backend might still
 * consider running. This should not be used for visibility / pruning
 * determinations (see GetOldestNonRemovableTransactionId()), but for
 * decisions like up to where pg_subtrans can be truncated.
 */
export function GetOldestTransactionIdConsideredRunning(): TransactionId {
  const horizons = new ComputeXidHorizonsResult();
  ComputeXidHorizons(horizons);
  return horizons.oldest_considered_running;
}

/** Return the visibility horizons for a hot standby feedback message. */
export function GetReplicationHorizons(xmin: Arr<TransactionId>, catalog_xmin: Arr<TransactionId>): void {
  const horizons = new ComputeXidHorizonsResult();
  ComputeXidHorizons(horizons);
  // Don't want to use shared_oldest_nonremovable here, as that contains the
  // effect of replication slot's catalog_xmin. We want to send a separate
  // feedback for the catalog horizon, so the primary can remove data table
  // contents more aggressively.
  xmin[0] = horizons.shared_oldest_nonremovable_raw;
  catalog_xmin[0] = horizons.slot_catalog_xmin;
}

/**
 * GetMaxSnapshotXidCount -- get max size for snapshot XID array
 *
 * We have to export this for use by snapmgr.c.
 */
export function GetMaxSnapshotXidCount(): number {
  return procArray.maxProcs;
}

/**
 * GetMaxSnapshotSubxidCount -- get max size for snapshot sub-XID array
 *
 * We have to export this for use by snapmgr.c.
 */
export function GetMaxSnapshotSubxidCount(): number {
  return 65 * (MaxBackends + max_prepared_xacts);
}

/**
 * Helper function for GetSnapshotData() that checks if the bulk of the
 * visibility information in the snapshot is still valid. If so, it updates
 * the fields that need to change and returns true. Otherwise it returns
 * false.
 *
 * This very likely can be evolved to not need ProcArrayLock held (at very
 * least in the case we already hold a snapshot), but that's for another day.
 */
export function GetSnapshotDataReuse(snapshot: SnapshotData): boolean {
  let curXactCompletionCount: bigint = 0n;
  if (snapshot.snapXactCompletionCount === 0n) {
    return false;
  }
  curXactCompletionCount = TransamVariables.xactCompletionCount;
  if (curXactCompletionCount !== snapshot.snapXactCompletionCount) {
    return false;
  }
  // If the current xactCompletionCount is still the same as it was at the
  // time the snapshot was built, we can be sure that rebuilding the
  // contents of the snapshot the hard way would result in the same snapshot
  // contents:
  //
  // As explained in transam/README, the set of xids considered running by
  // GetSnapshotData() cannot change while ProcArrayLock is held. Snapshot
  // contents only depend on transactions with xids and xactCompletionCount
  // is incremented whenever a transaction with an xid finishes (while
  // holding ProcArrayLock exclusively). Thus the xactCompletionCount check
  // ensures we would detect if the snapshot would have changed.
  //
  // As the snapshot contents are the same as it was before, it is safe to
  // re-enter the snapshot's xmin into the PGPROC array. None of the rows
  // visible under the snapshot could already have been removed (that'd
  // require the set of running transactions to change) and it fulfills the
  // requirement that concurrent GetSnapshotData() calls yield the same
  // xmin.
  if (MyProc.xmin === 0) {
    MyProc.xmin = set_TransactionXmin(snapshot.xmin);
  }
  set_RecentXmin(snapshot.xmin);
  snapshot.curcid = GetCurrentCommandId(false);
  snapshot.active_count = 0;
  snapshot.regd_count = 0;
  snapshot.copied = false;
  return true;
}

/**
 * GetSnapshotData -- returns information about running transactions.
 *
 * The returned snapshot includes xmin (lowest still-running xact ID),
 * xmax (highest completed xact ID + 1), and a list of running xact IDs
 * in the range xmin <= xid < xmax.  It is used as follows:
 *   All xact IDs < xmin are considered finished.
 *   All xact IDs >= xmax are considered still running.
 *   For an xact ID xmin <= xid < xmax, consult list to see whether
 *   it is considered running or not.
 * This ensures that the set of transactions seen as "running" by the
 * current xact will not change after it takes the snapshot.
 *
 * All running top-level XIDs are included in the snapshot, except for lazy
 * VACUUM processes.  We also try to include running subtransaction XIDs,
 * but since PGPROC has only a limited cache area for subxact XIDs, full
 * information may not be available.  If we find any overflowed subxid arrays,
 * we have to mark the snapshot's subxid data as overflowed, and extra work
 * *may* need to be done to determine what's running (see XidInMVCCSnapshot()).
 *
 * We also update the following backend-global variables:
 *   TransactionXmin: the oldest xmin of any snapshot in use in the
 *     current transaction (this is the same as MyProc->xmin).
 *   RecentXmin: the xmin computed for the most recent snapshot.  XIDs
 *     older than this are known not running any more.
 *
 * And try to advance the bounds of GlobalVis{Shared,Catalog,Data,Temp}Rels
 * for the benefit of the GlobalVisTest* family of functions.
 *
 * Note: this function should probably not be called with an argument that's
 * not statically allocated (see xip allocation below).
 */
export function GetSnapshotData(snapshot: SnapshotData): SnapshotData {
  const arrayP: ProcArrayStruct = procArray;
  const other_xids: Arr<TransactionId> = ProcGlobal.xids;
  const xmin = [0];
  let xmax: TransactionId = 0;
  let count: number = 0;
  let subcount: number = 0;
  let suboverflowed: boolean = false;
  let oldestxid: TransactionId = 0;
  let mypgxactoff: number = 0;
  let myxid: TransactionId = 0;
  let curXactCompletionCount: bigint = 0n;
  let replication_slot_xmin: TransactionId = InvalidTransactionId;
  let replication_slot_catalog_xmin: TransactionId = InvalidTransactionId;
  // Allocating space for maxProcs xids is usually overkill; numProcs would
  // be sufficient.  But it seems better to do the malloc while not holding
  // the lock, so we can't look at numProcs.  Likewise, we allocate much
  // more subxip storage than is probably needed.
  //
  // This does open a possibility for avoiding repeated malloc/free: since
  // maxProcs does not change at runtime, we can simply reuse the previous
  // xip arrays if any.  (This relies on the fact that all callers pass
  // static SnapshotData structs.)
  if (snapshot.xip === null) {
    // First call for this snapshot. Snapshot is same size whether or not
    // we are in recovery, see later comments.
    snapshot.xip = numbers(Uint32Array, GetMaxSnapshotXidCount());
    if (snapshot.xip === null) {
      throw ereport(21, $c, 2154, 'GetSnapshotData')(errcode(8389), errmsg("out of memory"));
    }
    snapshot.subxip = numbers(Uint32Array, GetMaxSnapshotSubxidCount());
    if (snapshot.subxip === null) {
      // Clean up the Snapshot state before throwing the error, so that
      // a retry does not see a partially-initialized snapshot.
      free(typed(snapshot.xip, "u32"));
      snapshot.xip = null;
      throw ereport(21, $c, 2168, 'GetSnapshotData')(errcode(8389), errmsg("out of memory"));
    }
  }
  // It is sufficient to get shared lock on ProcArrayLock, even if we are
  // going to set MyProc->xmin.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
  if (GetSnapshotDataReuse(snapshot)) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
    return snapshot;
  }
  let latest_completed = FullTransactionId.alloc();
  setPlain(latest_completed, TransamVariables.latestCompletedXid, 8);
  mypgxactoff = MyProc.pgxactoff;
  myxid = other_xids[mypgxactoff];
  oldestxid = TransamVariables.oldestXid;
  curXactCompletionCount = TransamVariables.xactCompletionCount;
  // xmax is always latestCompletedXid + 1
  xmax = Number(BigInt.asUintN(32, latest_completed.value));
  xmax = (xmax + 1) >>> 0;
  if (xmax < 3) {
    xmax = 3;
  }
  // initialize xmin calculation with xmax
  xmin[0] = xmax;
  // take own xid into account, saves a check inside the loop
  if (myxid >= 3 && ((myxid - xmin[0]) >>> 0 | 0) < 0) {
    xmin[0] = myxid;
  }
  snapshot.takenDuringRecovery = RecoveryInProgress();
  if (!snapshot.takenDuringRecovery) {
    const numProcs: number = arrayP.numProcs;
    const xip: Arr<TransactionId> = snapshot.xip;
    const pgprocnos: Arr<number> = arrayP.pgprocnos;
    const subxidStates: XidCacheStatus = ProcGlobal.subxidStates;
    const allStatusFlags: Ptr = ProcGlobal.statusFlags;
    // First collect set of pgxactoff/xids that need to be included in the
    // snapshot.
    for (let pgxactoff: number = 0; pgxactoff < numProcs; pgxactoff++) {
      // Fetch xid just once - see GetNewTransactionId
      const xid: TransactionId = subArr(other_xids, pgxactoff)[0];
      let statusFlags: number = 0;
      // If the transaction has no XID assigned, we can skip it; it
      // won't have sub-XIDs either.
      if (xid === 0) {
        continue;
      }
      // We don't include our own XIDs (if any) in the snapshot. It
      // needs to be included in the xmin computation, but we did so
      // outside the loop.
      if (pgxactoff === mypgxactoff) {
        continue;
      }
      // The only way we are able to get here with a non-normal xid is
      // during bootstrap - with this backend using
      // BootstrapTransactionId. But the above test should filter that
      // out.
      // If the XID is >= xmax, we can skip it; such transactions will
      // be treated as running anyway (and any sub-XIDs will also be >=
      // xmax).
      if (!(((xid - xmax) >>> 0 | 0) < 0)) {
        continue;
      }
      // Skip over backends doing logical decoding which manages xmin
      // separately (check below) and ones running LAZY VACUUM.
      statusFlags = allStatusFlags.$m.u8[allStatusFlags.$o + pgxactoff];
      if (statusFlags & (PROC_IN_LOGICAL_DECODING | PROC_IN_VACUUM)) {
        continue;
      }
      if (((xid - xmin[0]) >>> 0 | 0) < 0) {
        xmin[0] = xid;
      }
      // Add XID to snapshot.
      xip[count++] = xid;
      // Save subtransaction XIDs if possible (if we've already
      // overflowed, there's no point).  Note that the subxact XIDs must
      // be later than their parent, so no need to check them against
      // xmin.  We could filter against xmax, but it seems better not to
      // do that much work while holding the ProcArrayLock.
      //
      // The other backend can add more subxids concurrently, but cannot
      // remove any.  Hence it's important to fetch nxids just once.
      // Should be safe to use memcpy, though.  (We needn't worry about
      // missing any xids added concurrently, because they must postdate
      // xmax.)
      //
      // Again, our own XIDs are not included in the snapshot.
      if (!suboverflowed) {
        if (XidCacheStatus.at(subxidStates, pgxactoff).overflowed) {
          suboverflowed = true;
        } else {
          const nsubxids: number = XidCacheStatus.at(subxidStates, pgxactoff).count;
          if (nsubxids > 0) {
            const pgprocno: number = pgprocnos[pgxactoff];
            const proc: PGPROC = PGPROC.at(allProcs, pgprocno);
            pg_read_barrier(); // pairs with GetNewTransactionId
            copyNumbers(snapshot.subxip, subcount, proc.subxids.xids, 0, "u32", nsubxids * 4);
            subcount += nsubxids;
          }
        }
      }
    }
  } else {
    // We're in hot standby, so get XIDs from KnownAssignedXids.
    //
    // We store all xids directly into subxip[]. Here's why:
    //
    // In recovery we don't know which xids are top-level and which are
    // subxacts, a design choice that greatly simplifies xid processing.
    //
    // It seems like we would want to try to put xids into xip[] only, but
    // that is fairly small. We would either need to make that bigger or
    // to increase the rate at which we WAL-log xid assignment; neither is
    // an appealing choice.
    //
    // We could try to store xids into xip[] first and then into subxip[]
    // if there are too many xids. That only works if the snapshot doesn't
    // overflow because we do not search subxip[] in that case. A simpler
    // way is to just store all xids in the subxip array because this is
    // by far the bigger array. We just leave the xip array empty.
    //
    // Either way we need to change the way XidInMVCCSnapshot() works
    // depending upon when the snapshot was taken, or change normal
    // snapshot processing so it matches.
    //
    // Note: It is possible for recovery to end before we finish taking
    // the snapshot, and for newly assigned transaction ids to be added to
    // the ProcArray.  xmax cannot change while we hold ProcArrayLock, so
    // those newly added transaction ids would be filtered away, so we
    // need not be concerned about them.
    subcount = KnownAssignedXidsGetAndSetXmin(snapshot.subxip, xmin, xmax);
    if (TransactionIdPrecedesOrEquals(xmin[0], procArray.lastOverflowedXid)) {
      suboverflowed = true;
    }
  }
  // Fetch into local variable while ProcArrayLock is held - the
  // LWLockRelease below is a barrier, ensuring this happens inside the
  // lock.
  replication_slot_xmin = procArray.replication_slot_xmin;
  replication_slot_catalog_xmin = procArray.replication_slot_catalog_xmin;
  if (MyProc.xmin === 0) {
    MyProc.xmin = set_TransactionXmin(xmin[0]);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  {
    // maintain state for GlobalVis*
    let def_vis_xid: TransactionId = 0;
    let def_vis_xid_data: TransactionId = 0;
    let oldestfxid = FullTransactionId.alloc();
    // Converting oldestXid is only safe when xid horizon cannot advance,
    // i.e. holding locks. While we don't hold the lock anymore, all the
    // necessary data has been gathered with lock held.
    setPlain(oldestfxid, FullXidRelativeTo(setPlain(FullTransactionId.alloc(), latest_completed, 8), oldestxid), 8);
    // Check whether there's a replication slot requiring an older xmin.
    def_vis_xid_data = TransactionIdOlder(xmin[0], replication_slot_xmin);
    // Rows in non-shared, non-catalog tables possibly could be vacuumed
    // if older than this xid.
    def_vis_xid = def_vis_xid_data;
    // Check whether there's a replication slot requiring an older catalog
    // xmin.
    def_vis_xid = TransactionIdOlder(replication_slot_catalog_xmin, def_vis_xid);
    let def_vis_fxid = FullTransactionId.alloc();
    setPlain(def_vis_fxid, FullXidRelativeTo(setPlain(FullTransactionId.alloc(), latest_completed, 8), def_vis_xid), 8);
    let def_vis_fxid_data = FullTransactionId.alloc();
    setPlain(def_vis_fxid_data, FullXidRelativeTo(setPlain(FullTransactionId.alloc(), latest_completed, 8), def_vis_xid_data), 8);
    // Check if we can increase upper bound. As a previous
    // GlobalVisUpdate() might have computed more aggressive values, don't
    // overwrite them if so.
    setPlain(GlobalVisSharedRels.definitely_needed, FullTransactionIdNewer(setPlain(FullTransactionId.alloc(), def_vis_fxid, 8), setPlain(FullTransactionId.alloc(), GlobalVisSharedRels.definitely_needed, 8)), 8);
    setPlain(GlobalVisCatalogRels.definitely_needed, FullTransactionIdNewer(setPlain(FullTransactionId.alloc(), def_vis_fxid, 8), setPlain(FullTransactionId.alloc(), GlobalVisCatalogRels.definitely_needed, 8)), 8);
    setPlain(GlobalVisDataRels.definitely_needed, FullTransactionIdNewer(setPlain(FullTransactionId.alloc(), def_vis_fxid_data, 8), setPlain(FullTransactionId.alloc(), GlobalVisDataRels.definitely_needed, 8)), 8);
    // See temp_oldest_nonremovable computation in ComputeXidHorizons()
    if (myxid >= 3) {
      setPlain(GlobalVisTempRels.definitely_needed, FullXidRelativeTo(setPlain(FullTransactionId.alloc(), latest_completed, 8), myxid), 8);
    } else {
      setPlain(GlobalVisTempRels.definitely_needed, latest_completed, 8);
      FullTransactionIdAdvance(GlobalVisTempRels.definitely_needed);
    }
    // Check if we know that we can initialize or increase the lower
    // bound. Currently the only cheap way to do so is to use
    // TransamVariables->oldestXid as input.
    //
    // We should definitely be able to do better. We could e.g. put a
    // global lower bound value into TransamVariables.
    setPlain(GlobalVisSharedRels.maybe_needed, FullTransactionIdNewer(setPlain(FullTransactionId.alloc(), GlobalVisSharedRels.maybe_needed, 8), setPlain(FullTransactionId.alloc(), oldestfxid, 8)), 8);
    setPlain(GlobalVisCatalogRels.maybe_needed, FullTransactionIdNewer(setPlain(FullTransactionId.alloc(), GlobalVisCatalogRels.maybe_needed, 8), setPlain(FullTransactionId.alloc(), oldestfxid, 8)), 8);
    setPlain(GlobalVisDataRels.maybe_needed, FullTransactionIdNewer(setPlain(FullTransactionId.alloc(), GlobalVisDataRels.maybe_needed, 8), setPlain(FullTransactionId.alloc(), oldestfxid, 8)), 8);
    // accurate value known
    setPlain(GlobalVisTempRels.maybe_needed, GlobalVisTempRels.definitely_needed, 8);
  }
  set_RecentXmin(xmin[0]);
  snapshot.xmin = xmin[0];
  snapshot.xmax = xmax;
  snapshot.xcnt = count >>> 0;
  snapshot.subxcnt = subcount;
  snapshot.suboverflowed = suboverflowed;
  snapshot.snapXactCompletionCount = curXactCompletionCount;
  snapshot.curcid = GetCurrentCommandId(false);
  // This is a new snapshot, so set both refcounts are zero, and mark it as
  // not copied in persistent memory.
  snapshot.active_count = 0;
  snapshot.regd_count = 0;
  snapshot.copied = false;
  return snapshot;
}

/**
 * ProcArrayInstallImportedXmin -- install imported xmin into MyProc->xmin
 *
 * This is called when installing a snapshot imported from another
 * transaction.  To ensure that OldestXmin doesn't go backwards, we must
 * check that the source transaction is still running, and we'd better do
 * that atomically with installing the new xmin.
 *
 * Returns true if successful, false if source xact is no longer running.
 */
export function ProcArrayInstallImportedXmin(xmin: TransactionId, sourcevxid: VirtualTransactionId): boolean {
  let result: boolean = false;
  const arrayP: ProcArrayStruct = procArray;
  let index: number = 0;
  if (sourcevxid === null) {
    return false;
  }
  // Take the lock in exclusive mode to ensure that installing xmin is
  // atomic with our check that the source transaction is still running.
  // (Using shared mode risks a concurrent VACUUM whose ComputeXidHorizons()
  // call fails to observe the xmin in either the source proc or our own.)
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
  // Find the PGPROC entry of the source transaction. (This could use
  // GetPGProcByNumber(), unless it's a prepared xact.  But this isn't
  // performance critical.)
  for (index = 0; index < arrayP.numProcs; index++) {
    const pgprocno: number = arrayP.pgprocnos$at(index);
    const proc: PGPROC = PGPROC.at(allProcs, pgprocno);
    const statusFlags: number = ProcGlobal.statusFlags.$u8(index);
    let xid: TransactionId = 0;
    // Ignore procs running LAZY VACUUM
    if (statusFlags & PROC_IN_VACUUM) {
      continue;
    }
    // We are only interested in the specific virtual transaction.
    if (proc.$m.getI32(proc.$o + 52 /* vxid.procNumber */) !== sourcevxid.procNumber) {
      continue;
    }
    if (proc.$m.getU32(proc.$o + 56 /* vxid.lxid */) !== sourcevxid.localTransactionId) {
      continue;
    }
    // We check the transaction's database ID for paranoia's sake: if it's
    // in another DB then its xmin does not cover us.  Caller should have
    // detected this already, so we just treat any funny cases as
    // "transaction not found".
    if (proc.databaseId !== MyDatabaseId) {
      continue;
    }
    // Likewise, let's just make real sure its xmin does cover us.
    xid = refAt(proc, 64, "u32")[0];
    if (!(xid >= 3) || !TransactionIdPrecedesOrEquals(xid, xmin)) {
      continue;
    }
    // We're good.  Install the new xmin.  As in GetSnapshotData, set
    // TransactionXmin too.  (Note that because snapmgr.c called
    // GetSnapshotData first, we'll be overwriting a valid xmin here, so
    // we don't check that.)
    MyProc.xmin = set_TransactionXmin(xmin);
    result = true;
    break;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  return result;
}

/**
 * ProcArrayInstallRestoredXmin -- install restored xmin into MyProc->xmin
 *
 * This is like ProcArrayInstallImportedXmin, but we have a pointer to the
 * PGPROC of the transaction from which we imported the snapshot, rather than
 * an XID.
 *
 * Note that this function also copies statusFlags from the source `proc` in
 * order to avoid the case where MyProc's xmin needs to be skipped for
 * computing xid horizon.
 *
 * Returns true if successful, false if source xact is no longer running.
 */
export function ProcArrayInstallRestoredXmin(xmin: TransactionId, proc: PGPROC): boolean {
  let result: boolean = false;
  let xid: TransactionId = 0;
  // Get an exclusive lock so that we can copy statusFlags from source proc.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
  // Be certain that the referenced PGPROC has an advertised xmin which is
  // no later than the one we're installing, so that the system-wide xmin
  // can't go backwards.  Also, make sure it's running in the same database,
  // so that the per-database xmin cannot go backwards.
  xid = refAt(proc, 64, "u32")[0];
  if (proc.databaseId === MyDatabaseId && xid >= 3 && TransactionIdPrecedesOrEquals(xid, xmin)) {
    // Install xmin and propagate the statusFlags that affect how the
    // value is interpreted by vacuum.
    MyProc.xmin = set_TransactionXmin(xmin);
    MyProc.statusFlags = (MyProc.statusFlags & ~PROC_XMIN_FLAGS | proc.statusFlags & PROC_XMIN_FLAGS) & 0xff;
    ProcGlobal.statusFlags.$put(MyProc.pgxactoff, MyProc.statusFlags);
    result = true;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  return result;
}

/**
 * GetRunningTransactionData -- returns information about running transactions.
 *
 * Similar to GetSnapshotData but returns more information. We include
 * all PGPROCs with an assigned TransactionId, even VACUUM processes and
 * prepared transactions.
 *
 * We acquire XidGenLock and ProcArrayLock, but the caller is responsible for
 * releasing them. Acquiring XidGenLock ensures that no new XIDs enter the proc
 * array until the caller has WAL-logged this snapshot, and releases the
 * lock. Acquiring ProcArrayLock ensures that no transactions commit until the
 * lock is released.
 *
 * The returned data structure is statically allocated; caller should not
 * modify it, and must not assume it is valid past the next call.
 *
 * This is never executed during recovery so there is no need to look at
 * KnownAssignedXids.
 *
 * Dummy PGPROCs from prepared transaction are included, meaning that this
 * may return entries with duplicated TransactionId values coming from
 * transaction finishing to prepare.  Nothing is done about duplicated
 * entries here to not hold on ProcArrayLock more than necessary.
 *
 * We don't worry about updating other counters, we want to keep this as
 * simple as possible and leave GetSnapshotData() as the primary code for
 * that bookkeeping.
 *
 * Note that if any transaction has overflowed its cached subtransactions
 * then there is no real need include any subtransactions.
 */
let GetRunningTransactionData$CurrentRunningXactsData: RunningTransactionsData = new RunningTransactionsData();

export function GetRunningTransactionData(): RunningTransactionsData {
  // result workspace
  const arrayP: ProcArrayStruct = procArray;
  const other_xids: Arr<TransactionId> = ProcGlobal.xids;
  const CurrentRunningXacts: RunningTransactionsData = GetRunningTransactionData$CurrentRunningXactsData;
  let latestCompletedXid: TransactionId = 0;
  let oldestRunningXid: TransactionId = 0;
  let oldestDatabaseRunningXid: TransactionId = 0;
  let xids: Arr<TransactionId> = null;
  let index: number = 0;
  let count: number = 0;
  let subcount: number = 0;
  let suboverflowed: boolean = false;
  // Allocating space for maxProcs xids is usually overkill; numProcs would
  // be sufficient.  But it seems better to do the malloc while not holding
  // the lock, so we can't look at numProcs.  Likewise, we allocate much
  // more subxip storage than is probably needed.
  //
  // Should only be allocated in bgwriter, since only ever executed during
  // checkpoints.
  if (CurrentRunningXacts.xids === null) {
    // First call
    CurrentRunningXacts.xids = numbers(Uint32Array, 65 * (MaxBackends + max_prepared_xacts));
    if (CurrentRunningXacts.xids === null) {
      throw ereport(21, $c, 2677, 'GetRunningTransactionData')(errcode(8389), errmsg("out of memory"));
    }
  }
  xids = CurrentRunningXacts.xids;
  count = subcount = 0;
  suboverflowed = false;
  // Ensure that no xids enter or leave the procarray while we obtain
  // snapshot.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 3).lock, LW_SHARED);
  latestCompletedXid = Number(BigInt.asUintN(32, TransamVariables.$m.getU64(TransamVariables.$o + 48 /* latestCompletedXid.value */)));
  oldestDatabaseRunningXid = oldestRunningXid = Number(BigInt.asUintN(32, TransamVariables.$m.getU64(TransamVariables.$o + 8 /* nextXid.value */)));
  // Spin over procArray collecting all xids
  for (index = 0; index < arrayP.numProcs; index++) {
    let xid: TransactionId = 0;
    // Fetch xid just once - see GetNewTransactionId
    xid = subArr(other_xids, index)[0];
    // We don't need to store transactions that don't have a TransactionId
    // yet because they will not show as running on a standby server.
    if (xid === 0) {
      continue;
    }
    // Be careful not to exclude any xids before calculating the values of
    // oldestRunningXid and suboverflowed, since these are used to clean
    // up transaction information held on standbys.
    if (TransactionIdPrecedes(xid, oldestRunningXid)) {
      oldestRunningXid = xid;
    }
    // Also, update the oldest running xid within the current database. As
    // fetching pgprocno and PGPROC could cause cache misses, we do cheap
    // TransactionId comparison first.
    if (TransactionIdPrecedes(xid, oldestDatabaseRunningXid)) {
      const pgprocno: number = arrayP.pgprocnos$at(index);
      const proc: PGPROC = PGPROC.at(allProcs, pgprocno);
      if (proc.databaseId === MyDatabaseId) {
        oldestDatabaseRunningXid = xid;
      }
    }
    if (XidCacheStatus.at(ProcGlobal.subxidStates, index).overflowed) {
      suboverflowed = true;
    }
    // If we wished to exclude xids this would be the right place for it.
    // Procs with the PROC_IN_VACUUM flag set don't usually assign xids,
    // but they do during truncation at the end when they get the lock and
    // truncate, so it is not much of a problem to include them if they
    // are seen and it is cleaner to include them.
    xids[count++] = xid;
  }
  // Spin over procArray collecting all subxids, but only if there hasn't
  // been a suboverflow.
  if (!suboverflowed) {
    const other_subxidstates: XidCacheStatus = ProcGlobal.subxidStates;
    for (index = 0; index < arrayP.numProcs; index++) {
      const pgprocno: number = arrayP.pgprocnos$at(index);
      const proc: PGPROC = PGPROC.at(allProcs, pgprocno);
      let nsubxids: number = 0;
      // Save subtransaction XIDs. Other backends can't add or remove
      // entries while we're holding XidGenLock.
      nsubxids = XidCacheStatus.at(other_subxidstates, index).count;
      if (nsubxids > 0) {
        // barrier not really required, as XidGenLock is held, but ...
        pg_read_barrier(); // pairs with GetNewTransactionId
        copyNumbers(xids, count, proc.subxids.xids, 0, "u32", nsubxids * 4);
        count += nsubxids;
        subcount += nsubxids;
        // Top-level XID of a transaction is always less than any of
        // its subxids, so we don't need to check if any of the
        // subxids are smaller than oldestRunningXid
      }
    }
  }
  // It's important *not* to include the limits set by slots here because
  // snapbuild.c uses oldestRunningXid to manage its xmin horizon. If those
  // were to be included here the initial value could never increase because
  // of a circular dependency where slots only increase their limits when
  // running xacts increases oldestRunningXid and running xacts only
  // increases if slots do.
  CurrentRunningXacts.xcnt = count - subcount;
  CurrentRunningXacts.subxcnt = subcount;
  CurrentRunningXacts.subxid_status = (suboverflowed ? SUBXIDS_IN_SUBTRANS : SUBXIDS_IN_ARRAY) >>> 0;
  CurrentRunningXacts.nextXid = Number(BigInt.asUintN(32, TransamVariables.$m.getU64(TransamVariables.$o + 8 /* nextXid.value */)));
  CurrentRunningXacts.oldestRunningXid = oldestRunningXid;
  CurrentRunningXacts.oldestDatabaseRunningXid = oldestDatabaseRunningXid;
  CurrentRunningXacts.latestCompletedXid = latestCompletedXid;
  // We don't release the locks here, the caller is responsible for that
  return CurrentRunningXacts;
}

/**
 * GetOldestActiveTransactionId()
 *
 * Similar to GetSnapshotData but returns just oldestActiveXid. We include
 * all PGPROCs with an assigned TransactionId, even VACUUM processes.
 *
 * If allDbs is true, we look at all databases, though there is no need to
 * include WALSender since this has no effect on hot standby conflicts. If
 * allDbs is false, skip processes attached to other databases.
 *
 * This is never executed during recovery so there is no need to look at
 * KnownAssignedXids.
 *
 * We don't worry about updating other counters, we want to keep this as
 * simple as possible and leave GetSnapshotData() as the primary code for
 * that bookkeeping.
 *
 * inCommitOnly indicates getting the oldestActiveXid among the transactions
 * in the commit critical section.
 */
export function GetOldestActiveTransactionId(inCommitOnly: boolean, allDbs: boolean): TransactionId {
  const arrayP: ProcArrayStruct = procArray;
  const other_xids: Arr<TransactionId> = ProcGlobal.xids;
  let oldestRunningXid: TransactionId = 0;
  let index: number = 0;
  // Read nextXid, as the upper bound of what's still active.
  //
  // Reading a TransactionId is atomic, but we must grab the lock to make
  // sure that all XIDs < nextXid are already present in the proc array (or
  // have already completed), when we spin over it.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 3).lock, LW_SHARED);
  oldestRunningXid = Number(BigInt.asUintN(32, TransamVariables.$m.getU64(TransamVariables.$o + 8 /* nextXid.value */)));
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 3).lock);
  // Spin over procArray collecting all xids and subxids.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
  for (index = 0; index < arrayP.numProcs; index++) {
    let xid: TransactionId = 0;
    const pgprocno: number = arrayP.pgprocnos$at(index);
    const proc: PGPROC = PGPROC.at(allProcs, pgprocno);
    // Fetch xid just once - see GetNewTransactionId
    xid = subArr(other_xids, index)[0];
    if (!(xid >= 3)) {
      continue;
    }
    if (inCommitOnly && (proc.delayChkptFlags & DELAY_CHKPT_IN_COMMIT) === 0) {
      continue;
    }
    if (!allDbs && proc.databaseId !== MyDatabaseId) {
      continue;
    }
    if (TransactionIdPrecedes(xid, oldestRunningXid)) {
      oldestRunningXid = xid;
    }
    // Top-level XID of a transaction is always less than any of its
    // subxids, so we don't need to check if any of the subxids are
    // smaller than oldestRunningXid
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  return oldestRunningXid;
}

/**
 * GetOldestSafeDecodingTransactionId -- lowest xid not affected by vacuum
 *
 * Returns the oldest xid that we can guarantee not to have been affected by
 * vacuum, i.e. no rows >= that xid have been vacuumed away unless the
 * transaction aborted. Note that the value can (and most of the time will) be
 * much more conservative than what really has been affected by vacuum, but we
 * currently don't have better data available.
 *
 * This is useful to initialize the cutoff xid after which a new changeset
 * extraction replication slot can start decoding changes.
 *
 * Must be called with ProcArrayLock held either shared or exclusively,
 * although most callers will want to use exclusive mode since it is expected
 * that the caller will immediately use the xid to peg the xmin horizon.
 */
export function GetOldestSafeDecodingTransactionId(catalogOnly: boolean): TransactionId {
  const arrayP: ProcArrayStruct = procArray;
  let oldestSafeXid: TransactionId = 0;
  let index: number = 0;
  const recovery_in_progress: boolean = RecoveryInProgress();
  // Acquire XidGenLock, so no transactions can acquire an xid while we're
  // running. If no transaction with xid were running concurrently a new xid
  // could influence the RecentXmin et al.
  //
  // We initialize the computation to nextXid since that's guaranteed to be
  // a safe, albeit pessimal, value.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 3).lock, LW_SHARED);
  oldestSafeXid = Number(BigInt.asUintN(32, TransamVariables.$m.getU64(TransamVariables.$o + 8 /* nextXid.value */)));
  // If there's already a slot pegging the xmin horizon, we can start with
  // that value, it's guaranteed to be safe since it's computed by this
  // routine initially and has been enforced since.  We can always use the
  // slot's general xmin horizon, but the catalog horizon is only usable
  // when only catalog data is going to be looked at.
  if (procArray.replication_slot_xmin !== 0 && TransactionIdPrecedes(procArray.replication_slot_xmin, oldestSafeXid)) {
    oldestSafeXid = procArray.replication_slot_xmin;
  }
  if (catalogOnly && procArray.replication_slot_catalog_xmin !== 0 && TransactionIdPrecedes(procArray.replication_slot_catalog_xmin, oldestSafeXid)) {
    oldestSafeXid = procArray.replication_slot_catalog_xmin;
  }
  // If we're not in recovery, we walk over the procarray and collect the
  // lowest xid. Since we're called with ProcArrayLock held and have
  // acquired XidGenLock, no entries can vanish concurrently, since
  // ProcGlobal->xids[i] is only set with XidGenLock held and only cleared
  // with ProcArrayLock held.
  //
  // In recovery we can't lower the safe value besides what we've computed
  // above, so we'll have to wait a bit longer there. We unfortunately can
  // *not* use KnownAssignedXidsGetOldestXmin() since the KnownAssignedXids
  // machinery can miss values and return an older value than is safe.
  if (!recovery_in_progress) {
    const other_xids: Arr<TransactionId> = ProcGlobal.xids;
    // Spin over procArray collecting min(ProcGlobal->xids[i])
    for (index = 0; index < arrayP.numProcs; index++) {
      let xid: TransactionId = 0;
      // Fetch xid just once - see GetNewTransactionId
      xid = subArr(other_xids, index)[0];
      if (!(xid >= 3)) {
        continue;
      }
      if (TransactionIdPrecedes(xid, oldestSafeXid)) {
        oldestSafeXid = xid;
      }
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 3).lock);
  return oldestSafeXid;
}

/**
 * GetVirtualXIDsDelayingChkpt -- Get the VXIDs of transactions that are
 * delaying checkpoint because they have critical actions in progress.
 *
 * Constructs an array of VXIDs of transactions that are currently in commit
 * critical sections, as shown by having specified delayChkptFlags bits set
 * in their PGPROC.
 *
 * Returns a palloc'd array that should be freed by the caller.
 * *nvxids is the number of valid entries.
 *
 * Note that because backends set or clear delayChkptFlags without holding any
 * lock, the result is somewhat indeterminate, but we don't really care.  Even
 * in a multiprocessor with delayed writes to shared memory, it should be
 * certain that setting of delayChkptFlags will propagate to shared memory
 * when the backend takes a lock, so we cannot fail to see a virtual xact as
 * delayChkptFlags if it's already inserted its commit record.  Whether it
 * takes a little while for clearing of delayChkptFlags to propagate is
 * unimportant for correctness.
 */
export function GetVirtualXIDsDelayingChkpt(nvxids: Arr<number>, type: number): VirtualTransactionId {
  let vxids: VirtualTransactionId = null;
  const arrayP: ProcArrayStruct = procArray;
  let count: number = 0;
  let index: number = 0;
  // allocate what's certainly enough result space
  vxids = VirtualTransactionId.palloc(VirtualTransactionId.$size * arrayP.maxProcs);
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
  for (index = 0; index < arrayP.numProcs; index++) {
    const pgprocno: number = arrayP.pgprocnos$at(index);
    const proc: PGPROC = PGPROC.at(allProcs, pgprocno);
    if ((proc.delayChkptFlags & type) !== 0) {
      const vxid = VirtualTransactionId.alloc();
      vxid.procNumber = proc.$m.getI32(proc.$o + 52 /* vxid.procNumber */), vxid.localTransactionId = proc.$m.getU32(proc.$o + 56 /* vxid.lxid */);
      if (vxid.localTransactionId !== 0) {
        setPlain(VirtualTransactionId.at(vxids, count++), vxid, 8);
      }
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  nvxids[0] = count;
  return vxids;
}

/**
 * HaveVirtualXIDsDelayingChkpt -- Are any of the specified VXIDs delaying?
 *
 * This is used with the results of GetVirtualXIDsDelayingChkpt to see if any
 * of the specified VXIDs are still in critical sections of code.
 *
 * Note: this is O(N^2) in the number of vxacts that are/were delaying, but
 * those numbers should be small enough for it not to be a problem.
 */
export function HaveVirtualXIDsDelayingChkpt(vxids: VirtualTransactionId, nvxids: number, type: number): boolean {
  let result: boolean = false;
  const arrayP: ProcArrayStruct = procArray;
  let index: number = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
  for (index = 0; index < arrayP.numProcs; index++) {
    const pgprocno: number = arrayP.pgprocnos$at(index);
    const proc: PGPROC = PGPROC.at(allProcs, pgprocno);
    const vxid = VirtualTransactionId.alloc();
    vxid.procNumber = proc.$m.getI32(proc.$o + 52 /* vxid.procNumber */), vxid.localTransactionId = proc.$m.getU32(proc.$o + 56 /* vxid.lxid */);
    if ((proc.delayChkptFlags & type) !== 0 && vxid.localTransactionId !== 0) {
      let i: number = 0;
      for (i = 0; i < nvxids; i++) {
        if (vxid.procNumber === VirtualTransactionId.at(vxids, i).procNumber && vxid.localTransactionId === VirtualTransactionId.at(vxids, i).localTransactionId) {
          result = true;
          break;
        }
      }
      if (result) {
        break;
      }
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  return result;
}

/**
 * ProcNumberGetProc -- get a backend's PGPROC given its proc number
 *
 * The result may be out of date arbitrarily quickly, so the caller
 * must be careful about how this information is used.  NULL is
 * returned if the backend is not active.
 */
export function ProcNumberGetProc(procNumber: ProcNumber): PGPROC {
  let result: PGPROC = null;
  if (procNumber < 0 || procNumber >>> 0 >= ProcGlobal.allProcCount) {
    return null;
  }
  result = PGPROC.at(ProcGlobal.allProcs, procNumber);
  if (result.pid === 0) {
    return null;
  }
  return result;
}

/**
 * ProcNumberGetTransactionIds -- get a backend's transaction status
 *
 * Get the xid, xmin, nsubxid and overflow status of the backend.  The
 * result may be out of date arbitrarily quickly, so the caller must be
 * careful about how this information is used.
 */
export function ProcNumberGetTransactionIds(procNumber: ProcNumber, xid: Arr<TransactionId>, xmin: Arr<TransactionId>, nsubxid: Arr<number>, overflowed: Arr<boolean>): void {
  let proc: PGPROC = null;
  xid[0] = InvalidTransactionId;
  xmin[0] = InvalidTransactionId;
  nsubxid[0] = 0;
  overflowed[0] = false;
  if (procNumber < 0 || procNumber >>> 0 >= ProcGlobal.allProcCount) {
    return;
  }
  proc = PGPROC.at(ProcGlobal.allProcs, procNumber);
  // Need to lock out additions/removals of backends
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
  if (proc.pid !== 0) {
    xid[0] = proc.xid;
    xmin[0] = proc.xmin;
    nsubxid[0] = proc.$m.getU8(proc.$o + 68 /* subxidStatus.count */);
    overflowed[0] = proc.$m.getBool(proc.$o + 69 /* subxidStatus.overflowed */);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
}

/**
 * BackendPidGetProc -- get a backend's PGPROC given its PID
 *
 * Returns NULL if not found.  Note that it is up to the caller to be
 * sure that the question remains meaningful for long enough for the
 * answer to be used ...
 */
export function BackendPidGetProc(pid: number): PGPROC {
  let result: PGPROC = null;
  if (pid === 0) {
    // never match dummy PGPROCs
    return null;
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
  result = BackendPidGetProcWithLock(pid);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  return result;
}

/**
 * BackendPidGetProcWithLock -- get a backend's PGPROC given its PID
 *
 * Same as above, except caller must be holding ProcArrayLock.  The found
 * entry, if any, can be assumed to be valid as long as the lock remains held.
 */
export function BackendPidGetProcWithLock(pid: number): PGPROC {
  let result: PGPROC = null;
  const arrayP: ProcArrayStruct = procArray;
  let index: number = 0;
  if (pid === 0) {
    // never match dummy PGPROCs
    return null;
  }
  for (index = 0; index < arrayP.numProcs; index++) {
    const proc: PGPROC = PGPROC.at(allProcs, arrayP.pgprocnos$at(index));
    if (proc.pid === pid) {
      result = proc;
      break;
    }
  }
  return result;
}

/**
 * BackendXidGetPid -- get a backend's pid given its XID
 *
 * Returns 0 if not found or it's a prepared transaction.  Note that
 * it is up to the caller to be sure that the question remains
 * meaningful for long enough for the answer to be used ...
 *
 * Only main transaction Ids are considered.  This function is mainly
 * useful for determining what backend owns a lock.
 *
 * Beware that not every xact has an XID assigned.  However, as long as you
 * only call this using an XID found on disk, you're safe.
 */
export function BackendXidGetPid(xid: TransactionId): number {
  let result: number = 0;
  const arrayP: ProcArrayStruct = procArray;
  const other_xids: Arr<TransactionId> = ProcGlobal.xids;
  let index: number = 0;
  if (xid === InvalidTransactionId) {
    // never match invalid xid
    return 0;
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
  for (index = 0; index < arrayP.numProcs; index++) {
    if (other_xids[index] === xid) {
      const pgprocno: number = arrayP.pgprocnos$at(index);
      const proc: PGPROC = PGPROC.at(allProcs, pgprocno);
      result = proc.pid;
      break;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  return result;
}

/**
 * IsBackendPid -- is a given pid a running backend
 *
 * This is not called by the backend, but is called by external modules.
 */
export function IsBackendPid(pid: number): boolean {
  return BackendPidGetProc(pid) !== null;
}

/**
 * GetCurrentVirtualXIDs -- returns an array of currently active VXIDs.
 *
 * The array is palloc'd. The number of valid entries is returned into *nvxids.
 *
 * The arguments allow filtering the set of VXIDs returned.  Our own process
 * is always skipped.  In addition:
 * If limitXmin is not InvalidTransactionId, skip processes with
 *   xmin > limitXmin.
 * If excludeXmin0 is true, skip processes with xmin = 0.
 * If allDbs is false, skip processes attached to other databases.
 * If excludeVacuum isn't zero, skip processes for which
 *   (statusFlags & excludeVacuum) is not zero.
 *
 * Note: the purpose of the limitXmin and excludeXmin0 parameters is to
 * allow skipping backends whose oldest live snapshot is no older than
 * some snapshot we have.  Since we examine the procarray with only shared
 * lock, there are race conditions: a backend could set its xmin just after
 * we look.  Indeed, on multiprocessors with weak memory ordering, the
 * other backend could have set its xmin *before* we look.  We know however
 * that such a backend must have held shared ProcArrayLock overlapping our
 * own hold of ProcArrayLock, else we would see its xmin update.  Therefore,
 * any snapshot the other backend is taking concurrently with our scan cannot
 * consider any transactions as still running that we think are committed
 * (since backends must hold ProcArrayLock exclusive to commit).
 */
export function GetCurrentVirtualXIDs(limitXmin: TransactionId, excludeXmin0: boolean, allDbs: boolean, excludeVacuum: number, nvxids: Arr<number>): VirtualTransactionId {
  let vxids: VirtualTransactionId = null;
  const arrayP: ProcArrayStruct = procArray;
  let count: number = 0;
  let index: number = 0;
  // allocate what's certainly enough result space
  vxids = VirtualTransactionId.palloc(VirtualTransactionId.$size * arrayP.maxProcs);
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
  for (index = 0; index < arrayP.numProcs; index++) {
    const pgprocno: number = arrayP.pgprocnos$at(index);
    const proc: PGPROC = PGPROC.at(allProcs, pgprocno);
    const statusFlags: number = ProcGlobal.statusFlags.$u8(index);
    if (samePtr(proc, MyProc)) {
      continue;
    }
    if (excludeVacuum & statusFlags) {
      continue;
    }
    if (allDbs || proc.databaseId === MyDatabaseId) {
      // Fetch xmin just once - might change on us
      const pxmin: TransactionId = refAt(proc, 64, "u32")[0];
      if (excludeXmin0 && pxmin === 0) {
        continue;
      }
      // InvalidTransactionId precedes all other XIDs, so a proc that
      // hasn't set xmin yet will not be rejected by this test.
      if (limitXmin === 0 || TransactionIdPrecedesOrEquals(pxmin, limitXmin)) {
        const vxid = VirtualTransactionId.alloc();
        vxid.procNumber = proc.$m.getI32(proc.$o + 52 /* vxid.procNumber */), vxid.localTransactionId = proc.$m.getU32(proc.$o + 56 /* vxid.lxid */);
        if (vxid.localTransactionId !== 0) {
          setPlain(VirtualTransactionId.at(vxids, count++), vxid, 8);
        }
      }
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  nvxids[0] = count;
  return vxids;
}

/**
 * GetConflictingVirtualXIDs -- returns an array of currently active VXIDs.
 *
 * Usage is limited to conflict resolution during recovery on standby servers.
 * limitXmin is supplied as either a cutoff with snapshotConflictHorizon
 * semantics, or InvalidTransactionId in cases where caller cannot accurately
 * determine a safe snapshotConflictHorizon value.
 *
 * If limitXmin is InvalidTransactionId then we want to kill everybody,
 * so we're not worried if they have a snapshot or not, nor does it really
 * matter what type of lock we hold.  Caller must avoid calling here with
 * snapshotConflictHorizon style cutoffs that were set to InvalidTransactionId
 * during original execution, since that actually indicates that there is
 * definitely no need for a recovery conflict (the snapshotConflictHorizon
 * convention for InvalidTransactionId values is the opposite of our own!).
 *
 * All callers that are checking xmins always now supply a valid and useful
 * value for limitXmin. The limitXmin is always lower than the lowest
 * numbered KnownAssignedXid that is not already a FATAL error. This is
 * because we only care about cleanup records that are cleaning up tuple
 * versions from committed transactions. In that case they will only occur
 * at the point where the record is less than the lowest running xid. That
 * allows us to say that if any backend takes a snapshot concurrently with
 * us then the conflict assessment made here would never include the snapshot
 * that is being derived. So we take LW_SHARED on the ProcArray and allow
 * concurrent snapshots when limitXmin is valid. We might think about adding
 *  Assert(limitXmin < lowest(KnownAssignedXids))
 * but that would not be true in the case of FATAL errors lagging in array,
 * but we already know those are bogus anyway, so we skip that test.
 *
 * If dbOid is valid we skip backends attached to other databases.
 *
 * Be careful to *not* pfree the result from this function. We reuse
 * this array sufficiently often that we use malloc for the result.
 */
let GetConflictingVirtualXIDs$vxids: VirtualTransactionId = null;

export function GetConflictingVirtualXIDs(limitXmin: TransactionId, dbOid: Oid): VirtualTransactionId {
  const arrayP: ProcArrayStruct = procArray;
  let count: number = 0;
  let index: number = 0;
  // If first time through, get workspace to remember main XIDs in. We
  // malloc it permanently to avoid repeated palloc/pfree overhead. Allow
  // result space, remembering room for a terminator.
  if (GetConflictingVirtualXIDs$vxids === null) {
    GetConflictingVirtualXIDs$vxids = VirtualTransactionId.alloc(VirtualTransactionId.$size * (arrayP.maxProcs + 1));
    if (GetConflictingVirtualXIDs$vxids === null) {
      throw ereport(21, $c, 3398, 'GetConflictingVirtualXIDs')(errcode(8389), errmsg("out of memory"));
    }
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
  for (index = 0; index < arrayP.numProcs; index++) {
    const pgprocno: number = arrayP.pgprocnos$at(index);
    const proc: PGPROC = PGPROC.at(allProcs, pgprocno);
    // Exclude prepared transactions
    if (proc.pid === 0) {
      continue;
    }
    if (dbOid === 0 || proc.databaseId === dbOid) {
      // Fetch xmin just once - can't change on us, but good coding
      const pxmin: TransactionId = refAt(proc, 64, "u32")[0];
      // We ignore an invalid pxmin because this means that backend has
      // no snapshot currently. We hold a Share lock to avoid contention
      // with users taking snapshots.  That is not a problem because the
      // current xmin is always at least one higher than the latest
      // removed xid, so any new snapshot would never conflict with the
      // test here.
      if (limitXmin === 0 || pxmin !== 0 && !TransactionIdFollows(pxmin, limitXmin)) {
        const vxid = VirtualTransactionId.alloc();
        vxid.procNumber = proc.$m.getI32(proc.$o + 52 /* vxid.procNumber */), vxid.localTransactionId = proc.$m.getU32(proc.$o + 56 /* vxid.lxid */);
        if (vxid.localTransactionId !== 0) {
          setPlain(VirtualTransactionId.at(GetConflictingVirtualXIDs$vxids, count++), vxid, 8);
        }
      }
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  // add the terminator
  VirtualTransactionId.at(GetConflictingVirtualXIDs$vxids, count).procNumber = -1;
  VirtualTransactionId.at(GetConflictingVirtualXIDs$vxids, count).localTransactionId = InvalidLocalTransactionId;
  return GetConflictingVirtualXIDs$vxids;
}

/**
 * SignalRecoveryConflict -- signal that a process is blocking recovery
 *
 * The 'pid' is redundant with 'proc', but it acts as a cross-check to
 * detect process had exited and the PGPROC entry was reused for a different
 * process.
 *
 * Returns true if the process was signaled, or false if not found.
 */
export function SignalRecoveryConflict(proc: PGPROC, pid: number, reason: RecoveryConflictReason): boolean {
  let found: boolean = false;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
  // Kill the pid if it's still here. If not, that's what we wanted so
  // ignore any errors.
  if (proc.pid === pid) {
    pg_atomic_fetch_or_u32(proc.pendingRecoveryConflicts, 1 << reason >>> 0);
    // wake up the process
    SendProcSignal(pid, PROCSIG_RECOVERY_CONFLICT, (proc.$o - ProcGlobal.allProcs.$o) / 896 | 0);
    found = true;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  return found;
}

/**
 * SignalRecoveryConflictWithVirtualXID -- signal that a VXID is blocking recovery
 *
 * Like SignalRecoveryConflict, but the target is identified by VXID
 */
export function SignalRecoveryConflictWithVirtualXID(vxid: VirtualTransactionId, reason: RecoveryConflictReason): boolean {
  const arrayP: ProcArrayStruct = procArray;
  let index: number = 0;
  let pid: number = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
  for (index = 0; index < arrayP.numProcs; index++) {
    const pgprocno: number = arrayP.pgprocnos$at(index);
    const proc: PGPROC = PGPROC.at(allProcs, pgprocno);
    const procvxid = VirtualTransactionId.alloc();
    procvxid.procNumber = proc.$m.getI32(proc.$o + 52 /* vxid.procNumber */), procvxid.localTransactionId = proc.$m.getU32(proc.$o + 56 /* vxid.lxid */);
    if (procvxid.procNumber === vxid.procNumber && procvxid.localTransactionId === vxid.localTransactionId) {
      pid = proc.pid;
      if (pid !== 0) {
        pg_atomic_fetch_or_u32(proc.pendingRecoveryConflicts, 1 << reason >>> 0);
        // Kill the pid if it's still here. If not, that's what we
        // wanted so ignore any errors.
        SendProcSignal(pid, PROCSIG_RECOVERY_CONFLICT, vxid.procNumber);
      }
      break;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  return pid !== 0;
}

/**
 * SignalRecoveryConflictWithDatabase -- signal backends using specified database
 *
 * Like SignalRecoveryConflict, but signals all backends using the database.
 */
export function SignalRecoveryConflictWithDatabase(databaseid: Oid, reason: RecoveryConflictReason): void {
  const arrayP: ProcArrayStruct = procArray;
  let index: number = 0;
  // tell all backends to die
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
  for (index = 0; index < arrayP.numProcs; index++) {
    const pgprocno: number = arrayP.pgprocnos$at(index);
    const proc: PGPROC = PGPROC.at(allProcs, pgprocno);
    if (databaseid === InvalidOid || proc.databaseId === databaseid) {
      let pid: number = 0;
      const procvxid = VirtualTransactionId.alloc();
      procvxid.procNumber = proc.$m.getI32(proc.$o + 52 /* vxid.procNumber */), procvxid.localTransactionId = proc.$m.getU32(proc.$o + 56 /* vxid.lxid */);
      pid = proc.pid;
      if (pid !== 0) {
        pg_atomic_fetch_or_u32(proc.pendingRecoveryConflicts, 1 << reason >>> 0);
        // Kill the pid if it's still here. If not, that's what we
        // wanted so ignore any errors.
        SendProcSignal(pid, PROCSIG_RECOVERY_CONFLICT, procvxid.procNumber);
      }
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
}

/**
 * MinimumActiveBackends --- count backends (other than myself) that are
 *   in active transactions.  Return true if the count exceeds the
 *   minimum threshold passed.  This is used as a heuristic to decide if
 *   a pre-XLOG-flush delay is worthwhile during commit.
 *
 * Do not count backends that are blocked waiting for locks, since they are
 * not going to get to run until someone else commits.
 */
export function MinimumActiveBackends(min: number): boolean {
  const arrayP: ProcArrayStruct = procArray;
  let count: number = 0;
  let index: number = 0;
  // Quick short-circuit if no minimum is specified
  if (min === 0) {
    return true;
  }
  // Note: for speed, we don't acquire ProcArrayLock.  This is a little bit
  // bogus, but since we are only testing fields for zero or nonzero, it
  // should be OK.  The result is only used for heuristic purposes anyway...
  for (index = 0; index < arrayP.numProcs; index++) {
    const pgprocno: number = arrayP.pgprocnos$at(index);
    const proc: PGPROC = PGPROC.at(allProcs, pgprocno);
    // Since we're not holding a lock, need to be prepared to deal with
    // garbage, as someone could have incremented numProcs but not yet
    // filled the structure.
    //
    // If someone just decremented numProcs, 'proc' could also point to a
    // PGPROC entry that's no longer in the array. It still points to a
    // PGPROC struct, though, because freed PGPROC entries just go to the
    // free list and are recycled. Its contents are nonsense in that case,
    // but that's acceptable for this function.
    if (pgprocno === -1) {
      continue;
    }
    // do not count deleted entries
    if (samePtr(proc, MyProc)) {
      continue;
    }
    // do not count myself
    if (proc.xid === InvalidTransactionId) {
      continue;
    }
    // do not count if no XID assigned
    if (proc.pid === 0) {
      continue;
    }
    // do not count prepared xacts
    if (proc.waitLock !== null) {
      continue;
    }
    // do not count if blocked on a lock
    count++;
    if (count >= min) {
      break;
    }
  }
  return count >= min;
}

/** CountDBBackends --- count backends that are using specified database */
export function CountDBBackends(databaseid: Oid): number {
  const arrayP: ProcArrayStruct = procArray;
  let count: number = 0;
  let index: number = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
  for (index = 0; index < arrayP.numProcs; index++) {
    const pgprocno: number = arrayP.pgprocnos$at(index);
    const proc: PGPROC = PGPROC.at(allProcs, pgprocno);
    if (proc.pid === 0) {
      continue;
    }
    // do not count prepared xacts
    if (databaseid === 0 || proc.databaseId === databaseid) {
      count++;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  return count;
}

/** CountDBConnections --- counts database backends (only regular backends) */
export function CountDBConnections(databaseid: Oid): number {
  const arrayP: ProcArrayStruct = procArray;
  let count: number = 0;
  let index: number = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
  for (index = 0; index < arrayP.numProcs; index++) {
    const pgprocno: number = arrayP.pgprocnos$at(index);
    const proc: PGPROC = PGPROC.at(allProcs, pgprocno);
    if (proc.pid === 0) {
      continue;
    }
    // do not count prepared xacts
    if (proc.backendType !== B_BACKEND) {
      continue;
    }
    // count only regular backend processes
    if (databaseid === 0 || proc.databaseId === databaseid) {
      count++;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  return count;
}

/**
 * CountUserBackends --- count backends that are used by specified user
 * (only regular backends, not any type of background worker)
 */
export function CountUserBackends(roleid: Oid): number {
  const arrayP: ProcArrayStruct = procArray;
  let count: number = 0;
  let index: number = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
  for (index = 0; index < arrayP.numProcs; index++) {
    const pgprocno: number = arrayP.pgprocnos$at(index);
    const proc: PGPROC = PGPROC.at(allProcs, pgprocno);
    if (proc.pid === 0) {
      continue;
    }
    // do not count prepared xacts
    if (proc.backendType !== B_BACKEND) {
      continue;
    }
    // count only regular backend processes
    if (proc.roleId === roleid) {
      count++;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  return count;
}

/**
 * CountOtherDBBackends -- check for other backends running in the given DB
 *
 * If there are other backends in the DB, we will wait a maximum of 5 seconds
 * for them to exit (or 0.3s for testing purposes).  Autovacuum backends are
 * encouraged to exit early by sending them SIGTERM, but normal user backends
 * are just waited for.  If background workers connected to this database are
 * marked as interruptible, they are terminated.
 *
 * The current backend is always ignored; it is caller's responsibility to
 * check whether the current backend uses the given DB, if it's important.
 *
 * Returns true if there are (still) other backends in the DB, false if not.
 * Also, *nbackends and *nprepared are set to the number of other backends
 * and prepared transactions in the DB, respectively.
 *
 * This function is used to interlock DROP DATABASE and related commands
 * against there being any active backends in the target DB --- dropping the
 * DB while active backends remain would be a Bad Thing.  Note that we cannot
 * detect here the possibility of a newly-started backend that is trying to
 * connect to the doomed database, so additional interlocking is needed during
 * backend startup.  The caller should normally hold an exclusive lock on the
 * target DB before calling this, which is one reason we mustn't wait
 * indefinitely.
 */
export function CountOtherDBBackends(databaseId: Oid, nbackends: Arr<number>, nprepared: Arr<number>): boolean {
  const arrayP: ProcArrayStruct = procArray;
  // max autovacs to SIGTERM per iteration
  // Retry up to 50 times with 100ms between attempts (max 5s total). Can be
  // reduced to 3 attempts (max 0.3s total) to speed up tests.
  let ntries: number = 50;
  if (testing && IsInjectionPointAttached($("procarray-reduce-count"))) {
    ntries = 3;
  }
  const autovac_pids = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let tries: number = 0; tries < ntries; tries++) {
    let nautovacs: number = 0;
    let found: boolean = false;
    let index: number = 0;
    CHECK_FOR_INTERRUPTS();
    nbackends[0] = nprepared[0] = 0;
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
    for (index = 0; index < arrayP.numProcs; index++) {
      const pgprocno: number = arrayP.pgprocnos$at(index);
      const proc: PGPROC = PGPROC.at(allProcs, pgprocno);
      const statusFlags: number = ProcGlobal.statusFlags.$u8(index);
      if (proc.databaseId !== databaseId) {
        continue;
      }
      if (samePtr(proc, MyProc)) {
        continue;
      }
      found = true;
      if (proc.pid === 0) {
        nprepared[0]++;
      } else {
        nbackends[0]++;
        if ((statusFlags & PROC_IS_AUTOVACUUM) !== 0 && nautovacs < MAXAUTOVACPIDS) {
          autovac_pids[nautovacs++] = proc.pid;
        }
      }
    }
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
    if (!found) {
      return false; // no conflicting backends, so done
    }
    // Send SIGTERM to any conflicting autovacuums before sleeping. We
    // postpone this step until after the loop because we don't want to
    // hold ProcArrayLock while issuing kill(). We have no idea what might
    // block kill() inside the kernel...
    for (index = 0; index < nautovacs; index++) {
      kill(autovac_pids[index], SIGTERM); // ignore any error
    }
    // Terminate all background workers for this database, if they have
    // requested it (BGWORKER_INTERRUPTIBLE).
    TerminateBackgroundWorkersForDatabase(databaseId);
    // sleep, then try again
    pg_usleep(100000); // 100ms
  }
  return true; // timed out, still conflicts
}

/**
 * Terminate existing connections to the specified database. This routine
 * is used by the DROP DATABASE command when user has asked to forcefully
 * drop the database.
 *
 * The current backend is always ignored; it is caller's responsibility to
 * check whether the current backend uses the given DB, if it's important.
 *
 * If the target database has a prepared transaction or permissions checks
 * fail for a connection, this fails without terminating anything.
 */
export function TerminateOtherDBBackends(databaseId: Oid): void {
  const arrayP: ProcArrayStruct = procArray;
  let pids: List = null;
  let nprepared: number = 0;
  let i: number = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
  for (i = 0; i < procArray.numProcs; i++) {
    const pgprocno: number = arrayP.pgprocnos$at(i);
    const proc: PGPROC = PGPROC.at(allProcs, pgprocno);
    if (proc.databaseId !== databaseId) {
      continue;
    }
    if (samePtr(proc, MyProc)) {
      continue;
    }
    if (proc.pid !== 0) {
      pids = lappend_int(pids, proc.pid);
    } else {
      nprepared++;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  if (nprepared > 0) {
    throw ereport(21, $c, 3868, 'TerminateOtherDBBackends')(errcode(100663621), errmsg("database \"%s\" is being used by prepared transactions", get_database_name(databaseId)), errdetail_plural($("There is %d prepared transaction using the database."), $("There are %d prepared transactions using the database."), nprepared, nprepared));
  }
  if (pids) {
    let lc: ListCell = null;
    // Permissions checks relax the pg_terminate_backend checks in two
    // ways, both by omitting the !OidIsValid(proc->roleId) check:
    //
    // - Accept terminating autovacuum workers and the parallel workers
    // launched by them, since DROP DATABASE without FORCE terminates
    // them.
    //
    // - Accept terminating bgworkers.  For bgworker authors, it's
    // convenient to be able to recommend FORCE if a worker is blocking
    // DROP DATABASE unexpectedly.
    //
    // Unlike pg_terminate_backend, we don't raise some warnings - like
    // "PID %d is not a PostgreSQL server process", because for us already
    // finished session is not a problem.
    for (let lc__state = { l: pids, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const pid: number = lc.int_value;
      const proc: PGPROC = BackendPidGetProc(pid);
      if (proc !== null) {
        const leader: PGPROC = proc.lockGroupLeader;
        let roleId: Oid = proc.roleId;
        // An autovacuum worker and a bgworker with no user name
        // advertise no role in PGPROC and run as the bootstrap
        // superuser (see InitializeSessionUserIdStandalone()
        // callsites in postinit.c). The parallel workers they launch
        // inherit the same superuser and advertise it in their
        // PGPROC. Accept such parallel workers for terminating as
        // well.
        if (leader !== null && !samePtr(leader, proc) && leader.roleId === 0) {
          roleId = leader.roleId;
        }
        if (superuser_arg(roleId) && !superuser()) {
          throw ereport(21, $c, 3921, 'TerminateOtherDBBackends')(errcode(16797828), errmsg("permission denied to terminate process"), errdetail("Only roles with the %s attribute may terminate processes of roles with the %s attribute.", "SUPERUSER", "SUPERUSER"));
        }
        if (!has_privs_of_role(GetUserId(), roleId) && !has_privs_of_role(GetUserId(), ROLE_PG_SIGNAL_BACKEND)) {
          throw ereport(21, $c, 3929, 'TerminateOtherDBBackends')(errcode(16797828), errmsg("permission denied to terminate process"), errdetail("Only roles with privileges of the role whose process is being terminated or with privileges of the \"%s\" role may terminate this process.", "pg_signal_backend"));
        }
      }
    }
    // There's a race condition here: once we release the ProcArrayLock,
    // it's possible for the session to exit before we issue kill.  That
    // race condition possibility seems too unlikely to worry about.  See
    // pg_signal_backend.
    for (let lc__state = { l: pids, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const pid: number = lc.int_value;
      const proc: PGPROC = BackendPidGetProc(pid);
      if (proc !== null) {
        // If we have setsid(), signal the backend's whole process
        // group
        kill(-pid, SIGTERM);
      }
    }
  }
}

/**
 * ProcArraySetReplicationSlotXmin
 *
 * Install limits to future computations of the xmin horizon to prevent vacuum
 * and HOT pruning from removing affected rows still needed by clients with
 * replication slots.
 */
export function ProcArraySetReplicationSlotXmin(xmin: TransactionId, catalog_xmin: TransactionId, already_locked: boolean): void {
  if (!already_locked) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
  }
  procArray.replication_slot_xmin = xmin;
  procArray.replication_slot_catalog_xmin = catalog_xmin;
  if (!already_locked) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  }
  elog(14, $c, 3986, 'ProcArraySetReplicationSlotXmin')?.("xmin required by slots: data %u, catalog %u", xmin, catalog_xmin);
}

/**
 * ProcArrayGetReplicationSlotXmin
 *
 * Return the current slot xmin limits. That's useful to be able to remove
 * data that's older than those limits.
 */
export function ProcArrayGetReplicationSlotXmin(xmin: Arr<TransactionId>, catalog_xmin: Arr<TransactionId>): void {
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
  if (xmin !== null) {
    xmin[0] = procArray.replication_slot_xmin;
  }
  if (catalog_xmin !== null) {
    catalog_xmin[0] = procArray.replication_slot_catalog_xmin;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
}

/**
 * XidCacheRemoveRunningXids
 *
 * Remove a bunch of TransactionIds from the list of known-running
 * subtransactions for my backend.  Both the specified xid and those in
 * the xids[] array (of length nxids) are removed from the subxids cache.
 * latestXid must be the latest XID among the group.
 */
export function XidCacheRemoveRunningXids(xid: TransactionId, nxids: number, xids: Arr<TransactionId>, latestXid: TransactionId): void {
  let i: number = 0;
  let j: number = 0;
  let mysubxidstat: XidCacheStatus = null;
  // We must hold ProcArrayLock exclusively in order to remove transactions
  // from the PGPROC array.  (See src/backend/access/transam/README.)  It's
  // possible this could be relaxed since we know this routine is only used
  // to abort subtransactions, but pending closer analysis we'd best be
  // conservative.
  //
  // Note that we do not have to be careful about memory ordering of our own
  // reads wrt. GetNewTransactionId() here - only this process can modify
  // relevant fields of MyProc/ProcGlobal->xids[].  But we do have to be
  // careful about our own writes being well ordered.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
  mysubxidstat = XidCacheStatus.at(ProcGlobal.subxidStates, MyProc.pgxactoff);
  // Under normal circumstances xid and xids[] will be in increasing order,
  // as will be the entries in subxids.  Scan backwards to avoid O(N^2)
  // behavior when removing a lot of xids.
  for (i = nxids - 1; i >= 0; i--) {
    const anxid: TransactionId = xids[i];
    for (j = MyProc.$m.getU8(MyProc.$o + 68 /* subxidStatus.count */) - 1; j >= 0; j--) {
      if (MyProc.subxids.xids$at(j) === anxid) {
        MyProc.subxids.xids$put(j, MyProc.subxids.xids$at(MyProc.$m.getU8(MyProc.$o + 68 /* subxidStatus.count */) - 1));
        pg_write_barrier();
        mysubxidstat.count = mysubxidstat.count - 1;
        MyProc.$m.setU8(MyProc.$o + 68 /* subxidStatus.count */, MyProc.$m.getU8(MyProc.$o + 68 /* subxidStatus.count */) - 1);
        break;
      }
    }
    // Ordinarily we should have found it, unless the cache has
    // overflowed. However it's also possible for this routine to be
    // invoked multiple times for the same subtransaction, in case of an
    // error during AbortSubTransaction.  So instead of Assert, emit a
    // debug warning.
    if (j < 0 && !MyProc.$m.getBool(MyProc.$o + 69 /* subxidStatus.overflowed */)) {
      elog(19, $c, 4075, 'XidCacheRemoveRunningXids')?.("did not find subXID %u in MyProc", anxid);
    }
  }
  for (j = MyProc.$m.getU8(MyProc.$o + 68 /* subxidStatus.count */) - 1; j >= 0; j--) {
    if (MyProc.subxids.xids$at(j) === xid) {
      MyProc.subxids.xids$put(j, MyProc.subxids.xids$at(MyProc.$m.getU8(MyProc.$o + 68 /* subxidStatus.count */) - 1));
      pg_write_barrier();
      mysubxidstat.count = mysubxidstat.count - 1;
      MyProc.$m.setU8(MyProc.$o + 68 /* subxidStatus.count */, MyProc.$m.getU8(MyProc.$o + 68 /* subxidStatus.count */) - 1);
      break;
    }
  }
  // Ordinarily we should have found it, unless the cache has overflowed
  if (j < 0 && !MyProc.$m.getBool(MyProc.$o + 69 /* subxidStatus.overflowed */)) {
    elog(19, $c, 4091, 'XidCacheRemoveRunningXids')?.("did not find subXID %u in MyProc", xid);
  }
  // Also advance global latestCompletedXid while holding the lock
  MaintainLatestCompletedXid(latestXid);
  // ... and xactCompletionCount
  TransamVariables.xactCompletionCount++;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
}

// XIDCACHE_DEBUG

/**
 * If rel != NULL, return test state appropriate for relation, otherwise
 * return state usable for all relations.  The latter may consider XIDs as
 * not-yet-visible-to-everyone that a state for a specific relation would
 * already consider visible-to-everyone.
 *
 * This needs to be called while a snapshot is active or registered, otherwise
 * there are wraparound and other dangers.
 *
 * See comment for GlobalVisState for details.
 */
export function GlobalVisTestFor(rel: RelationData): GlobalVisState {
  let state_: GlobalVisState = null;
  // XXX: we should assert that a snapshot is pushed or registered
  switch (GlobalVisHorizonKindForRel(rel)) {
    case VISHORIZON_SHARED:
      state_ = GlobalVisSharedRels;
      break;
    case VISHORIZON_CATALOG:
      state_ = GlobalVisCatalogRels;
      break;
    case VISHORIZON_DATA:
      state_ = GlobalVisDataRels;
      break;
    case VISHORIZON_TEMP:
      state_ = GlobalVisTempRels;
      break;
  }
  return state_;
}

/**
 * Return true if it's worth updating the accurate maybe_needed boundary.
 *
 * As it is somewhat expensive to determine xmin horizons, we don't want to
 * repeatedly do so when there is a low likelihood of it being beneficial.
 *
 * The current heuristic is that we update only if RecentXmin has changed
 * since the last update. If the oldest currently running transaction has not
 * finished, it is unlikely that recomputing the horizon would be useful.
 */
export function GlobalVisTestShouldUpdate(state_: GlobalVisState): boolean {
  // hasn't been updated yet
  if (ComputeXidHorizonsResultLastXmin === 0) {
    return true;
  }
  // If the maybe_needed/definitely_needed boundaries are the same, it's
  // unlikely to be beneficial to refresh boundaries.
  if (state_.maybe_needed.value >= state_.definitely_needed.value) {
    return false;
  }
  // does the last snapshot built have a different xmin?
  return RecentXmin !== ComputeXidHorizonsResultLastXmin;
}

export function GlobalVisUpdateApply(horizons: ComputeXidHorizonsResult): void {
  setPlain(GlobalVisSharedRels.maybe_needed, FullXidRelativeTo(setPlain(FullTransactionId.alloc(), horizons.latest_completed, 8), horizons.shared_oldest_nonremovable), 8);
  setPlain(GlobalVisCatalogRels.maybe_needed, FullXidRelativeTo(setPlain(FullTransactionId.alloc(), horizons.latest_completed, 8), horizons.catalog_oldest_nonremovable), 8);
  setPlain(GlobalVisDataRels.maybe_needed, FullXidRelativeTo(setPlain(FullTransactionId.alloc(), horizons.latest_completed, 8), horizons.data_oldest_nonremovable), 8);
  setPlain(GlobalVisTempRels.maybe_needed, FullXidRelativeTo(setPlain(FullTransactionId.alloc(), horizons.latest_completed, 8), horizons.temp_oldest_nonremovable), 8);
  // In longer running transactions it's possible that transactions we
  // previously needed to treat as running aren't around anymore. So update
  // definitely_needed to not be earlier than maybe_needed.
  setPlain(GlobalVisSharedRels.definitely_needed, FullTransactionIdNewer(setPlain(FullTransactionId.alloc(), GlobalVisSharedRels.maybe_needed, 8), setPlain(FullTransactionId.alloc(), GlobalVisSharedRels.definitely_needed, 8)), 8);
  setPlain(GlobalVisCatalogRels.definitely_needed, FullTransactionIdNewer(setPlain(FullTransactionId.alloc(), GlobalVisCatalogRels.maybe_needed, 8), setPlain(FullTransactionId.alloc(), GlobalVisCatalogRels.definitely_needed, 8)), 8);
  setPlain(GlobalVisDataRels.definitely_needed, FullTransactionIdNewer(setPlain(FullTransactionId.alloc(), GlobalVisDataRels.maybe_needed, 8), setPlain(FullTransactionId.alloc(), GlobalVisDataRels.definitely_needed, 8)), 8);
  setPlain(GlobalVisTempRels.definitely_needed, GlobalVisTempRels.maybe_needed, 8);
  ComputeXidHorizonsResultLastXmin = RecentXmin;
}

/**
 * Update boundaries in GlobalVis{Shared,Catalog, Data}Rels
 * using ComputeXidHorizons().
 */
export function GlobalVisUpdate(): void {
  const horizons = new ComputeXidHorizonsResult();
  // updates the horizons as a side-effect
  ComputeXidHorizons(horizons);
}

/**
 * Return true if no snapshot still considers fxid to be running.
 *
 * The state passed needs to have been initialized for the relation fxid is
 * from (NULL is also OK), otherwise the result may not be correct.
 *
 * If allow_update is false, the GlobalVisState boundaries will not be updated
 * even if it would otherwise be beneficial. This is useful for callers that
 * do not want GlobalVisState to advance at all, for example because they need
 * a conservative answer based on the current boundaries.
 *
 * See comment for GlobalVisState for details.
 */
export function GlobalVisTestIsRemovableFullXid(state_: GlobalVisState, fxid: FullTransactionId, allow_update: boolean): boolean {
  // If fxid is older than maybe_needed bound, it definitely is visible to
  // everyone.
  if (fxid.value < state_.maybe_needed.value) {
    return true;
  }
  // If fxid is >= definitely_needed bound, it is very likely to still be
  // considered running.
  if (fxid.value >= state_.definitely_needed.value) {
    return false;
  }
  // fxid is between maybe_needed and definitely_needed, i.e. there might or
  // might not exist a snapshot considering fxid running. If it makes sense,
  // update boundaries and recheck.
  if (allow_update && GlobalVisTestShouldUpdate(state_)) {
    GlobalVisUpdate();
    return fxid.value < state_.maybe_needed.value;
  } else {
    return false;
  }
}

/**
 * Wrapper around GlobalVisTestIsRemovableFullXid() for 32bit xids.
 *
 * It is crucial that this only gets called for xids from a source that
 * protects against xid wraparounds (e.g. from a table and thus protected by
 * relfrozenxid).
 */
export function GlobalVisTestIsRemovableXid(state_: GlobalVisState, xid: TransactionId, allow_update: boolean): boolean {
  let fxid = FullTransactionId.alloc();
  // Convert 32 bit argument to FullTransactionId. We can do so safely
  // because we know the xid has to, at the very least, be between
  // [oldestXid, nextXid), i.e. within 2 billion of xid. To avoid taking a
  // lock to determine either, we can just compare with
  // state->definitely_needed, which was based on those value at the time
  // the current snapshot was built.
  setPlain(fxid, FullXidRelativeTo(setPlain(FullTransactionId.alloc(), state_.definitely_needed, 8), xid), 8);
  return GlobalVisTestIsRemovableFullXid(state_, setPlain(FullTransactionId.alloc(), fxid, 8), allow_update);
}

/**
 * Wrapper around GlobalVisTestIsRemovableXid() for use when examining live
 * tuples. Returns true if the given XID may be considered running by at least
 * one snapshot.
 *
 * This function alone is insufficient to determine tuple visibility; callers
 * must also consider the XID's commit status. Its purpose is purely semantic:
 * when applied to live tuples, GlobalVisTestIsRemovableXid() is checking
 * whether the inserting transaction is still considered running, not whether
 * the tuple is removable. Live tuples are, by definition, not removable, but
 * the snapshot criteria for "transaction still running" are identical to
 * those used for removal XIDs.
 *
 * If allow_update is true, the GlobalVisState boundaries may be updated. If
 * it is false, they definitely will not be updated.
 *
 * See the comment above GlobalVisTestIsRemovable[Full]Xid() for details on
 * the required preconditions for calling this function.
 */
export function GlobalVisTestXidConsideredRunning(state_: GlobalVisState, xid: TransactionId, allow_update: boolean): boolean {
  return !GlobalVisTestIsRemovableXid(state_, xid, allow_update);
}

/**
 * Convenience wrapper around GlobalVisTestFor() and
 * GlobalVisTestIsRemovableFullXid(), see their comments.
 */
export function GlobalVisCheckRemovableFullXid(rel: RelationData, fxid: FullTransactionId): boolean {
  let state_: GlobalVisState = null;
  state_ = GlobalVisTestFor(rel);
  return GlobalVisTestIsRemovableFullXid(state_, setPlain(FullTransactionId.alloc(), fxid, 8), true);
}

/**
 * Convenience wrapper around GlobalVisTestFor() and
 * GlobalVisTestIsRemovableXid(), see their comments.
 */
export function GlobalVisCheckRemovableXid(rel: RelationData, xid: TransactionId): boolean {
  let state_: GlobalVisState = null;
  state_ = GlobalVisTestFor(rel);
  return GlobalVisTestIsRemovableXid(state_, xid, true);
}

/**
 * Convert a 32 bit transaction id into 64 bit transaction id, by assuming it
 * is within MaxTransactionId / 2 of XidFromFullTransactionId(rel).
 *
 * Be very careful about when to use this function. It can only safely be used
 * when there is a guarantee that xid is within MaxTransactionId / 2 xids of
 * rel. That e.g. can be guaranteed if the caller assures a snapshot is
 * held by the backend and xid is from a table (where vacuum/freezing ensures
 * the xid has to be within that range), or if xid is from the procarray and
 * prevents xid wraparound that way.
 */
export function FullXidRelativeTo(rel: FullTransactionId, xid: TransactionId): FullTransactionId {
  const rel_xid: TransactionId = Number(BigInt.asUintN(32, rel.value));
  // not guaranteed to find issues, but likely to catch mistakes
  return FullTransactionIdFromU64(BigInt.asUintN(64, rel.value + BigInt.asUintN(64, BigInt((xid - rel_xid) >>> 0 | 0))));
}

// KnownAssignedTransactionIds sub-module

// In Hot Standby mode, we maintain a list of transactions that are (or were)
// running on the primary at the current point in WAL.  These XIDs must be
// treated as running by standby transactions, even though they are not in
// the standby server's PGPROC array.
//
// We record all XIDs that we know have been assigned.  That includes all the
// XIDs seen in WAL records, plus all unobserved XIDs that we can deduce have
// been assigned.  We can deduce the existence of unobserved XIDs because we
// know XIDs are assigned in sequence, with no gaps.  The KnownAssignedXids
// list expands as new XIDs are observed or inferred, and contracts when
// transaction completion records arrive.
//
// During hot standby we do not fret too much about the distinction between
// top-level XIDs and subtransaction XIDs. We store both together in the
// KnownAssignedXids list.  In backends, this is copied into snapshots in
// GetSnapshotData(), taking advantage of the fact that XidInMVCCSnapshot()
// doesn't care about the distinction either.  Subtransaction XIDs are
// effectively treated as top-level XIDs and in the typical case pg_subtrans
// links are *not* maintained (which does not affect visibility).
//
// We have room in KnownAssignedXids and in snapshots to hold maxProcs *
// (1 + PGPROC_MAX_CACHED_SUBXIDS) XIDs, so every primary transaction must
// report its subtransaction XIDs in a WAL XLOG_XACT_ASSIGNMENT record at
// least every PGPROC_MAX_CACHED_SUBXIDS.  When we receive one of these
// records, we mark the subXIDs as children of the top XID in pg_subtrans,
// and then remove them from KnownAssignedXids.  This prevents overflow of
// KnownAssignedXids and snapshots, at the cost that status checks for these
// subXIDs will take a slower path through TransactionIdIsInProgress().
// This means that KnownAssignedXids is not necessarily complete for subXIDs,
// though it should be complete for top-level XIDs; this is the same situation
// that holds with respect to the PGPROC entries in normal running.
//
// When we throw away subXIDs from KnownAssignedXids, we need to keep track of
// that, similarly to tracking overflow of a PGPROC's subxids array.  We do
// that by remembering the lastOverflowedXid, ie the last thrown-away subXID.
// As long as that is within the range of interesting XIDs, we have to assume
// that subXIDs are missing from snapshots.  (Note that subXID overflow occurs
// on primary when 65th subXID arrives, whereas on standby it occurs when 64th
// subXID arrives - that is not an error.)
//
// Should a backend on primary somehow disappear before it can write an abort
// record, then we just leave those XIDs in KnownAssignedXids. They actually
// aborted but we think they were running; the distinction is irrelevant
// because either way any changes done by the transaction are not visible to
// backends in the standby.  We prune KnownAssignedXids when
// XLOG_RUNNING_XACTS arrives, to forestall possible overflow of the
// array due to such dead XIDs.

/**
 * RecordKnownAssignedTransactionIds
 *   Record the given XID in KnownAssignedXids, as well as any preceding
 *   unobserved XIDs.
 *
 * RecordKnownAssignedTransactionIds() should be run for *every* WAL record
 * associated with a transaction. Must be called for each record after we
 * have executed StartupCLOG() et al, since we must ExtendCLOG() etc..
 *
 * Called during recovery in analogy with and in place of GetNewTransactionId()
 */
export function RecordKnownAssignedTransactionIds(xid: TransactionId): void {
  elog(11, $c, 4471, 'RecordKnownAssignedTransactionIds')?.("record known xact %u latestObservedXid %u", xid, latestObservedXid);
  // When a newly observed xid arrives, it is frequently the case that it is
  // *not* the next xid in sequence. When this occurs, we must treat the
  // intervening xids as running also.
  if (TransactionIdFollows(xid, latestObservedXid)) {
    let next_expected_xid: TransactionId = 0;
    // Extend subtrans like we do in GetNewTransactionId() during normal
    // operation using individual extend steps. Note that we do not need
    // to extend clog since its extensions are WAL logged.
    //
    // This part has to be done regardless of standbyState since we
    // immediately start assigning subtransactions to their toplevel
    // transactions.
    next_expected_xid = latestObservedXid;
    while (TransactionIdPrecedes(next_expected_xid, xid)) {
      next_expected_xid = (next_expected_xid + 1) >>> 0;
      if (next_expected_xid < 3) {
        next_expected_xid = 3;
      }
      ExtendSUBTRANS(next_expected_xid);
    }
    // If the KnownAssignedXids machinery isn't up yet, there's nothing
    // more to do since we don't track assigned xids yet.
    if (standbyState <= STANDBY_INITIALIZED) {
      latestObservedXid = xid;
      return;
    }
    // Add (latestObservedXid, xid] onto the KnownAssignedXids array.
    next_expected_xid = latestObservedXid;
    next_expected_xid = (next_expected_xid + 1) >>> 0;
    if (next_expected_xid < 3) {
      next_expected_xid = 3;
    }
    KnownAssignedXidsAdd(next_expected_xid, xid, false);
    // Now we can advance latestObservedXid
    latestObservedXid = xid;
    // TransamVariables->nextXid must be beyond any observed xid
    AdvanceNextFullTransactionIdPastXid(latestObservedXid);
  }
}

/**
 * ExpireTreeKnownAssignedTransactionIds
 *   Remove the given XIDs from KnownAssignedXids.
 *
 * Called during recovery in analogy with and in place of ProcArrayEndTransaction()
 */
export function ExpireTreeKnownAssignedTransactionIds(xid: TransactionId, nsubxids: number, subxids: Arr<TransactionId>, max_xid: TransactionId): void {
  // Uses same locking as transaction commit
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
  KnownAssignedXidsRemoveTree(xid, nsubxids, subxids);
  // As in ProcArrayEndTransaction, advance latestCompletedXid
  MaintainLatestCompletedXidRecovery(max_xid);
  // ... and xactCompletionCount
  TransamVariables.xactCompletionCount++;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
}

/**
 * ExpireAllKnownAssignedTransactionIds
 *   Remove all entries in KnownAssignedXids and reset lastOverflowedXid.
 */
export function ExpireAllKnownAssignedTransactionIds(): void {
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
  KnownAssignedXidsRemovePreceding(InvalidTransactionId);
  // Reset latestCompletedXid to nextXid - 1
  let latestXid = FullTransactionId.alloc();
  setPlain(latestXid, TransamVariables.nextXid, 8);
  FullTransactionIdRetreat(latestXid);
  setPlain(TransamVariables.latestCompletedXid, latestXid, 8);
  // Any transactions that were in-progress were effectively aborted, so
  // advance xactCompletionCount.
  TransamVariables.xactCompletionCount++;
  // Reset lastOverflowedXid.  Currently, lastOverflowedXid has no use after
  // the call of this function.  But do this for unification with what
  // ExpireOldKnownAssignedTransactionIds() do.
  procArray.lastOverflowedXid = InvalidTransactionId;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
}

/**
 * ExpireOldKnownAssignedTransactionIds
 *   Remove KnownAssignedXids entries preceding the given XID and
 *   potentially reset lastOverflowedXid.
 */
export function ExpireOldKnownAssignedTransactionIds(xid: TransactionId): void {
  let latestXid: TransactionId = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
  // As in ProcArrayEndTransaction, advance latestCompletedXid
  latestXid = xid;
  do {
    latestXid = (latestXid - 1) >>> 0;
  } while (latestXid < 3);
  MaintainLatestCompletedXidRecovery(latestXid);
  // ... and xactCompletionCount
  TransamVariables.xactCompletionCount++;
  // Reset lastOverflowedXid if we know all transactions that have been
  // possibly running are being gone.  Not doing so could cause an incorrect
  // lastOverflowedXid value, which makes extra snapshots be marked as
  // suboverflowed.
  if (TransactionIdPrecedes(procArray.lastOverflowedXid, xid)) {
    procArray.lastOverflowedXid = InvalidTransactionId;
  }
  KnownAssignedXidsRemovePreceding(xid);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
}

/**
 * KnownAssignedTransactionIdsIdleMaintenance
 *   Opportunistically do maintenance work when the startup process
 *   is about to go idle.
 */
export function KnownAssignedTransactionIdsIdleMaintenance(): void {
  KnownAssignedXidsCompress(KAX_STARTUP_PROCESS_IDLE, false);
}

// Private module functions to manipulate KnownAssignedXids
//
// There are 5 main uses of the KnownAssignedXids data structure:
//
// * backends taking snapshots - all valid XIDs need to be copied out
// * backends seeking to determine presence of a specific XID
// * startup process adding new known-assigned XIDs
// * startup process removing specific XIDs as transactions end
// * startup process pruning array when special WAL records arrive
//
// This data structure is known to be a hot spot during Hot Standby, so we
// go to some lengths to make these operations as efficient and as concurrent
// as possible.
//
// The XIDs are stored in an array in sorted order --- TransactionIdPrecedes
// order, to be exact --- to allow binary search for specific XIDs.  Note:
// in general TransactionIdPrecedes would not provide a total order, but
// we know that the entries present at any instant should not extend across
// a large enough fraction of XID space to wrap around (the primary would
// shut down for fear of XID wrap long before that happens).  So it's OK to
// use TransactionIdPrecedes as a binary-search comparator.
//
// It's cheap to maintain the sortedness during insertions, since new known
// XIDs are always reported in XID order; we just append them at the right.
//
// To keep individual deletions cheap, we need to allow gaps in the array.
// This is implemented by marking array elements as valid or invalid using
// the parallel boolean array KnownAssignedXidsValid[].  A deletion is done
// by setting KnownAssignedXidsValid[i] to false, *without* clearing the
// XID entry itself.  This preserves the property that the XID entries are
// sorted, so we can do binary searches easily.  Periodically we compress
// out the unused entries; that's much cheaper than having to compress the
// array immediately on every deletion.
//
// The actually valid items in KnownAssignedXids[] and KnownAssignedXidsValid[]
// are those with indexes tail <= i < head; items outside this subscript range
// have unspecified contents.  When head reaches the end of the array, we
// force compression of unused entries rather than wrapping around, since
// allowing wraparound would greatly complicate the search logic.  We maintain
// an explicit tail pointer so that pruning of old XIDs can be done without
// immediately moving the array contents.  In most cases only a small fraction
// of the array contains valid entries at any instant.
//
// Although only the startup process can ever change the KnownAssignedXids
// data structure, we still need interlocking so that standby backends will
// not observe invalid intermediate states.  The convention is that backends
// must hold shared ProcArrayLock to examine the array.  To remove XIDs from
// the array, the startup process must hold ProcArrayLock exclusively, for
// the usual transactional reasons (compare commit/abort of a transaction
// during normal running).  Compressing unused entries out of the array
// likewise requires exclusive lock.  To add XIDs to the array, we just insert
// them into slots to the right of the head pointer and then advance the head
// pointer.  This doesn't require any lock at all, but on machines with weak
// memory ordering, we need to be careful that other processors see the array
// element changes before they see the head pointer change.  We handle this by
// using memory barriers when reading or writing the head/tail pointers (unless
// the caller holds ProcArrayLock exclusively).
//
// Algorithmic analysis:
//
// If we have a maximum of M slots, with N XIDs currently spread across
// S elements then we have N <= S <= M always.
//
// * Adding a new XID is O(1) and needs no lock (unless compression must
//   happen)
// * Compressing the array is O(S) and requires exclusive lock
// * Removing an XID is O(logS) and requires exclusive lock
// * Taking a snapshot is O(S) and requires shared lock
// * Checking for an XID is O(logS) and requires shared lock
//
// In comparison, using a hash table for KnownAssignedXids would mean that
// taking snapshots would be O(M). If we can maintain S << M then the
// sorted array technique will deliver significantly faster snapshots.
// If we try to keep S too small then we will spend too much time compressing,
// so there is an optimal point for any workload mix. We use a heuristic to
// decide when to compress the array, though trimming also helps reduce
// frequency of compressing. The heuristic requires us to track the number of
// currently valid XIDs in the array (N).  Except in special cases, we'll
// compress when S >= 2N.  Bounding S at 2N in turn bounds the time for
// taking a snapshot to be O(N), which it would have to be anyway.

/**
 * Compress KnownAssignedXids by shifting valid data down to the start of the
 * array, removing any gaps.
 *
 * A compression step is forced if "reason" is KAX_NO_SPACE, otherwise
 * we do it only if a heuristic indicates it's a good time to do it.
 *
 * Compression requires holding ProcArrayLock in exclusive mode.
 * Caller must pass haveLock = true if it already holds the lock.
 */
let KnownAssignedXidsCompress$transactionEndsCounter: number = 0;
let KnownAssignedXidsCompress$lastCompressTs: TimestampTz = 0n;

export function KnownAssignedXidsCompress(reason: number, haveLock: boolean): void {
  const pArray: ProcArrayStruct = procArray;
  let head: number = 0;
  let tail: number = 0;
  let nelements: number = 0;
  let compress_index: number = 0;
  let i: number = 0;
  // Counters for compression heuristics
  // Tuning constants
  // in transactions
  // in ms
  // Since only the startup process modifies the head/tail pointers, we
  // don't need a lock to read them here.
  head = pArray.headKnownAssignedXids;
  tail = pArray.tailKnownAssignedXids;
  nelements = head - tail;
  // If we can choose whether to compress, use a heuristic to avoid
  // compressing too often or not often enough.  "Compress" here simply
  // means moving the values to the beginning of the array, so it is not as
  // complex or costly as typical data compression algorithms.
  if (nelements === pArray.numKnownAssignedXids) {
    // When there are no gaps between head and tail, don't bother to
    // compress, except in the KAX_NO_SPACE case where we must compress to
    // create some space after the head.
    if (reason !== KAX_NO_SPACE) {
      return;
    }
  } else if (reason === KAX_TRANSACTION_END) {
    // Consider compressing only once every so many commits.  Frequency
    // determined by benchmarks.
    if (KnownAssignedXidsCompress$transactionEndsCounter++ % KAX_COMPRESS_FREQUENCY !== 0) {
      return;
    }
    // Furthermore, compress only if the used part of the array is less
    // than 50% full (see comments above).
    if (nelements < 2 * pArray.numKnownAssignedXids) {
      return;
    }
  } else if (reason === KAX_STARTUP_PROCESS_IDLE) {
    // We're about to go idle for lack of new WAL, so we might as well
    // compress.  But not too often, to avoid ProcArray lock contention
    // with readers.
    if (KnownAssignedXidsCompress$lastCompressTs !== 0n) {
      let compress_after: TimestampTz = 0n;
      compress_after = BigInt.asIntN(64, KnownAssignedXidsCompress$lastCompressTs + 1000000n);
      if (GetCurrentTimestamp() < compress_after) {
        return;
      }
    }
  }
  // Need to compress, so get the lock if we don't have it.
  if (!haveLock) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
  }
  // We compress the array by reading the valid values from tail to head,
  // re-aligning data to 0th element.
  compress_index = 0;
  for (i = tail; i < head; i++) {
    if (KnownAssignedXidsValid[i]) {
      KnownAssignedXids[compress_index] = KnownAssignedXids[i];
      KnownAssignedXidsValid[compress_index] = true;
      compress_index++;
    }
  }
  pArray.tailKnownAssignedXids = 0;
  pArray.headKnownAssignedXids = compress_index;
  if (!haveLock) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  }
  // Update timestamp for maintenance.  No need to hold lock for this.
  KnownAssignedXidsCompress$lastCompressTs = GetCurrentTimestamp();
}

/**
 * Add xids into KnownAssignedXids at the head of the array.
 *
 * xids from from_xid to to_xid, inclusive, are added to the array.
 *
 * If exclusive_lock is true then caller already holds ProcArrayLock in
 * exclusive mode, so we need no extra locking here.  Else caller holds no
 * lock, so we need to be sure we maintain sufficient interlocks against
 * concurrent readers.  (Only the startup process ever calls this, so no need
 * to worry about concurrent writers.)
 */
export function KnownAssignedXidsAdd(from_xid: TransactionId, to_xid: TransactionId, exclusive_lock: boolean): void {
  const pArray: ProcArrayStruct = procArray;
  let next_xid: TransactionId = 0;
  let head: number = 0;
  let tail: number = 0;
  let nxids: number = 0;
  let i: number = 0;
  // Calculate how many array slots we'll need.  Normally this is cheap; in
  // the unusual case where the XIDs cross the wrap point, we do it the hard
  // way.
  if (to_xid >= from_xid) {
    nxids = (((to_xid - from_xid) >>> 0) + 1) >>> 0 | 0;
  } else {
    nxids = 1;
    next_xid = from_xid;
    while (TransactionIdPrecedes(next_xid, to_xid)) {
      nxids++;
      next_xid = (next_xid + 1) >>> 0;
      if (next_xid < 3) {
        next_xid = 3;
      }
    }
  }
  // Since only the startup process modifies the head/tail pointers, we
  // don't need a lock to read them here.
  head = pArray.headKnownAssignedXids;
  tail = pArray.tailKnownAssignedXids;
  // Verify that insertions occur in TransactionId sequence.  Note that even
  // if the last existing element is marked invalid, it must still have a
  // correctly sequenced XID value.
  if (head > tail && TransactionIdFollowsOrEquals(KnownAssignedXids[head - 1], from_xid)) {
    KnownAssignedXidsDisplay(LOG);
    throw elog(21, $c, 4893, 'KnownAssignedXidsAdd')("out-of-order XID insertion in KnownAssignedXids");
  }
  // If our xids won't fit in the remaining space, compress out free space
  if (head + nxids > pArray.maxKnownAssignedXids) {
    KnownAssignedXidsCompress(KAX_NO_SPACE, exclusive_lock);
    head = pArray.headKnownAssignedXids;
    // note: we no longer care about the tail pointer
    // If it still won't fit then we're out of memory
    if (head + nxids > pArray.maxKnownAssignedXids) {
      throw elog(21, $c, 4910, 'KnownAssignedXidsAdd')("too many KnownAssignedXids");
    }
  }
  // Now we can insert the xids into the space starting at head
  next_xid = from_xid;
  for (i = 0; i < nxids; i++) {
    KnownAssignedXids[head] = next_xid;
    KnownAssignedXidsValid[head] = true;
    next_xid = (next_xid + 1) >>> 0;
    if (next_xid < 3) {
      next_xid = 3;
    }
    head++;
  }
  // Adjust count of number of valid entries
  pArray.numKnownAssignedXids += nxids;
  // Now update the head pointer.  We use a write barrier to ensure that
  // other processors see the above array updates before they see the head
  // pointer change.  The barrier isn't required if we're holding
  // ProcArrayLock exclusively.
  if (!exclusive_lock) {
    pg_write_barrier();
  }
  pArray.headKnownAssignedXids = head;
}

/**
 * KnownAssignedXidsSearch
 *
 * Searches KnownAssignedXids for a specific xid and optionally removes it.
 * Returns true if it was found, false if not.
 *
 * Caller must hold ProcArrayLock in shared or exclusive mode.
 * Exclusive lock must be held for remove = true.
 */
export function KnownAssignedXidsSearch(xid: TransactionId, remove: boolean): boolean {
  const pArray: ProcArrayStruct = procArray;
  let first: number = 0;
  let last: number = 0;
  let head: number = 0;
  let tail: number = 0;
  let result_index: number = -1;
  tail = pArray.tailKnownAssignedXids;
  head = pArray.headKnownAssignedXids;
  // Only the startup process removes entries, so we don't need the read
  // barrier in that case.
  if (!remove) {
    pg_read_barrier(); // pairs with KnownAssignedXidsAdd
  }
  // Standard binary search.  Note we can ignore the KnownAssignedXidsValid
  // array here, since even invalid entries will contain sorted XIDs.
  first = tail;
  last = head - 1;
  while (first <= last) {
    let mid_index: number = 0;
    let mid_xid: TransactionId = 0;
    mid_index = Math.trunc((first + last) / 2);
    mid_xid = KnownAssignedXids[mid_index];
    if (xid === mid_xid) {
      result_index = mid_index;
      break;
    } else if (TransactionIdPrecedes(xid, mid_xid)) {
      last = mid_index - 1;
    } else {
      first = mid_index + 1;
    }
  }
  if (result_index < 0) {
    return false; // not in array
  }
  if (!KnownAssignedXidsValid[result_index]) {
    return false; // in array, but invalid
  }
  if (remove) {
    KnownAssignedXidsValid[result_index] = false;
    pArray.numKnownAssignedXids--;
    // If we're removing the tail element then advance tail pointer over
    // any invalid elements.  This will speed future searches.
    if (result_index === tail) {
      tail++;
      while (tail < head && !KnownAssignedXidsValid[tail]) {
        tail++;
      }
      if (tail >= head) {
        // Array is empty, so we can reset both pointers
        pArray.headKnownAssignedXids = 0;
        pArray.tailKnownAssignedXids = 0;
      } else {
        pArray.tailKnownAssignedXids = tail;
      }
    }
  }
  return true;
}

/**
 * Is the specified XID present in KnownAssignedXids[]?
 *
 * Caller must hold ProcArrayLock in shared or exclusive mode.
 */
export function KnownAssignedXidExists(xid: TransactionId): boolean {
  return KnownAssignedXidsSearch(xid, false);
}

/**
 * Remove the specified XID from KnownAssignedXids[].
 *
 * Caller must hold ProcArrayLock in exclusive mode.
 */
export function KnownAssignedXidsRemove(xid: TransactionId): void {
  elog(11, $c, 5053, 'KnownAssignedXidsRemove')?.("remove KnownAssignedXid %u", xid);
  // Note: we cannot consider it an error to remove an XID that's not
  // present.  We intentionally remove subxact IDs while processing
  // XLOG_XACT_ASSIGNMENT, to avoid array overflow.  Then those XIDs will be
  // removed again when the top-level xact commits or aborts.
  //
  // It might be possible to track such XIDs to distinguish this case from
  // actual errors, but it would be complicated and probably not worth it.
  // So, just ignore the search result.
  KnownAssignedXidsSearch(xid, true);
}

/**
 * KnownAssignedXidsRemoveTree
 *   Remove xid (if it's not InvalidTransactionId) and all the subxids.
 *
 * Caller must hold ProcArrayLock in exclusive mode.
 */
export function KnownAssignedXidsRemoveTree(xid: TransactionId, nsubxids: number, subxids: Arr<TransactionId>): void {
  let i: number = 0;
  if (xid !== 0) {
    KnownAssignedXidsRemove(xid);
  }
  for (i = 0; i < nsubxids; i++) {
    KnownAssignedXidsRemove(subxids[i]);
  }
  // Opportunistically compress the array
  KnownAssignedXidsCompress(KAX_TRANSACTION_END, true);
}

/**
 * Prune KnownAssignedXids up to, but *not* including xid. If xid is invalid
 * then clear the whole table.
 *
 * Caller must hold ProcArrayLock in exclusive mode.
 */
export function KnownAssignedXidsRemovePreceding(removeXid: TransactionId): void {
  const pArray: ProcArrayStruct = procArray;
  let count: number = 0;
  let head: number = 0;
  let tail: number = 0;
  let i: number = 0;
  if (removeXid === 0) {
    elog(11, $c, 5107, 'KnownAssignedXidsRemovePreceding')?.("removing all KnownAssignedXids");
    pArray.numKnownAssignedXids = 0;
    pArray.headKnownAssignedXids = pArray.tailKnownAssignedXids = 0;
    return;
  }
  elog(11, $c, 5113, 'KnownAssignedXidsRemovePreceding')?.("prune KnownAssignedXids to %u", removeXid);
  // Mark entries invalid starting at the tail.  Since array is sorted, we
  // can stop as soon as we reach an entry >= removeXid.
  tail = pArray.tailKnownAssignedXids;
  head = pArray.headKnownAssignedXids;
  for (i = tail; i < head; i++) {
    if (KnownAssignedXidsValid[i]) {
      const knownXid: TransactionId = KnownAssignedXids[i];
      if (TransactionIdFollowsOrEquals(knownXid, removeXid)) {
        break;
      }
      if (!StandbyTransactionIdIsPrepared(knownXid)) {
        KnownAssignedXidsValid[i] = false;
        count++;
      }
    }
  }
  pArray.numKnownAssignedXids -= count;
  // Advance the tail pointer if we've marked the tail item invalid.
  for (i = tail; i < head; i++) {
    if (KnownAssignedXidsValid[i]) {
      break;
    }
  }
  if (i >= head) {
    // Array is empty, so we can reset both pointers
    pArray.headKnownAssignedXids = 0;
    pArray.tailKnownAssignedXids = 0;
  } else {
    pArray.tailKnownAssignedXids = i;
  }
  // Opportunistically compress the array
  KnownAssignedXidsCompress(KAX_PRUNE, true);
}

/**
 * KnownAssignedXidsGet - Get an array of xids by scanning KnownAssignedXids.
 * We filter out anything >= xmax.
 *
 * Returns the number of XIDs stored into xarray[].  Caller is responsible
 * that array is large enough.
 *
 * Caller must hold ProcArrayLock in (at least) shared mode.
 */
export function KnownAssignedXidsGet(xarray: Arr<TransactionId>, xmax: TransactionId): number {
  const xtmp = [InvalidTransactionId];
  return KnownAssignedXidsGetAndSetXmin(xarray, xtmp, xmax);
}

/**
 * KnownAssignedXidsGetAndSetXmin - as KnownAssignedXidsGet, plus
 * we reduce *xmin to the lowest xid value seen if not already lower.
 *
 * Caller must hold ProcArrayLock in (at least) shared mode.
 */
export function KnownAssignedXidsGetAndSetXmin(xarray: Arr<TransactionId>, xmin: Arr<TransactionId>, xmax: TransactionId): number {
  let count: number = 0;
  let head: number = 0;
  let tail: number = 0;
  let i: number = 0;
  // Fetch head just once, since it may change while we loop. We can stop
  // once we reach the initially seen head, since we are certain that an xid
  // cannot enter and then leave the array while we hold ProcArrayLock.  We
  // might miss newly-added xids, but they should be >= xmax so irrelevant
  // anyway.
  tail = procArray.tailKnownAssignedXids;
  head = procArray.headKnownAssignedXids;
  pg_read_barrier(); // pairs with KnownAssignedXidsAdd
  for (i = tail; i < head; i++) {
    // Skip any gaps in the array
    if (KnownAssignedXidsValid[i]) {
      const knownXid: TransactionId = KnownAssignedXids[i];
      // Update xmin if required.  Only the first XID need be checked,
      // since the array is sorted.
      if (count === 0 && TransactionIdPrecedes(knownXid, xmin[0])) {
        xmin[0] = knownXid;
      }
      // Filter out anything >= xmax, again relying on sorted property
      // of array.
      if (xmax !== 0 && TransactionIdFollowsOrEquals(knownXid, xmax)) {
        break;
      }
      // Add knownXid into output array
      xarray[count++] = knownXid;
    }
  }
  return count;
}

/**
 * Get oldest XID in the KnownAssignedXids array, or InvalidTransactionId
 * if nothing there.
 */
export function KnownAssignedXidsGetOldestXmin(): TransactionId {
  let head: number = 0;
  let tail: number = 0;
  let i: number = 0;
  // Fetch head just once, since it may change while we loop.
  tail = procArray.tailKnownAssignedXids;
  head = procArray.headKnownAssignedXids;
  pg_read_barrier(); // pairs with KnownAssignedXidsAdd
  for (i = tail; i < head; i++) {
    // Skip any gaps in the array
    if (KnownAssignedXidsValid[i]) {
      return KnownAssignedXids[i];
    }
  }
  return InvalidTransactionId;
}

/**
 * Display KnownAssignedXids to provide debug trail
 *
 * Currently this is only called within startup process, so we need no
 * special locking.
 *
 * Note this is pretty expensive, and much of the expense will be incurred
 * even if the elog message will get discarded.  It's not currently called
 * in any performance-critical places, however, so no need to be tenser.
 */
export function KnownAssignedXidsDisplay(trace_level: number): void {
  const pArray: ProcArrayStruct = procArray;
  let head: number = 0;
  let tail: number = 0;
  let i: number = 0;
  let nxids: number = 0;
  tail = pArray.tailKnownAssignedXids;
  head = pArray.headKnownAssignedXids;
  const buf = new StringInfoData();
  initStringInfo(buf);
  for (i = tail; i < head; i++) {
    if (KnownAssignedXidsValid[i]) {
      nxids++;
      appendStringInfo(buf, "[%d]=%u ", i, KnownAssignedXids[i]);
    }
  }
  elog(trace_level, $c, 5303, 'KnownAssignedXidsDisplay')?.("%d KnownAssignedXids (num=%d tail=%d head=%d) %s", nxids, pArray.numKnownAssignedXids, pArray.tailKnownAssignedXids, pArray.headKnownAssignedXids, buf.data);
  pfree(buf.data);
}

/**
 * KnownAssignedXidsReset
 *   Resets KnownAssignedXids to be empty
 */
export function KnownAssignedXidsReset(): void {
  const pArray: ProcArrayStruct = procArray;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
  pArray.numKnownAssignedXids = 0;
  pArray.tailKnownAssignedXids = 0;
  pArray.headKnownAssignedXids = 0;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
}

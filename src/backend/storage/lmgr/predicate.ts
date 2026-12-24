// predicate.c
//   POSTGRES predicate locking
//   to support full serializable transaction isolation
//
//
// The approach taken is to implement Serializable Snapshot Isolation (SSI)
// as initially described in this paper:
//
// Michael J. Cahill, Uwe Röhm, and Alan D. Fekete. 2008.
// Serializable isolation for snapshot databases.
// In SIGMOD '08: Proceedings of the 2008 ACM SIGMOD
// international conference on Management of data,
// pages 729-738, New York, NY, USA. ACM.
// http://doi.acm.org/10.1145/1376616.1376690
//
// and further elaborated in Cahill's doctoral thesis:
//
// Michael James Cahill. 2009.
// Serializable Isolation for Snapshot Databases.
// Sydney Digital Theses.
// University of Sydney, School of Information Technologies.
// http://hdl.handle.net/2123/5353
//
//
// Predicate locks for Serializable Snapshot Isolation (SSI) are SIREAD
// locks, which are so different from normal locks that a distinct set of
// structures is required to handle them.  They are needed to detect
// rw-conflicts when the read happens before the write.  (When the write
// occurs first, the reading transaction can check for a conflict by
// examining the MVCC data.)
//
// (1)  Besides tuples actually read, they must cover ranges of tuples
//   which would have been read based on the predicate.  This will
//   require modelling the predicates through locks against database
//   objects such as pages, index ranges, or entire tables.
//
// (2)  They must be kept in RAM for quick access.  Because of this, it
//   isn't possible to always maintain tuple-level granularity -- when
//   the space allocated to store these approaches exhaustion, a
//   request for a lock may need to scan for situations where a single
//   transaction holds many fine-grained locks which can be coalesced
//   into a single coarser-grained lock.
//
// (3)  They never block anything; they are more like flags than locks
//   in that regard; although they refer to database objects and are
//   used to identify rw-conflicts with normal write locks.
//
// (4)  While they are associated with a transaction, they must survive
//   a successful COMMIT of that transaction, and remain until all
//   overlapping transactions complete.  This even means that they
//   must survive termination of the transaction's process.  If a
//   top level transaction is rolled back, however, it is immediately
//   flagged so that it can be ignored, and its SIREAD locks can be
//   released any time after that.
//
// (5)  The only transactions which create SIREAD locks or check for
//   conflicts with them are serializable transactions.
//
// (6)  When a write lock for a top level transaction is found to cover
//   an existing SIREAD lock for the same transaction, the SIREAD lock
//   can be deleted.
//
// (7)  A write from a serializable transaction must ensure that an xact
//   record exists for the transaction, with the same lifespan (until
//   all concurrent transaction complete or the transaction is rolled
//   back) so that rw-dependencies to that transaction can be
//   detected.
//
// We use an optimization for read-only transactions. Under certain
// circumstances, a read-only transaction's snapshot can be shown to
// never have conflicts with other transactions.  This is referred to
// as a "safe" snapshot (and one known not to be is "unsafe").
// However, it can't be determined whether a snapshot is safe until
// all concurrent read/write transactions complete.
//
// Once a read-only transaction is known to have a safe snapshot, it
// can release its predicate locks and exempt itself from further
// predicate lock tracking. READ ONLY DEFERRABLE transactions run only
// on safe snapshots, waiting as necessary for one to be available.
//
//
// Lightweight locks to manage access to the predicate locking shared
// memory objects must be taken in this order, and should be released in
// reverse order:
//
// SerializableFinishedListLock
//   - Protects the list of transactions which have completed but which
//     may yet matter because they overlap still-active transactions.
//
// SerializablePredicateListLock
//   - Protects the linked list of locks held by a transaction.  Note
//     that the locks themselves are also covered by the partition
//     locks of their respective lock targets; this lock only affects
//     the linked list connecting the locks related to a transaction.
//   - All transactions share this single lock (with no partitioning).
//   - There is never a need for a process other than the one running
//     an active transaction to walk the list of locks held by that
//     transaction, except parallel query workers sharing the leader's
//     transaction.  In the parallel case, an extra per-sxact lock is
//     taken; see below.
//   - It is relatively infrequent that another process needs to
//     modify the list for a transaction, but it does happen for such
//     things as index page splits for pages with predicate locks and
//     freeing of predicate locked pages by a vacuum process.  When
//     removing a lock in such cases, the lock itself contains the
//     pointers needed to remove it from the list.  When adding a
//     lock in such cases, the lock can be added using the anchor in
//     the transaction structure.  Neither requires walking the list.
//   - Cleaning up the list for a terminated transaction is sometimes
//     not done on a retail basis, in which case no lock is required.
//   - Due to the above, a process accessing its active transaction's
//     list always uses a shared lock, regardless of whether it is
//     walking or maintaining the list.  This improves concurrency
//     for the common access patterns.
//   - A process which needs to alter the list of a transaction other
//     than its own active transaction must acquire an exclusive
//     lock.
//
// SERIALIZABLEXACT's member 'perXactPredicateListLock'
//   - Protects the linked list of predicate locks held by a transaction.
//     Only needed for parallel mode, where multiple backends share the
//     same SERIALIZABLEXACT object.  Not needed if
//     SerializablePredicateListLock is held exclusively.
//
// PredicateLockHashPartitionLock(hashcode)
//   - The same lock protects a target, all locks on that target, and
//     the linked list of locks on the target.
//   - When more than one is needed, acquire in ascending address order.
//   - When all are needed (rare), acquire in ascending index order with
//     PredicateLockHashPartitionLockByIndex(index).
//
// SerializableXactHashLock
//   - Protects both PredXact and SerializableXidHash.
//
// SerialControlLock
//   - Protects SerialControlData members
//
// SLRU per-bank locks
//   - Protects SerialSlruCtl
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/lmgr/predicate.c
import { ParallelWorkerNumber } from '../../access/transam/parallel.ts';
import { SimpleLruReadPage, SimpleLruReadPage_ReadOnly, SimpleLruRequestWithOpts, SimpleLruTruncate, SimpleLruWriteAll, SimpleLruZeroPage, check_slru_buffers } from '../../access/transam/slru.ts';
import { RegisterTwoPhaseRecord, max_prepared_xacts } from '../../access/transam/twophase.ts';
import { TransamVariables } from '../../access/transam/varsup.ts';
import { GetTopTransactionIdIfAny, IsInParallelMode, IsSubTransaction, TransactionIdIsCurrentTransactionId, XactDeferrable, XactReadOnly } from '../../access/transam/xact.ts';
import { RecoveryInProgress } from '../../access/transam/xlog.ts';
import { GetSnapshotData, ProcArrayInstallImportedXmin } from '../ipc/procarray.ts';
import { ShmemRequestStructWithOpts } from '../ipc/shmem.ts';
import { ShmemRequestHashWithOpts } from '../ipc/shmem_hash.ts';
import { LWLockAcquire, LWLockInitialize, LWLockRelease, MainLWLockArray } from './lwlock.ts';
import { MyProc, ProcSendSignal, ProcWaitForSignal } from './proc.ts';
import { errcode, errdetail, errdetail_internal, errhint, errmsg, errmsg_internal } from '../../utils/error/elog.ts';
import { MaxBackends, MyProcNumber, MyProcPid, serializable_buffers } from '../../utils/init/globals.ts';
import { add_size, mul_size } from '../../utils/mmgr/mcxt.ts';
import { GetTransactionSnapshot } from '../../utils/time/snapmgr.ts';
import { SlruDesc, SlruOpts } from '../../../include/access/slru.ts';
import { SimpleLruGetBankLock } from '../../../include/access/slru.inline.ts';
import { FirstNormalTransactionId, FirstUnpinnedObjectId, InvalidTransactionId } from '../../../include/access/transam.ts';
import { TransactionIdFollows, TransactionIdFollowsOrEquals, TransactionIdPrecedes, TransactionIdPrecedesOrEquals } from '../../../include/access/transam.inline.ts';
import { TWOPHASE_RM_PREDICATELOCK_ID } from '../../../include/access/twophase_rmgr.ts';
import { dlist_head, dlist_head$V, dlist_iter, dlist_mutable_iter } from '../../../include/lib/ilist.ts';
import { dlist_delete, dlist_delete_thoroughly, dlist_head_node, dlist_init, dlist_is_empty, dlist_node_init, dlist_pop_head_node, dlist_push_tail } from '../../../include/lib/ilist.inline.ts';
import { InvalidPid } from '../../../include/miscadmin.ts';
import { pg_lfind32 } from '../../../include/port/pg_lfind.inline.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber } from '../../../include/storage/itemptr.inline.ts';
import { VirtualTransactionId } from '../../../include/storage/lock.ts';
import { LWLockPadded, LWTRANCHE_PER_XACT_PREDICATE_LIST, LWTRANCHE_SERIAL_BUFFER, LWTRANCHE_SERIAL_SLRU, LW_EXCLUSIVE, LW_SHARED, NUM_PREDICATELOCK_PARTITIONS } from '../../../include/storage/lwlock.ts';
import { FirstNormalSerCommitSeqNo, InvalidSerCommitSeqNo, LOCALPREDICATELOCK, PREDICATELOCK, PREDICATELOCKTAG, PREDICATELOCKTARGET, PREDICATELOCKTARGETTAG, PREDLOCKTAG_PAGE, PREDLOCKTAG_RELATION, PREDLOCKTAG_TUPLE, PredXactListData, PredXactListDataSize, PredicateLockData, RWConflictData, RWConflictPoolHeaderData, RWConflictPoolHeaderDataSize, RecoverySerCommitSeqNo, SERIALIZABLEXACT, SERIALIZABLEXID, SERIALIZABLEXIDTAG, SXACT_FLAG_COMMITTED, SXACT_FLAG_CONFLICT_OUT, SXACT_FLAG_DEFERRABLE_WAITING, SXACT_FLAG_DOOMED, SXACT_FLAG_PARTIALLY_RELEASED, SXACT_FLAG_PREPARED, SXACT_FLAG_READ_ONLY, SXACT_FLAG_ROLLED_BACK, SXACT_FLAG_RO_SAFE, SXACT_FLAG_RO_UNSAFE, SXACT_FLAG_SUMMARY_CONFLICT_IN, SXACT_FLAG_SUMMARY_CONFLICT_OUT, TWOPHASEPREDICATERECORD_LOCK, TWOPHASEPREDICATERECORD_XACT, TwoPhasePredicateRecord } from '../../../include/storage/predicate_internals.ts';
import { ShmemCallbacks, ShmemHashOpts, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { SYNC_HANDLER_NONE } from '../../../include/storage/sync.ts';
import { HASHCTL, HASH_BLOBS, HASH_ELEM, HASH_ENTER, HASH_ENTER_NULL, HASH_FIND, HASH_REMOVE, HASH_SEQ_STATUS } from '../../../include/utils/hsearch.ts';
import { SNAPSHOT_MVCC } from '../../../include/utils/snapshot.ts';
import { WAIT_EVENT_SAFE_SNAPSHOT } from '../../../include/utils/wait_event_types.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, View, addrOf, allocator, arrAt, asArr, asView, assignAs, containerOf, elemAt, globalRef, reserve, reserved, samePtr, scalarBox, setPlain, sizeof, struct, typed, viewRef } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { get_hash_value, hash_create, hash_destroy, hash_get_num_entries, hash_search, hash_search_with_hash_value, hash_seq_init, hash_seq_search } from '../../../runtime/hash.ts';
import type { FullTransactionId } from '../../../include/access/transam.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { ItemPointerData } from '../../../include/storage/itemptr.ts';
import type { LWLock } from '../../../include/storage/lwlock.ts';
import type { SerCommitSeqNo, TwoPhasePredicateLockRecord, TwoPhasePredicateXactRecord } from '../../../include/storage/predicate_internals.ts';
import type { PGPROC } from '../../../include/storage/proc.ts';
import type { GucSource } from '../../../include/utils/guc.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { SnapshotData } from '../../../include/utils/snapshot.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const SERIAL_ENTRIESPERPAGE = 1024;

export class SerialControlData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** newest initialized page */
  get headPage(): bigint { return this.$m.getI64(this.$o); }
  set headPage(v: bigint) { this.$m.setI64(this.$o, v); }
  /** newest valid Xid in the SLRU */
  get headXid(): TransactionId { return this.$m.getU32(this.$o + 8); }
  set headXid(v: TransactionId) { this.$m.setU32(this.$o + 8, v); }
  /** oldest xmin we might be interested in */
  get tailXid(): TransactionId { return this.$m.getU32(this.$o + 12); }
  set tailXid(v: TransactionId) { this.$m.setU32(this.$o + 12, v); }
  static of(p: any): SerialControlData { return p === null || p.constructor === SerialControlData ? p : p.$m !== undefined ? new SerialControlData(p.$m, p.$o) : asView(SerialControlData, p); }
  static at(p: Ptr, i: number): SerialControlData { return new SerialControlData(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): SerialControlData { return new SerialControlData(p.$m, p.$o + n); }
  static alloc(n: number = 16): SerialControlData { const o = reserve(n); return new SerialControlData(reserved, o); }
  static palloc(n: number = 16): SerialControlData { const o = allocator.take(allocator.current(), n); return new SerialControlData(reserved, o); }
  static $size = 16;
}

/** For error reports. */
const $c = 'predicate.c';

// INTERFACE ROUTINES
//
// predicate lock reporting
//   GetPredicateLockStatusData(void)
//   PageIsPredicateLocked(Relation relation, BlockNumber blkno)
//
// predicate lock maintenance
//   GetSerializableTransactionSnapshot(Snapshot snapshot)
//   SetSerializableTransactionSnapshot(Snapshot snapshot,
//                      VirtualTransactionId *sourcevxid)
//   RegisterPredicateLockingXid(void)
//   PredicateLockRelation(Relation relation, Snapshot snapshot)
//   PredicateLockPage(Relation relation, BlockNumber blkno,
//           Snapshot snapshot)
//   PredicateLockTID(Relation relation, const ItemPointerData *tid, Snapshot snapshot,
//            TransactionId tuple_xid)
//   PredicateLockPageSplit(Relation relation, BlockNumber oldblkno,
//                BlockNumber newblkno)
//   PredicateLockPageCombine(Relation relation, BlockNumber oldblkno,
//                BlockNumber newblkno)
//   TransferPredicateLocksToHeapRelation(Relation relation)
//   ReleasePredicateLocks(bool isCommit, bool isReadOnlySafe)
//
// conflict detection (may also trigger rollback)
//   CheckForSerializableConflictOut(Relation relation, TransactionId xid,
//                   Snapshot snapshot)
//   CheckForSerializableConflictIn(Relation relation, const ItemPointerData *tid,
//                    BlockNumber blkno)
//   CheckTableForSerializableConflictIn(Relation relation)
//
// final rollback checking
//   PreCommit_CheckForSerializationFailure(void)
//
// two-phase commit support
//   AtPrepare_PredicateLocks(void);
//   PostPrepare_PredicateLocks(TransactionId xid);
//   PredicateLockTwoPhaseFinish(FullTransactionId fxid, bool isCommit);
//   predicatelock_twophase_recover(FullTransactionId fxid, uint16 info,
//                    void *recdata, uint32 len);
// Uncomment the next line to test the graceful degradation code.
// #define TEST_SUMMARIZE_SERIAL
// Test the most selective fields first, for performance.
//
// a is covered by b if all of the following hold:
// 1) a.database = b.database
// 2) a.relation = b.relation
// 3) b.offset is invalid (b is page-granularity or higher)
// 4) either of the following:
//   4a) a.offset is valid (a is tuple-granularity) and a.page = b.page
//  or 4b) a.offset is invalid and b.page is invalid (a is
//     page-granularity and b is relation-granularity
// (2)
// (3)
// (4a)
// (4b)
// (1)
// The predicate locking target and lock shared hash tables are partitioned to
// reduce contention.  To determine which partition a given target belongs to,
// compute the tag's hash code with PredicateLockTargetTagHashCode(), then
// apply one of these macros.
// NB: NUM_PREDICATELOCK_PARTITIONS must be a power of 2!
// Note that a sxact is marked "prepared" once it has passed
// PreCommit_CheckForSerializationFailure, even if it isn't using
// 2PC. This is the point at which it can no longer be aborted.
//
// The PREPARED flag remains set after commit, so SxactIsCommitted
// implies SxactIsPrepared.
// The following macro actually means that the specified transaction has a
// conflict out *to a transaction which committed ahead of it*.  It's hard
// to get that into a name of a reasonable length.
// Compute the hash code associated with a PREDICATELOCKTARGETTAG.
//
// To avoid unnecessary recomputations of the hash code, we try to do this
// just once per function, and then pass it around as needed.  Aside from
// passing the hashcode to hash_search_with_hash_value(), we can extract
// the lock partition number from the hashcode.
// Given a predicate lock tag, and the hash for its target,
// compute the lock hash.
//
// To make the hash code also depend on the transaction, we xor the sxid
// struct's address into the hash code, left-shifted so that the
// partition-number bits don't change.  Since this is only a hash, we
// don't care if we lose high-order bits of the address; use an
// intermediate variable to suppress cast-pointer-to-int warnings.
// The SLRU buffer area through which we access the old xids.
export const SerialSlruDesc: SlruDesc = new SlruDesc();

// Set maximum pages based on the number needed to track all transactions.
// newest initialized page
// newest valid Xid in the SLRU
// oldest xmin we might be interested in
export let serialControl: SerialControlData = null;
export function set_serialControl(v: SerialControlData): SerialControlData { return (serialControl = v); }

// When the oldest committed transaction on the "finished" list is moved to
// SLRU, its predicate locks will be moved to this "dummy" transaction,
// collapsing duplicate targets.  When a duplicate is found, the later
// commitSeqNo is used.
export let OldCommittedSxact: SERIALIZABLEXACT = null;
export function set_OldCommittedSxact(v: SERIALIZABLEXACT): SERIALIZABLEXACT { return (OldCommittedSxact = v); }

// These configuration variables are used to set the predicate lock table size
// and to control promotion of predicate locks to coarser granularity in an
// attempt to degrade performance (mostly as false positive serialization
// failure) gracefully in the face of memory pressure.
export let max_predicate_locks_per_xact: number = 0; // in guc_tables.c
export function set_max_predicate_locks_per_xact(v: number): number { return (max_predicate_locks_per_xact = v); }

export let max_predicate_locks_per_relation: number = 0; // in guc_tables.c
export function set_max_predicate_locks_per_relation(v: number): number { return (max_predicate_locks_per_relation = v); }

export let max_predicate_locks_per_page: number = 0; // in guc_tables.c
export function set_max_predicate_locks_per_page(v: number): number { return (max_predicate_locks_per_page = v); }

// This provides a list of objects in order to track transactions
// participating in predicate locking.  Entries in the list are fixed size,
// and reside in shared memory.  The memory address of an entry must remain
// fixed during its lifetime.  The list will be protected from concurrent
// update externally; no provision is made in this code to manage that.  The
// number of entries in the list, and the size allowed for each entry is
// fixed upon creation.
export let PredXact: PredXactListData = null;
export function set_PredXact(v: PredXactListData): PredXactListData { return (PredXact = v); }

export const PredicateLockShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: PredicateLockShmemRequest, init_fn: PredicateLockShmemInit, attach_fn: PredicateLockShmemAttach });

// This provides a pool of RWConflict data elements to use in conflict lists
// between transactions.
export let RWConflictPool: RWConflictPoolHeaderData = null;
export function set_RWConflictPool(v: RWConflictPoolHeaderData): RWConflictPoolHeaderData { return (RWConflictPool = v); }

// The predicate locking hash tables are in shared memory.
// Each backend keeps pointers to them.
export let SerializableXidHash: HTAB = null;
export function set_SerializableXidHash(v: HTAB): HTAB { return (SerializableXidHash = v); }

export let PredicateLockTargetHash: HTAB = null;
export function set_PredicateLockTargetHash(v: HTAB): HTAB { return (PredicateLockTargetHash = v); }

export let PredicateLockHash: HTAB = null;
export function set_PredicateLockHash(v: HTAB): HTAB { return (PredicateLockHash = v); }

export let FinishedSerializableTransactions: dlist_head = null;
export function set_FinishedSerializableTransactions(v: dlist_head): dlist_head { return (FinishedSerializableTransactions = v); }

// Tag for a dummy entry in PredicateLockTargetHash. By temporarily removing
// this entry, you can ensure that there's enough scratch space available for
// inserting one entry in the hash table. This is an otherwise-invalid tag.
export const ScratchTargetTag: PREDICATELOCKTARGETTAG = struct(PREDICATELOCKTARGETTAG, { locktag_field1: 0, locktag_field2: 0, locktag_field3: 0, locktag_field4: 0 });

export let ScratchTargetTagHash: number = 0;
export function set_ScratchTargetTagHash(v: number): number { return (ScratchTargetTagHash = v); }

export let ScratchPartitionLock: LWLock = null;
export function set_ScratchPartitionLock(v: LWLock): LWLock { return (ScratchPartitionLock = v); }

// The local hash table used to determine when to combine multiple fine-
// grained locks into a single courser-grained lock.
export let LocalPredicateLockHash: HTAB = null;
export function set_LocalPredicateLockHash(v: HTAB): HTAB { return (LocalPredicateLockHash = v); }

// Keep a pointer to the currently-running serializable transaction (if any)
// for quick reference. Also, remember if we have written anything that could
// cause a rw-conflict.
export let MySerializableXact: SERIALIZABLEXACT = null;
export function set_MySerializableXact(v: SERIALIZABLEXACT): SERIALIZABLEXACT { return (MySerializableXact = v); }

export let MyXactDidWrite: boolean = false;
export function set_MyXactDidWrite(v: boolean): boolean { return (MyXactDidWrite = v); }

// The SXACT_FLAG_RO_UNSAFE optimization might lead us to release
// MySerializableXact early.  If that happens in a parallel query, the leader
// needs to defer the destruction of the SERIALIZABLEXACT until end of
// transaction, because the workers still have a reference to it.  In that
// case, the leader stores it here.
export let SavedSerializableXact: SERIALIZABLEXACT = null;
export function set_SavedSerializableXact(v: SERIALIZABLEXACT): SERIALIZABLEXACT { return (SavedSerializableXact = v); }

export let max_serializable_xacts: bigint = 0n;
export function set_max_serializable_xacts(v: bigint): bigint { return (max_serializable_xacts = v); }

// local functions

/**
 * Does this relation participate in predicate locking? Temporary and system
 * relations are exempt.
 */
export function PredicateLockingNeededForRelation(relation: RelationData): boolean {
  return !(relation.rd_id < FirstUnpinnedObjectId || relation.rd_rel.relpersistence === 116 /* 't' */);
}

/**
 * When a public interface method is called for a read, this is the test to
 * see if we should do a quick return.
 *
 * Note: this function has side-effects! If this transaction has been flagged
 * as RO-safe since the last call, we release all predicate locks and reset
 * MySerializableXact. That makes subsequent calls to return quickly.
 *
 * This is marked as 'inline' to eliminate the function call overhead in the
 * common case that serialization is not needed.
 */
export function SerializationNeededForRead(relation: RelationData, snapshot: SnapshotData): boolean {
  // Nothing to do if this is not a serializable transaction
  if (MySerializableXact === null) {
    return false;
  }
  // Don't acquire locks or conflict when scanning with a special snapshot.
  // This excludes things like CLUSTER and REINDEX. They use the wholesale
  // functions TransferPredicateLocksToHeapRelation() and
  // CheckTableForSerializableConflictIn() to participate in serialization,
  // but the scans involved don't need serialization.
  if (snapshot.snapshot_type !== SNAPSHOT_MVCC) {
    return false;
  }
  // Check if we have just become "RO-safe". If we have, immediately release
  // all locks as they're not needed anymore. This also resets
  // MySerializableXact, so that subsequent calls to this function can exit
  // quickly.
  //
  // A transaction is flagged as RO_SAFE if all concurrent R/W transactions
  // commit without having conflicts out to an earlier snapshot, thus
  // ensuring that no conflicts are possible for this transaction.
  if ((MySerializableXact.flags & 0x80) !== 0) {
    ReleasePredicateLocks(false, true);
    return false;
  }
  // Check if the relation doesn't participate in predicate locking
  if (!PredicateLockingNeededForRelation(relation)) {
    return false;
  }
  return true; // no excuse to skip predicate locking
}

/**
 * Like SerializationNeededForRead(), but called on writes.
 * The logic is the same, but there is no snapshot and we can't be RO-safe.
 */
export function SerializationNeededForWrite(relation: RelationData): boolean {
  // Nothing to do if this is not a serializable transaction
  if (MySerializableXact === null) {
    return false;
  }
  // Check if the relation doesn't participate in predicate locking
  if (!PredicateLockingNeededForRelation(relation)) {
    return false;
  }
  return true; // no excuse to skip predicate locking
}

/**
 * These functions are a simple implementation of a list for this specific
 * type of struct.  If there is ever a generalized shared memory list, we
 * should probably switch to that.
 */
export function CreatePredXact(): SERIALIZABLEXACT {
  let sxact: SERIALIZABLEXACT = null;
  if (dlist_is_empty(PredXact.availableList)) {
    return null;
  }
  sxact = containerOf(dlist_pop_head_node(PredXact.availableList), SERIALIZABLEXACT, 96);
  dlist_push_tail(PredXact.activeList, sxact.xactLink);
  return sxact;
}

export function ReleasePredXact(sxact: SERIALIZABLEXACT): void {
  dlist_delete(sxact.xactLink);
  dlist_push_tail(PredXact.availableList, sxact.xactLink);
}

/** These functions manage primitive access to the RWConflict pool and lists. */
export function RWConflictExists(reader: SERIALIZABLEXACT, writer: SERIALIZABLEXACT): boolean {
  // Check the ends of the purported conflict first.
  if ((reader.flags & 0x8) !== 0 || (writer.flags & 0x8) !== 0 || dlist_is_empty(reader.outConflicts) || dlist_is_empty(writer.inConflicts)) {
    return false;
  }
  const iter = new dlist_iter();
  // A conflict is possible; walk the list to find out.
  //
  // The unconstify is needed as we have no const version of
  // dlist_foreach().
  for (iter.end = reader.outConflicts, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const conflict: RWConflictData = containerOf(iter.cur, RWConflictData, 0);
    if (samePtr(conflict.sxactIn, writer)) {
      return true;
    }
  }
  // No conflict found.
  return false;
}

export function SetRWConflict(reader: SERIALIZABLEXACT, writer: SERIALIZABLEXACT): void {
  let conflict: RWConflictData = null;
  if (dlist_is_empty(RWConflictPool.availableList)) {
    throw ereport(21, $c, 665, 'SetRWConflict')(errcode(8389), errmsg("not enough elements in RWConflictPool to record a read/write conflict"), errhint("You might need to run fewer transactions at a time or increase \"max_connections\"."));
  }
  conflict = containerOf(dlist_head_node(RWConflictPool.availableList), RWConflictData, 0);
  dlist_delete(conflict.outLink);
  conflict.sxactOut = reader;
  conflict.sxactIn = writer;
  dlist_push_tail(reader.outConflicts, conflict.outLink);
  dlist_push_tail(writer.inConflicts, conflict.inLink);
}

export function SetPossibleUnsafeConflict(roXact: SERIALIZABLEXACT, activeXact: SERIALIZABLEXACT): void {
  let conflict: RWConflictData = null;
  if (dlist_is_empty(RWConflictPool.availableList)) {
    throw ereport(21, $c, 690, 'SetPossibleUnsafeConflict')(errcode(8389), errmsg("not enough elements in RWConflictPool to record a potential read/write conflict"), errhint("You might need to run fewer transactions at a time or increase \"max_connections\"."));
  }
  conflict = containerOf(dlist_head_node(RWConflictPool.availableList), RWConflictData, 0);
  dlist_delete(conflict.outLink);
  conflict.sxactOut = activeXact;
  conflict.sxactIn = roXact;
  dlist_push_tail(activeXact.possibleUnsafeConflicts, conflict.outLink);
  dlist_push_tail(roXact.possibleUnsafeConflicts, conflict.inLink);
}

export function ReleaseRWConflict(conflict: RWConflictData): void {
  dlist_delete(conflict.inLink);
  dlist_delete(conflict.outLink);
  dlist_push_tail(RWConflictPool.availableList, conflict.outLink);
}

export function FlagSxactUnsafe(sxact: SERIALIZABLEXACT): void {
  sxact.flags = (sxact.flags | SXACT_FLAG_RO_UNSAFE) >>> 0;
  const iter = new dlist_mutable_iter();
  // We know this isn't a safe snapshot, so we can stop looking for other
  // potential conflicts.
  for (iter.end = sxact.possibleUnsafeConflicts, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    const conflict: RWConflictData = containerOf(iter.cur, RWConflictData, 16);
    ReleaseRWConflict(conflict);
  }
}

/**
 * Decide whether a Serial page number is "older" for truncation purposes.
 * Analogous to CLOGPagePrecedes().
 */
export function SerialPagePrecedesLogically(page1: bigint, page2: bigint): boolean {
  let xid1: TransactionId = 0;
  let xid2: TransactionId = 0;
  xid1 = Number(BigInt.asUintN(32, page1)) * SERIAL_ENTRIESPERPAGE >>> 0;
  xid1 = (xid1 + ((FirstNormalTransactionId + 1) >>> 0)) >>> 0;
  xid2 = Number(BigInt.asUintN(32, page2)) * SERIAL_ENTRIESPERPAGE >>> 0;
  xid2 = (xid2 + ((FirstNormalTransactionId + 1) >>> 0)) >>> 0;
  return TransactionIdPrecedes(xid1, xid2) && TransactionIdPrecedes(xid1, xid2 + SERIAL_ENTRIESPERPAGE - 1 >>> 0);
}

export function serial_errdetail_for_io_error(opaque_data: any): number {
  const xid: TransactionId = asArr(opaque_data, "u32")[0];
  return errdetail("Could not access serializable CSN of transaction %u.", xid);
}

/** GUC check_hook for serializable_buffers */
export function check_serial_buffers(newval: Arr<number>, extra: Arr<any>, source: GucSource): boolean {
  return check_slru_buffers($("serializable_buffers"), newval);
}

/**
 * Record a committed read write serializable xid and the minimum
 * commitSeqNo of any transactions to which this xid had a rw-conflict out.
 * An invalid commitSeqNo means that there were no conflicts out from xid.
 */
export function SerialAdd(xid_in: TransactionId, minConflictCommitSeqNo: SerCommitSeqNo): void {
  const xid = scalarBox("u32", xid_in);
  let tailXid: TransactionId = 0;
  let targetPage: bigint = 0n;
  let slotno: number = 0;
  let firstZeroPage: bigint = 0n;
  let isNewPage: boolean = false;
  let lock: LWLock = null;
  targetPage = BigInt(Math.trunc(xid[0] / 1024));
  lock = SimpleLruGetBankLock(SerialSlruDesc, targetPage);
  // In this routine, we must hold both SerialControlLock and the SLRU bank
  // lock simultaneously while making the SLRU data catch up with the new
  // state that we determine.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 52).lock, LW_EXCLUSIVE);
  // If 'xid' is older than the global xmin (== tailXid), there's no need to
  // store it, after all. This can happen if the oldest transaction holding
  // back the global xmin just finished, making 'xid' uninteresting, but
  // ClearOldPredicateLocks() has not yet run.
  tailXid = serialControl.tailXid;
  if (tailXid === 0 || TransactionIdPrecedes(xid[0], tailXid)) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 52).lock);
    return;
  }
  // If the SLRU is currently unused, zero out the whole active region from
  // tailXid to headXid before taking it into use. Otherwise zero out only
  // any new pages that enter the tailXid-headXid range as we advance
  // headXid.
  if (serialControl.headPage < 0n) {
    firstZeroPage = BigInt(Math.trunc(tailXid / 1024));
    isNewPage = true;
  } else {
    firstZeroPage = serialControl.headPage >= 4194303n ? 0n : BigInt.asIntN(64, serialControl.headPage + 1n);
    isNewPage = SerialPagePrecedesLogically(serialControl.headPage, targetPage);
  }
  if (serialControl.headXid === 0 || TransactionIdFollows(xid[0], serialControl.headXid)) {
    serialControl.headXid = xid[0];
  }
  if (isNewPage) {
    serialControl.headPage = targetPage;
  }
  if (isNewPage) {
    // Initialize intervening pages; might involve trading locks
    for (;;) {
      lock = SimpleLruGetBankLock(SerialSlruDesc, firstZeroPage);
      LWLockAcquire(lock, LW_EXCLUSIVE);
      slotno = SimpleLruZeroPage(SerialSlruDesc, firstZeroPage);
      if (firstZeroPage === targetPage) {
        break;
      }
      firstZeroPage = firstZeroPage >= 4194303n ? 0n : BigInt.asIntN(64, firstZeroPage + 1n);
      LWLockRelease(lock);
    }
  } else {
    LWLockAcquire(lock, LW_EXCLUSIVE);
    slotno = SimpleLruReadPage(SerialSlruDesc, targetPage, true, typed(xid, "u32"));
  }
  arrAt(SerialSlruDesc.shared.page_buffer[slotno].$add(xid[0] % 1024 * 8), "u64")[0] = minConflictCommitSeqNo;
  SerialSlruDesc.shared.page_dirty[slotno] = true;
  LWLockRelease(lock);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 52).lock);
}

/**
 * Get the minimum commitSeqNo for any conflict out for the given xid.  For
 * a transaction which exists but has no conflict out, InvalidSerCommitSeqNo
 * will be returned.
 */
export function SerialGetMinConflictCommitSeqNo(xid_in: TransactionId): SerCommitSeqNo {
  const xid = scalarBox("u32", xid_in);
  let headXid: TransactionId = 0;
  let tailXid: TransactionId = 0;
  let val: SerCommitSeqNo = 0n;
  let slotno: number = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 52).lock, LW_SHARED);
  headXid = serialControl.headXid;
  tailXid = serialControl.tailXid;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 52).lock);
  if (headXid === 0) {
    return 0n;
  }
  if (TransactionIdPrecedes(xid[0], tailXid) || TransactionIdFollows(xid[0], headXid)) {
    return 0n;
  }
  // The following function must be called without holding SLRU bank lock,
  // but will return with that lock held, which must then be released.
  slotno = SimpleLruReadPage_ReadOnly(SerialSlruDesc, BigInt(Math.trunc(xid[0] / 1024)), typed(xid, "u32"));
  val = arrAt(SerialSlruDesc.shared.page_buffer[slotno].$add(xid[0] % 1024 * 8), "u64")[0];
  LWLockRelease(SimpleLruGetBankLock(SerialSlruDesc, BigInt(Math.trunc(xid[0] / 1024))));
  return val;
}

/**
 * Call this whenever there is a new xmin for active serializable
 * transactions.  We don't need to keep information on transactions which
 * precede that.  InvalidTransactionId means none active, so everything in
 * the SLRU can be discarded.
 */
export function SerialSetActiveSerXmin(xid: TransactionId): void {
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 52).lock, LW_EXCLUSIVE);
  // When no sxacts are active, nothing overlaps, set the xid values to
  // invalid to show that there are no valid entries.  Don't clear headPage,
  // though.  A new xmin might still land on that page, and we don't want to
  // repeatedly zero out the same page.
  if (xid === 0) {
    serialControl.tailXid = InvalidTransactionId;
    serialControl.headXid = InvalidTransactionId;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 52).lock);
    return;
  }
  // When we're recovering prepared transactions, the global xmin might move
  // backwards depending on the order they're recovered. Normally that's not
  // OK, but during recovery no serializable transactions will commit, so
  // the SLRU is empty and we can get away with it.
  if (RecoveryInProgress()) {
    if (serialControl.tailXid === 0 || TransactionIdPrecedes(xid, serialControl.tailXid)) {
      serialControl.tailXid = xid;
    }
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 52).lock);
    return;
  }
  serialControl.tailXid = xid;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 52).lock);
}

/**
 * Perform a checkpoint --- either during shutdown, or on-the-fly
 *
 * We don't have any data that needs to survive a restart, but this is a
 * convenient place to truncate the SLRU.
 */
export function CheckPointPredicate(): void {
  let truncateCutoffPage: bigint = 0n;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 52).lock, LW_EXCLUSIVE);
  // Exit quickly if the SLRU is currently not in use.
  if (serialControl.headPage < 0n) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 52).lock);
    return;
  }
  if (serialControl.tailXid !== 0) {
    let tailPage: bigint = 0n;
    tailPage = BigInt(Math.trunc(serialControl.tailXid / 1024));
    // It is possible for the tailXid to be ahead of the headXid.  This
    // occurs if we checkpoint while there are in-progress serializable
    // transaction(s) advancing the tail but we are yet to summarize the
    // transactions.  In this case, we cutoff up to the headPage and the
    // next summary will advance the headXid.
    if (SerialPagePrecedesLogically(tailPage, serialControl.headPage)) {
      // We can truncate the SLRU up to the page containing tailXid
      truncateCutoffPage = tailPage;
    } else {
      truncateCutoffPage = serialControl.headPage;
    }
  } else {
    // The SLRU is no longer needed. Truncate to head before we set head
    // invalid.
    //
    // XXX: It's possible that the SLRU is not needed again until XID
    // wrap-around has happened, so that the segment containing headPage
    // that we leave behind will appear to be new again. In that case it
    // won't be removed until XID horizon advances enough to make it
    // current again.
    //
    // XXX: This should happen in vac_truncate_clog(), not in checkpoints.
    // Consider this scenario, starting from a system with no in-progress
    // transactions and VACUUM FREEZE having maximized oldestXact:
    // - Start a SERIALIZABLE transaction.
    // - Start, finish, and summarize a SERIALIZABLE transaction, creating
    //   one SLRU page.
    // - Consume XIDs to reach xidStopLimit.
    // - Finish all transactions.  Due to the long-running SERIALIZABLE
    //   transaction, earlier checkpoints did not touch headPage.  The
    //   next checkpoint will change it, but that checkpoint happens after
    //   the end of the scenario.
    // - VACUUM to advance XID limits.
    // - Consume ~2M XIDs, crossing the former xidWrapLimit.
    // - Start, finish, and summarize a SERIALIZABLE transaction.
    //   SerialAdd() declines to create the targetPage, because headPage
    //   is not regarded as in the past relative to that targetPage.  The
    //   transaction instigating the summarize fails in
    //   SimpleLruReadPage().
    truncateCutoffPage = serialControl.headPage;
    serialControl.headPage = -1n;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 52).lock);
  // Truncate away pages that are no longer required.  Note that no
  // additional locking is required, because this is only called as part of
  // a checkpoint, and the validity limits have already been determined.
  SimpleLruTruncate(SerialSlruDesc, truncateCutoffPage);
  // Write dirty SLRU pages to disk
  //
  // This is not actually necessary from a correctness point of view. We do
  // it merely as a debugging aid.
  //
  // We're doing this after the truncation to avoid writing pages right
  // before deleting the file in which they sit, which would be completely
  // pointless.
  SimpleLruWriteAll(SerialSlruDesc, true);
}

/** PredicateLockShmemRequest -- Register the predicate locking data structures. */
export function PredicateLockShmemRequest(arg: any): void {
  let max_predicate_lock_targets: bigint = 0n;
  let max_predicate_locks: bigint = 0n;
  let max_rw_conflicts: bigint = 0n;
  // Register hash table for PREDICATELOCKTARGET structs.  This stores
  // per-predicate-lock-target information.
  max_predicate_lock_targets = BigInt(mul_size(max_predicate_locks_per_xact, add_size(MaxBackends, max_prepared_xacts)));
  ShmemRequestHashWithOpts(struct(ShmemHashOpts, { name_: $("PREDICATELOCKTARGET hash"), nelems: max_predicate_lock_targets, hash_info: { num_partitions: 16n, keysize: PREDICATELOCKTARGETTAG.$size, entrysize: sizeof(PREDICATELOCKTARGET) }, hash_flags: 8233, ptr_: globalRef(() => PredicateLockTargetHash, (v) => { PredicateLockTargetHash = v; }, "ptr") }));
  // Allocate hash table for PREDICATELOCK structs.  This stores per
  // xact-lock-of-a-target information.
  //
  // Assume an average of 2 xacts per target.
  max_predicate_locks = BigInt.asIntN(64, max_predicate_lock_targets * 2n);
  ShmemRequestHashWithOpts(struct(ShmemHashOpts, { name_: $("PREDICATELOCK hash"), nelems: max_predicate_locks, hash_info: { num_partitions: 16n, keysize: PREDICATELOCKTAG.$size, entrysize: sizeof(PREDICATELOCK), hash: predicatelock_hash }, hash_flags: 8265, ptr_: globalRef(() => PredicateLockHash, (v) => { PredicateLockHash = v; }, "ptr") }));
  // Compute size for serializable transaction hashtable.
  //
  // Assume an average of 10 predicate locking transactions per backend.
  // This allows aggressive cleanup while detail is present before data must
  // be summarized for storage in SLRU and the "dummy" transaction.
  max_serializable_xacts = BigInt((MaxBackends + max_prepared_xacts) * 10);
  // Register a list to hold information on transactions participating in
  // predicate locking.
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("PredXactList"), size: add_size(88, mul_size(Number(max_serializable_xacts), sizeof(SERIALIZABLEXACT))), ptr: viewRef(globalRef(() => PredXact, (v) => { PredXact = v; }, "ptr"), PredXactListData) }));
  // Register hash table for SERIALIZABLEXID structs.  This stores per-xid
  // information for serializable transactions which have accessed data.
  ShmemRequestHashWithOpts(struct(ShmemHashOpts, { name_: $("SERIALIZABLEXID hash"), nelems: max_serializable_xacts, hash_info: { keysize: SERIALIZABLEXIDTAG.$size, entrysize: sizeof(SERIALIZABLEXID) }, hash_flags: 8232, ptr_: globalRef(() => SerializableXidHash, (v) => { SerializableXidHash = v; }, "ptr") }));
  // Allocate space for tracking rw-conflicts in lists attached to the
  // transactions.
  //
  // Assume an average of 5 conflicts per transaction.  Calculations suggest
  // that this will prevent resource exhaustion in even the most pessimal
  // loads up to max_connections = 200 with all 200 connections pounding the
  // database with serializable transactions.  Beyond that, there may be
  // occasional transactions canceled when trying to flag conflicts. That's
  // probably OK.
  max_rw_conflicts = BigInt.asIntN(64, max_serializable_xacts * 5n);
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("RWConflictPool"), size: 24 + mul_size(Number(max_rw_conflicts), 48), ptr: viewRef(globalRef(() => RWConflictPool, (v) => { RWConflictPool = v; }, "ptr"), RWConflictPoolHeaderData) }));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("FinishedSerializableTransactions"), size: sizeof(dlist_head), ptr: viewRef(globalRef(() => FinishedSerializableTransactions, (v) => { FinishedSerializableTransactions = v; }, "ptr"), dlist_head$V) }));
  // Initialize the SLRU storage for old committed serializable
  // transactions.
  SimpleLruRequestWithOpts(struct(SlruOpts, { name_: $("serializable"), desc: SerialSlruDesc, nslots: serializable_buffers, sync_handler: SYNC_HANDLER_NONE, Dir: $("pg_serial"), long_segment_names: false, PagePrecedes: SerialPagePrecedesLogically, errdetail_for_io_error: serial_errdetail_for_io_error, buffer_tranche_id: LWTRANCHE_SERIAL_BUFFER, bank_tranche_id: LWTRANCHE_SERIAL_SLRU }));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("SerialControlData"), size: SerialControlData.$size, ptr: viewRef(globalRef(() => serialControl, (v) => { serialControl = v; }, "ptr"), SerialControlData) }));
}

export function PredicateLockShmemInit(arg: any): void {
  let max_rw_conflicts: number = 0;
  const found = [false];
  // Reserve a dummy entry in the hash table; we use it to make sure there's
  // always one entry available when we need to split or combine a page,
  // because running out of space there could mean aborting a
  // non-serializable transaction.
  hash_search(PredicateLockTargetHash, ScratchTargetTag, HASH_ENTER, found);
  dlist_init(PredXact.availableList);
  dlist_init(PredXact.activeList);
  PredXact.SxactGlobalXmin = InvalidTransactionId;
  PredXact.SxactGlobalXminCount = 0;
  PredXact.WritableSxactCount = 0;
  PredXact.LastSxactCommitSeqNo = BigInt.asUintN(64, 2n - 1n);
  PredXact.CanPartialClearThrough = 0n;
  PredXact.HavePartialClearedThrough = 0n;
  PredXact.element = SERIALIZABLEXACT.from(PredXact, PredXactListDataSize);
  // Add all elements to available list, clean.
  for (let i: number = 0; BigInt(i) < max_serializable_xacts; i++) {
    LWLockInitialize(SERIALIZABLEXACT.at(PredXact.element, i).perXactPredicateListLock, LWTRANCHE_PER_XACT_PREDICATE_LIST);
    dlist_push_tail(PredXact.availableList, SERIALIZABLEXACT.at(PredXact.element, i).xactLink);
  }
  PredXact.OldCommittedSxact = CreatePredXact();
  PredXact.OldCommittedSxact.procNumber = -1, PredXact.OldCommittedSxact.localTransactionId = 0;
  PredXact.OldCommittedSxact.prepareSeqNo = 0n;
  PredXact.OldCommittedSxact.commitSeqNo = 0n;
  PredXact.OldCommittedSxact.SeqNo.lastCommitBeforeSnapshot = 0n;
  dlist_init(PredXact.OldCommittedSxact.outConflicts);
  dlist_init(PredXact.OldCommittedSxact.inConflicts);
  dlist_init(PredXact.OldCommittedSxact.predicateLocks);
  dlist_node_init(PredXact.OldCommittedSxact.finishedLink);
  dlist_init(PredXact.OldCommittedSxact.possibleUnsafeConflicts);
  PredXact.OldCommittedSxact.topXid = InvalidTransactionId;
  PredXact.OldCommittedSxact.finishedBefore = InvalidTransactionId;
  PredXact.OldCommittedSxact.xmin = InvalidTransactionId;
  PredXact.OldCommittedSxact.flags = SXACT_FLAG_COMMITTED;
  PredXact.OldCommittedSxact.pid = 0;
  PredXact.OldCommittedSxact.pgprocno = -1;
  // Initialize the rw-conflict pool
  dlist_init(RWConflictPool.availableList);
  RWConflictPool.element = RWConflictData.from(RWConflictPool, RWConflictPoolHeaderDataSize);
  max_rw_conflicts = Number(BigInt.asIntN(32, BigInt.asIntN(64, max_serializable_xacts * 5n)));
  // Add all elements to available list, clean.
  for (let i: number = 0; i < max_rw_conflicts; i++) {
    dlist_push_tail(RWConflictPool.availableList, RWConflictData.at(RWConflictPool.element, i).outLink);
  }
  // Initialize the list of finished serializable transactions
  dlist_init(FinishedSerializableTransactions);
  // Initialize SerialControl to reflect empty SLRU.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 52).lock, LW_EXCLUSIVE);
  serialControl.headPage = -1n;
  serialControl.headXid = InvalidTransactionId;
  serialControl.tailXid = InvalidTransactionId;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 52).lock);
  // This never changes, so let's keep a local copy.
  OldCommittedSxact = PredXact.OldCommittedSxact;
  // Pre-calculate the hash and partition lock of the scratch entry
  ScratchTargetTagHash = get_hash_value(PredicateLockTargetHash, ScratchTargetTag);
  ScratchPartitionLock = LWLockPadded.at(MainLWLockArray, (202 + ScratchTargetTagHash % 16) >>> 0).lock;
}

export function PredicateLockShmemAttach(arg: any): void {
  // This never changes, so let's keep a local copy.
  OldCommittedSxact = PredXact.OldCommittedSxact;
  // Pre-calculate the hash and partition lock of the scratch entry
  ScratchTargetTagHash = get_hash_value(PredicateLockTargetHash, ScratchTargetTag);
  ScratchPartitionLock = LWLockPadded.at(MainLWLockArray, (202 + ScratchTargetTagHash % 16) >>> 0).lock;
}

/**
 * Compute the hash code associated with a PREDICATELOCKTAG.
 *
 * Because we want to use just one set of partition locks for both the
 * PREDICATELOCKTARGET and PREDICATELOCK hash tables, we have to make sure
 * that PREDICATELOCKs fall into the same partition number as their
 * associated PREDICATELOCKTARGETs.  dynahash.c expects the partition number
 * to be the low-order bits of the hash code, and therefore a
 * PREDICATELOCKTAG's hash code must have the same low-order bits as the
 * associated PREDICATELOCKTARGETTAG's hash code.  We achieve this with this
 * specialized hash function.
 */
export function predicatelock_hash(key: any, keysize: number): number {
  const predicatelocktag: PREDICATELOCKTAG = PREDICATELOCKTAG.of(key);
  let targethash: number = 0;
  // Look into the associated target object, and compute its hash code
  targethash = get_hash_value(PredicateLockTargetHash, predicatelocktag.myTarget);
  return (targethash ^ (addrOf(predicatelocktag.myXact ?? 0) >>> 0 << 4) >>> 0) >>> 0;
}

/**
 * GetPredicateLockStatusData
 *   Return a table containing the internal state of the predicate
 *   lock manager for use in pg_lock_status.
 *
 * Like GetLockStatusData, this function tries to hold the partition LWLocks
 * for as short a time as possible by returning two arrays that simply
 * contain the PREDICATELOCKTARGETTAG and SERIALIZABLEXACT for each lock
 * table entry. Multiple copies of the same PREDICATELOCKTARGETTAG and
 * SERIALIZABLEXACT will likely appear.
 */
export function GetPredicateLockStatusData(): PredicateLockData {
  let data: PredicateLockData = null;
  let i: number = 0;
  let els: number = 0;
  let el: number = 0;
  let predlock: PREDICATELOCK = null;
  data = new PredicateLockData();
  // To ensure consistency, take simultaneous locks on all partition locks
  // in ascending order, then SerializableXactHashLock.
  for (i = 0; i < NUM_PREDICATELOCK_PARTITIONS; i++) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 202 + i).lock, LW_SHARED);
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_SHARED);
  // Get number of locks and allocate appropriately-sized arrays.
  els = Number(BigInt.asIntN(32, hash_get_num_entries(PredicateLockHash)));
  data.nelements = els;
  data.locktags = PREDICATELOCKTARGETTAG.palloc(PREDICATELOCKTARGETTAG.$size * els);
  data.xacts = SERIALIZABLEXACT.palloc(sizeof(SERIALIZABLEXACT) * els);
  const seqstat = new HASH_SEQ_STATUS();
  // Scan through PredicateLockHash and copy contents
  hash_seq_init(seqstat, PredicateLockHash);
  el = 0;
  while (predlock = PREDICATELOCK.of(hash_seq_search(seqstat))) {
    setPlain(PREDICATELOCKTARGETTAG.at(data.locktags, el), predlock.myTarget, 16);
    SERIALIZABLEXACT.at(data.xacts, el).$set(predlock.myXact);
    el++;
  }
  // Release locks in reverse order
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
  for (i = NUM_PREDICATELOCK_PARTITIONS - 1; i >= 0; i--) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 202 + i).lock);
  }
  return data;
}

/**
 * Free up shared memory structures by pushing the oldest sxact (the one at
 * the front of the SummarizeOldestCommittedSxact queue) into summary form.
 * Each call will free exactly one SERIALIZABLEXACT structure and may also
 * free one or more of these structures: SERIALIZABLEXID, PREDICATELOCK,
 * PREDICATELOCKTARGET, RWConflictData.
 */
export function SummarizeOldestCommittedSxact(): void {
  let sxact: SERIALIZABLEXACT = null;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 29).lock, LW_EXCLUSIVE);
  // This function is only called if there are no sxact slots available.
  // Some of them must belong to old, already-finished transactions, so
  // there should be something in FinishedSerializableTransactions list that
  // we can summarize. However, there's a race condition: while we were not
  // holding any locks, a transaction might have ended and cleaned up all
  // the finished sxact entries already, freeing up their sxact slots. In
  // that case, we have nothing to do here. The caller will find one of the
  // slots released by the other backend when it retries.
  if (dlist_is_empty(FinishedSerializableTransactions)) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 29).lock);
    return;
  }
  // Grab the first sxact off the finished list -- this will be the earliest
  // commit.  Remove it from the list.
  sxact = containerOf(dlist_head_node(FinishedSerializableTransactions), SERIALIZABLEXACT, 80);
  dlist_delete_thoroughly(sxact.finishedLink);
  // Add to SLRU summary information.
  if (sxact.topXid !== 0 && !((sxact.flags & 0x20) !== 0)) {
    SerialAdd(sxact.topXid, (sxact.flags & 0x10) !== 0 ? sxact.$m.getU64(sxact.$o + 24 /* SeqNo.earliestOutConflictCommit */) : InvalidSerCommitSeqNo);
  }
  // Summarize and release the detail.
  ReleaseOneSerializableXact(sxact, false, true);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 29).lock);
}

/**
 * GetSafeSnapshot
 *   Obtain and register a snapshot for a READ ONLY DEFERRABLE
 *   transaction. Ensures that the snapshot is "safe", i.e. a
 *   read-only transaction running on it can execute serializably
 *   without further checks. This requires waiting for concurrent
 *   transactions to complete, and retrying with a new snapshot if
 *   one of them could possibly create a conflict.
 *
 *   As with GetSerializableTransactionSnapshot (which this is a subroutine
 *   for), the passed-in Snapshot pointer should reference a static data
 *   area that can safely be passed to GetSnapshotData.
 */
export function GetSafeSnapshot(origSnapshot: SnapshotData): SnapshotData {
  let snapshot: SnapshotData = null;
  while (true) {
    // GetSerializableTransactionSnapshotInt is going to call
    // GetSnapshotData, so we need to provide it the static snapshot area
    // our caller passed to us.  The pointer returned is actually the same
    // one passed to it, but we avoid assuming that here.
    snapshot = GetSerializableTransactionSnapshotInt(origSnapshot, null, InvalidPid);
    if (MySerializableXact === null) {
      return snapshot; // no concurrent r/w xacts; it's safe
    }
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_EXCLUSIVE);
    // Wait for concurrent transactions to finish. Stop early if one of
    // them marked us as conflicted.
    MySerializableXact.flags = (MySerializableXact.flags | SXACT_FLAG_DEFERRABLE_WAITING) >>> 0;
    while (!(dlist_is_empty(MySerializableXact.possibleUnsafeConflicts) || (MySerializableXact.flags & 0x100) !== 0)) {
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
      ProcWaitForSignal(WAIT_EVENT_SAFE_SNAPSHOT);
      LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_EXCLUSIVE);
    }
    MySerializableXact.flags = (MySerializableXact.flags & 4294967231) >>> 0;
    if (!((MySerializableXact.flags & 0x100) !== 0)) {
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
      break;
      // success
    }
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
    // else, need to retry...
    ereport(13, $c, 1532, 'GetSafeSnapshot')?.(errcode(16777220), errmsg_internal("deferrable snapshot was unsafe; trying a new one"));
    ReleasePredicateLocks(false, false);
  }
  // Now we have a safe snapshot, so we don't need to do any further checks.
  ReleasePredicateLocks(false, true);
  return snapshot;
}

/**
 * GetSafeSnapshotBlockingPids
 *   If the specified process is currently blocked in GetSafeSnapshot,
 *   write the process IDs of all processes that it is blocked by
 *   into the caller-supplied buffer output[].  The list is truncated at
 *   output_size, and the number of PIDs written into the buffer is
 *   returned.  Returns zero if the given PID is not currently blocked
 *   in GetSafeSnapshot.
 */
export function GetSafeSnapshotBlockingPids(blocked_pid: number, output: Arr<number>, output_size: number): number {
  let num_written: number = 0;
  let blocking_sxact: SERIALIZABLEXACT = null;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_SHARED);
  const iter = new dlist_iter();
  // Find blocked_pid's SERIALIZABLEXACT by linear search.
  for (iter.end = PredXact.activeList, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const sxact: SERIALIZABLEXACT = containerOf(iter.cur, SERIALIZABLEXACT, 96);
    if (sxact.pid === blocked_pid) {
      blocking_sxact = sxact;
      break;
    }
  }
  // Did we find it, and is it currently waiting in GetSafeSnapshot?
  if (blocking_sxact !== null && (blocking_sxact.flags & 0x40) !== 0) {
    // Traverse the list of possible unsafe conflicts collecting PIDs.
    for (iter.end = blocking_sxact.possibleUnsafeConflicts, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
      const possibleUnsafeConflict: RWConflictData = containerOf(iter.cur, RWConflictData, 16);
      output[num_written++] = possibleUnsafeConflict.sxactOut.pid;
      if (num_written >= output_size) {
        break;
      }
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
  return num_written;
}

/**
 * Acquire a snapshot that can be used for the current transaction.
 *
 * Make sure we have a SERIALIZABLEXACT reference in MySerializableXact.
 * It should be current for this process and be contained in PredXact.
 *
 * The passed-in Snapshot pointer should reference a static data area that
 * can safely be passed to GetSnapshotData.  The return value is actually
 * always this same pointer; no new snapshot data structure is allocated
 * within this function.
 */
export function GetSerializableTransactionSnapshot(snapshot: SnapshotData): SnapshotData {
  // Can't use serializable mode while recovery is still active, as it is,
  // for example, on a hot standby.  We could get here despite the check in
  // check_transaction_isolation() if default_transaction_isolation is set
  // to serializable, so phrase the hint accordingly.
  if (RecoveryInProgress()) {
    throw ereport(21, $c, 1622, 'GetSerializableTransactionSnapshot')(errcode(1088), errmsg("cannot use serializable mode in a hot standby"), errdetail("\"default_transaction_isolation\" is set to \"serializable\"."), errhint("You can use \"SET default_transaction_isolation = 'repeatable read'\" to change the default."));
  }
  // A special optimization is available for SERIALIZABLE READ ONLY
  // DEFERRABLE transactions -- we can wait for a suitable snapshot and
  // thereby avoid all SSI overhead once it's running.
  if (XactReadOnly && XactDeferrable) {
    return GetSafeSnapshot(snapshot);
  }
  return GetSerializableTransactionSnapshotInt(snapshot, null, InvalidPid);
}

/**
 * Import a snapshot to be used for the current transaction.
 *
 * This is nearly the same as GetSerializableTransactionSnapshot, except that
 * we don't take a new snapshot, but rather use the data we're handed.
 *
 * The caller must have verified that the snapshot came from a serializable
 * transaction; and if we're read-write, the source transaction must not be
 * read-only.
 */
export function SetSerializableTransactionSnapshot(snapshot: SnapshotData, sourcevxid: VirtualTransactionId, sourcepid: number): void {
  // If this is called by parallel.c in a parallel worker, we don't want to
  // create a SERIALIZABLEXACT just yet because the leader's
  // SERIALIZABLEXACT will be installed with AttachSerializableXact().  We
  // also don't want to reject SERIALIZABLE READ ONLY DEFERRABLE in this
  // case, because the leader has already determined that the snapshot it
  // has passed us is safe.  So there is nothing for us to do.
  if (ParallelWorkerNumber >= 0) {
    return;
  }
  // We do not allow SERIALIZABLE READ ONLY DEFERRABLE transactions to
  // import snapshots, since there's no way to wait for a safe snapshot when
  // we're using the snap we're told to.  (XXX instead of throwing an error,
  // we could just ignore the XactDeferrable flag?)
  if (XactReadOnly && XactDeferrable) {
    throw ereport(21, $c, 1675, 'SetSerializableTransactionSnapshot')(errcode(1088), errmsg("a snapshot-importing transaction must not be READ ONLY DEFERRABLE"));
  }
  GetSerializableTransactionSnapshotInt(snapshot, sourcevxid, sourcepid);
}

/**
 * Guts of GetSerializableTransactionSnapshot
 *
 * If sourcevxid is valid, this is actually an import operation and we should
 * skip calling GetSnapshotData, because the snapshot contents are already
 * loaded up.  HOWEVER: to avoid race conditions, we must check that the
 * source xact is still running after we acquire SerializableXactHashLock.
 * We do that by calling ProcArrayInstallImportedXmin.
 */
export function GetSerializableTransactionSnapshotInt(snapshot: SnapshotData, sourcevxid: VirtualTransactionId, sourcepid: number): SnapshotData {
  let proc: PGPROC = null;
  let sxact: SERIALIZABLEXACT = null;
  let othersxact: SERIALIZABLEXACT = null;
  // We only do this for serializable transactions.  Once.
  // Since all parts of a serializable transaction must use the same
  // snapshot, it is too late to establish one after a parallel operation
  // has begun.
  if (IsInParallelMode()) {
    throw elog(21, $c, 1713, 'GetSerializableTransactionSnapshotInt')("cannot establish serializable snapshot during a parallel operation");
  }
  proc = MyProc;
  const vxid = VirtualTransactionId.alloc();
  vxid.procNumber = proc.$m.getI32(proc.$o + 52 /* vxid.procNumber */), vxid.localTransactionId = proc.$m.getU32(proc.$o + 56 /* vxid.lxid */);
  // First we get the sxact structure, which may involve looping and access
  // to the "finished" list to free a structure for use.
  //
  // We must hold SerializableXactHashLock when taking/checking the snapshot
  // to avoid race conditions, for much the same reasons that
  // GetSnapshotData takes the ProcArrayLock.  Since we might have to
  // release SerializableXactHashLock to call SummarizeOldestCommittedSxact,
  // this means we have to create the sxact first, which is a bit annoying
  // (in particular, an elog(ERROR) in procarray.c would cause us to leak
  // the sxact).  Consider refactoring to avoid this.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_EXCLUSIVE);
  do {
    sxact = CreatePredXact();
    // If null, push out committed sxact to SLRU summary & retry.
    if (sxact === null) {
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
      SummarizeOldestCommittedSxact();
      LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_EXCLUSIVE);
    }
  } while (sxact === null);
  // Get the snapshot, or check that it's safe to use
  if (sourcevxid === null) {
    snapshot = GetSnapshotData(snapshot);
  } else if (!ProcArrayInstallImportedXmin(snapshot.xmin, sourcevxid)) {
    ReleasePredXact(sxact);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
    throw ereport(21, $c, 1754, 'GetSerializableTransactionSnapshotInt')(errcode(325), errmsg("could not import the requested snapshot"), errdetail("The source process with PID %d is not running anymore.", sourcepid));
  }
  // If there are no serializable transactions which are not read-only, we
  // can "opt out" of predicate locking and conflict checking for a
  // read-only transaction.
  //
  // The reason this is safe is that a read-only transaction can only become
  // part of a dangerous structure if it overlaps a writable transaction
  // which in turn overlaps a writable transaction which committed before
  // the read-only transaction started.  A new writable transaction can
  // overlap this one, but it can't meet the other condition of overlapping
  // a transaction which committed before this one started.
  if (XactReadOnly && PredXact.WritableSxactCount === 0) {
    ReleasePredXact(sxact);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
    return snapshot;
  }
  // Initialize the structure.
  setPlain(sxact, vxid, 8);
  sxact.$m.setU64(sxact.$o + 24 /* SeqNo.lastCommitBeforeSnapshot */, PredXact.LastSxactCommitSeqNo);
  sxact.prepareSeqNo = InvalidSerCommitSeqNo;
  sxact.commitSeqNo = InvalidSerCommitSeqNo;
  dlist_init(sxact.outConflicts);
  dlist_init(sxact.inConflicts);
  dlist_init(sxact.possibleUnsafeConflicts);
  sxact.topXid = GetTopTransactionIdIfAny();
  sxact.finishedBefore = InvalidTransactionId;
  sxact.xmin = snapshot.xmin;
  sxact.pid = MyProcPid;
  sxact.pgprocno = MyProcNumber;
  dlist_init(sxact.predicateLocks);
  dlist_node_init(sxact.finishedLink);
  sxact.flags = 0;
  if (XactReadOnly) {
    sxact.flags = (sxact.flags | SXACT_FLAG_READ_ONLY) >>> 0;
    const iter = new dlist_iter();
    // Register all concurrent r/w transactions as possible conflicts; if
    // all of them commit without any outgoing conflicts to earlier
    // transactions then this snapshot can be deemed safe (and we can run
    // without tracking predicate locks).
    for (iter.end = PredXact.activeList, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
      othersxact = containerOf(iter.cur, SERIALIZABLEXACT, 96);
      if (!((othersxact.flags & 0x1) !== 0) && !((othersxact.flags & 0x8) !== 0) && !((othersxact.flags & 0x20) !== 0)) {
        SetPossibleUnsafeConflict(sxact, othersxact);
      }
    }
    // If we didn't find any possibly unsafe conflicts because every
    // uncommitted writable transaction turned out to be doomed, then we
    // can "opt out" immediately.  See comments above the earlier check
    // for PredXact->WritableSxactCount == 0.
    if (dlist_is_empty(sxact.possibleUnsafeConflicts)) {
      ReleasePredXact(sxact);
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
      return snapshot;
    }
  } else {
    ++PredXact.WritableSxactCount;
  }
  // Maintain serializable global xmin info.
  if (PredXact.SxactGlobalXmin === 0) {
    PredXact.SxactGlobalXmin = snapshot.xmin;
    PredXact.SxactGlobalXminCount = 1;
    SerialSetActiveSerXmin(snapshot.xmin);
  } else if (snapshot.xmin === PredXact.SxactGlobalXmin) {
    PredXact.SxactGlobalXminCount++;
  } else {
  }
  MySerializableXact = sxact;
  MyXactDidWrite = false; // haven't written anything yet
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
  CreateLocalPredicateLockHash();
  return snapshot;
}

export function CreateLocalPredicateLockHash(): void {
  // Initialize the backend-local hash table of parent locks
  const hash_ctl = new HASHCTL();
  hash_ctl.keysize = PREDICATELOCKTARGETTAG.$size;
  hash_ctl.entrysize = LOCALPREDICATELOCK.$size, hash_ctl.$entry = LOCALPREDICATELOCK;
  LocalPredicateLockHash = hash_create($("Local predicate lock"), BigInt(max_predicate_locks_per_xact), hash_ctl, HASH_ELEM | HASH_BLOBS);
}

/**
 * Register the top level XID in SerializableXidHash.
 * Also store it for easy reference in MySerializableXact.
 */
export function RegisterPredicateLockingXid(xid: TransactionId): void {
  let sxid: SERIALIZABLEXID = null;
  const found = [false];
  // If we're not tracking predicate lock data for this transaction, we
  // should ignore the request and return quickly.
  if (MySerializableXact === null) {
    return;
  }
  // We should have a valid XID and be at the top level.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_EXCLUSIVE);
  // This should only be done once per transaction.
  MySerializableXact.topXid = xid;
  const sxidtag = SERIALIZABLEXIDTAG.alloc();
  sxidtag.xid = xid;
  sxid = SERIALIZABLEXID.of(hash_search(SerializableXidHash, sxidtag, HASH_ENTER, found));
  // Initialize the structure.
  sxid.myXact = MySerializableXact;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
}

/**
 * Check whether there are any predicate locks held by any transaction
 * for the page at the given block number.
 *
 * Note that the transaction may be completed but not yet subject to
 * cleanup due to overlapping serializable transactions.  This must
 * return valid information regardless of transaction isolation level.
 *
 * Also note that this doesn't check for a conflicting relation lock,
 * just a lock specifically on the given page.
 *
 * One use is to support proper behavior during GiST index vacuum.
 */
export function PageIsPredicateLocked(relation: RelationData, blkno: BlockNumber): boolean {
  let targettaghash: number = 0;
  let partitionLock: LWLock = null;
  let target: PREDICATELOCKTARGET = null;
  const targettag = PREDICATELOCKTARGETTAG.alloc();
  targettag.locktag_field1 = relation.rd_locator.dbOid, targettag.locktag_field2 = relation.rd_id, targettag.locktag_field3 = blkno, targettag.locktag_field4 = 0;
  targettaghash = get_hash_value(PredicateLockTargetHash, targettag);
  partitionLock = LWLockPadded.at(MainLWLockArray, (202 + targettaghash % 16) >>> 0).lock;
  LWLockAcquire(partitionLock, LW_SHARED);
  target = PREDICATELOCKTARGET.of(hash_search_with_hash_value(PredicateLockTargetHash, targettag, targettaghash, HASH_FIND, null));
  LWLockRelease(partitionLock);
  return target !== null;
}

/**
 * Check whether a particular lock is held by this transaction.
 *
 * Important note: this function may return false even if the lock is
 * being held, because it uses the local lock table which is not
 * updated if another transaction modifies our lock list (e.g. to
 * split an index page). It can also return true when a coarser
 * granularity lock that covers this target is being held. Be careful
 * to only use this function in circumstances where such errors are
 * acceptable!
 */
export function PredicateLockExists(targettag: PREDICATELOCKTARGETTAG): boolean {
  let lock: LOCALPREDICATELOCK = null;
  // check local hash table
  lock = hash_search(LocalPredicateLockHash, targettag, HASH_FIND, null);
  if (lock === null) {
    return false;
  }
  // Found entry in the table, but still need to check whether it's actually
  // held -- it could just be a parent of some held lock.
  return lock.held;
}

/**
 * Return the parent lock tag in the lock hierarchy: the next coarser
 * lock that covers the provided tag.
 *
 * Returns true and sets *parent to the parent tag if one exists,
 * returns false if none exists.
 */
export function GetParentPredicateLockTag(tag: PREDICATELOCKTARGETTAG, parent: PREDICATELOCKTARGETTAG): boolean {
  switch (tag.locktag_field4 !== 0 ? PREDLOCKTAG_TUPLE : tag.locktag_field3 !== 0xffffffff ? PREDLOCKTAG_PAGE : PREDLOCKTAG_RELATION) {
    case PREDLOCKTAG_RELATION:
      // relation locks have no parent lock
      return false;
    case PREDLOCKTAG_PAGE:
      // parent lock is relation lock
      parent.locktag_field1 = tag.locktag_field1, parent.locktag_field2 = tag.locktag_field2, parent.locktag_field3 = 0xffffffff, parent.locktag_field4 = 0;
      return true;
    case PREDLOCKTAG_TUPLE:
      // parent lock is page lock
      parent.locktag_field1 = tag.locktag_field1, parent.locktag_field2 = tag.locktag_field2, parent.locktag_field3 = tag.locktag_field3, parent.locktag_field4 = 0;
      return true;
  }
  // not reachable
  return false;
}

/**
 * Check whether the lock we are considering is already covered by a
 * coarser lock for our transaction.
 *
 * Like PredicateLockExists, this function might return a false
 * negative, but it will never return a false positive.
 */
export function CoarserLockCovers(newtargettag: PREDICATELOCKTARGETTAG): boolean {
  let targettag = PREDICATELOCKTARGETTAG.alloc();
  setPlain(targettag, newtargettag, 16);
  const parenttag = PREDICATELOCKTARGETTAG.alloc();
  // check parents iteratively until no more
  while (GetParentPredicateLockTag(targettag, parenttag)) {
    setPlain(targettag, parenttag, 16);
    if (PredicateLockExists(targettag)) {
      return true;
    }
  }
  // no more parents to check; lock is not covered
  return false;
}

/**
 * Remove the dummy entry from the predicate lock target hash, to free up some
 * scratch space. The caller must be holding SerializablePredicateListLock,
 * and must restore the entry with RestoreScratchTarget() before releasing the
 * lock.
 *
 * If lockheld is true, the caller is already holding the partition lock
 * of the partition containing the scratch entry.
 */
export function RemoveScratchTarget(lockheld: boolean): void {
  const found = [false];
  if (!lockheld) {
    LWLockAcquire(ScratchPartitionLock, LW_EXCLUSIVE);
  }
  hash_search_with_hash_value(PredicateLockTargetHash, ScratchTargetTag, ScratchTargetTagHash, HASH_REMOVE, found);
  if (!lockheld) {
    LWLockRelease(ScratchPartitionLock);
  }
}

/** Re-insert the dummy entry in predicate lock target hash. */
export function RestoreScratchTarget(lockheld: boolean): void {
  const found = [false];
  if (!lockheld) {
    LWLockAcquire(ScratchPartitionLock, LW_EXCLUSIVE);
  }
  hash_search_with_hash_value(PredicateLockTargetHash, ScratchTargetTag, ScratchTargetTagHash, HASH_ENTER, found);
  if (!lockheld) {
    LWLockRelease(ScratchPartitionLock);
  }
}

/**
 * Check whether the list of related predicate locks is empty for a
 * predicate lock target, and remove the target if it is.
 */
export function RemoveTargetIfNoLongerUsed(target: PREDICATELOCKTARGET, targettaghash: number): void {
  let rmtarget: PREDICATELOCKTARGET = null;
  // Can't remove it until no locks at this target.
  if (!dlist_is_empty(target.predicateLocks)) {
    return;
  }
  // Actually remove the target.
  rmtarget = PREDICATELOCKTARGET.of(hash_search_with_hash_value(PredicateLockTargetHash, target, targettaghash, HASH_REMOVE, null));
}

/**
 * Delete child target locks owned by this process.
 * This implementation is assuming that the usage of each target tag field
 * is uniform.  No need to make this hard if we don't have to.
 *
 * We acquire an LWLock in the case of parallel mode, because worker
 * backends have access to the leader's SERIALIZABLEXACT.  Otherwise,
 * we aren't acquiring LWLocks for the predicate lock or lock
 * target structures associated with this transaction unless we're going
 * to modify them, because no other process is permitted to modify our
 * locks.
 */
export function DeleteChildTargetLocks(newtargettag: PREDICATELOCKTARGETTAG): void {
  let sxact: SERIALIZABLEXACT = null;
  let predlock: PREDICATELOCK = null;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 30).lock, LW_SHARED);
  sxact = MySerializableXact;
  if (IsInParallelMode()) {
    LWLockAcquire(sxact.perXactPredicateListLock, LW_EXCLUSIVE);
  }
  const iter = new dlist_mutable_iter();
  for (iter.end = sxact.predicateLocks, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    let oldtarget: PREDICATELOCKTARGET = null;
    predlock = containerOf(iter.cur, PREDICATELOCK, 32);
    let oldlocktag = PREDICATELOCKTAG.alloc();
    assignAs(PREDICATELOCKTAG, oldlocktag, predlock);
    oldtarget = oldlocktag.myTarget;
    let oldtargettag = PREDICATELOCKTARGETTAG.alloc();
    setPlain(oldtargettag, oldtarget, 16);
    if (oldtargettag.locktag_field2 === newtargettag.locktag_field2 && (newtargettag.locktag_field4 & 0xffff) === 0 && ((oldtargettag.locktag_field4 & 0xffff) !== 0 && newtargettag.locktag_field3 === oldtargettag.locktag_field3 || newtargettag.locktag_field3 === 0xffffffff && oldtargettag.locktag_field3 !== 0xffffffff) && oldtargettag.locktag_field1 === newtargettag.locktag_field1) {
      let oldtargettaghash: number = 0;
      let partitionLock: LWLock = null;
      let rmpredlock: PREDICATELOCK = null;
      oldtargettaghash = get_hash_value(PredicateLockTargetHash, oldtargettag);
      partitionLock = LWLockPadded.at(MainLWLockArray, (202 + oldtargettaghash % 16) >>> 0).lock;
      LWLockAcquire(partitionLock, LW_EXCLUSIVE);
      dlist_delete(predlock.xactLink);
      dlist_delete(predlock.targetLink);
      rmpredlock = PREDICATELOCK.of(hash_search_with_hash_value(PredicateLockHash, oldlocktag, (oldtargettaghash ^ (addrOf(oldlocktag.myXact ?? 0) >>> 0 << 4) >>> 0) >>> 0, HASH_REMOVE, null));
      RemoveTargetIfNoLongerUsed(oldtarget, oldtargettaghash);
      LWLockRelease(partitionLock);
      DecrementParentLocks(oldtargettag);
    }
  }
  if (IsInParallelMode()) {
    LWLockRelease(sxact.perXactPredicateListLock);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 30).lock);
}

/**
 * Returns the promotion limit for a given predicate lock target.  This is the
 * max number of descendant locks allowed before promoting to the specified
 * tag. Note that the limit includes non-direct descendants (e.g., both tuples
 * and pages for a relation lock).
 *
 * Currently the default limit is 2 for a page lock, and half of the value of
 * max_pred_locks_per_transaction - 1 for a relation lock, to match behavior
 * of earlier releases when upgrading.
 *
 * TODO SSI: We should probably add additional GUCs to allow a maximum ratio
 * of page and tuple locks based on the pages in a relation, and the maximum
 * ratio of tuple locks to tuples in a page.  This would provide more
 * generally "balanced" allocation of locks to where they are most useful,
 * while still allowing the absolute numbers to prevent one relation from
 * tying up all predicate lock resources.
 */
export function MaxPredicateChildLocks(tag: PREDICATELOCKTARGETTAG): number {
  switch (tag.locktag_field4 !== 0 ? PREDLOCKTAG_TUPLE : tag.locktag_field3 !== 0xffffffff ? PREDLOCKTAG_PAGE : PREDLOCKTAG_RELATION) {
    case PREDLOCKTAG_RELATION:
      return max_predicate_locks_per_relation < 0 ? Math.trunc(max_predicate_locks_per_xact / -max_predicate_locks_per_relation) - 1 : max_predicate_locks_per_relation;
    case PREDLOCKTAG_PAGE:
      return max_predicate_locks_per_page;
    case PREDLOCKTAG_TUPLE:
      // not reachable: nothing is finer-granularity than a tuple, so we
      // should never try to promote to it.
      return 0;
  }
  // not reachable
  return 0;
}

/**
 * For all ancestors of a newly-acquired predicate lock, increment
 * their child count in the parent hash table. If any of them have
 * more descendants than their promotion threshold, acquire the
 * coarsest such lock.
 *
 * Returns true if a parent lock was acquired and false otherwise.
 */
export function CheckAndPromotePredicateLockRequest(reqtag: PREDICATELOCKTARGETTAG): boolean {
  let parentlock: LOCALPREDICATELOCK = null;
  const found = [false];
  let promote: boolean = false;
  promote = false;
  let targettag = PREDICATELOCKTARGETTAG.alloc();
  setPlain(targettag, reqtag, 16);
  const nexttag = PREDICATELOCKTARGETTAG.alloc();
  let promotiontag = PREDICATELOCKTARGETTAG.alloc();
  // check parents iteratively
  while (GetParentPredicateLockTag(targettag, nexttag)) {
    setPlain(targettag, nexttag, 16);
    parentlock = hash_search(LocalPredicateLockHash, targettag, HASH_ENTER, found);
    if (!found[0]) {
      parentlock.held = false;
      parentlock.childLocks = 1;
    } else {
      parentlock.childLocks++;
    }
    if (parentlock.childLocks > MaxPredicateChildLocks(targettag)) {
      // We should promote to this parent lock. Continue to check its
      // ancestors, however, both to get their child counts right and to
      // check whether we should just go ahead and promote to one of
      // them.
      setPlain(promotiontag, targettag, 16);
      promote = true;
    }
  }
  if (promote) {
    // acquire coarsest ancestor eligible for promotion
    PredicateLockAcquire(promotiontag);
    return true;
  } else {
    return false;
  }
}

/**
 * When releasing a lock, decrement the child count on all ancestor
 * locks.
 *
 * This is called only when releasing a lock via
 * DeleteChildTargetLocks (i.e. when a lock becomes redundant because
 * we've acquired its parent, possibly due to promotion) or when a new
 * MVCC write lock makes the predicate lock unnecessary. There's no
 * point in calling it when locks are released at transaction end, as
 * this information is no longer needed.
 */
export function DecrementParentLocks(targettag: PREDICATELOCKTARGETTAG): void {
  let parenttag = PREDICATELOCKTARGETTAG.alloc();
  setPlain(parenttag, targettag, 16);
  const nexttag = PREDICATELOCKTARGETTAG.alloc();
  while (GetParentPredicateLockTag(parenttag, nexttag)) {
    let targettaghash: number = 0;
    let parentlock: LOCALPREDICATELOCK = null;
    let rmlock: LOCALPREDICATELOCK = null;
    setPlain(parenttag, nexttag, 16);
    targettaghash = get_hash_value(PredicateLockTargetHash, parenttag);
    parentlock = hash_search_with_hash_value(LocalPredicateLockHash, parenttag, targettaghash, HASH_FIND, null);
    // There's a small chance the parent lock doesn't exist in the lock
    // table. This can happen if we prematurely removed it because an
    // index split caused the child refcount to be off.
    if (parentlock === null) {
      continue;
    }
    parentlock.childLocks--;
    // Under similar circumstances the parent lock's refcount might be
    // zero. This only happens if we're holding that lock (otherwise we
    // would have removed the entry).
    if (parentlock.childLocks < 0) {
      parentlock.childLocks = 0;
    }
    if (parentlock.childLocks === 0 && !parentlock.held) {
      rmlock = hash_search_with_hash_value(LocalPredicateLockHash, parenttag, targettaghash, HASH_REMOVE, null);
    }
  }
}

/**
 * Indicate that a predicate lock on the given target is held by the
 * specified transaction. Has no effect if the lock is already held.
 *
 * This updates the lock table and the sxact's lock list, and creates
 * the lock target if necessary, but does *not* do anything related to
 * granularity promotion or the local lock table. See
 * PredicateLockAcquire for that.
 */
export function CreatePredicateLock(targettag: PREDICATELOCKTARGETTAG, targettaghash: number, sxact: SERIALIZABLEXACT): void {
  let target: PREDICATELOCKTARGET = null;
  let lock: PREDICATELOCK = null;
  let partitionLock: LWLock = null;
  const found = [false];
  partitionLock = LWLockPadded.at(MainLWLockArray, (202 + targettaghash % 16) >>> 0).lock;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 30).lock, LW_SHARED);
  if (IsInParallelMode()) {
    LWLockAcquire(sxact.perXactPredicateListLock, LW_EXCLUSIVE);
  }
  LWLockAcquire(partitionLock, LW_EXCLUSIVE);
  // Make sure that the target is represented.
  target = PREDICATELOCKTARGET.of(hash_search_with_hash_value(PredicateLockTargetHash, targettag, targettaghash, HASH_ENTER_NULL, found));
  if (target === null) {
    throw ereport(21, $c, 2405, 'CreatePredicateLock')(errcode(8389), errmsg("out of shared memory"), errhint("You might need to increase \"%s\".", "max_pred_locks_per_transaction"));
  }
  if (!found[0]) {
    dlist_init(target.predicateLocks);
  }
  const locktag = PREDICATELOCKTAG.alloc();
  // We've got the sxact and target, make sure they're joined.
  locktag.myTarget = target;
  locktag.myXact = sxact;
  lock = PREDICATELOCK.of(hash_search_with_hash_value(PredicateLockHash, locktag, (targettaghash ^ (addrOf(locktag.myXact ?? 0) >>> 0 << 4) >>> 0) >>> 0, HASH_ENTER_NULL, found));
  if (lock === null) {
    throw ereport(21, $c, 2420, 'CreatePredicateLock')(errcode(8389), errmsg("out of shared memory"), errhint("You might need to increase \"%s\".", "max_pred_locks_per_transaction"));
  }
  if (!found[0]) {
    dlist_push_tail(target.predicateLocks, lock.targetLink);
    dlist_push_tail(sxact.predicateLocks, lock.xactLink);
    lock.commitSeqNo = InvalidSerCommitSeqNo;
  }
  LWLockRelease(partitionLock);
  if (IsInParallelMode()) {
    LWLockRelease(sxact.perXactPredicateListLock);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 30).lock);
}

/**
 * Acquire a predicate lock on the specified target for the current
 * connection if not already held. This updates the local lock table
 * and uses it to implement granularity promotion. It will consolidate
 * multiple locks into a coarser lock if warranted, and will release
 * any finer-grained locks covered by the new one.
 */
export function PredicateLockAcquire(targettag: PREDICATELOCKTARGETTAG): void {
  let targettaghash: number = 0;
  const found = [false];
  let locallock: LOCALPREDICATELOCK = null;
  // Do we have the lock already, or a covering lock?
  if (PredicateLockExists(targettag)) {
    return;
  }
  if (CoarserLockCovers(targettag)) {
    return;
  }
  // the same hash and LW lock apply to the lock target and the local lock.
  targettaghash = get_hash_value(PredicateLockTargetHash, targettag);
  // Acquire lock in local table
  locallock = hash_search_with_hash_value(LocalPredicateLockHash, targettag, targettaghash, HASH_ENTER, found);
  locallock.held = true;
  if (!found[0]) {
    locallock.childLocks = 0;
  }
  // Actually create the lock
  CreatePredicateLock(targettag, targettaghash, MySerializableXact);
  // Lock has been acquired. Check whether it should be promoted to a
  // coarser granularity, or whether there are finer-granularity locks to
  // clean up.
  if (CheckAndPromotePredicateLockRequest(targettag)) {
    // Lock request was promoted to a coarser-granularity lock, and that
    // lock was acquired. It will delete this lock and any of its
    // children, so we're done.
  } else {
    // Clean up any finer-granularity locks
    if ((targettag.locktag_field4 !== 0 ? PREDLOCKTAG_TUPLE : targettag.locktag_field3 !== 0xffffffff ? PREDLOCKTAG_PAGE : PREDLOCKTAG_RELATION) !== PREDLOCKTAG_TUPLE) {
      DeleteChildTargetLocks(targettag);
    }
  }
}

/**
 *   PredicateLockRelation
 *
 * Gets a predicate lock at the relation level.
 * Skip if not in full serializable transaction isolation level.
 * Skip if this is a temporary table.
 * Clear any finer-grained predicate locks this session has on the relation.
 */
export function PredicateLockRelation(relation: RelationData, snapshot: SnapshotData): void {
  if (!SerializationNeededForRead(relation, snapshot)) {
    return;
  }
  const tag = PREDICATELOCKTARGETTAG.alloc();
  tag.locktag_field1 = relation.rd_locator.dbOid, tag.locktag_field2 = relation.rd_id, tag.locktag_field3 = 0xffffffff, tag.locktag_field4 = 0;
  PredicateLockAcquire(tag);
}

/**
 *   PredicateLockPage
 *
 * Gets a predicate lock at the page level.
 * Skip if not in full serializable transaction isolation level.
 * Skip if this is a temporary table.
 * Skip if a coarser predicate lock already covers this page.
 * Clear any finer-grained predicate locks this session has on the relation.
 */
export function PredicateLockPage(relation: RelationData, blkno: BlockNumber, snapshot: SnapshotData): void {
  if (!SerializationNeededForRead(relation, snapshot)) {
    return;
  }
  const tag = PREDICATELOCKTARGETTAG.alloc();
  tag.locktag_field1 = relation.rd_locator.dbOid, tag.locktag_field2 = relation.rd_id, tag.locktag_field3 = blkno, tag.locktag_field4 = 0;
  PredicateLockAcquire(tag);
}

/**
 *   PredicateLockTID
 *
 * Gets a predicate lock at the tuple level.
 * Skip if not in full serializable transaction isolation level.
 * Skip if this is a temporary table.
 */
export function PredicateLockTID(relation: RelationData, tid: ItemPointerData, snapshot: SnapshotData, tuple_xid: TransactionId): void {
  if (!SerializationNeededForRead(relation, snapshot)) {
    return;
  }
  // Return if this xact wrote it.
  if (relation.rd_index === null) {
    // If we wrote it; we already have a write lock.
    if (TransactionIdIsCurrentTransactionId(tuple_xid)) {
      return;
    }
  }
  const tag = PREDICATELOCKTARGETTAG.alloc();
  // Do quick-but-not-definitive test for a relation lock first.  This will
  // never cause a return when the relation is *not* locked, but will
  // occasionally let the check continue when there really *is* a relation
  // level lock.
  tag.locktag_field1 = relation.rd_locator.dbOid, tag.locktag_field2 = relation.rd_id, tag.locktag_field3 = 0xffffffff, tag.locktag_field4 = 0;
  if (PredicateLockExists(tag)) {
    return;
  }
  tag.locktag_field1 = relation.rd_locator.dbOid, tag.locktag_field2 = relation.rd_id, tag.locktag_field3 = ItemPointerGetBlockNumber(tid), tag.locktag_field4 = ItemPointerGetOffsetNumber(tid);
  PredicateLockAcquire(tag);
}

/**
 *   DeleteLockTarget
 *
 * Remove a predicate lock target along with any locks held for it.
 *
 * Caller must hold SerializablePredicateListLock and the
 * appropriate hash partition lock for the target.
 */
export function DeleteLockTarget(target: PREDICATELOCKTARGET, targettaghash: number): void {
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_EXCLUSIVE);
  const iter = new dlist_mutable_iter();
  for (iter.end = target.predicateLocks, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    const predlock: PREDICATELOCK = containerOf(iter.cur, PREDICATELOCK, 16);
    const found = [false];
    dlist_delete(predlock.xactLink);
    dlist_delete(predlock.targetLink);
    hash_search_with_hash_value(PredicateLockHash, predlock, (targettaghash ^ (addrOf(predlock.myXact ?? 0) >>> 0 << 4) >>> 0) >>> 0, HASH_REMOVE, found);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
  // Remove the target itself, if possible.
  RemoveTargetIfNoLongerUsed(target, targettaghash);
}

/**
 *   TransferPredicateLocksToNewTarget
 *
 * Move or copy all the predicate locks for a lock target, for use by
 * index page splits/combines and other things that create or replace
 * lock targets. If 'removeOld' is true, the old locks and the target
 * will be removed.
 *
 * Returns true on success, or false if we ran out of shared memory to
 * allocate the new target or locks. Guaranteed to always succeed if
 * removeOld is set (by using the scratch entry in PredicateLockTargetHash
 * for scratch space).
 *
 * Warning: the "removeOld" option should be used only with care,
 * because this function does not (indeed, can not) update other
 * backends' LocalPredicateLockHash. If we are only adding new
 * entries, this is not a problem: the local lock table is used only
 * as a hint, so missing entries for locks that are held are
 * OK. Having entries for locks that are no longer held, as can happen
 * when using "removeOld", is not in general OK. We can only use it
 * safely when replacing a lock with a coarser-granularity lock that
 * covers it, or if we are absolutely certain that no one will need to
 * refer to that lock in the future.
 *
 * Caller must hold SerializablePredicateListLock exclusively.
 */
export function TransferPredicateLocksToNewTarget(oldtargettag: PREDICATELOCKTARGETTAG, newtargettag: PREDICATELOCKTARGETTAG, removeOld: boolean): boolean {
  let oldtargettaghash: number = 0;
  let oldpartitionLock: LWLock = null;
  let oldtarget: PREDICATELOCKTARGET = null;
  let newtargettaghash: number = 0;
  let newpartitionLock: LWLock = null;
  let found = [false];
  let outOfShmem: boolean = false;
  exit: {
    outOfShmem = false;
    oldtargettaghash = get_hash_value(PredicateLockTargetHash, oldtargettag);
    newtargettaghash = get_hash_value(PredicateLockTargetHash, newtargettag);
    oldpartitionLock = LWLockPadded.at(MainLWLockArray, (202 + oldtargettaghash % 16) >>> 0).lock;
    newpartitionLock = LWLockPadded.at(MainLWLockArray, (202 + newtargettaghash % 16) >>> 0).lock;
    if (removeOld) {
      // Remove the dummy entry to give us scratch space, so we know we'll
      // be able to create the new lock target.
      RemoveScratchTarget(false);
    }
    // We must get the partition locks in ascending sequence to avoid
    // deadlocks. If old and new partitions are the same, we must request the
    // lock only once.
    if (oldpartitionLock.$o < newpartitionLock.$o) {
      LWLockAcquire(oldpartitionLock, (removeOld ? LW_EXCLUSIVE : LW_SHARED) >>> 0);
      LWLockAcquire(newpartitionLock, LW_EXCLUSIVE);
    } else if (oldpartitionLock.$o > newpartitionLock.$o) {
      LWLockAcquire(newpartitionLock, LW_EXCLUSIVE);
      LWLockAcquire(oldpartitionLock, (removeOld ? LW_EXCLUSIVE : LW_SHARED) >>> 0);
    } else {
      LWLockAcquire(newpartitionLock, LW_EXCLUSIVE);
    }
    // Look for the old target.  If not found, that's OK; no predicate locks
    // are affected, so we can just clean up and return. If it does exist,
    // walk its list of predicate locks and move or copy them to the new
    // target.
    oldtarget = PREDICATELOCKTARGET.of(hash_search_with_hash_value(PredicateLockTargetHash, oldtargettag, oldtargettaghash, HASH_FIND, null));
    if (oldtarget) {
      let newtarget: PREDICATELOCKTARGET = null;
      newtarget = PREDICATELOCKTARGET.of(hash_search_with_hash_value(PredicateLockTargetHash, newtargettag, newtargettaghash, HASH_ENTER_NULL, found));
      if (newtarget === null) {
        // Failed to allocate due to insufficient shmem
        outOfShmem = true;
        break exit;
      }
      // If we created a new entry, initialize it
      if (!found[0]) {
        dlist_init(newtarget.predicateLocks);
      }
      const newpredlocktag = PREDICATELOCKTAG.alloc();
      newpredlocktag.myTarget = newtarget;
      // Loop through all the locks on the old target, replacing them with
      // locks on the new target.
      LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_EXCLUSIVE);
      const iter = new dlist_mutable_iter();
      for (iter.end = oldtarget.predicateLocks, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
        const oldpredlock: PREDICATELOCK = containerOf(iter.cur, PREDICATELOCK, 16);
        let newpredlock: PREDICATELOCK = null;
        const oldCommitSeqNo: SerCommitSeqNo = oldpredlock.commitSeqNo;
        newpredlocktag.myXact = oldpredlock.myXact;
        if (removeOld) {
          dlist_delete(oldpredlock.xactLink);
          dlist_delete(oldpredlock.targetLink);
          hash_search_with_hash_value(PredicateLockHash, oldpredlock, (oldtargettaghash ^ (addrOf(oldpredlock.myXact ?? 0) >>> 0 << 4) >>> 0) >>> 0, HASH_REMOVE, found);
        }
        newpredlock = PREDICATELOCK.of(hash_search_with_hash_value(PredicateLockHash, newpredlocktag, (newtargettaghash ^ (addrOf(newpredlocktag.myXact ?? 0) >>> 0 << 4) >>> 0) >>> 0, HASH_ENTER_NULL, found));
        if (newpredlock === null) {
          // Out of shared memory. Undo what we've done so far.
          LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
          DeleteLockTarget(newtarget, newtargettaghash);
          outOfShmem = true;
          break exit;
        }
        if (!found[0]) {
          dlist_push_tail(newtarget.predicateLocks, newpredlock.targetLink);
          dlist_push_tail(newpredlocktag.myXact.predicateLocks, newpredlock.xactLink);
          newpredlock.commitSeqNo = oldCommitSeqNo;
        } else {
          if (newpredlock.commitSeqNo < oldCommitSeqNo) {
            newpredlock.commitSeqNo = oldCommitSeqNo;
          }
        }
      }
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
      if (removeOld) {
        RemoveTargetIfNoLongerUsed(oldtarget, oldtargettaghash);
      }
    }
  }
  // Release partition locks in reverse order of acquisition.
  if (oldpartitionLock.$o < newpartitionLock.$o) {
    LWLockRelease(newpartitionLock);
    LWLockRelease(oldpartitionLock);
  } else if (oldpartitionLock.$o > newpartitionLock.$o) {
    LWLockRelease(oldpartitionLock);
    LWLockRelease(newpartitionLock);
  } else {
    LWLockRelease(newpartitionLock);
  }
  if (removeOld) {
    // We shouldn't run out of memory if we're moving locks
    // Put the scratch entry back
    RestoreScratchTarget(false);
  }
  return !outOfShmem;
}

/**
 * Drop all predicate locks of any granularity from the specified relation,
 * which can be a heap relation or an index relation.  If 'transfer' is true,
 * acquire a relation lock on the heap for any transactions with any lock(s)
 * on the specified relation.
 *
 * This requires grabbing a lot of LW locks and scanning the entire lock
 * target table for matches.  That makes this more expensive than most
 * predicate lock management functions, but it will only be called for DDL
 * type commands that are expensive anyway, and there are fast returns when
 * no serializable transactions are active or the relation is temporary.
 *
 * We don't use the TransferPredicateLocksToNewTarget function because it
 * acquires its own locks on the partitions of the two targets involved,
 * and we'll already be holding all partition locks.
 *
 * We can't throw an error from here, because the call could be from a
 * transaction which is not serializable.
 *
 * NOTE: This is currently only called with transfer set to true, but that may
 * change.  If we decide to clean up the locks from a table on commit of a
 * transaction which executed DROP TABLE, the false condition will be useful.
 */
export function DropAllPredicateLocksFromTable(relation: RelationData, transfer: boolean): void {
  let oldtarget: PREDICATELOCKTARGET = null;
  let heaptarget: PREDICATELOCKTARGET = null;
  let dbId: Oid = 0;
  let relId: Oid = 0;
  let heapId: Oid = 0;
  let i: number = 0;
  let isIndex: boolean = false;
  const found = [false];
  let heaptargettaghash: number = 0;
  // Bail out quickly if there are no serializable transactions running.
  // It's safe to check this without taking locks because the caller is
  // holding an ACCESS EXCLUSIVE lock on the relation.  No new locks which
  // would matter here can be acquired while that is held.
  if (PredXact.SxactGlobalXmin === 0) {
    return;
  }
  if (!PredicateLockingNeededForRelation(relation)) {
    return;
  }
  dbId = relation.rd_locator.dbOid;
  relId = relation.rd_id;
  if (relation.rd_index === null) {
    isIndex = false;
    heapId = relId;
  } else {
    isIndex = true;
    heapId = relation.rd_index.indrelid;
  }
  // index OID only makes sense with
  // transfer
  // Retrieve first time needed, then keep.
  heaptargettaghash = 0;
  heaptarget = null;
  // Acquire locks on all lock partitions
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 30).lock, LW_EXCLUSIVE);
  for (i = 0; i < NUM_PREDICATELOCK_PARTITIONS; i++) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 202 + i).lock, LW_EXCLUSIVE);
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_EXCLUSIVE);
  // Remove the dummy entry to give us scratch space, so we know we'll be
  // able to create the new lock target.
  if (transfer) {
    RemoveScratchTarget(true);
  }
  const seqstat = new HASH_SEQ_STATUS();
  // Scan through target map
  hash_seq_init(seqstat, PredicateLockTargetHash);
  while (oldtarget = PREDICATELOCKTARGET.of(hash_seq_search(seqstat))) {
    // Check whether this is a target which needs attention.
    if (oldtarget.$m.getU32(oldtarget.$o + 4 /* tag.locktag_field2 */) !== relId) {
      continue;
    }
    // wrong relation id
    if (oldtarget.$m.getU32(oldtarget.$o /* tag.locktag_field1 */) !== dbId) {
      continue;
    }
    // wrong database id
    if (transfer && !isIndex && (oldtarget.$m.getU32(oldtarget.$o + 12 /* tag.locktag_field4 */) !== 0 ? PREDLOCKTAG_TUPLE : oldtarget.$m.getU32(oldtarget.$o + 8 /* tag.locktag_field3 */) !== 0xffffffff ? PREDLOCKTAG_PAGE : PREDLOCKTAG_RELATION) === PREDLOCKTAG_RELATION) {
      continue;
    }
    // already the right lock
    // If we made it here, we have work to do.  We make sure the heap
    // relation lock exists, then we walk the list of predicate locks for
    // the old target we found, moving all locks to the heap relation lock
    // -- unless they already hold that.
    // First make sure we have the heap relation target.  We only need to
    // do this once.
    if (transfer && heaptarget === null) {
      const heaptargettag = PREDICATELOCKTARGETTAG.alloc();
      heaptargettag.locktag_field1 = dbId, heaptargettag.locktag_field2 = heapId, heaptargettag.locktag_field3 = 0xffffffff, heaptargettag.locktag_field4 = 0;
      heaptargettaghash = get_hash_value(PredicateLockTargetHash, heaptargettag);
      heaptarget = PREDICATELOCKTARGET.of(hash_search_with_hash_value(PredicateLockTargetHash, heaptargettag, heaptargettaghash, HASH_ENTER, found));
      if (!found[0]) {
        dlist_init(heaptarget.predicateLocks);
      }
    }
    const iter = new dlist_mutable_iter();
    // Loop through all the locks on the old target, replacing them with
    // locks on the new target.
    for (iter.end = oldtarget.predicateLocks, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
      const oldpredlock: PREDICATELOCK = containerOf(iter.cur, PREDICATELOCK, 16);
      let newpredlock: PREDICATELOCK = null;
      let oldCommitSeqNo: SerCommitSeqNo = 0n;
      let oldXact: SERIALIZABLEXACT = null;
      // Remove the old lock first. This avoids the chance of running
      // out of lock structure entries for the hash table.
      oldCommitSeqNo = oldpredlock.commitSeqNo;
      oldXact = oldpredlock.myXact;
      dlist_delete(oldpredlock.xactLink);
      // No need for retail delete from oldtarget list, we're removing
      // the whole target anyway.
      hash_search(PredicateLockHash, oldpredlock, HASH_REMOVE, found);
      if (transfer) {
        const newpredlocktag = PREDICATELOCKTAG.alloc();
        newpredlocktag.myTarget = heaptarget;
        newpredlocktag.myXact = oldXact;
        newpredlock = PREDICATELOCK.of(hash_search_with_hash_value(PredicateLockHash, newpredlocktag, (heaptargettaghash ^ (addrOf(newpredlocktag.myXact ?? 0) >>> 0 << 4) >>> 0) >>> 0, HASH_ENTER, found));
        if (!found[0]) {
          dlist_push_tail(heaptarget.predicateLocks, newpredlock.targetLink);
          dlist_push_tail(newpredlocktag.myXact.predicateLocks, newpredlock.xactLink);
          newpredlock.commitSeqNo = oldCommitSeqNo;
        } else {
          if (newpredlock.commitSeqNo < oldCommitSeqNo) {
            newpredlock.commitSeqNo = oldCommitSeqNo;
          }
        }
      }
    }
    hash_search(PredicateLockTargetHash, oldtarget, HASH_REMOVE, found);
  }
  // Put the scratch entry back
  if (transfer) {
    RestoreScratchTarget(true);
  }
  // Release locks in reverse order
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
  for (i = NUM_PREDICATELOCK_PARTITIONS - 1; i >= 0; i--) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 202 + i).lock);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 30).lock);
}

/**
 * TransferPredicateLocksToHeapRelation
 *   For all transactions, transfer all predicate locks for the given
 *   relation to a single relation lock on the heap.
 */
export function TransferPredicateLocksToHeapRelation(relation: RelationData): void {
  DropAllPredicateLocksFromTable(relation, true);
}

/**
 *   PredicateLockPageSplit
 *
 * Copies any predicate locks for the old page to the new page.
 * Skip if this is a temporary table or toast table.
 *
 * NOTE: A page split (or overflow) affects all serializable transactions,
 * even if it occurs in the context of another transaction isolation level.
 *
 * NOTE: This currently leaves the local copy of the locks without
 * information on the new lock which is in shared memory.  This could cause
 * problems if enough page splits occur on locked pages without the processes
 * which hold the locks getting in and noticing.
 */
export function PredicateLockPageSplit(relation: RelationData, oldblkno: BlockNumber, newblkno: BlockNumber): void {
  let success: boolean = false;
  // Bail out quickly if there are no serializable transactions running.
  //
  // It's safe to do this check without taking any additional locks. Even if
  // a serializable transaction starts concurrently, we know it can't take
  // any SIREAD locks on the page being split because the caller is holding
  // the associated buffer page lock. Memory reordering isn't an issue; the
  // memory barrier in the LWLock acquisition guarantees that this read
  // occurs while the buffer page lock is held.
  if (PredXact.SxactGlobalXmin === 0) {
    return;
  }
  if (!PredicateLockingNeededForRelation(relation)) {
    return;
  }
  const oldtargettag = PREDICATELOCKTARGETTAG.alloc();
  oldtargettag.locktag_field1 = relation.rd_locator.dbOid, oldtargettag.locktag_field2 = relation.rd_id, oldtargettag.locktag_field3 = oldblkno, oldtargettag.locktag_field4 = 0;
  const newtargettag = PREDICATELOCKTARGETTAG.alloc();
  newtargettag.locktag_field1 = relation.rd_locator.dbOid, newtargettag.locktag_field2 = relation.rd_id, newtargettag.locktag_field3 = newblkno, newtargettag.locktag_field4 = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 30).lock, LW_EXCLUSIVE);
  // Try copying the locks over to the new page's tag, creating it if
  // necessary.
  success = TransferPredicateLocksToNewTarget(setPlain(PREDICATELOCKTARGETTAG.alloc(), oldtargettag, 16), setPlain(PREDICATELOCKTARGETTAG.alloc(), newtargettag, 16), false);
  if (!success) {
    // No more predicate lock entries are available. Failure isn't an
    // option here, so promote the page lock to a relation lock.
    // Get the parent relation lock's lock tag
    success = GetParentPredicateLockTag(oldtargettag, newtargettag);
    // Move the locks to the parent. This shouldn't fail.
    //
    // Note that here we are removing locks held by other backends,
    // leading to a possible inconsistency in their local lock hash table.
    // This is OK because we're replacing it with a lock that covers the
    // old one.
    success = TransferPredicateLocksToNewTarget(setPlain(PREDICATELOCKTARGETTAG.alloc(), oldtargettag, 16), setPlain(PREDICATELOCKTARGETTAG.alloc(), newtargettag, 16), true);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 30).lock);
}

/**
 *   PredicateLockPageCombine
 *
 * Combines predicate locks for two existing pages.
 * Skip if this is a temporary table or toast table.
 *
 * NOTE: A page combine affects all serializable transactions, even if it
 * occurs in the context of another transaction isolation level.
 */
export function PredicateLockPageCombine(relation: RelationData, oldblkno: BlockNumber, newblkno: BlockNumber): void {
  // Page combines differ from page splits in that we ought to be able to
  // remove the locks on the old page after transferring them to the new
  // page, instead of duplicating them. However, because we can't edit other
  // backends' local lock tables, removing the old lock would leave them
  // with an entry in their LocalPredicateLockHash for a lock they're not
  // holding, which isn't acceptable. So we wind up having to do the same
  // work as a page split, acquiring a lock on the new page and keeping the
  // old page locked too. That can lead to some false positives, but should
  // be rare in practice.
  PredicateLockPageSplit(relation, oldblkno, newblkno);
}

/**
 * Walk the list of in-progress serializable transactions and find the new
 * xmin.
 */
export function SetNewSxactGlobalXmin(): void {
  PredXact.SxactGlobalXmin = InvalidTransactionId;
  PredXact.SxactGlobalXminCount = 0;
  const iter = new dlist_iter();
  for (iter.end = PredXact.activeList, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const sxact: SERIALIZABLEXACT = containerOf(iter.cur, SERIALIZABLEXACT, 96);
    if (!((sxact.flags & 0x4) !== 0) && !((sxact.flags & 0x1) !== 0) && !samePtr(sxact, OldCommittedSxact)) {
      if (PredXact.SxactGlobalXmin === 0 || TransactionIdPrecedes(sxact.xmin, PredXact.SxactGlobalXmin)) {
        PredXact.SxactGlobalXmin = sxact.xmin;
        PredXact.SxactGlobalXminCount = 1;
      } else if (sxact.xmin === PredXact.SxactGlobalXmin) {
        PredXact.SxactGlobalXminCount++;
      }
    }
  }
  SerialSetActiveSerXmin(PredXact.SxactGlobalXmin);
}

/**
 *   ReleasePredicateLocks
 *
 * Releases predicate locks based on completion of the current transaction,
 * whether committed or rolled back.  It can also be called for a read only
 * transaction when it becomes impossible for the transaction to become
 * part of a dangerous structure.
 *
 * We do nothing unless this is a serializable transaction.
 *
 * This method must ensure that shared memory hash tables are cleaned
 * up in some relatively timely fashion.
 *
 * If this transaction is committing and is holding any predicate locks,
 * it must be added to a list of completed serializable transactions still
 * holding locks.
 *
 * If isReadOnlySafe is true, then predicate locks are being released before
 * the end of the transaction because MySerializableXact has been determined
 * to be RO_SAFE.  In non-parallel mode we can release it completely, but it
 * in parallel mode we partially release the SERIALIZABLEXACT and keep it
 * around until the end of the transaction, allowing each backend to clear its
 * MySerializableXact variable and benefit from the optimization in its own
 * time.
 */
export function ReleasePredicateLocks(isCommit: boolean, isReadOnlySafe: boolean): void {
  let partiallyReleasing: boolean = false;
  let needToClear: boolean = false;
  let roXact: SERIALIZABLEXACT = null;
  // We can't trust XactReadOnly here, because a transaction which started
  // as READ WRITE can show as READ ONLY later, e.g., within
  // subtransactions.  We want to flag a transaction as READ ONLY if it
  // commits without writing so that de facto READ ONLY transactions get the
  // benefit of some RO optimizations, so we will use this local variable to
  // get some cleanup logic right which is based on whether the transaction
  // was declared READ ONLY at the top level.
  let topLevelIsDeclaredReadOnly: boolean = false;
  // We can't be both committing and releasing early due to RO_SAFE.
  // Are we at the end of a transaction, that is, a commit or abort?
  if (!isReadOnlySafe) {
    // Parallel workers mustn't release predicate locks at the end of
    // their transaction.  The leader will do that at the end of its
    // transaction.
    if (ParallelWorkerNumber >= 0) {
      ReleasePredicateLocksLocal();
      return;
    }
    // By the time the leader in a parallel query reaches end of
    // transaction, it has waited for all workers to exit.
    // If the leader in a parallel query earlier stashed a partially
    // released SERIALIZABLEXACT for final clean-up at end of transaction
    // (because workers might still have been accessing it), then it's
    // time to restore it.
    if (SavedSerializableXact !== null) {
      MySerializableXact = SavedSerializableXact;
      SavedSerializableXact = null;
    }
  }
  if (MySerializableXact === null) {
    return;
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_EXCLUSIVE);
  // If the transaction is committing, but it has been partially released
  // already, then treat this as a roll back.  It was marked as rolled back.
  if (isCommit && (MySerializableXact.flags & 0x800) !== 0) {
    isCommit = false;
  }
  // If we're called in the middle of a transaction because we discovered
  // that the SXACT_FLAG_RO_SAFE flag was set, then we'll partially release
  // it (that is, release the predicate locks and conflicts, but not the
  // SERIALIZABLEXACT itself) if we're the first backend to have noticed.
  if (isReadOnlySafe && IsInParallelMode()) {
    // The leader needs to stash a pointer to it, so that it can
    // completely release it at end-of-transaction.
    if (!(ParallelWorkerNumber >= 0)) {
      SavedSerializableXact = MySerializableXact;
    }
    // The first backend to reach this condition will partially release
    // the SERIALIZABLEXACT.  All others will just clear their
    // backend-local state so that they stop doing SSI checks for the rest
    // of the transaction.
    if ((MySerializableXact.flags & 0x800) !== 0) {
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
      ReleasePredicateLocksLocal();
      return;
    } else {
      MySerializableXact.flags = (MySerializableXact.flags | SXACT_FLAG_PARTIALLY_RELEASED) >>> 0;
      partiallyReleasing = true;
      // ... and proceed to perform the partial release below.
    }
  }
  // may not be serializable during COMMIT/ROLLBACK PREPARED
  // We'd better not already be on the cleanup list.
  topLevelIsDeclaredReadOnly = (MySerializableXact.flags & 0x20) !== 0;
  // We don't hold XidGenLock lock here, assuming that TransactionId is
  // atomic!
  //
  // If this value is changing, we don't care that much whether we get the
  // old or new value -- it is just used to determine how far
  // SxactGlobalXmin must advance before this transaction can be fully
  // cleaned up.  The worst that could happen is we wait for one more
  // transaction to complete before freeing some RAM; correctness of visible
  // behavior is not affected.
  MySerializableXact.finishedBefore = Number(BigInt.asUintN(32, TransamVariables.$m.getU64(TransamVariables.$o + 8 /* nextXid.value */)));
  // If it's not a commit it's either a rollback or a read-only transaction
  // flagged SXACT_FLAG_RO_SAFE, and we can clear our locks immediately.
  if (isCommit) {
    MySerializableXact.flags = (MySerializableXact.flags | SXACT_FLAG_COMMITTED) >>> 0;
    MySerializableXact.commitSeqNo = ++PredXact.LastSxactCommitSeqNo;
    // Recognize implicit read-only transaction (commit without write).
    if (!MyXactDidWrite) {
      MySerializableXact.flags = (MySerializableXact.flags | SXACT_FLAG_READ_ONLY) >>> 0;
    }
  } else {
    // The DOOMED flag indicates that we intend to roll back this
    // transaction and so it should not cause serialization failures for
    // other transactions that conflict with it. Note that this flag might
    // already be set, if another backend marked this transaction for
    // abort.
    //
    // The ROLLED_BACK flag further indicates that ReleasePredicateLocks
    // has been called, and so the SerializableXact is eligible for
    // cleanup. This means it should not be considered when calculating
    // SxactGlobalXmin.
    MySerializableXact.flags = (MySerializableXact.flags | SXACT_FLAG_DOOMED) >>> 0;
    MySerializableXact.flags = (MySerializableXact.flags | SXACT_FLAG_ROLLED_BACK) >>> 0;
    // If the transaction was previously prepared, but is now failing due
    // to a ROLLBACK PREPARED or (hopefully very rare) error after the
    // prepare, clear the prepared flag.  This simplifies conflict
    // checking.
    MySerializableXact.flags = (MySerializableXact.flags & 4294967293) >>> 0;
  }
  const iter = new dlist_mutable_iter();
  if (!topLevelIsDeclaredReadOnly) {
    if (--PredXact.WritableSxactCount === 0) {
      // Release predicate locks and rw-conflicts in for all committed
      // transactions.  There are no longer any transactions which might
      // conflict with the locks and no chance for new transactions to
      // overlap.  Similarly, existing conflicts in can't cause pivots,
      // and any conflicts in which could have completed a dangerous
      // structure would already have caused a rollback, so any
      // remaining ones must be benign.
      PredXact.CanPartialClearThrough = PredXact.LastSxactCommitSeqNo;
    }
  } else {
    // Read-only transactions: clear the list of transactions that might
    // make us unsafe. Note that we use 'inLink' for the iteration as
    // opposed to 'outLink' for the r/w xacts.
    for (iter.end = MySerializableXact.possibleUnsafeConflicts, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
      const possibleUnsafeConflict: RWConflictData = containerOf(iter.cur, RWConflictData, 16);
      ReleaseRWConflict(possibleUnsafeConflict);
    }
  }
  // Check for conflict out to old committed transactions.
  if (isCommit && !((MySerializableXact.flags & 0x20) !== 0) && (MySerializableXact.flags & 0x400) !== 0) {
    // we don't know which old committed transaction we conflicted with,
    // so be conservative and use FirstNormalSerCommitSeqNo here
    MySerializableXact.$m.setU64(MySerializableXact.$o + 24 /* SeqNo.earliestOutConflictCommit */, 2n);
    MySerializableXact.flags = (MySerializableXact.flags | SXACT_FLAG_CONFLICT_OUT) >>> 0;
  }
  // Release all outConflicts to committed transactions.  If we're rolling
  // back clear them all.  Set SXACT_FLAG_CONFLICT_OUT if any point to
  // previously committed transactions.
  for (iter.end = MySerializableXact.outConflicts, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    const conflict: RWConflictData = containerOf(iter.cur, RWConflictData, 0);
    if (isCommit && !((MySerializableXact.flags & 0x20) !== 0) && (conflict.sxactIn.flags & 0x1) !== 0) {
      if ((MySerializableXact.flags & SXACT_FLAG_CONFLICT_OUT) === 0 || conflict.sxactIn.prepareSeqNo < MySerializableXact.$m.getU64(MySerializableXact.$o + 24 /* SeqNo.earliestOutConflictCommit */)) {
        MySerializableXact.$m.setU64(MySerializableXact.$o + 24 /* SeqNo.earliestOutConflictCommit */, conflict.sxactIn.prepareSeqNo);
      }
      MySerializableXact.flags = (MySerializableXact.flags | SXACT_FLAG_CONFLICT_OUT) >>> 0;
    }
    if (!isCommit || (conflict.sxactIn.flags & 0x1) !== 0 || conflict.sxactIn.SeqNo.lastCommitBeforeSnapshot >= PredXact.LastSxactCommitSeqNo) {
      ReleaseRWConflict(conflict);
    }
  }
  // Release all inConflicts from committed and read-only transactions. If
  // we're rolling back, clear them all.
  for (iter.end = MySerializableXact.inConflicts, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    const conflict: RWConflictData = containerOf(iter.cur, RWConflictData, 16);
    if (!isCommit || (conflict.sxactOut.flags & 0x1) !== 0 || (conflict.sxactOut.flags & 0x20) !== 0) {
      ReleaseRWConflict(conflict);
    }
  }
  if (!topLevelIsDeclaredReadOnly) {
    // Remove ourselves from the list of possible conflicts for concurrent
    // READ ONLY transactions, flagging them as unsafe if we have a
    // conflict out. If any are waiting DEFERRABLE transactions, wake them
    // up if they are known safe or known unsafe.
    for (iter.end = MySerializableXact.possibleUnsafeConflicts, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
      const possibleUnsafeConflict: RWConflictData = containerOf(iter.cur, RWConflictData, 0);
      roXact = possibleUnsafeConflict.sxactIn;
      // Mark conflicted if necessary.
      if (isCommit && MyXactDidWrite && (MySerializableXact.flags & 0x10) !== 0 && MySerializableXact.$m.getU64(MySerializableXact.$o + 24 /* SeqNo.earliestOutConflictCommit */) <= roXact.$m.getU64(roXact.$o + 24 /* SeqNo.lastCommitBeforeSnapshot */)) {
        // This releases possibleUnsafeConflict (as well as all other
        // possible conflicts for roXact)
        FlagSxactUnsafe(roXact);
      } else {
        ReleaseRWConflict(possibleUnsafeConflict);
        // If we were the last possible conflict, flag it safe. The
        // transaction can now safely release its predicate locks (but
        // that transaction's backend has to do that itself).
        if (dlist_is_empty(roXact.possibleUnsafeConflicts)) {
          roXact.flags = (roXact.flags | SXACT_FLAG_RO_SAFE) >>> 0;
        }
      }
      // Wake up the process for a waiting DEFERRABLE transaction if we
      // now know it's either safe or conflicted.
      if ((roXact.flags & 0x40) !== 0 && ((roXact.flags & 0x100) !== 0 || (roXact.flags & 0x80) !== 0)) {
        ProcSendSignal(roXact.pgprocno);
      }
    }
  }
  // Check whether it's time to clean up old transactions. This can only be
  // done when the last serializable transaction with the oldest xmin among
  // serializable transactions completes.  We then find the "new oldest"
  // xmin and purge any transactions which finished before this transaction
  // was launched.
  //
  // For parallel queries in read-only transactions, it might run twice. We
  // only release the reference on the first call.
  needToClear = false;
  if ((partiallyReleasing || !((MySerializableXact.flags & 0x800) !== 0)) && MySerializableXact.xmin === PredXact.SxactGlobalXmin) {
    if (--PredXact.SxactGlobalXminCount === 0) {
      SetNewSxactGlobalXmin();
      needToClear = true;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 29).lock, LW_EXCLUSIVE);
  // Add this to the list of transactions to check for later cleanup.
  if (isCommit) {
    dlist_push_tail(FinishedSerializableTransactions, MySerializableXact.finishedLink);
  }
  // If we're releasing a RO_SAFE transaction in parallel mode, we'll only
  // partially release it.  That's necessary because other backends may have
  // a reference to it.  The leader will release the SERIALIZABLEXACT itself
  // at the end of the transaction after workers have stopped running.
  if (!isCommit) {
    ReleaseOneSerializableXact(MySerializableXact, isReadOnlySafe && IsInParallelMode(), false);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 29).lock);
  if (needToClear) {
    ClearOldPredicateLocks();
  }
  ReleasePredicateLocksLocal();
}

export function ReleasePredicateLocksLocal(): void {
  MySerializableXact = null;
  MyXactDidWrite = false;
  // Delete per-transaction lock table
  if (LocalPredicateLockHash !== null) {
    hash_destroy(LocalPredicateLockHash);
    LocalPredicateLockHash = null;
  }
}

/**
 * Clear old predicate locks, belonging to committed transactions that are no
 * longer interesting to any in-progress transaction.
 */
export function ClearOldPredicateLocks(): void {
  // Loop through finished transactions. They are in commit order, so we can
  // stop as soon as we find one that's still interesting.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 29).lock, LW_EXCLUSIVE);
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_SHARED);
  const iter = new dlist_mutable_iter();
  for (iter.end = FinishedSerializableTransactions, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    const finishedSxact: SERIALIZABLEXACT = containerOf(iter.cur, SERIALIZABLEXACT, 80);
    if (PredXact.SxactGlobalXmin === 0 || TransactionIdPrecedesOrEquals(finishedSxact.finishedBefore, PredXact.SxactGlobalXmin)) {
      // This transaction committed before any in-progress transaction
      // took its snapshot. It's no longer interesting.
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
      dlist_delete_thoroughly(finishedSxact.finishedLink);
      ReleaseOneSerializableXact(finishedSxact, false, false);
      LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_SHARED);
    } else if (finishedSxact.commitSeqNo > PredXact.HavePartialClearedThrough && finishedSxact.commitSeqNo <= PredXact.CanPartialClearThrough) {
      // Any active transactions that took their snapshot before this
      // transaction committed are read-only, so we can clear part of
      // its state.
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
      if ((finishedSxact.flags & 0x20) !== 0) {
        // A read-only transaction can be removed entirely
        dlist_delete_thoroughly(finishedSxact.finishedLink);
        ReleaseOneSerializableXact(finishedSxact, false, false);
      } else {
        // A read-write transaction can only be partially cleared. We
        // need to keep the SERIALIZABLEXACT but can release the
        // SIREAD locks and conflicts in.
        ReleaseOneSerializableXact(finishedSxact, true, false);
      }
      PredXact.HavePartialClearedThrough = finishedSxact.commitSeqNo;
      LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_SHARED);
    } else {
      // Still interesting.
      break;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
  // Loop through predicate locks on dummy transaction for summarized data.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 30).lock, LW_SHARED);
  for (iter.end = OldCommittedSxact.predicateLocks, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    const predlock: PREDICATELOCK = containerOf(iter.cur, PREDICATELOCK, 32);
    let canDoPartialCleanup: boolean = false;
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_SHARED);
    canDoPartialCleanup = predlock.commitSeqNo <= PredXact.CanPartialClearThrough;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
    // If this lock originally belonged to an old enough transaction, we
    // can release it.
    if (canDoPartialCleanup) {
      let target: PREDICATELOCKTARGET = null;
      let targettaghash: number = 0;
      let partitionLock: LWLock = null;
      let tag = PREDICATELOCKTAG.alloc();
      assignAs(PREDICATELOCKTAG, tag, predlock);
      target = tag.myTarget;
      let targettag = PREDICATELOCKTARGETTAG.alloc();
      setPlain(targettag, target, 16);
      targettaghash = get_hash_value(PredicateLockTargetHash, targettag);
      partitionLock = LWLockPadded.at(MainLWLockArray, (202 + targettaghash % 16) >>> 0).lock;
      LWLockAcquire(partitionLock, LW_EXCLUSIVE);
      dlist_delete(predlock.targetLink);
      dlist_delete(predlock.xactLink);
      hash_search_with_hash_value(PredicateLockHash, tag, (targettaghash ^ (addrOf(tag.myXact ?? 0) >>> 0 << 4) >>> 0) >>> 0, HASH_REMOVE, null);
      RemoveTargetIfNoLongerUsed(target, targettaghash);
      LWLockRelease(partitionLock);
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 30).lock);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 29).lock);
}

/**
 * This is the normal way to delete anything from any of the predicate
 * locking hash tables.  Given a transaction which we know can be deleted:
 * delete all predicate locks held by that transaction and any predicate
 * lock targets which are now unreferenced by a lock; delete all conflicts
 * for the transaction; delete all xid values for the transaction; then
 * delete the transaction.
 *
 * When the partial flag is set, we can release all predicate locks and
 * in-conflict information -- we've established that there are no longer
 * any overlapping read write transactions for which this transaction could
 * matter -- but keep the transaction entry itself and any outConflicts.
 *
 * When the summarize flag is set, we've run short of room for sxact data
 * and must summarize to the SLRU.  Predicate locks are transferred to a
 * dummy "old" transaction, with duplicate locks on a single target
 * collapsing to a single lock with the "latest" commitSeqNo from among
 * the conflicting locks..
 */
export function ReleaseOneSerializableXact(sxact: SERIALIZABLEXACT, partial: boolean, summarize: boolean): void {
  // First release all the predicate locks held by this xact (or transfer
  // them to OldCommittedSxact if summarize is true)
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 30).lock, LW_SHARED);
  if (IsInParallelMode()) {
    LWLockAcquire(sxact.perXactPredicateListLock, LW_EXCLUSIVE);
  }
  const iter = new dlist_mutable_iter();
  for (iter.end = sxact.predicateLocks, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    let predlock: PREDICATELOCK = containerOf(iter.cur, PREDICATELOCK, 32);
    let target: PREDICATELOCKTARGET = null;
    let targettaghash: number = 0;
    let partitionLock: LWLock = null;
    let tag = PREDICATELOCKTAG.alloc();
    assignAs(PREDICATELOCKTAG, tag, predlock);
    target = tag.myTarget;
    let targettag = PREDICATELOCKTARGETTAG.alloc();
    setPlain(targettag, target, 16);
    targettaghash = get_hash_value(PredicateLockTargetHash, targettag);
    partitionLock = LWLockPadded.at(MainLWLockArray, (202 + targettaghash % 16) >>> 0).lock;
    LWLockAcquire(partitionLock, LW_EXCLUSIVE);
    dlist_delete(predlock.targetLink);
    hash_search_with_hash_value(PredicateLockHash, tag, (targettaghash ^ (addrOf(tag.myXact ?? 0) >>> 0 << 4) >>> 0) >>> 0, HASH_REMOVE, null);
    if (summarize) {
      const found = [false];
      // Fold into dummy transaction list.
      tag.myXact = OldCommittedSxact;
      predlock = PREDICATELOCK.of(hash_search_with_hash_value(PredicateLockHash, tag, (targettaghash ^ (addrOf(tag.myXact ?? 0) >>> 0 << 4) >>> 0) >>> 0, HASH_ENTER_NULL, found));
      if (predlock === null) {
        throw ereport(21, $c, 3817, 'ReleaseOneSerializableXact')(errcode(8389), errmsg("out of shared memory"), errhint("You might need to increase \"%s\".", "max_pred_locks_per_transaction"));
      }
      if (found[0]) {
        if (predlock.commitSeqNo < sxact.commitSeqNo) {
          predlock.commitSeqNo = sxact.commitSeqNo;
        }
      } else {
        dlist_push_tail(target.predicateLocks, predlock.targetLink);
        dlist_push_tail(OldCommittedSxact.predicateLocks, predlock.xactLink);
        predlock.commitSeqNo = sxact.commitSeqNo;
      }
    } else {
      RemoveTargetIfNoLongerUsed(target, targettaghash);
    }
    LWLockRelease(partitionLock);
  }
  // Rather than retail removal, just re-init the head after we've run
  // through the list.
  dlist_init(sxact.predicateLocks);
  if (IsInParallelMode()) {
    LWLockRelease(sxact.perXactPredicateListLock);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 30).lock);
  const sxidtag = SERIALIZABLEXIDTAG.alloc();
  sxidtag.xid = sxact.topXid;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_EXCLUSIVE);
  // Release all outConflicts (unless 'partial' is true)
  if (!partial) {
    for (iter.end = sxact.outConflicts, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
      const conflict: RWConflictData = containerOf(iter.cur, RWConflictData, 0);
      if (summarize) {
        conflict.sxactIn.flags = (conflict.sxactIn.flags | SXACT_FLAG_SUMMARY_CONFLICT_IN) >>> 0;
      }
      ReleaseRWConflict(conflict);
    }
  }
  // Release all inConflicts.
  for (iter.end = sxact.inConflicts, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    const conflict: RWConflictData = containerOf(iter.cur, RWConflictData, 16);
    if (summarize) {
      conflict.sxactOut.flags = (conflict.sxactOut.flags | SXACT_FLAG_SUMMARY_CONFLICT_OUT) >>> 0;
    }
    ReleaseRWConflict(conflict);
  }
  // Finally, get rid of the xid and the record of the transaction itself.
  if (!partial) {
    if (sxidtag.xid !== InvalidTransactionId) {
      hash_search(SerializableXidHash, sxidtag, HASH_REMOVE, null);
    }
    ReleasePredXact(sxact);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
}

/**
 * Tests whether the given top level transaction is concurrent with
 * (overlaps) our current transaction.
 *
 * We need to identify the top level transaction for SSI, anyway, so pass
 * that to this function to save the overhead of checking the snapshot's
 * subxip array.
 */
export function XidIsConcurrent(xid: TransactionId): boolean {
  let snap: SnapshotData = null;
  snap = GetTransactionSnapshot();
  if (TransactionIdPrecedes(xid, snap.xmin)) {
    return false;
  }
  if (TransactionIdFollowsOrEquals(xid, snap.xmax)) {
    return true;
  }
  return pg_lfind32(xid, snap.xip, snap.xcnt);
}

export function CheckForSerializableConflictOutNeeded(relation: RelationData, snapshot: SnapshotData): boolean {
  if (!SerializationNeededForRead(relation, snapshot)) {
    return false;
  }
  // Check if someone else has already decided that we need to die
  if ((MySerializableXact.flags & 0x8) !== 0) {
    throw ereport(21, $c, 3928, 'CheckForSerializableConflictOutNeeded')(errcode(16777220), errmsg("could not serialize access due to read/write dependencies among transactions"), errdetail_internal("Reason code: Canceled on identification as a pivot, during conflict out checking."), errhint("The transaction might succeed if retried."));
  }
  return true;
}

/**
 * CheckForSerializableConflictOut
 *   A table AM is reading a tuple that has been modified.  If it determines
 *   that the tuple version it is reading is not visible to us, it should
 *   pass in the top level xid of the transaction that created it.
 *   Otherwise, if it determines that it is visible to us but it has been
 *   deleted or there is a newer version available due to an update, it
 *   should pass in the top level xid of the modifying transaction.
 *
 * This function will check for overlap with our own transaction.  If the given
 * xid is also serializable and the transactions overlap (i.e., they cannot see
 * each other's writes), then we have a conflict out.
 */
export function CheckForSerializableConflictOut(relation: RelationData, xid: TransactionId, snapshot: SnapshotData): void {
  let sxid: SERIALIZABLEXID = null;
  let sxact: SERIALIZABLEXACT = null;
  if (!SerializationNeededForRead(relation, snapshot)) {
    return;
  }
  // Check if someone else has already decided that we need to die
  if ((MySerializableXact.flags & 0x8) !== 0) {
    throw ereport(21, $c, 3964, 'CheckForSerializableConflictOut')(errcode(16777220), errmsg("could not serialize access due to read/write dependencies among transactions"), errdetail_internal("Reason code: Canceled on identification as a pivot, during conflict out checking."), errhint("The transaction might succeed if retried."));
  }
  if (xid === GetTopTransactionIdIfAny()) {
    return;
  }
  const sxidtag = SERIALIZABLEXIDTAG.alloc();
  // Find sxact or summarized info for the top level xid.
  sxidtag.xid = xid;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_EXCLUSIVE);
  sxid = SERIALIZABLEXID.of(hash_search(SerializableXidHash, sxidtag, HASH_FIND, null));
  if (sxid === null) {
    // Transaction not found in "normal" SSI structures.  Check whether it
    // got pushed out to SLRU storage for "old committed" transactions.
    let conflictCommitSeqNo: SerCommitSeqNo = 0n;
    conflictCommitSeqNo = SerialGetMinConflictCommitSeqNo(xid);
    if (conflictCommitSeqNo !== 0n) {
      if (conflictCommitSeqNo !== InvalidSerCommitSeqNo && (!((MySerializableXact.flags & 0x20) !== 0) || conflictCommitSeqNo <= MySerializableXact.$m.getU64(MySerializableXact.$o + 24 /* SeqNo.lastCommitBeforeSnapshot */))) {
        throw ereport(21, $c, 3997, 'CheckForSerializableConflictOut')(errcode(16777220), errmsg("could not serialize access due to read/write dependencies among transactions"), errdetail_internal("Reason code: Canceled on conflict out to old pivot %u.", xid), errhint("The transaction might succeed if retried."));
      }
      if ((MySerializableXact.flags & 0x200) !== 0 || !dlist_is_empty(MySerializableXact.inConflicts)) {
        throw ereport(21, $c, 4005, 'CheckForSerializableConflictOut')(errcode(16777220), errmsg("could not serialize access due to read/write dependencies among transactions"), errdetail_internal("Reason code: Canceled on identification as a pivot, with conflict out to old committed transaction %u.", xid), errhint("The transaction might succeed if retried."));
      }
      MySerializableXact.flags = (MySerializableXact.flags | SXACT_FLAG_SUMMARY_CONFLICT_OUT) >>> 0;
    }
    // It's not serializable or otherwise not important.
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
    return;
  }
  sxact = sxid.myXact;
  if (samePtr(sxact, MySerializableXact) || (sxact.flags & 0x8) !== 0) {
    // Can't conflict with ourself or a transaction that will roll back.
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
    return;
  }
  // We have a conflict out to a transaction which has a conflict out to a
  // summarized transaction.  That summarized transaction must have
  // committed first, and we can't tell when it committed in relation to our
  // snapshot acquisition, so something needs to be canceled.
  if ((sxact.flags & 0x400) !== 0) {
    if (!((sxact.flags & 0x2) !== 0)) {
      sxact.flags = (sxact.flags | SXACT_FLAG_DOOMED) >>> 0;
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
      return;
    } else {
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
      throw ereport(21, $c, 4044, 'CheckForSerializableConflictOut')(errcode(16777220), errmsg("could not serialize access due to read/write dependencies among transactions"), errdetail_internal("Reason code: Canceled on conflict out to old pivot."), errhint("The transaction might succeed if retried."));
    }
  }
  // If this is a read-only transaction and the writing transaction has
  // committed, and it doesn't have a rw-conflict to a transaction which
  // committed before it, no conflict.
  if ((MySerializableXact.flags & 0x20) !== 0 && (sxact.flags & 0x1) !== 0 && !((sxact.flags & 0x400) !== 0) && (!((sxact.flags & 0x10) !== 0) || MySerializableXact.$m.getU64(MySerializableXact.$o + 24 /* SeqNo.lastCommitBeforeSnapshot */) < sxact.$m.getU64(sxact.$o + 24 /* SeqNo.earliestOutConflictCommit */))) {
    // Read-only transaction will appear to run first.  No conflict.
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
    return;
  }
  if (!XidIsConcurrent(xid)) {
    // This write was already in our snapshot; no conflict.
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
    return;
  }
  if (RWConflictExists(MySerializableXact, sxact)) {
    // We don't want duplicate conflict records in the list.
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
    return;
  }
  // Flag the conflict.  But first, if this conflict creates a dangerous
  // structure, ereport an error.
  FlagRWConflict(MySerializableXact, sxact);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
}

/**
 * Check a particular target for rw-dependency conflict in. A subroutine of
 * CheckForSerializableConflictIn().
 */
export function CheckTargetForConflictsIn(targettag: PREDICATELOCKTARGETTAG): void {
  let targettaghash: number = 0;
  let partitionLock: LWLock = null;
  let target: PREDICATELOCKTARGET = null;
  let mypredlock: PREDICATELOCK = null;
  // The same hash and LW lock apply to the lock target and the lock itself.
  targettaghash = get_hash_value(PredicateLockTargetHash, targettag);
  partitionLock = LWLockPadded.at(MainLWLockArray, (202 + targettaghash % 16) >>> 0).lock;
  LWLockAcquire(partitionLock, LW_SHARED);
  target = PREDICATELOCKTARGET.of(hash_search_with_hash_value(PredicateLockTargetHash, targettag, targettaghash, HASH_FIND, null));
  if (target === null) {
    // Nothing has this target locked; we're done here.
    LWLockRelease(partitionLock);
    return;
  }
  // Each lock for an overlapping transaction represents a conflict: a
  // rw-dependency in to this transaction.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_SHARED);
  const iter = new dlist_mutable_iter();
  let mypredlocktag = PREDICATELOCKTAG.alloc();
  for (iter.end = target.predicateLocks, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    const predlock: PREDICATELOCK = containerOf(iter.cur, PREDICATELOCK, 16);
    const sxact: SERIALIZABLEXACT = predlock.myXact;
    if (samePtr(sxact, MySerializableXact)) {
      // If we're getting a write lock on a tuple, we don't need a
      // predicate (SIREAD) lock on the same tuple. We can safely remove
      // our SIREAD lock, but we'll defer doing so until after the loop
      // because that requires upgrading to an exclusive partition lock.
      //
      // We can't use this optimization within a subtransaction because
      // the subtransaction could roll back, and we would be left
      // without any lock at the top level.
      if (!IsSubTransaction() && (targettag.locktag_field4 & 0xffff) !== 0) {
        mypredlock = predlock;
        assignAs(PREDICATELOCKTAG, mypredlocktag, predlock);
      }
    } else if (!((sxact.flags & 0x8) !== 0) && (!((sxact.flags & 0x1) !== 0) || TransactionIdPrecedes(GetTransactionSnapshot().xmin, sxact.finishedBefore)) && !RWConflictExists(sxact, MySerializableXact)) {
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
      LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_EXCLUSIVE);
      // Re-check after getting exclusive lock because the other
      // transaction may have flagged a conflict.
      if (!((sxact.flags & 0x8) !== 0) && (!((sxact.flags & 0x1) !== 0) || TransactionIdPrecedes(GetTransactionSnapshot().xmin, sxact.finishedBefore)) && !RWConflictExists(sxact, MySerializableXact)) {
        FlagRWConflict(sxact, MySerializableXact);
      }
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
      LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_SHARED);
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
  LWLockRelease(partitionLock);
  // If we found one of our own SIREAD locks to remove, remove it now.
  //
  // At this point our transaction already has a RowExclusiveLock on the
  // relation, so we are OK to drop the predicate lock on the tuple, if
  // found, without fearing that another write against the tuple will occur
  // before the MVCC information makes it to the buffer.
  if (mypredlock !== null) {
    let predlockhashcode: number = 0;
    let rmpredlock: PREDICATELOCK = null;
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 30).lock, LW_SHARED);
    if (IsInParallelMode()) {
      LWLockAcquire(MySerializableXact.perXactPredicateListLock, LW_EXCLUSIVE);
    }
    LWLockAcquire(partitionLock, LW_EXCLUSIVE);
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_EXCLUSIVE);
    // Remove the predicate lock from shared memory, if it wasn't removed
    // while the locks were released.  One way that could happen is from
    // autovacuum cleaning up an index.
    predlockhashcode = (targettaghash ^ (addrOf(mypredlocktag.myXact ?? 0) >>> 0 << 4) >>> 0) >>> 0;
    rmpredlock = PREDICATELOCK.of(hash_search_with_hash_value(PredicateLockHash, mypredlocktag, predlockhashcode, HASH_FIND, null));
    if (rmpredlock !== null) {
      dlist_delete(mypredlock.targetLink);
      dlist_delete(mypredlock.xactLink);
      rmpredlock = PREDICATELOCK.of(hash_search_with_hash_value(PredicateLockHash, mypredlocktag, predlockhashcode, HASH_REMOVE, null));
      RemoveTargetIfNoLongerUsed(target, targettaghash);
    }
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
    LWLockRelease(partitionLock);
    if (IsInParallelMode()) {
      LWLockRelease(MySerializableXact.perXactPredicateListLock);
    }
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 30).lock);
    if (rmpredlock !== null) {
      // Remove entry in local lock table if it exists. It's OK if it
      // doesn't exist; that means the lock was transferred to a new
      // target by a different backend.
      hash_search_with_hash_value(LocalPredicateLockHash, targettag, targettaghash, HASH_REMOVE, null);
      DecrementParentLocks(targettag);
    }
  }
}

/**
 * CheckForSerializableConflictIn
 *   We are writing the given tuple.  If that indicates a rw-conflict
 *   in from another serializable transaction, take appropriate action.
 *
 * Skip checking for any granularity for which a parameter is missing.
 *
 * A tuple update or delete is in conflict if we have a predicate lock
 * against the relation or page in which the tuple exists, or against the
 * tuple itself.
 */
export function CheckForSerializableConflictIn(relation: RelationData, tid: ItemPointerData, blkno: BlockNumber): void {
  if (!SerializationNeededForWrite(relation)) {
    return;
  }
  // Check if someone else has already decided that we need to die
  if ((MySerializableXact.flags & 0x8) !== 0) {
    throw ereport(21, $c, 4274, 'CheckForSerializableConflictIn')(errcode(16777220), errmsg("could not serialize access due to read/write dependencies among transactions"), errdetail_internal("Reason code: Canceled on identification as a pivot, during conflict in checking."), errhint("The transaction might succeed if retried."));
  }
  // We're doing a write which might cause rw-conflicts now or later.
  // Memorize that fact.
  MyXactDidWrite = true;
  const targettag = PREDICATELOCKTARGETTAG.alloc();
  // It is important that we check for locks from the finest granularity to
  // the coarsest granularity, so that granularity promotion doesn't cause
  // us to miss a lock.  The new (coarser) lock will be acquired before the
  // old (finer) locks are released.
  //
  // It is not possible to take and hold a lock across the checks for all
  // granularities because each target could be in a separate partition.
  if (tid !== null) {
    targettag.locktag_field1 = relation.rd_locator.dbOid, targettag.locktag_field2 = relation.rd_id, targettag.locktag_field3 = ItemPointerGetBlockNumber(tid), targettag.locktag_field4 = ItemPointerGetOffsetNumber(tid);
    CheckTargetForConflictsIn(targettag);
  }
  if (blkno !== InvalidBlockNumber) {
    targettag.locktag_field1 = relation.rd_locator.dbOid, targettag.locktag_field2 = relation.rd_id, targettag.locktag_field3 = blkno, targettag.locktag_field4 = 0;
    CheckTargetForConflictsIn(targettag);
  }
  targettag.locktag_field1 = relation.rd_locator.dbOid, targettag.locktag_field2 = relation.rd_id, targettag.locktag_field3 = 0xffffffff, targettag.locktag_field4 = 0;
  CheckTargetForConflictsIn(targettag);
}

/**
 * CheckTableForSerializableConflictIn
 *   The entire table is going through a DDL-style logical mass delete
 *   like TRUNCATE or DROP TABLE.  If that causes a rw-conflict in from
 *   another serializable transaction, take appropriate action.
 *
 * While these operations do not operate entirely within the bounds of
 * snapshot isolation, they can occur inside a serializable transaction, and
 * will logically occur after any reads which saw rows which were destroyed
 * by these operations, so we do what we can to serialize properly under
 * SSI.
 *
 * The relation passed in must be a heap relation. Any predicate lock of any
 * granularity on the heap will cause a rw-conflict in to this transaction.
 * Predicate locks on indexes do not matter because they only exist to guard
 * against conflicting inserts into the index, and this is a mass *delete*.
 * When a table is truncated or dropped, the index will also be truncated
 * or dropped, and we'll deal with locks on the index when that happens.
 *
 * Dropping or truncating a table also needs to drop any existing predicate
 * locks on heap tuples or pages, because they're about to go away. This
 * should be done before altering the predicate locks because the transaction
 * could be rolled back because of a conflict, in which case the lock changes
 * are not needed. (At the moment, we don't actually bother to drop the
 * existing locks on a dropped or truncated table at the moment. That might
 * lead to some false positives, but it doesn't seem worth the trouble.)
 */
export function CheckTableForSerializableConflictIn(relation: RelationData): void {
  let target: PREDICATELOCKTARGET = null;
  let dbId: Oid = 0;
  let heapId: Oid = 0;
  let i: number = 0;
  // Bail out quickly if there are no serializable transactions running.
  // It's safe to check this without taking locks because the caller is
  // holding an ACCESS EXCLUSIVE lock on the relation.  No new locks which
  // would matter here can be acquired while that is held.
  if (PredXact.SxactGlobalXmin === 0) {
    return;
  }
  if (!SerializationNeededForWrite(relation)) {
    return;
  }
  // We're doing a write which might cause rw-conflicts now or later.
  // Memorize that fact.
  MyXactDidWrite = true; // not an index relation
  dbId = relation.rd_locator.dbOid;
  heapId = relation.rd_id;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 30).lock, LW_EXCLUSIVE);
  for (i = 0; i < NUM_PREDICATELOCK_PARTITIONS; i++) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 202 + i).lock, LW_SHARED);
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_EXCLUSIVE);
  const seqstat = new HASH_SEQ_STATUS();
  // Scan through target list
  hash_seq_init(seqstat, PredicateLockTargetHash);
  while (target = PREDICATELOCKTARGET.of(hash_seq_search(seqstat))) {
    // Check whether this is a target which needs attention.
    if (target.$m.getU32(target.$o + 4 /* tag.locktag_field2 */) !== heapId) {
      continue;
    }
    // wrong relation id
    if (target.$m.getU32(target.$o /* tag.locktag_field1 */) !== dbId) {
      continue;
    }
    const iter = new dlist_mutable_iter();
    // wrong database id
    // Loop through locks for this target and flag conflicts.
    for (iter.end = target.predicateLocks, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
      const predlock: PREDICATELOCK = containerOf(iter.cur, PREDICATELOCK, 16);
      if (!samePtr(predlock.myXact, MySerializableXact) && !RWConflictExists(predlock.myXact, MySerializableXact)) {
        FlagRWConflict(predlock.myXact, MySerializableXact);
      }
    }
  }
  // Release locks in reverse order
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
  for (i = NUM_PREDICATELOCK_PARTITIONS - 1; i >= 0; i--) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 202 + i).lock);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 30).lock);
}

/**
 * Flag a rw-dependency between two serializable transactions.
 *
 * The caller is responsible for ensuring that we have a LW lock on
 * the transaction hash table.
 */
export function FlagRWConflict(reader: SERIALIZABLEXACT, writer: SERIALIZABLEXACT): void {
  // First, see if this conflict causes failure.
  OnConflict_CheckForSerializationFailure(reader, writer);
  // Actually do the conflict flagging.
  if (samePtr(reader, OldCommittedSxact)) {
    writer.flags = (writer.flags | SXACT_FLAG_SUMMARY_CONFLICT_IN) >>> 0;
  } else if (samePtr(writer, OldCommittedSxact)) {
    reader.flags = (reader.flags | SXACT_FLAG_SUMMARY_CONFLICT_OUT) >>> 0;
  } else {
    SetRWConflict(reader, writer);
  }
}

/**
 * We are about to add a RW-edge to the dependency graph - check that we don't
 * introduce a dangerous structure by doing so, and abort one of the
 * transactions if so.
 *
 * A serialization failure can only occur if there is a dangerous structure
 * in the dependency graph:
 *
 *   Tin ------> Tpivot ------> Tout
 *       rw       rw
 *
 * Furthermore, Tout must commit first.
 *
 * One more optimization is that if Tin is declared READ ONLY (or commits
 * without writing), we can only have a problem if Tout committed before Tin
 * acquired its snapshot.
 */
export function OnConflict_CheckForSerializationFailure(reader: SERIALIZABLEXACT, writer: SERIALIZABLEXACT): void {
  let failure: boolean = false;
  failure = false;
  // Check for already-committed writer with rw-conflict out flagged
  // (conflict-flag on W means that T2 committed before W):
  //
  //   R ------> W ------> T2
  //     rw      rw
  //
  // That is a dangerous structure, so we must abort. (Since the writer
  // has already committed, we must be the reader)
  if ((writer.flags & 0x1) !== 0 && ((writer.flags & 0x10) !== 0 || (writer.flags & 0x400) !== 0)) {
    failure = true;
  }
  // Check whether the writer has become a pivot with an out-conflict
  // committed transaction (T2), and T2 committed first:
  //
  //   R ------> W ------> T2
  //     rw      rw
  //
  // Because T2 must've committed first, there is no anomaly if:
  // - the reader committed before T2
  // - the writer committed before T2
  // - the reader is a READ ONLY transaction and the reader was concurrent
  //  with T2 (= reader acquired its snapshot before T2 committed)
  //
  // We also handle the case that T2 is prepared but not yet committed
  // here. In that case T2 has already checked for conflicts, so if it
  // commits first, making the above conflict real, it's too late for it
  // to abort.
  if (!failure && (writer.flags & 0x400) !== 0) {
    failure = true;
  } else if (!failure) {
    const iter = new dlist_iter();
    for (iter.end = writer.outConflicts, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
      const conflict: RWConflictData = containerOf(iter.cur, RWConflictData, 0);
      const t2: SERIALIZABLEXACT = conflict.sxactIn;
      if ((t2.flags & 0x2) !== 0 && (!((reader.flags & 0x1) !== 0) || t2.prepareSeqNo <= reader.commitSeqNo) && (!((writer.flags & 0x1) !== 0) || t2.prepareSeqNo <= writer.commitSeqNo) && (!((reader.flags & 0x20) !== 0) || t2.prepareSeqNo <= reader.$m.getU64(reader.$o + 24 /* SeqNo.lastCommitBeforeSnapshot */))) {
        failure = true;
        break;
      }
    }
  }
  // Check whether the reader has become a pivot with a writer
  // that's committed (or prepared):
  //
  //   T0 ------> R ------> W
  //      rw       rw
  //
  // Because W must've committed first for an anomaly to occur, there is no
  // anomaly if:
  // - T0 committed before the writer
  // - T0 is READ ONLY, and overlaps the writer
  if (!failure && (writer.flags & 0x2) !== 0 && !((reader.flags & 0x20) !== 0)) {
    if ((reader.flags & 0x200) !== 0) {
      failure = true;
    } else {
      const iter = new dlist_iter();
      // The unconstify is needed as we have no const version of
      // dlist_foreach().
      for (iter.end = reader.inConflicts, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
        const conflict: RWConflictData = containerOf(iter.cur, RWConflictData, 16);
        const t0: SERIALIZABLEXACT = conflict.sxactOut;
        if (!((t0.flags & 0x8) !== 0) && (!((t0.flags & 0x1) !== 0) || t0.commitSeqNo >= writer.prepareSeqNo) && (!((t0.flags & 0x20) !== 0) || t0.$m.getU64(t0.$o + 24 /* SeqNo.lastCommitBeforeSnapshot */) >= writer.prepareSeqNo)) {
          failure = true;
          break;
        }
      }
    }
  }
  if (failure) {
    // We have to kill a transaction to avoid a possible anomaly from
    // occurring. If the writer is us, we can just ereport() to cause a
    // transaction abort. Otherwise we flag the writer for termination,
    // causing it to abort when it tries to commit. However, if the writer
    // is a prepared transaction, already prepared, we can't abort it
    // anymore, so we have to kill the reader instead.
    if (samePtr(MySerializableXact, writer)) {
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
      throw ereport(21, $c, 4593, 'OnConflict_CheckForSerializationFailure')(errcode(16777220), errmsg("could not serialize access due to read/write dependencies among transactions"), errdetail_internal("Reason code: Canceled on identification as a pivot, during write."), errhint("The transaction might succeed if retried."));
    } else if ((writer.flags & 0x2) !== 0) {
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
      // if we're not the writer, we have to be the reader
      throw ereport(21, $c, 4605, 'OnConflict_CheckForSerializationFailure')(errcode(16777220), errmsg("could not serialize access due to read/write dependencies among transactions"), errdetail_internal("Reason code: Canceled on conflict out to pivot %u, during read.", writer.topXid), errhint("The transaction might succeed if retried."));
    }
    writer.flags = (writer.flags | SXACT_FLAG_DOOMED) >>> 0;
  }
}

/**
 * PreCommit_CheckForSerializationFailure
 *   Check for dangerous structures in a serializable transaction
 *   at commit.
 *
 * We're checking for a dangerous structure as each conflict is recorded.
 * The only way we could have a problem at commit is if this is the "out"
 * side of a pivot, and neither the "in" side nor the pivot has yet
 * committed.
 *
 * If a dangerous structure is found, the pivot (the near conflict) is
 * marked for death, because rolling back another transaction might mean
 * that we fail without ever making progress.  This transaction is
 * committing writes, so letting it commit ensures progress.  If we
 * canceled the far conflict, it might immediately fail again on retry.
 */
export function PreCommit_CheckForSerializationFailure(): void {
  if (MySerializableXact === null) {
    return;
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_EXCLUSIVE);
  // Check if someone else has already decided that we need to die.  Since
  // we set our own DOOMED flag when partially releasing, ignore in that
  // case.
  if ((MySerializableXact.flags & 0x8) !== 0 && !((MySerializableXact.flags & 0x800) !== 0)) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
    throw ereport(21, $c, 4652, 'PreCommit_CheckForSerializationFailure')(errcode(16777220), errmsg("could not serialize access due to read/write dependencies among transactions"), errdetail_internal("Reason code: Canceled on identification as a pivot, during commit attempt."), errhint("The transaction might succeed if retried."));
  }
  const near_iter = new dlist_iter();
  for (near_iter.end = MySerializableXact.inConflicts, near_iter.cur = near_iter.end.next ? near_iter.end.next : near_iter.end; !samePtr(near_iter.cur, near_iter.end); near_iter.cur = near_iter.cur.next) {
    const nearConflict: RWConflictData = containerOf(near_iter.cur, RWConflictData, 16);
    if (!((nearConflict.sxactOut.flags & 0x1) !== 0) && !((nearConflict.sxactOut.flags & 0x8) !== 0)) {
      const far_iter = new dlist_iter();
      for (far_iter.end = nearConflict.sxactOut.inConflicts, far_iter.cur = far_iter.end.next ? far_iter.end.next : far_iter.end; !samePtr(far_iter.cur, far_iter.end); far_iter.cur = far_iter.cur.next) {
        const farConflict: RWConflictData = containerOf(far_iter.cur, RWConflictData, 16);
        if (samePtr(farConflict.sxactOut, MySerializableXact) || !((farConflict.sxactOut.flags & 0x1) !== 0) && !((farConflict.sxactOut.flags & 0x20) !== 0) && !((farConflict.sxactOut.flags & 0x8) !== 0)) {
          // Normally, we kill the pivot transaction to make sure we
          // make progress if the failing transaction is retried.
          // However, we can't kill it if it's already prepared, so
          // in that case we commit suicide instead.
          if ((nearConflict.sxactOut.flags & 0x2) !== 0) {
            LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
            throw ereport(21, $c, 4688, 'PreCommit_CheckForSerializationFailure')(errcode(16777220), errmsg("could not serialize access due to read/write dependencies among transactions"), errdetail_internal("Reason code: Canceled on commit attempt with conflict in from prepared pivot."), errhint("The transaction might succeed if retried."));
          }
          nearConflict.sxactOut.flags = (nearConflict.sxactOut.flags | SXACT_FLAG_DOOMED) >>> 0;
          break;
        }
      }
    }
  }
  MySerializableXact.prepareSeqNo = ++PredXact.LastSxactCommitSeqNo;
  MySerializableXact.flags = (MySerializableXact.flags | SXACT_FLAG_PREPARED) >>> 0;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
}

// Two-phase commit support

/**
 * AtPrepare_Locks
 *   Do the preparatory work for a PREPARE: make 2PC state file
 *   records for all predicate locks currently held.
 */
export function AtPrepare_PredicateLocks(): void {
  let sxact: SERIALIZABLEXACT = null;
  let xactRecord: TwoPhasePredicateXactRecord = null;
  let lockRecord: TwoPhasePredicateLockRecord = null;
  sxact = MySerializableXact;
  const record = TwoPhasePredicateRecord.alloc();
  xactRecord = record.data.xactRecord;
  lockRecord = record.data.lockRecord;
  if (MySerializableXact === null) {
    return;
  }
  // Generate an xact record for our SERIALIZABLEXACT
  record.type = TWOPHASEPREDICATERECORD_XACT;
  xactRecord.xmin = MySerializableXact.xmin;
  xactRecord.flags = MySerializableXact.flags;
  // Note that we don't include the list of conflicts in our out in the
  // statefile, because new conflicts can be added even after the
  // transaction prepares. We'll just make a conservative assumption during
  // recovery instead.
  RegisterTwoPhaseRecord(TWOPHASE_RM_PREDICATELOCK_ID, 0, record, TwoPhasePredicateRecord.$size);
  // Generate a lock record for each lock.
  //
  // To do this, we need to walk the predicate lock list in our sxact rather
  // than using the local predicate lock table because the latter is not
  // guaranteed to be accurate.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 30).lock, LW_SHARED);
  // No need to take sxact->perXactPredicateListLock in parallel mode
  // because there cannot be any parallel workers running while we are
  // preparing a transaction.
  const iter = new dlist_iter();
  for (iter.end = sxact.predicateLocks, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const predlock: PREDICATELOCK = containerOf(iter.cur, PREDICATELOCK, 32);
    record.type = TWOPHASEPREDICATERECORD_LOCK;
    setPlain(lockRecord, predlock.myTarget, 16);
    RegisterTwoPhaseRecord(TWOPHASE_RM_PREDICATELOCK_ID, 0, record, TwoPhasePredicateRecord.$size);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 30).lock);
}

/**
 * PostPrepare_Locks
 *   Clean up after successful PREPARE. Unlike the non-predicate
 *   lock manager, we do not need to transfer locks to a dummy
 *   PGPROC because our SERIALIZABLEXACT will stay around
 *   anyway. We only need to clean up our local state.
 */
export function PostPrepare_PredicateLocks(fxid: FullTransactionId): void {
  if (MySerializableXact === null) {
    return;
  }
  MySerializableXact.pid = 0;
  MySerializableXact.pgprocno = -1;
  hash_destroy(LocalPredicateLockHash);
  LocalPredicateLockHash = null;
  MySerializableXact = null;
  MyXactDidWrite = false;
}

/**
 * PredicateLockTwoPhaseFinish
 *   Release a prepared transaction's predicate locks once it
 *   commits or aborts.
 */
export function PredicateLockTwoPhaseFinish(fxid: FullTransactionId, isCommit: boolean): void {
  let sxid: SERIALIZABLEXID = null;
  const sxidtag = SERIALIZABLEXIDTAG.alloc();
  sxidtag.xid = Number(BigInt.asUintN(32, fxid.value));
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_SHARED);
  sxid = SERIALIZABLEXID.of(hash_search(SerializableXidHash, sxidtag, HASH_FIND, null));
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
  // xid will not be found if it wasn't a serializable transaction
  if (sxid === null) {
    return;
  }
  // Release its locks
  MySerializableXact = sxid.myXact;
  MyXactDidWrite = true;
  // conservatively assume that we wrote
  // something
  ReleasePredicateLocks(isCommit, false);
}

/** Re-acquire a predicate lock belonging to a transaction that was prepared. */
export function predicatelock_twophase_recover(fxid: FullTransactionId, info: number, recdata: any, len: number): void {
  let record: TwoPhasePredicateRecord = null;
  const xid: TransactionId = Number(BigInt.asUintN(32, fxid.value));
  record = TwoPhasePredicateRecord.of(recdata);
  if (record.type === TWOPHASEPREDICATERECORD_XACT) {
    // Per-transaction record. Set up a SERIALIZABLEXACT.
    let xactRecord: TwoPhasePredicateXactRecord = null;
    let sxact: SERIALIZABLEXACT = null;
    let sxid: SERIALIZABLEXID = null;
    const found = [false];
    xactRecord = record.data.xactRecord;
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_EXCLUSIVE);
    sxact = CreatePredXact();
    if (sxact === null) {
      throw ereport(21, $c, 4865, 'predicatelock_twophase_recover')(errcode(8389), errmsg("out of shared memory"));
    }
    // vxid for a prepared xact is INVALID_PROC_NUMBER/xid; no pid
    sxact.$m.setI32(sxact.$o /* vxid.procNumber */, -1);
    sxact.$m.setU32(sxact.$o + 4 /* vxid.localTransactionId */, xid);
    sxact.pid = 0;
    sxact.pgprocno = -1;
    // a prepared xact hasn't committed yet
    sxact.prepareSeqNo = 1n;
    sxact.commitSeqNo = InvalidSerCommitSeqNo;
    sxact.finishedBefore = InvalidTransactionId;
    sxact.$m.setU64(sxact.$o + 24 /* SeqNo.lastCommitBeforeSnapshot */, 1n);
    // Don't need to track this; no transactions running at the time the
    // recovered xact started are still active, except possibly other
    // prepared xacts and we don't care whether those are RO_SAFE or not.
    dlist_init(sxact.possibleUnsafeConflicts);
    dlist_init(sxact.predicateLocks);
    dlist_node_init(sxact.finishedLink);
    sxact.topXid = xid;
    sxact.xmin = xactRecord.xmin;
    sxact.flags = xactRecord.flags;
    if (!((sxact.flags & 0x20) !== 0)) {
      ++PredXact.WritableSxactCount;
    }
    // We don't know whether the transaction had any conflicts or not, so
    // we'll conservatively assume that it had both a conflict in and a
    // conflict out, and represent that with the summary conflict flags.
    dlist_init(sxact.outConflicts);
    dlist_init(sxact.inConflicts);
    sxact.flags = (sxact.flags | SXACT_FLAG_SUMMARY_CONFLICT_IN) >>> 0;
    sxact.flags = (sxact.flags | SXACT_FLAG_SUMMARY_CONFLICT_OUT) >>> 0;
    const sxidtag = SERIALIZABLEXIDTAG.alloc();
    // Register the transaction's xid
    sxidtag.xid = xid;
    sxid = SERIALIZABLEXID.of(hash_search(SerializableXidHash, sxidtag, HASH_ENTER, found));
    sxid.myXact = sxact;
    // Update global xmin. Note that this is a special case compared to
    // registering a normal transaction, because the global xmin might go
    // backwards. That's OK, because until recovery is over we're not
    // going to complete any transactions or create any non-prepared
    // transactions, so there's no danger of throwing away.
    if (PredXact.SxactGlobalXmin === 0 || TransactionIdFollows(PredXact.SxactGlobalXmin, sxact.xmin)) {
      PredXact.SxactGlobalXmin = sxact.xmin;
      PredXact.SxactGlobalXminCount = 1;
      SerialSetActiveSerXmin(sxact.xmin);
    } else if (sxact.xmin === PredXact.SxactGlobalXmin) {
      PredXact.SxactGlobalXminCount++;
    }
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
  } else if (record.type === TWOPHASEPREDICATERECORD_LOCK) {
    // Lock record. Recreate the PREDICATELOCK
    let lockRecord: TwoPhasePredicateLockRecord = null;
    let sxid: SERIALIZABLEXID = null;
    let sxact: SERIALIZABLEXACT = null;
    let targettaghash: number = 0;
    lockRecord = record.data.lockRecord;
    targettaghash = get_hash_value(PredicateLockTargetHash, lockRecord);
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 28).lock, LW_SHARED);
    const sxidtag = SERIALIZABLEXIDTAG.alloc();
    sxidtag.xid = xid;
    sxid = SERIALIZABLEXID.of(hash_search(SerializableXidHash, sxidtag, HASH_FIND, null));
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 28).lock);
    sxact = sxid.myXact;
    CreatePredicateLock(lockRecord, targettaghash, sxact);
  }
}

/**
 * Prepare to share the current SERIALIZABLEXACT with parallel workers.
 * Return a handle object that can be used by AttachSerializableXact() in a
 * parallel worker.
 */
export function ShareSerializableXact(): any {
  return MySerializableXact;
}

/** Allow parallel workers to import the leader's SERIALIZABLEXACT. */
export function AttachSerializableXact(handle: any): void {
  MySerializableXact = SERIALIZABLEXACT.of(handle);
  if (MySerializableXact !== null) {
    CreateLocalPredicateLockHash();
  }
}

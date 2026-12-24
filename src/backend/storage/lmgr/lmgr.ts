// lmgr.c
//   POSTGRES lock manager code
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/lmgr/lmgr.c
import { SubTransGetTopmostTransaction } from '../../access/transam/subtrans.ts';
import { IsSharedRelation } from '../../catalog/catalog.ts';
import { lappend, list_free, list_free_deep, list_make1_impl } from '../../nodes/list.ts';
import { ProcNumberGetProc, TransactionIdIsInProgress } from '../ipc/procarray.ts';
import { GetLockConflicts, LockAcquire, LockAcquireExtended, LockHasWaiters, LockHeldByMe, LockRelease, LockWaiterCount, MarkLockClear, VirtualXactLock } from './lock.ts';
import { pgstat_progress_update_multi_param, pgstat_progress_update_param } from '../../utils/activity/backend_progress.ts';
import { LockTagTypeNames } from '../../utils/adt/lockfuncs.ts';
import { AcceptInvalidationMessages } from '../../utils/cache/inval.ts';
import { errcontext_msg, error_context_stack, set_error_context_stack } from '../../utils/error/elog.ts';
import { MyDatabaseId } from '../../utils/init/globals.ts';
import { appendStringInfo } from '../../../common/stringinfo.ts';
import { PROGRESS_WAITFOR_CURRENT_PID, PROGRESS_WAITFOR_DONE, PROGRESS_WAITFOR_TOTAL } from '../../../include/commands/progress.ts';
import { T_List } from '../../../include/nodes/nodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_make_ptr_cell } from '../../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber, ItemPointerIsValid } from '../../../include/storage/itemptr.inline.ts';
import { XLTW_Delete, XLTW_FetchUpdated, XLTW_InsertIndex, XLTW_InsertIndexUnique, XLTW_Lock, XLTW_LockUpdated, XLTW_None, XLTW_RecheckExclusionConstr, XLTW_Update } from '../../../include/storage/lmgr.ts';
import { LOCKACQUIRE_ALREADY_CLEAR, LOCKACQUIRE_NOT_AVAIL, VirtualTransactionId } from '../../../include/storage/lock.ts';
import { ExclusiveLock, ShareLock } from '../../../include/storage/lockdefs.ts';
import { LOCKTAG, LOCKTAG_ADVISORY, LOCKTAG_APPLY_TRANSACTION, LOCKTAG_DATABASE_FROZEN_IDS, LOCKTAG_LAST_TYPE, LOCKTAG_OBJECT, LOCKTAG_PAGE, LOCKTAG_RELATION, LOCKTAG_RELATION_EXTEND, LOCKTAG_SPECULATIVE_TOKEN, LOCKTAG_TRANSACTION, LOCKTAG_TUPLE, LOCKTAG_USERLOCK, LOCKTAG_VIRTUALTRANSACTION } from '../../../include/storage/locktag.ts';
import { ErrorContextCallback } from '../../../include/utils/elog.ts';
import { $, Arr, Layout, Ptr, Struct, elemAt, setPlain } from '../../../runtime/c.ts';
import { CHECK_FOR_INTERRUPTS, pg_usleep } from '../../../runtime/process.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { ItemPointerData } from '../../../include/storage/itemptr.ts';
import type { XLTW_Oper } from '../../../include/storage/lmgr.ts';
import type { LOCALLOCK, LockAcquireResult } from '../../../include/storage/lock.ts';
import type { LOCKMODE } from '../../../include/storage/lockdefs.ts';
import type { PGPROC } from '../../../include/storage/proc.ts';
import type { LockRelId, RelationData } from '../../../include/utils/rel.ts';

/**
 * Struct to hold context info for transaction lock waits.
 *
 * 'oper' is the operation that needs to wait for the other transaction; 'rel'
 * and 'ctid' specify the address of the tuple being waited for.
 */
export class XactLockTableWaitInfo extends Struct {
  oper: XLTW_Oper = 0;
  rel: RelationData = null;
  ctid: ItemPointerData = null;
  $copy(s: any): void { this.oper = s.oper; this.rel = s.rel; this.ctid = s.ctid; }
  $clear(): void { this.oper = 0; this.rel = null; this.ctid = null; }
  static at(p: XactLockTableWaitInfo, i: number): XactLockTableWaitInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["oper", 0, "e32", 0], ["rel", 8, "ptr", 0], ["ctid", 16, "ptr", 0]];
}

// Per-backend counter for generating speculative insertion tokens.
//
// This may wrap around, but that's OK as it's only used for the short
// duration between inserting a tuple and checking that there are no (unique)
// constraint violations.  It's theoretically possible that a backend sees a
// tuple that was speculatively inserted by another backend, but before it has
// started waiting on the token, the other backend completes its insertion,
// and then performs 2^32 unrelated insertions.  And after all that, the
// first backend finally calls SpeculativeInsertionLockAcquire(), with the
// intention of waiting for the first insertion to complete, but ends up
// waiting for the latest unrelated insertion instead.  Even then, nothing
// particularly bad happens: in the worst case they deadlock, causing one of
// the transactions to abort.
export let speculativeInsertionToken: number = 0;
export function set_speculativeInsertionToken(v: number): number { return (speculativeInsertionToken = v); }

// Struct to hold context info for transaction lock waits.
//
// 'oper' is the operation that needs to wait for the other transaction; 'rel'
// and 'ctid' specify the address of the tuple being waited for.

/**
 * RelationInitLockInfo
 *   Initializes the lock information in a relation descriptor.
 *
 *   relcache.c must call this during creation of any reldesc.
 */
export function RelationInitLockInfo(relation: RelationData): void {
  relation.rd_lockInfo.lockRelId.relId = relation.rd_id;
  if (relation.rd_rel.relisshared) {
    relation.rd_lockInfo.lockRelId.dbId = InvalidOid;
  } else {
    relation.rd_lockInfo.lockRelId.dbId = MyDatabaseId;
  }
}

/**
 * SetLocktagRelationOid
 *   Set up a locktag for a relation, given only relation OID
 */
export function SetLocktagRelationOid(tag: LOCKTAG, relid: Oid): void {
  let dbid: Oid = 0;
  if (IsSharedRelation(relid)) {
    dbid = InvalidOid;
  } else {
    dbid = MyDatabaseId;
  }
  tag.locktag_field1 = dbid, tag.locktag_field2 = relid, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_RELATION, tag.locktag_lockmethodid = 1;
}

/**
 *   LockRelationOid
 *
 * Lock a relation given only its OID.  This should generally be used
 * before attempting to open the relation's relcache entry.
 */
export function LockRelationOid(relid: Oid, lockmode: LOCKMODE): void {
  const locallock = [null] as Arr<LOCALLOCK>;
  let res: LockAcquireResult = 0;
  const tag = LOCKTAG.alloc();
  SetLocktagRelationOid(tag, relid);
  res = LockAcquireExtended(tag, lockmode, false, false, true, locallock, false);
  // Now that we have the lock, check for invalidation messages, so that we
  // will update or flush any stale relcache entry before we try to use it.
  // RangeVarGetRelid() specifically relies on us for this.  We can skip
  // this in the not-uncommon case that we already had the same type of lock
  // being requested, since then no one else could have modified the
  // relcache entry in an undesirable way.  (In the case where our own xact
  // modifies the rel, the relcache update happens via
  // CommandCounterIncrement, not here.)
  //
  // However, in corner cases where code acts on tables (usually catalogs)
  // recursively, we might get here while still processing invalidation
  // messages in some outer execution of this function or a sibling.  The
  // "cleared" status of the lock tells us whether we really are done
  // absorbing relevant inval messages.
  if (res !== LOCKACQUIRE_ALREADY_CLEAR) {
    AcceptInvalidationMessages();
    MarkLockClear(locallock[0]);
  }
}

/**
 *   ConditionalLockRelationOid
 *
 * As above, but only lock if we can get the lock without blocking.
 * Returns true iff the lock was acquired.
 *
 * NOTE: we do not currently need conditional versions of all the
 * LockXXX routines in this file, but they could easily be added if needed.
 */
export function ConditionalLockRelationOid(relid: Oid, lockmode: LOCKMODE): boolean {
  const locallock = [null] as Arr<LOCALLOCK>;
  let res: LockAcquireResult = 0;
  const tag = LOCKTAG.alloc();
  SetLocktagRelationOid(tag, relid);
  res = LockAcquireExtended(tag, lockmode, false, true, true, locallock, false);
  if (res === LOCKACQUIRE_NOT_AVAIL) {
    return false;
  }
  // Now that we have the lock, check for invalidation messages; see notes
  // in LockRelationOid.
  if (res !== LOCKACQUIRE_ALREADY_CLEAR) {
    AcceptInvalidationMessages();
    MarkLockClear(locallock[0]);
  }
  return true;
}

/**
 *   LockRelationId
 *
 * Lock, given a LockRelId.  Same as LockRelationOid but take LockRelId as an
 * input.
 */
export function LockRelationId(relid: LockRelId, lockmode: LOCKMODE): void {
  const locallock = [null] as Arr<LOCALLOCK>;
  let res: LockAcquireResult = 0;
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = relid.dbId, tag.locktag_field2 = relid.relId, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_RELATION, tag.locktag_lockmethodid = 1;
  res = LockAcquireExtended(tag, lockmode, false, false, true, locallock, false);
  // Now that we have the lock, check for invalidation messages; see notes
  // in LockRelationOid.
  if (res !== LOCKACQUIRE_ALREADY_CLEAR) {
    AcceptInvalidationMessages();
    MarkLockClear(locallock[0]);
  }
}

/**
 *   UnlockRelationId
 *
 * Unlock, given a LockRelId.  This is preferred over UnlockRelationOid
 * for speed reasons.
 */
export function UnlockRelationId(relid: LockRelId, lockmode: LOCKMODE): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = relid.dbId, tag.locktag_field2 = relid.relId, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_RELATION, tag.locktag_lockmethodid = 1;
  LockRelease(tag, lockmode, false);
}

/**
 *   UnlockRelationOid
 *
 * Unlock, given only a relation Oid.  Use UnlockRelationId if you can.
 */
export function UnlockRelationOid(relid: Oid, lockmode: LOCKMODE): void {
  const tag = LOCKTAG.alloc();
  SetLocktagRelationOid(tag, relid);
  LockRelease(tag, lockmode, false);
}

/**
 *   LockRelation
 *
 * This is a convenience routine for acquiring an additional lock on an
 * already-open relation.  Never try to do "relation_open(foo, NoLock)"
 * and then lock with this.
 */
export function LockRelation(relation: RelationData, lockmode: LOCKMODE): void {
  const locallock = [null] as Arr<LOCALLOCK>;
  let res: LockAcquireResult = 0;
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = relation.rd_lockInfo.lockRelId.dbId, tag.locktag_field2 = relation.rd_lockInfo.lockRelId.relId, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_RELATION, tag.locktag_lockmethodid = 1;
  res = LockAcquireExtended(tag, lockmode, false, false, true, locallock, false);
  // Now that we have the lock, check for invalidation messages; see notes
  // in LockRelationOid.
  if (res !== LOCKACQUIRE_ALREADY_CLEAR) {
    AcceptInvalidationMessages();
    MarkLockClear(locallock[0]);
  }
}

/**
 *   ConditionalLockRelation
 *
 * This is a convenience routine for acquiring an additional lock on an
 * already-open relation.  Never try to do "relation_open(foo, NoLock)"
 * and then lock with this.
 */
export function ConditionalLockRelation(relation: RelationData, lockmode: LOCKMODE): boolean {
  const locallock = [null] as Arr<LOCALLOCK>;
  let res: LockAcquireResult = 0;
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = relation.rd_lockInfo.lockRelId.dbId, tag.locktag_field2 = relation.rd_lockInfo.lockRelId.relId, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_RELATION, tag.locktag_lockmethodid = 1;
  res = LockAcquireExtended(tag, lockmode, false, true, true, locallock, false);
  if (res === LOCKACQUIRE_NOT_AVAIL) {
    return false;
  }
  // Now that we have the lock, check for invalidation messages; see notes
  // in LockRelationOid.
  if (res !== LOCKACQUIRE_ALREADY_CLEAR) {
    AcceptInvalidationMessages();
    MarkLockClear(locallock[0]);
  }
  return true;
}

/**
 *   UnlockRelation
 *
 * This is a convenience routine for unlocking a relation without also
 * closing it.
 */
export function UnlockRelation(relation: RelationData, lockmode: LOCKMODE): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = relation.rd_lockInfo.lockRelId.dbId, tag.locktag_field2 = relation.rd_lockInfo.lockRelId.relId, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_RELATION, tag.locktag_lockmethodid = 1;
  LockRelease(tag, lockmode, false);
}

/**
 *   CheckRelationLockedByMe
 *
 * Returns true if current transaction holds a lock on 'relation' of mode
 * 'lockmode'.  If 'orstronger' is true, a stronger lockmode is also OK.
 * ("Stronger" is defined as "numerically higher", which is a bit
 * semantically dubious but is OK for the purposes we use this for.)
 */
export function CheckRelationLockedByMe(relation: RelationData, lockmode: LOCKMODE, orstronger: boolean): boolean {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = relation.rd_lockInfo.lockRelId.dbId, tag.locktag_field2 = relation.rd_lockInfo.lockRelId.relId, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_RELATION, tag.locktag_lockmethodid = 1;
  return LockHeldByMe(tag, lockmode, orstronger);
}

/**
 *   CheckRelationOidLockedByMe
 *
 * Like the above, but takes an OID as argument.
 */
export function CheckRelationOidLockedByMe(relid: Oid, lockmode: LOCKMODE, orstronger: boolean): boolean {
  const tag = LOCKTAG.alloc();
  SetLocktagRelationOid(tag, relid);
  return LockHeldByMe(tag, lockmode, orstronger);
}

/**
 *   LockHasWaitersRelation
 *
 * This is a function to check whether someone else is waiting for a
 * lock which we are currently holding.
 */
export function LockHasWaitersRelation(relation: RelationData, lockmode: LOCKMODE): boolean {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = relation.rd_lockInfo.lockRelId.dbId, tag.locktag_field2 = relation.rd_lockInfo.lockRelId.relId, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_RELATION, tag.locktag_lockmethodid = 1;
  return LockHasWaiters(tag, lockmode, false);
}

/**
 *   LockRelationIdForSession
 *
 * This routine grabs a session-level lock on the target relation.  The
 * session lock persists across transaction boundaries.  It will be removed
 * when UnlockRelationIdForSession() is called, or if an ereport(ERROR) occurs,
 * or if the backend exits.
 *
 * Note that one should also grab a transaction-level lock on the rel
 * in any transaction that actually uses the rel, to ensure that the
 * relcache entry is up to date.
 */
export function LockRelationIdForSession(relid: LockRelId, lockmode: LOCKMODE): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = relid.dbId, tag.locktag_field2 = relid.relId, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_RELATION, tag.locktag_lockmethodid = 1;
  LockAcquire(tag, lockmode, true, false);
}

/** UnlockRelationIdForSession */
export function UnlockRelationIdForSession(relid: LockRelId, lockmode: LOCKMODE): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = relid.dbId, tag.locktag_field2 = relid.relId, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_RELATION, tag.locktag_lockmethodid = 1;
  LockRelease(tag, lockmode, true);
}

/**
 *   LockRelationForExtension
 *
 * This lock tag is used to interlock addition of pages to relations.
 * We need such locking because bufmgr/smgr definition of P_NEW is not
 * race-condition-proof.
 *
 * We assume the caller is already holding some type of regular lock on
 * the relation, so no AcceptInvalidationMessages call is needed here.
 */
export function LockRelationForExtension(relation: RelationData, lockmode: LOCKMODE): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = relation.rd_lockInfo.lockRelId.dbId, tag.locktag_field2 = relation.rd_lockInfo.lockRelId.relId, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_RELATION_EXTEND, tag.locktag_lockmethodid = 1;
  LockAcquire(tag, lockmode, false, false);
}

/**
 *   ConditionalLockRelationForExtension
 *
 * As above, but only lock if we can get the lock without blocking.
 * Returns true iff the lock was acquired.
 */
export function ConditionalLockRelationForExtension(relation: RelationData, lockmode: LOCKMODE): boolean {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = relation.rd_lockInfo.lockRelId.dbId, tag.locktag_field2 = relation.rd_lockInfo.lockRelId.relId, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_RELATION_EXTEND, tag.locktag_lockmethodid = 1;
  return LockAcquire(tag, lockmode, false, true) !== LOCKACQUIRE_NOT_AVAIL;
}

/**
 *   RelationExtensionLockWaiterCount
 *
 * Count the number of processes waiting for the given relation extension lock.
 */
export function RelationExtensionLockWaiterCount(relation: RelationData): number {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = relation.rd_lockInfo.lockRelId.dbId, tag.locktag_field2 = relation.rd_lockInfo.lockRelId.relId, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_RELATION_EXTEND, tag.locktag_lockmethodid = 1;
  return LockWaiterCount(tag);
}

/** UnlockRelationForExtension */
export function UnlockRelationForExtension(relation: RelationData, lockmode: LOCKMODE): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = relation.rd_lockInfo.lockRelId.dbId, tag.locktag_field2 = relation.rd_lockInfo.lockRelId.relId, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_RELATION_EXTEND, tag.locktag_lockmethodid = 1;
  LockRelease(tag, lockmode, false);
}

/**
 *   LockDatabaseFrozenIds
 *
 * This allows one backend per database to execute vac_update_datfrozenxid().
 */
export function LockDatabaseFrozenIds(lockmode: LOCKMODE): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = 0, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_DATABASE_FROZEN_IDS, tag.locktag_lockmethodid = 1;
  LockAcquire(tag, lockmode, false, false);
}

/**
 *   LockPage
 *
 * Obtain a page-level lock.  This is currently used by some index access
 * methods to lock individual index pages.
 */
export function LockPage(relation: RelationData, blkno: BlockNumber, lockmode: LOCKMODE): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = relation.rd_lockInfo.lockRelId.dbId, tag.locktag_field2 = relation.rd_lockInfo.lockRelId.relId, tag.locktag_field3 = blkno, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_PAGE, tag.locktag_lockmethodid = 1;
  LockAcquire(tag, lockmode, false, false);
}

/**
 *   ConditionalLockPage
 *
 * As above, but only lock if we can get the lock without blocking.
 * Returns true iff the lock was acquired.
 */
export function ConditionalLockPage(relation: RelationData, blkno: BlockNumber, lockmode: LOCKMODE): boolean {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = relation.rd_lockInfo.lockRelId.dbId, tag.locktag_field2 = relation.rd_lockInfo.lockRelId.relId, tag.locktag_field3 = blkno, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_PAGE, tag.locktag_lockmethodid = 1;
  return LockAcquire(tag, lockmode, false, true) !== LOCKACQUIRE_NOT_AVAIL;
}

/** UnlockPage */
export function UnlockPage(relation: RelationData, blkno: BlockNumber, lockmode: LOCKMODE): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = relation.rd_lockInfo.lockRelId.dbId, tag.locktag_field2 = relation.rd_lockInfo.lockRelId.relId, tag.locktag_field3 = blkno, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_PAGE, tag.locktag_lockmethodid = 1;
  LockRelease(tag, lockmode, false);
}

/**
 *   LockTuple
 *
 * Obtain a tuple-level lock.  This is used in a less-than-intuitive fashion
 * because we can't afford to keep a separate lock in shared memory for every
 * tuple.  See heap_lock_tuple before using this!
 */
export function LockTuple(relation: RelationData, tid: ItemPointerData, lockmode: LOCKMODE): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = relation.rd_lockInfo.lockRelId.dbId, tag.locktag_field2 = relation.rd_lockInfo.lockRelId.relId, tag.locktag_field3 = ItemPointerGetBlockNumber(tid), tag.locktag_field4 = ItemPointerGetOffsetNumber(tid), tag.locktag_type = LOCKTAG_TUPLE, tag.locktag_lockmethodid = 1;
  LockAcquire(tag, lockmode, false, false);
}

/**
 *   ConditionalLockTuple
 *
 * As above, but only lock if we can get the lock without blocking.
 * Returns true iff the lock was acquired.
 */
export function ConditionalLockTuple(relation: RelationData, tid: ItemPointerData, lockmode: LOCKMODE, logLockFailure: boolean): boolean {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = relation.rd_lockInfo.lockRelId.dbId, tag.locktag_field2 = relation.rd_lockInfo.lockRelId.relId, tag.locktag_field3 = ItemPointerGetBlockNumber(tid), tag.locktag_field4 = ItemPointerGetOffsetNumber(tid), tag.locktag_type = LOCKTAG_TUPLE, tag.locktag_lockmethodid = 1;
  return LockAcquireExtended(tag, lockmode, false, true, true, null, logLockFailure) !== LOCKACQUIRE_NOT_AVAIL;
}

/** UnlockTuple */
export function UnlockTuple(relation: RelationData, tid: ItemPointerData, lockmode: LOCKMODE): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = relation.rd_lockInfo.lockRelId.dbId, tag.locktag_field2 = relation.rd_lockInfo.lockRelId.relId, tag.locktag_field3 = ItemPointerGetBlockNumber(tid), tag.locktag_field4 = ItemPointerGetOffsetNumber(tid), tag.locktag_type = LOCKTAG_TUPLE, tag.locktag_lockmethodid = 1;
  LockRelease(tag, lockmode, false);
}

/**
 *   XactLockTableInsert
 *
 * Insert a lock showing that the given transaction ID is running ---
 * this is done when an XID is acquired by a transaction or subtransaction.
 * The lock can then be used to wait for the transaction to finish.
 */
export function XactLockTableInsert(xid: TransactionId): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = xid, tag.locktag_field2 = 0, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_TRANSACTION, tag.locktag_lockmethodid = 1;
  LockAcquire(tag, ExclusiveLock, false, false);
}

/**
 *   XactLockTableDelete
 *
 * Delete the lock showing that the given transaction ID is running.
 * (This is never used for main transaction IDs; those locks are only
 * released implicitly at transaction end.  But we do use it for subtrans IDs.)
 */
export function XactLockTableDelete(xid: TransactionId): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = xid, tag.locktag_field2 = 0, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_TRANSACTION, tag.locktag_lockmethodid = 1;
  LockRelease(tag, ExclusiveLock, false);
}

/**
 *   XactLockTableWait
 *
 * Wait for the specified transaction to commit or abort.  If an operation
 * is specified, an error context callback is set up.  If 'oper' is passed as
 * None, no error context callback is set up.
 *
 * Note that this does the right thing for subtransactions: if we wait on a
 * subtransaction, we will exit as soon as it aborts or its top parent commits.
 * It takes some extra work to ensure this, because to save on shared memory
 * the XID lock of a subtransaction is released when it ends, whether
 * successfully or unsuccessfully.  So we have to check if it's "still running"
 * and if so wait for its parent.
 */
export function XactLockTableWait(xid: TransactionId, rel: RelationData, ctid: ItemPointerData, oper: XLTW_Oper): void {
  let first: boolean = true;
  const callback = new ErrorContextCallback();
  // If an operation is specified, set up our verbose error context
  // callback.
  if (oper !== XLTW_None) {
    const info = new XactLockTableWaitInfo();
    info.rel = rel;
    info.ctid = ctid;
    info.oper = oper;
    callback.callback = XactLockTableWaitErrorCb;
    callback.arg = info;
    callback.previous = error_context_stack;
    set_error_context_stack(callback);
  }
  const tag = LOCKTAG.alloc();
  for (;;) {
    tag.locktag_field1 = xid, tag.locktag_field2 = 0, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_TRANSACTION, tag.locktag_lockmethodid = 1;
    LockAcquire(tag, ShareLock, false, false);
    LockRelease(tag, ShareLock, false);
    if (!TransactionIdIsInProgress(xid)) {
      break;
    }
    // If the Xid belonged to a subtransaction, then the lock would have
    // gone away as soon as it was finished; for correct tuple visibility,
    // the right action is to wait on its parent transaction to go away.
    // But instead of going levels up one by one, we can just wait for the
    // topmost transaction to finish with the same end result, which also
    // incurs less locktable traffic.
    //
    // Some uses of this function don't involve tuple visibility -- such
    // as when building snapshots for logical decoding.  It is possible to
    // see a transaction in ProcArray before it registers itself in the
    // locktable.  The topmost transaction in that case is the same xid,
    // so we try again after a short sleep.  (Don't sleep the first time
    // through, to avoid slowing down the normal case.)
    if (!first) {
      CHECK_FOR_INTERRUPTS();
      pg_usleep(1000);
    }
    first = false;
    xid = SubTransGetTopmostTransaction(xid);
  }
  if (oper !== XLTW_None) {
    set_error_context_stack(callback.previous);
  }
}

/**
 *   ConditionalXactLockTableWait
 *
 * As above, but only lock if we can get the lock without blocking.
 * Returns true if the lock was acquired.
 */
export function ConditionalXactLockTableWait(xid: TransactionId, logLockFailure: boolean): boolean {
  let first: boolean = true;
  const tag = LOCKTAG.alloc();
  for (;;) {
    tag.locktag_field1 = xid, tag.locktag_field2 = 0, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_TRANSACTION, tag.locktag_lockmethodid = 1;
    if (LockAcquireExtended(tag, ShareLock, false, true, true, null, logLockFailure) === LOCKACQUIRE_NOT_AVAIL) {
      return false;
    }
    LockRelease(tag, ShareLock, false);
    if (!TransactionIdIsInProgress(xid)) {
      break;
    }
    // See XactLockTableWait about this case
    if (!first) {
      CHECK_FOR_INTERRUPTS();
      pg_usleep(1000);
    }
    first = false;
    xid = SubTransGetTopmostTransaction(xid);
  }
  return true;
}

/**
 *   SpeculativeInsertionLockAcquire
 *
 * Insert a lock showing that the given transaction ID is inserting a tuple,
 * but hasn't yet decided whether it's going to keep it.  The lock can then be
 * used to wait for the decision to go ahead with the insertion, or aborting
 * it.
 *
 * The token is used to distinguish multiple insertions by the same
 * transaction.  It is returned to caller.
 */
export function SpeculativeInsertionLockAcquire(xid: TransactionId): number {
  speculativeInsertionToken = (speculativeInsertionToken + 1) >>> 0;
  // Check for wrap-around. Zero means no token is held, so don't use that.
  if (speculativeInsertionToken === 0) {
    speculativeInsertionToken = 1;
  }
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = xid, tag.locktag_field2 = speculativeInsertionToken, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_SPECULATIVE_TOKEN, tag.locktag_lockmethodid = 1;
  LockAcquire(tag, ExclusiveLock, false, false);
  return speculativeInsertionToken;
}

/**
 *   SpeculativeInsertionLockRelease
 *
 * Delete the lock showing that the given transaction is speculatively
 * inserting a tuple.
 */
export function SpeculativeInsertionLockRelease(xid: TransactionId): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = xid, tag.locktag_field2 = speculativeInsertionToken, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_SPECULATIVE_TOKEN, tag.locktag_lockmethodid = 1;
  LockRelease(tag, ExclusiveLock, false);
}

/**
 *   SpeculativeInsertionWait
 *
 * Wait for the specified transaction to finish or abort the insertion of a
 * tuple.
 */
export function SpeculativeInsertionWait(xid: TransactionId, token: number): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = xid, tag.locktag_field2 = token, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_SPECULATIVE_TOKEN, tag.locktag_lockmethodid = 1;
  LockAcquire(tag, ShareLock, false, false);
  LockRelease(tag, ShareLock, false);
}

/**
 * XactLockTableWaitErrorCb
 *   Error context callback for transaction lock waits.
 */
export function XactLockTableWaitErrorCb(arg: any): void {
  const info: XactLockTableWaitInfo = arg;
  // We would like to print schema name too, but that would require a
  // syscache lookup.
  if (info.oper !== XLTW_None && ItemPointerIsValid(info.ctid) && info.rel !== null) {
    let cxt: Ptr = null;
    switch (info.oper) {
      case XLTW_Update:
        cxt = $("while updating tuple (%u,%u) in relation \"%s\"");
        break;
      case XLTW_Delete:
        cxt = $("while deleting tuple (%u,%u) in relation \"%s\"");
        break;
      case XLTW_Lock:
        cxt = $("while locking tuple (%u,%u) in relation \"%s\"");
        break;
      case XLTW_LockUpdated:
        cxt = $("while locking updated version (%u,%u) of tuple in relation \"%s\"");
        break;
      case XLTW_InsertIndex:
        cxt = $("while inserting index tuple (%u,%u) in relation \"%s\"");
        break;
      case XLTW_InsertIndexUnique:
        cxt = $("while checking uniqueness of tuple (%u,%u) in relation \"%s\"");
        break;
      case XLTW_FetchUpdated:
        cxt = $("while rechecking updated tuple (%u,%u) in relation \"%s\"");
        break;
      case XLTW_RecheckExclusionConstr:
        cxt = $("while checking exclusion constraint on tuple (%u,%u) in relation \"%s\"");
        break;
      default:
        return;
    }
    errcontext_msg(cxt, ItemPointerGetBlockNumber(info.ctid), ItemPointerGetOffsetNumber(info.ctid), info.rel.rd_rel.relname.data);
  }
}

/**
 * WaitForLockersMultiple
 *   Wait until no transaction holds locks that conflict with the given
 *   locktags at the given lockmode.
 *
 * To do this, obtain the current list of lockers, and wait on their VXIDs
 * until they are finished.
 *
 * Note we don't try to acquire the locks on the given locktags, only the
 * VXIDs and XIDs of their lock holders; if somebody grabs a conflicting lock
 * on the objects after we obtained our initial list of lockers, we will not
 * wait for them.
 */
export function WaitForLockersMultiple(locktags: List, lockmode: LOCKMODE, progress: boolean): void {
  let holders: List = null;
  let lc: ListCell = null;
  let total: number = 0;
  let done: number = 0;
  // Done if no locks to wait for
  if (locktags === null) {
    return;
  }
  // Collect the transactions we need to wait on
  for (let lc__state = { l: locktags, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const locktag: LOCKTAG = LOCKTAG.of(lc.ptr_value);
    const count = [0];
    holders = lappend(holders, GetLockConflicts(locktag, lockmode, progress ? count : null));
    if (progress) {
      total += count[0];
    }
  }
  if (progress) {
    pgstat_progress_update_param(PROGRESS_WAITFOR_TOTAL, BigInt(total));
  }
  // Note: GetLockConflicts() never reports our own xid, hence we need not
  // check for that.  Also, prepared xacts are reported and awaited.
  // Finally wait for each such transaction to complete
  for (let lc__state = { l: holders, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let lockholders: VirtualTransactionId = VirtualTransactionId.of(lc.ptr_value);
    while (lockholders.localTransactionId !== 0) {
      // If requested, publish who we're going to wait for.
      if (progress) {
        const holder: PGPROC = ProcNumberGetProc(lockholders.procNumber);
        if (holder) {
          pgstat_progress_update_param(PROGRESS_WAITFOR_CURRENT_PID, BigInt(holder.pid));
        }
      }
      VirtualXactLock(setPlain(VirtualTransactionId.alloc(), lockholders, 8), true);
      lockholders = VirtualTransactionId.at(lockholders, 1);
      if (progress) {
        pgstat_progress_update_param(PROGRESS_WAITFOR_DONE, BigInt(++done));
      }
    }
  }
  if (progress) {
    const values = new BigInt64Array([0n, 0n, 0n]);
    const index = new Int32Array([PROGRESS_WAITFOR_TOTAL, PROGRESS_WAITFOR_DONE, PROGRESS_WAITFOR_CURRENT_PID]);
    pgstat_progress_update_multi_param(3, index, values);
  }
  list_free_deep(holders);
}

/**
 * WaitForLockers
 *
 * Same as WaitForLockersMultiple, for a single lock tag.
 */
export function WaitForLockers(heaplocktag: LOCKTAG, lockmode: LOCKMODE, progress: boolean): void {
  let l: List = null;
  l = list_make1_impl(T_List, list_make_ptr_cell(heaplocktag));
  WaitForLockersMultiple(l, lockmode, progress);
  list_free(l);
}

/**
 *   LockDatabaseObject
 *
 * Obtain a lock on a general object of the current database.  Don't use
 * this for shared objects (such as tablespaces).  It's unwise to apply it
 * to relations, also, since a lock taken this way will NOT conflict with
 * locks taken via LockRelation and friends.
 */
export function LockDatabaseObject(classid: Oid, objid: Oid, objsubid: number, lockmode: LOCKMODE): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = classid, tag.locktag_field3 = objid, tag.locktag_field4 = objsubid, tag.locktag_type = LOCKTAG_OBJECT, tag.locktag_lockmethodid = 1;
  LockAcquire(tag, lockmode, false, false);
  // Make sure syscaches are up-to-date with any changes we waited for
  AcceptInvalidationMessages();
}

/**
 *   ConditionalLockDatabaseObject
 *
 * As above, but only lock if we can get the lock without blocking.
 * Returns true iff the lock was acquired.
 */
export function ConditionalLockDatabaseObject(classid: Oid, objid: Oid, objsubid: number, lockmode: LOCKMODE): boolean {
  const locallock = [null] as Arr<LOCALLOCK>;
  let res: LockAcquireResult = 0;
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = classid, tag.locktag_field3 = objid, tag.locktag_field4 = objsubid, tag.locktag_type = LOCKTAG_OBJECT, tag.locktag_lockmethodid = 1;
  res = LockAcquireExtended(tag, lockmode, false, true, true, locallock, false);
  if (res === LOCKACQUIRE_NOT_AVAIL) {
    return false;
  }
  // Now that we have the lock, check for invalidation messages; see notes
  // in LockRelationOid.
  if (res !== LOCKACQUIRE_ALREADY_CLEAR) {
    AcceptInvalidationMessages();
    MarkLockClear(locallock[0]);
  }
  return true;
}

/** UnlockDatabaseObject */
export function UnlockDatabaseObject(classid: Oid, objid: Oid, objsubid: number, lockmode: LOCKMODE): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = classid, tag.locktag_field3 = objid, tag.locktag_field4 = objsubid, tag.locktag_type = LOCKTAG_OBJECT, tag.locktag_lockmethodid = 1;
  LockRelease(tag, lockmode, false);
}

/**
 *   LockSharedObject
 *
 * Obtain a lock on a shared-across-databases object.
 */
export function LockSharedObject(classid: Oid, objid: Oid, objsubid: number, lockmode: LOCKMODE): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = 0, tag.locktag_field2 = classid, tag.locktag_field3 = objid, tag.locktag_field4 = objsubid, tag.locktag_type = LOCKTAG_OBJECT, tag.locktag_lockmethodid = 1;
  LockAcquire(tag, lockmode, false, false);
  // Make sure syscaches are up-to-date with any changes we waited for
  AcceptInvalidationMessages();
}

/**
 *   ConditionalLockSharedObject
 *
 * As above, but only lock if we can get the lock without blocking.
 * Returns true iff the lock was acquired.
 */
export function ConditionalLockSharedObject(classid: Oid, objid: Oid, objsubid: number, lockmode: LOCKMODE): boolean {
  const locallock = [null] as Arr<LOCALLOCK>;
  let res: LockAcquireResult = 0;
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = 0, tag.locktag_field2 = classid, tag.locktag_field3 = objid, tag.locktag_field4 = objsubid, tag.locktag_type = LOCKTAG_OBJECT, tag.locktag_lockmethodid = 1;
  res = LockAcquireExtended(tag, lockmode, false, true, true, locallock, false);
  if (res === LOCKACQUIRE_NOT_AVAIL) {
    return false;
  }
  // Now that we have the lock, check for invalidation messages; see notes
  // in LockRelationOid.
  if (res !== LOCKACQUIRE_ALREADY_CLEAR) {
    AcceptInvalidationMessages();
    MarkLockClear(locallock[0]);
  }
  return true;
}

/** UnlockSharedObject */
export function UnlockSharedObject(classid: Oid, objid: Oid, objsubid: number, lockmode: LOCKMODE): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = 0, tag.locktag_field2 = classid, tag.locktag_field3 = objid, tag.locktag_field4 = objsubid, tag.locktag_type = LOCKTAG_OBJECT, tag.locktag_lockmethodid = 1;
  LockRelease(tag, lockmode, false);
}

/**
 *   LockSharedObjectForSession
 *
 * Obtain a session-level lock on a shared-across-databases object.
 * See LockRelationIdForSession for notes about session-level locks.
 */
export function LockSharedObjectForSession(classid: Oid, objid: Oid, objsubid: number, lockmode: LOCKMODE): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = 0, tag.locktag_field2 = classid, tag.locktag_field3 = objid, tag.locktag_field4 = objsubid, tag.locktag_type = LOCKTAG_OBJECT, tag.locktag_lockmethodid = 1;
  LockAcquire(tag, lockmode, true, false);
}

/** UnlockSharedObjectForSession */
export function UnlockSharedObjectForSession(classid: Oid, objid: Oid, objsubid: number, lockmode: LOCKMODE): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = 0, tag.locktag_field2 = classid, tag.locktag_field3 = objid, tag.locktag_field4 = objsubid, tag.locktag_type = LOCKTAG_OBJECT, tag.locktag_lockmethodid = 1;
  LockRelease(tag, lockmode, true);
}

/**
 *   LockApplyTransactionForSession
 *
 * Obtain a session-level lock on a transaction being applied on a logical
 * replication subscriber. See LockRelationIdForSession for notes about
 * session-level locks.
 */
export function LockApplyTransactionForSession(suboid: Oid, xid: TransactionId, objid: number, lockmode: LOCKMODE): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = suboid, tag.locktag_field3 = xid, tag.locktag_field4 = objid, tag.locktag_type = LOCKTAG_APPLY_TRANSACTION, tag.locktag_lockmethodid = 1;
  LockAcquire(tag, lockmode, true, false);
}

/** UnlockApplyTransactionForSession */
export function UnlockApplyTransactionForSession(suboid: Oid, xid: TransactionId, objid: number, lockmode: LOCKMODE): void {
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = suboid, tag.locktag_field3 = xid, tag.locktag_field4 = objid, tag.locktag_type = LOCKTAG_APPLY_TRANSACTION, tag.locktag_lockmethodid = 1;
  LockRelease(tag, lockmode, true);
}

/**
 * Append a description of a lockable object to buf.
 *
 * Ideally we would print names for the numeric values, but that requires
 * getting locks on system tables, which might cause problems since this is
 * typically used to report deadlock situations.
 */
export function DescribeLockTag(buf: StringInfoData, tag: LOCKTAG): void {
  switch (tag.locktag_type) {
    case LOCKTAG_RELATION:
      appendStringInfo(buf, "relation %u of database %u", tag.locktag_field2, tag.locktag_field1);
      break;
    case LOCKTAG_RELATION_EXTEND:
      appendStringInfo(buf, "extension of relation %u of database %u", tag.locktag_field2, tag.locktag_field1);
      break;
    case LOCKTAG_DATABASE_FROZEN_IDS:
      appendStringInfo(buf, "pg_database.datfrozenxid of database %u", tag.locktag_field1);
      break;
    case LOCKTAG_PAGE:
      appendStringInfo(buf, "page %u of relation %u of database %u", tag.locktag_field3, tag.locktag_field2, tag.locktag_field1);
      break;
    case LOCKTAG_TUPLE:
      appendStringInfo(buf, "tuple (%u,%u) of relation %u of database %u", tag.locktag_field3, tag.locktag_field4, tag.locktag_field2, tag.locktag_field1);
      break;
    case LOCKTAG_TRANSACTION:
      appendStringInfo(buf, "transaction %u", tag.locktag_field1);
      break;
    case LOCKTAG_VIRTUALTRANSACTION:
      appendStringInfo(buf, "virtual transaction %d/%u", tag.locktag_field1, tag.locktag_field2);
      break;
    case LOCKTAG_SPECULATIVE_TOKEN:
      appendStringInfo(buf, "speculative token %u of transaction %u", tag.locktag_field2, tag.locktag_field1);
      break;
    case LOCKTAG_OBJECT:
      appendStringInfo(buf, "object %u of class %u of database %u", tag.locktag_field3, tag.locktag_field2, tag.locktag_field1);
      break;
    case LOCKTAG_USERLOCK:
      // reserved for old contrib code, now on pgfoundry
      appendStringInfo(buf, "user lock [%u,%u,%u]", tag.locktag_field1, tag.locktag_field2, tag.locktag_field3);
      break;
    case LOCKTAG_ADVISORY:
      appendStringInfo(buf, "advisory lock [%u,%u,%u,%u]", tag.locktag_field1, tag.locktag_field2, tag.locktag_field3, tag.locktag_field4);
      break;
    case LOCKTAG_APPLY_TRANSACTION:
      appendStringInfo(buf, "remote transaction %u of subscription %u of database %u", tag.locktag_field3, tag.locktag_field2, tag.locktag_field1);
      break;
    default:
      appendStringInfo(buf, "unrecognized locktag type %d", tag.locktag_type);
      break;
  }
}

/**
 * GetLockNameFromTagType
 *
 * Given locktag type, return the corresponding lock name.
 */
export function GetLockNameFromTagType(locktag_type: number): Ptr {
  if (locktag_type > LOCKTAG_LAST_TYPE) {
    return $("???");
  }
  return LockTagTypeNames[locktag_type];
}

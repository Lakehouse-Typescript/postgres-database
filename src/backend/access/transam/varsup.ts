// varsup.c
//   postgres OID & XID variables support routines
//
// Copyright (c) 2000-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/access/transam/varsup.c
import { ExtendCLOG } from './clog.ts';
import { ExtendCommitTs } from './commit_ts.ts';
import { ExtendSUBTRANS } from './subtrans.ts';
import { IsInParallelMode, IsTransactionState } from './xact.ts';
import { RecoveryInProgress, XLogPutNextOid } from './xlog.ts';
import { InRecovery } from './xlogutils.ts';
import { autovacuum_freeze_max_age } from '../../postmaster/autovacuum.ts';
import { SendPostmasterSignal } from '../../storage/ipc/pmsignal.ts';
import { ShmemRequestStructWithOpts } from '../../storage/ipc/shmem.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { MyProc, ProcGlobal } from '../../storage/lmgr/proc.ts';
import { get_database_name } from '../../utils/cache/lsyscache.ts';
import { SearchSysCacheExists } from '../../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg, errmsg_internal } from '../../utils/error/elog.ts';
import { IsPostmasterEnvironment, IsUnderPostmaster } from '../../utils/init/globals.ts';
import { Mode } from '../../utils/init/miscinit.ts';
import { BootstrapTransactionId, FirstGenbkiObjectId, FirstNormalObjectId, FirstNormalTransactionId, FirstUnpinnedObjectId, FullTransactionId, MaxTransactionId, TransamVariablesData } from '../../../include/access/transam.ts';
import { FullTransactionIdAdvance, FullTransactionIdFromEpochAndXid, TransactionIdFollowsOrEquals, TransactionIdPrecedes } from '../../../include/access/transam.inline.ts';
import { DATABASEOID } from '../../../include/catalog/syscache_ids.ts';
import { BootstrapProcessing } from '../../../include/miscadmin.ts';
import { LWLockPadded, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { PMSIGNAL_START_AUTOVAC_LAUNCHER } from '../../../include/storage/pmsignal.ts';
import { PGPROC_MAX_CACHED_SUBXIDS, XidCacheStatus } from '../../../include/storage/proc.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { $, Ptr, globalRef, setPlain, struct, viewRef } from '../../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { pg_write_barrier } from '../../../runtime/process.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

export const VAR_OID_PREFETCH = 8192;

/** For error reports. */
const $c = 'varsup.c';

// Number of OIDs to prefetch (preallocate) per XLOG write
// pointer to variables struct in shared memory
export let TransamVariables: TransamVariablesData = null;
export function set_TransamVariables(v: TransamVariablesData): TransamVariablesData { return (TransamVariables = v); }

export const VarsupShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: VarsupShmemRequest });

/** Request shared memory for TransamVariables. */
export function VarsupShmemRequest(arg: any): void {
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("TransamVariables"), size: TransamVariablesData.$size, ptr: viewRef(globalRef(() => TransamVariables, (v) => { TransamVariables = v; }, "ptr"), TransamVariablesData) }));
}

/**
 * Allocate the next FullTransactionId for a new transaction or
 * subtransaction.
 *
 * The new XID is also stored into MyProc->xid/ProcGlobal->xids[] before
 * returning.
 *
 * Note: when this is called, we are actually already inside a valid
 * transaction, since XIDs are now not allocated until the transaction
 * does something.  So it is safe to do a database lookup if we want to
 * issue a warning about XID wrap.
 */
export function GetNewTransactionId(isSubXact: boolean): FullTransactionId {
  let xid: TransactionId = 0;
  // Workers synchronize transaction state at the beginning of each parallel
  // operation, so we can't account for new XIDs after that point.
  if (IsInParallelMode()) {
    throw elog(21, $c, 78, 'GetNewTransactionId')("cannot assign TransactionIds during a parallel operation");
  }
  // During bootstrap initialization, we return the special bootstrap
  // transaction id.
  if (Mode === BootstrapProcessing) {
    MyProc.xid = BootstrapTransactionId;
    ProcGlobal.xids[MyProc.pgxactoff] = BootstrapTransactionId;
    return FullTransactionIdFromEpochAndXid(0, BootstrapTransactionId);
  }
  // safety check, we should never get this far in a HS standby
  if (RecoveryInProgress()) {
    throw elog(21, $c, 94, 'GetNewTransactionId')("cannot assign TransactionIds during recovery");
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 3).lock, LW_EXCLUSIVE);
  let full_xid = FullTransactionId.alloc();
  setPlain(full_xid, TransamVariables.nextXid, 8);
  xid = Number(BigInt.asUintN(32, full_xid.value));
  // Check to see if it's safe to assign another XID.  This protects against
  // catastrophic data loss due to XID wraparound.  The basic rules are:
  //
  // If we're past xidVacLimit, start trying to force autovacuum cycles.
  // If we're past xidWarnLimit, start issuing warnings.
  // If we're past xidStopLimit, refuse to execute transactions, unless
  // we are running in single-user mode (which gives an escape hatch
  // to the DBA who somehow got past the earlier defenses).
  //
  // Note that this coding also appears in GetNewMultiXactId.
  if (TransactionIdFollowsOrEquals(xid, TransamVariables.xidVacLimit)) {
    // For safety's sake, we release XidGenLock while sending signals,
    // warnings, etc.  This is not so much because we care about
    // preserving concurrency in this situation, as to avoid any
    // possibility of deadlock while doing get_database_name(). First,
    // copy all the shared values we'll need in this path.
    const xidWarnLimit: TransactionId = TransamVariables.xidWarnLimit;
    const xidStopLimit: TransactionId = TransamVariables.xidStopLimit;
    const xidWrapLimit: TransactionId = TransamVariables.xidWrapLimit;
    const oldest_datoid: Oid = TransamVariables.oldestXidDB;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 3).lock);
    // To avoid swamping the postmaster with signals, we issue the autovac
    // request only once per 64K transaction starts.  This still gives
    // plenty of chances before we get into real trouble.
    if (IsUnderPostmaster && xid % 65536 === 0) {
      SendPostmasterSignal(PMSIGNAL_START_AUTOVAC_LAUNCHER);
    }
    if (IsUnderPostmaster && TransactionIdFollowsOrEquals(xid, xidStopLimit)) {
      const oldest_datname: Ptr = get_database_name(oldest_datoid);
      // complain even if that DB has disappeared
      if (oldest_datname) {
        throw ereport(21, $c, 145, 'GetNewTransactionId')(errcode(261), errmsg("database is not accepting commands that assign new transaction IDs to avoid wraparound data loss in database \"%s\"", oldest_datname), errhint("Execute a database-wide VACUUM in that database.\nYou might also need to commit or roll back old prepared transactions, or drop stale replication slots."));
      } else {
        throw ereport(21, $c, 152, 'GetNewTransactionId')(errcode(261), errmsg("database is not accepting commands that assign new transaction IDs to avoid wraparound data loss in database with OID %u", oldest_datoid), errhint("Execute a database-wide VACUUM in that database.\nYou might also need to commit or roll back old prepared transactions, or drop stale replication slots."));
      }
    } else if (TransactionIdFollowsOrEquals(xid, xidWarnLimit)) {
      const oldest_datname: Ptr = get_database_name(oldest_datoid);
      // complain even if that DB has disappeared
      if (oldest_datname) {
        ereport(19, $c, 165, 'GetNewTransactionId')?.(errmsg("database \"%s\" must be vacuumed within %u transactions", oldest_datname, (xidWrapLimit - xid) >>> 0), errdetail("Approximately %.2f%% of transaction ID space remains before wraparound.", ((xidWrapLimit - xid) >>> 0) / 2147483647 * 100), errhint("To avoid transaction ID assignment failures, execute a database-wide VACUUM in that database.\nYou might also need to commit or roll back old prepared transactions, or drop stale replication slots."));
      } else {
        ereport(19, $c, 174, 'GetNewTransactionId')?.(errmsg("database with OID %u must be vacuumed within %u transactions", oldest_datoid, (xidWrapLimit - xid) >>> 0), errdetail("Approximately %.2f%% of transaction ID space remains before wraparound.", ((xidWrapLimit - xid) >>> 0) / 2147483647 * 100), errhint("To avoid transaction ID assignment failures, execute a database-wide VACUUM in that database.\nYou might also need to commit or roll back old prepared transactions, or drop stale replication slots."));
      }
    }
    // Re-acquire lock and start over
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 3).lock, LW_EXCLUSIVE);
    setPlain(full_xid, TransamVariables.nextXid, 8);
    xid = Number(BigInt.asUintN(32, full_xid.value));
  }
  // If we are allocating the first XID of a new page of the commit log,
  // zero out that commit-log page before returning. We must do this while
  // holding XidGenLock, else another xact could acquire and commit a later
  // XID before we zero the page.  Fortunately, a page of the commit log
  // holds 32K or more transactions, so we don't have to do this very often.
  //
  // Extend pg_subtrans and pg_commit_ts too.
  ExtendCLOG(xid);
  ExtendCommitTs(xid);
  ExtendSUBTRANS(xid);
  // Now advance the nextXid counter.  This must not happen until after we
  // have successfully completed ExtendCLOG() --- if that routine fails, we
  // want the next incoming transaction to try it again.  We cannot assign
  // more XIDs until there is CLOG space for them.
  FullTransactionIdAdvance(TransamVariables.nextXid);
  // We must store the new XID into the shared ProcArray before releasing
  // XidGenLock.  This ensures that every active XID older than
  // latestCompletedXid is present in the ProcArray, which is essential for
  // correct OldestXmin tracking; see src/backend/access/transam/README.
  //
  // Note that readers of ProcGlobal->xids/PGPROC->xid should be careful to
  // fetch the value for each proc only once, rather than assume they can
  // read a value multiple times and get the same answer each time.  Note we
  // are assuming that TransactionId and int fetch/store are atomic.
  //
  // The same comments apply to the subxact xid count and overflow fields.
  //
  // Use of a write barrier prevents dangerous code rearrangement in this
  // function; other backends could otherwise e.g. be examining my subxids
  // info concurrently, and we don't want them to see an invalid
  // intermediate state, such as an incremented nxids before the array entry
  // is filled.
  //
  // Other processes that read nxids should do so before reading xids
  // elements with a pg_read_barrier() in between, so that they can be sure
  // not to read an uninitialized array element; see
  // src/backend/storage/lmgr/README.barrier.
  //
  // If there's no room to fit a subtransaction XID into PGPROC, set the
  // cache-overflowed flag instead.  This forces readers to look in
  // pg_subtrans to map subtransaction XIDs up to top-level XIDs. There is a
  // race-condition window, in that the new XID will not appear as running
  // until its parent link has been placed into pg_subtrans. However, that
  // will happen before anyone could possibly have a reason to inquire about
  // the status of the XID, so it seems OK.  (Snapshots taken during this
  // window *will* include the parent XID, so they will deliver the correct
  // answer later on when someone does have a reason to inquire.)
  if (!isSubXact) {
    // LWLockRelease acts as barrier
    MyProc.xid = xid;
    ProcGlobal.xids[MyProc.pgxactoff] = xid;
  } else {
    const substat: XidCacheStatus = XidCacheStatus.at(ProcGlobal.subxidStates, MyProc.pgxactoff);
    const nxids: number = MyProc.$m.getU8(MyProc.$o + 68 /* subxidStatus.count */);
    if (nxids < PGPROC_MAX_CACHED_SUBXIDS) {
      MyProc.subxids.xids$put(nxids, xid);
      pg_write_barrier();
      MyProc.$m.setU8(MyProc.$o + 68 /* subxidStatus.count */, substat.count = nxids + 1 & 0xff);
    } else {
      MyProc.$m.setBool(MyProc.$o + 69 /* subxidStatus.overflowed */, substat.overflowed = true);
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 3).lock);
  return full_xid;
}

/** Read nextXid but don't allocate it. */
export function ReadNextFullTransactionId(): FullTransactionId {
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 3).lock, LW_SHARED);
  let fullXid = FullTransactionId.alloc();
  setPlain(fullXid, TransamVariables.nextXid, 8);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 3).lock);
  return fullXid;
}

/**
 * Advance nextXid to the value after a given xid.  The epoch is inferred.
 * This must only be called during recovery or from two-phase start-up code.
 */
export function AdvanceNextFullTransactionIdPastXid(xid: TransactionId): void {
  let next_xid: TransactionId = 0;
  let epoch: number = 0;
  // It is safe to read nextXid without a lock, because this is only called
  // from the startup process or single-process mode, meaning that no other
  // process can modify it.
  // Fast return if this isn't an xid high enough to move the needle.
  next_xid = Number(BigInt.asUintN(32, TransamVariables.$m.getU64(TransamVariables.$o + 8 /* nextXid.value */)));
  if (!TransactionIdFollowsOrEquals(xid, next_xid)) {
    return;
  }
  // Compute the FullTransactionId that comes after the given xid.  To do
  // this, we preserve the existing epoch, but detect when we've wrapped
  // into a new epoch.  This is necessary because WAL records and 2PC state
  // currently contain 32 bit xids.  The wrap logic is safe in those cases
  // because the span of active xids cannot exceed one epoch at any given
  // point in the WAL stream.
  xid = (xid + 1) >>> 0;
  if (xid < 3) {
    xid = 3;
  }
  epoch = Number(BigInt.asUintN(32, TransamVariables.$m.getU64(TransamVariables.$o + 8 /* nextXid.value */) >> 32n));
  if (xid < next_xid) {
    epoch = (epoch + 1) >>> 0;
  }
  let newNextFullXid = FullTransactionId.alloc();
  setPlain(newNextFullXid, FullTransactionIdFromEpochAndXid(epoch, xid), 8);
  // We still need to take a lock to modify the value when there are
  // concurrent readers.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 3).lock, LW_EXCLUSIVE);
  setPlain(TransamVariables.nextXid, newNextFullXid, 8);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 3).lock);
}

/**
 * Advance the cluster-wide value for the oldest valid clog entry.
 *
 * We must acquire XactTruncationLock to advance the oldestClogXid. It's not
 * necessary to hold the lock during the actual clog truncation, only when we
 * advance the limit, as code looking up arbitrary xids is required to hold
 * XactTruncationLock from when it tests oldestClogXid through to when it
 * completes the clog lookup.
 */
export function AdvanceOldestClogXid(oldest_datfrozenxid: TransactionId): void {
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 44).lock, LW_EXCLUSIVE);
  if (TransactionIdPrecedes(TransamVariables.oldestClogXid, oldest_datfrozenxid)) {
    TransamVariables.oldestClogXid = oldest_datfrozenxid;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 44).lock);
}

/**
 * Determine the last safe XID to allocate using the currently oldest
 * datfrozenxid (ie, the oldest XID that might exist in any database
 * of our cluster), and the OID of the (or a) database with that value.
 */
export function SetTransactionIdLimit(oldest_datfrozenxid: TransactionId, oldest_datoid: Oid): void {
  let xidVacLimit: TransactionId = 0;
  let xidWarnLimit: TransactionId = 0;
  let xidStopLimit: TransactionId = 0;
  let xidWrapLimit: TransactionId = 0;
  let curXid: TransactionId = 0;
  // The place where we actually get into deep trouble is halfway around
  // from the oldest potentially-existing XID.  (This calculation is
  // probably off by one or two counts, because the special XIDs reduce the
  // size of the loop a little bit.  But we throw in plenty of slop below,
  // so it doesn't matter.)
  xidWrapLimit = (oldest_datfrozenxid + (MaxTransactionId >>> 1)) >>> 0;
  if (xidWrapLimit < FirstNormalTransactionId) {
    xidWrapLimit = (xidWrapLimit + FirstNormalTransactionId) >>> 0;
  }
  // We'll refuse to continue assigning XIDs in interactive mode once we get
  // within 3M transactions of data loss.  This leaves lots of room for the
  // DBA to fool around fixing things in a standalone backend, while not
  // being significant compared to total XID space. (VACUUM requires an XID
  // if it truncates at wal_level!=minimal.  "VACUUM (ANALYZE)", which a DBA
  // might do by reflex, assigns an XID.  Hence, we had better be sure
  // there's lots of XIDs left...)  Also, at default BLCKSZ, this leaves two
  // completely-idle segments.  In the event of edge-case bugs involving
  // page or segment arithmetic, idle segments render the bugs unreachable
  // outside of single-user mode.
  xidStopLimit = (xidWrapLimit - 3000000) >>> 0;
  if (xidStopLimit < FirstNormalTransactionId) {
    xidStopLimit = (xidStopLimit - FirstNormalTransactionId) >>> 0;
  }
  // We'll start complaining loudly when we get within 100M transactions of
  // data loss.  This is kind of arbitrary, but if you let your gas gauge
  // get down to 5% of full, would you be looking for the next gas station?
  // We need to be fairly liberal about this number because there are lots
  // of scenarios where most transactions are done by automatic clients that
  // won't pay attention to warnings.  (No, we're not gonna make this
  // configurable.  If you know enough to configure it, you know enough to
  // not get in this kind of trouble in the first place.)
  xidWarnLimit = (xidWrapLimit - 100000000) >>> 0;
  if (xidWarnLimit < FirstNormalTransactionId) {
    xidWarnLimit = (xidWarnLimit - FirstNormalTransactionId) >>> 0;
  }
  // We'll start trying to force autovacuums when oldest_datfrozenxid gets
  // to be more than autovacuum_freeze_max_age transactions old.
  //
  // Note: guc.c ensures that autovacuum_freeze_max_age is in a sane range,
  // so that xidVacLimit will be well before xidWarnLimit.
  //
  // Note: autovacuum_freeze_max_age is a PGC_POSTMASTER parameter so that
  // we don't have to worry about dealing with on-the-fly changes in its
  // value.  It doesn't look practical to update shared state from a GUC
  // assign hook (too many processes would try to execute the hook,
  // resulting in race conditions as well as crashes of those not connected
  // to shared memory).  Perhaps this can be improved someday.  See also
  // SetMultiXactIdLimit.
  xidVacLimit = (oldest_datfrozenxid + (autovacuum_freeze_max_age >>> 0)) >>> 0;
  if (xidVacLimit < FirstNormalTransactionId) {
    xidVacLimit = (xidVacLimit + FirstNormalTransactionId) >>> 0;
  }
  // Grab lock for just long enough to set the new limit values
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 3).lock, LW_EXCLUSIVE);
  TransamVariables.oldestXid = oldest_datfrozenxid;
  TransamVariables.xidVacLimit = xidVacLimit;
  TransamVariables.xidWarnLimit = xidWarnLimit;
  TransamVariables.xidStopLimit = xidStopLimit;
  TransamVariables.xidWrapLimit = xidWrapLimit;
  TransamVariables.oldestXidDB = oldest_datoid;
  curXid = Number(BigInt.asUintN(32, TransamVariables.$m.getU64(TransamVariables.$o + 8 /* nextXid.value */)));
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 3).lock);
  // Log the info
  ereport(14, $c, 449, 'SetTransactionIdLimit')?.(errmsg_internal("transaction ID wrap limit is %u, limited by database with OID %u", xidWrapLimit, oldest_datoid));
  // If past the autovacuum force point, immediately signal an autovac
  // request.  The reason for this is that autovac only processes one
  // database per invocation.  Once it's finished cleaning up the oldest
  // database, it'll call here, and we'll signal the postmaster to start
  // another iteration immediately if there are still any old databases.
  if (TransactionIdFollowsOrEquals(curXid, xidVacLimit) && IsUnderPostmaster && !InRecovery) {
    SendPostmasterSignal(PMSIGNAL_START_AUTOVAC_LAUNCHER);
  }
  // Give an immediate warning if past the wrap warn point
  if (TransactionIdFollowsOrEquals(curXid, xidWarnLimit) && !InRecovery) {
    let oldest_datname: Ptr = null;
    // We can be called when not inside a transaction, for example during
    // StartupXLOG().  In such a case we cannot do database access, so we
    // must just report the oldest DB's OID.
    //
    // Note: it's also possible that get_database_name fails and returns
    // NULL, for example because the database just got dropped.  We'll
    // still warn, even though the warning might now be unnecessary.
    if (IsTransactionState()) {
      oldest_datname = get_database_name(oldest_datoid);
    } else {
      oldest_datname = null;
    }
    if (oldest_datname) {
      ereport(19, $c, 484, 'SetTransactionIdLimit')?.(errmsg("database \"%s\" must be vacuumed within %u transactions", oldest_datname, (xidWrapLimit - curXid) >>> 0), errdetail("Approximately %.2f%% of transaction ID space remains before wraparound.", ((xidWrapLimit - curXid) >>> 0) / 2147483647 * 100), errhint("To avoid transaction ID assignment failures, execute a database-wide VACUUM in that database.\nYou might also need to commit or roll back old prepared transactions, or drop stale replication slots."));
    } else {
      ereport(19, $c, 493, 'SetTransactionIdLimit')?.(errmsg("database with OID %u must be vacuumed within %u transactions", oldest_datoid, (xidWrapLimit - curXid) >>> 0), errdetail("Approximately %.2f%% of transaction ID space remains before wraparound.", ((xidWrapLimit - curXid) >>> 0) / 2147483647 * 100), errhint("To avoid transaction ID assignment failures, execute a database-wide VACUUM in that database.\nYou might also need to commit or roll back old prepared transactions, or drop stale replication slots."));
    }
  }
}

/**
 * ForceTransactionIdLimitUpdate -- does the XID wrap-limit data need updating?
 *
 * We primarily check whether oldestXidDB is valid.  The cases we have in
 * mind are that that database was dropped, or the field was reset to zero
 * by pg_resetwal.  In either case we should force recalculation of the
 * wrap limit.  Also do it if oldestXid is old enough to be forcing
 * autovacuums or other actions; this ensures we update our state as soon
 * as possible once extra overhead is being incurred.
 */
export function ForceTransactionIdLimitUpdate(): boolean {
  let nextXid: TransactionId = 0;
  let xidVacLimit: TransactionId = 0;
  let oldestXid: TransactionId = 0;
  let oldestXidDB: Oid = 0;
  // Locking is probably not really necessary, but let's be careful
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 3).lock, LW_SHARED);
  nextXid = Number(BigInt.asUintN(32, TransamVariables.$m.getU64(TransamVariables.$o + 8 /* nextXid.value */)));
  xidVacLimit = TransamVariables.xidVacLimit;
  oldestXid = TransamVariables.oldestXid;
  oldestXidDB = TransamVariables.oldestXidDB;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 3).lock);
  if (!(oldestXid >= 3)) {
    return true; // shouldn't happen, but just in case
  }
  if (xidVacLimit === 0) {
    return true; // this shouldn't happen anymore either
  }
  if (TransactionIdFollowsOrEquals(nextXid, xidVacLimit)) {
    return true; // past xidVacLimit, don't delay updating
  }
  if (!SearchSysCacheExists(DATABASEOID, ObjectIdGetDatum(oldestXidDB), 0, 0, 0)) {
    return true; // could happen, per comments above
  }
  return false;
}

/**
 * GetNewObjectId -- allocate a new OID
 *
 * OIDs are generated by a cluster-wide counter.  Since they are only 32 bits
 * wide, counter wraparound will occur eventually, and therefore it is unwise
 * to assume they are unique unless precautions are taken to make them so.
 * Hence, this routine should generally not be used directly.  The only direct
 * callers should be GetNewOidWithIndex() and GetNewRelFileNumber() in
 * catalog/catalog.c.
 */
export function GetNewObjectId(): Oid {
  let result: Oid = 0;
  // safety check, we should never get this far in a HS standby
  if (RecoveryInProgress()) {
    throw elog(21, $c, 560, 'GetNewObjectId')("cannot assign OIDs during recovery");
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 2).lock, LW_EXCLUSIVE);
  // Check for wraparound of the OID counter.  We *must* not return 0
  // (InvalidOid), and in normal operation we mustn't return anything below
  // FirstNormalObjectId since that range is reserved for initdb (see
  // IsCatalogRelationOid()).  Note we are relying on unsigned comparison.
  //
  // During initdb, we start the OID generator at FirstGenbkiObjectId, so we
  // only wrap if before that point when in bootstrap or standalone mode.
  // The first time through this routine after normal postmaster start, the
  // counter will be forced up to FirstNormalObjectId.  This mechanism
  // leaves the OIDs between FirstGenbkiObjectId and FirstNormalObjectId
  // available for automatic assignment during initdb, while ensuring they
  // will never conflict with user-assigned OIDs.
  if (TransamVariables.nextOid < FirstNormalObjectId) {
    if (IsPostmasterEnvironment) {
      // wraparound, or first post-initdb assignment, in normal mode
      TransamVariables.nextOid = FirstNormalObjectId;
      TransamVariables.oidCount = 0;
    } else {
      // we may be bootstrapping, so don't enforce the full range
      if (TransamVariables.nextOid < FirstGenbkiObjectId) {
        // wraparound in standalone mode (unlikely but possible)
        TransamVariables.nextOid = FirstNormalObjectId;
        TransamVariables.oidCount = 0;
      }
    }
  }
  // If we run out of logged for use oids then we must log more
  if (TransamVariables.oidCount === 0) {
    XLogPutNextOid((TransamVariables.nextOid + VAR_OID_PREFETCH) >>> 0);
    TransamVariables.oidCount = VAR_OID_PREFETCH;
  }
  result = TransamVariables.nextOid;
  TransamVariables.nextOid = (TransamVariables.nextOid + 1) >>> 0;
  TransamVariables.oidCount = (TransamVariables.oidCount - 1) >>> 0;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 2).lock);
  return result;
}

/**
 * SetNextObjectId
 *
 * This may only be called during initdb; it advances the OID counter
 * to the specified value.
 */
export function SetNextObjectId(nextOid: Oid): void {
  // Safety check, this is only allowable during initdb
  if (IsPostmasterEnvironment) {
    throw elog(21, $c, 626, 'SetNextObjectId')("cannot advance OID counter anymore");
  }
  // Taking the lock is, therefore, just pro forma; but do it anyway
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 2).lock, LW_EXCLUSIVE);
  if (TransamVariables.nextOid > nextOid) {
    throw elog(21, $c, 632, 'SetNextObjectId')("too late to advance OID counter to %u, it is now %u", nextOid, TransamVariables.nextOid);
  }
  TransamVariables.nextOid = nextOid;
  TransamVariables.oidCount = 0;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 2).lock);
}

/**
 * StopGeneratingPinnedObjectIds
 *
 * This is called once during initdb to force the OID counter up to
 * FirstUnpinnedObjectId.  This supports letting initdb's post-bootstrap
 * processing create some pinned objects early on.  Once it's done doing
 * so, it calls this (via pg_stop_making_pinned_objects()) so that the
 * remaining objects it makes will be considered un-pinned.
 */
export function StopGeneratingPinnedObjectIds(): void {
  SetNextObjectId(FirstUnpinnedObjectId);
}

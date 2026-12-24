// snapbuild.c
//
//   Infrastructure for building historic catalog snapshots based on contents
//   of the WAL, for the purpose of decoding heapam.c style values in the
//   WAL.
//
// NOTES:
//
// We build snapshots which can *only* be used to read catalog contents and we
// do so by reading and interpreting the WAL stream. The aim is to build a
// snapshot that behaves the same as a freshly taken MVCC snapshot would have
// at the time the XLogRecord was generated.
//
// To build the snapshots we reuse the infrastructure built for Hot
// Standby. The in-memory snapshots we build look different than HS' because
// we have different needs. To successfully decode data from the WAL we only
// need to access catalog tables and (sys|rel|cat)cache, not the actual user
// tables since the data we decode is wholly contained in the WAL
// records. Also, our snapshots need to be different in comparison to normal
// MVCC ones because in contrast to those we cannot fully rely on the clog and
// pg_subtrans for information about committed transactions because they might
// commit in the future from the POV of the WAL entry we're currently
// decoding. This definition has the advantage that we only need to prevent
// removal of catalog rows, while normal table's rows can still be
// removed. This is achieved by using the replication slot mechanism.
//
// As the percentage of transactions modifying the catalog normally is fairly
// small in comparisons to ones only manipulating user data, we keep track of
// the committed catalog modifying ones inside [xmin, xmax) instead of keeping
// track of all running transactions like it's done in a normal snapshot. Note
// that we're generally only looking at transactions that have acquired an
// xid. That is we keep a list of transactions between snapshot->(xmin, xmax)
// that we consider committed, everything else is considered aborted/in
// progress. That also allows us not to care about subtransactions before they
// have committed which means this module, in contrast to HS, doesn't have to
// care about suboverflowed subtransactions and similar.
//
// One complexity of doing this is that to e.g. handle mixed DDL/DML
// transactions we need Snapshots that see intermediate versions of the
// catalog in a transaction. During normal operation this is achieved by using
// CommandIds/cmin/cmax. The problem with that however is that for space
// efficiency reasons, the cmin and cmax are not included in WAL records. We
// cannot read the cmin/cmax from the tuple itself, either, because it is
// reset on crash recovery. Even if we could, we could not decode combocids
// which are only tracked in the original backend's memory. To work around
// that, heapam writes an extra WAL record (XLOG_HEAP2_NEW_CID) every time a
// catalog row is modified, which includes the cmin and cmax of the
// tuple. During decoding, we insert the ctid->(cmin,cmax) mappings into the
// reorder buffer, and use them at visibility checks instead of the cmin/cmax
// on the tuple itself. Check the reorderbuffer.c's comment above
// ResolveCminCmaxDuringDecoding() for details.
//
// To facilitate all this we need our own visibility routine, as the normal
// ones are optimized for different usecases.
//
// To replace the normal catalog snapshots with decoding ones use the
// SetupHistoricSnapshot() and TeardownHistoricSnapshot() functions.
//
//
//
// The snapbuild machinery is starting up in several stages, as illustrated
// by the following graph describing the SnapBuild->state transitions:
//
//      +-------------------------+
//   +----|     START       |-------------+
//   |    +-------------------------+         |
//   |          |               |
//   |          |               |
//   |       running_xacts #1             |
//   |          |               |
//   |          |               |
//   |          v               |
//   |    +-------------------------+         v
//   |    |   BUILDING_SNAPSHOT   |------------>|
//   |    +-------------------------+         |
//   |          |               |
//   |          |               |
//   | running_xacts #2, xacts from #1 finished   |
//   |          |               |
//   |          |               |
//   |          v               |
//   |    +-------------------------+         v
//   |    |     FULL_SNAPSHOT   |------------>|
//   |    +-------------------------+         |
//   |          |               |
// running_xacts    |             saved snapshot
// with zero xacts    |          at running_xacts's lsn
//   |          |               |
//   | running_xacts with xacts from #2 finished  |
//   |          |               |
//   |          v               |
//   |    +-------------------------+         |
//   +--->|SNAPBUILD_CONSISTENT   |<------------+
//      +-------------------------+
//
// Initially the machinery is in the START stage. When an xl_running_xacts
// record is read that is sufficiently new (above the safe xmin horizon),
// there's a state transition. If there were no running xacts when the
// xl_running_xacts record was generated, we'll directly go into CONSISTENT
// state, otherwise we'll switch to the BUILDING_SNAPSHOT state. Having a full
// snapshot means that all transactions that start henceforth can be decoded
// in their entirety, but transactions that started previously can't. In
// FULL_SNAPSHOT we'll switch into CONSISTENT once all those previously
// running transactions have committed or aborted.
//
// Only transactions that commit after CONSISTENT state has been reached will
// be replayed, even though they might have started while still in
// FULL_SNAPSHOT. That ensures that we'll reach a point where no previous
// changes has been exported, but all the following ones will be. That point
// is a convenient point to initialize replication from, which is why we
// export a snapshot at that point, which *can* be used to read normal data.
//
// Copyright (c) 2012-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/replication/logical/snapbuild.c
import { AbortCurrentTransaction, IsTransactionOrTransactionBlock, IsTransactionState, StartTransactionCommand, TransactionIdIsCurrentTransactionId, set_XactIsoLevel, set_XactReadOnly } from '../../access/transam/xact.ts';
import { GetRedoRecPtr, RecoveryInProgress } from '../../access/transam/xlog.ts';
import { LogicalIncreaseRestartDecodingForSlot, LogicalIncreaseXminForSlot } from './logical.ts';
import { ReorderBufferAddDistributedInvalidations, ReorderBufferAddNewCommandId, ReorderBufferAddNewTupleCids, ReorderBufferAddSnapshot, ReorderBufferGetCatalogChangesXacts, ReorderBufferGetInvalidations, ReorderBufferGetOldestTXN, ReorderBufferGetOldestXmin, ReorderBufferSetBaseSnapshot, ReorderBufferSetRestartPoint, ReorderBufferXidHasBaseSnapshot, ReorderBufferXidHasCatalogChanges, ReorderBufferXidSetCatalogChanges } from './reorderbuffer.ts';
import { ReplicationSlotsComputeLogicalRestartLSN } from '../slot.ts';
import { AllocateDir, CloseTransientFile, FreeDir, OpenTransientFile, ReadDir, fsync_fname, pg_fsync } from '../../storage/file/fd.ts';
import { GetMaxSnapshotXidCount, GetOldestSafeDecodingTransactionId, GetRunningTransactionData } from '../../storage/ipc/procarray.ts';
import { LogStandbySnapshot } from '../../storage/ipc/standby.ts';
import { XactLockTableWait } from '../../storage/lmgr/lmgr.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { MyProc } from '../../storage/lmgr/proc.ts';
import { xidComparator } from '../../utils/adt/xid.ts';
import { errcode, errcode_for_file_access, errdetail, errdetail_internal, errmsg, errmsg_internal, errmsg_plural } from '../../utils/error/elog.ts';
import { MyProcPid } from '../../utils/init/globals.ts';
import { MyBackendType } from '../../utils/init/miscinit.ts';
import { CurrentMemoryContext, MemoryContextDelete } from '../../utils/mmgr/mcxt.ts';
import { CurrentResourceOwner, set_CurrentResourceOwner } from '../../utils/resowner/resowner.ts';
import { ExportSnapshot, HaveRegisteredOrActiveSnapshot, InvalidateCatalogSnapshot } from '../../utils/time/snapmgr.ts';
import { get_dirent_type } from '../../../common/file_utils.ts';
import { InvalidTransactionId } from '../../../include/access/transam.ts';
import { TransactionIdFollows, TransactionIdFollowsOrEquals, TransactionIdPrecedes, TransactionIdPrecedesOrEquals } from '../../../include/access/transam.inline.ts';
import { XACT_REPEATABLE_READ, XACT_XINFO_HAS_INVALS } from '../../../include/access/xact.ts';
import { FirstCommandId, InvalidCommandId, PG_BINARY } from '../../../include/c.ts';
import { PGFILETYPE_ERROR, PGFILETYPE_REG } from '../../../include/common/file_utils.ts';
import { dlist_iter } from '../../../include/lib/ilist.ts';
import { dclist_count } from '../../../include/lib/ilist.inline.ts';
import { B_BACKEND } from '../../../include/miscadmin.ts';
import { ReorderBufferTXN } from '../../../include/replication/reorderbuffer.ts';
import { SNAPBUILD_BUILDING_SNAPSHOT, SNAPBUILD_CONSISTENT, SNAPBUILD_FULL_SNAPSHOT, SNAPBUILD_START } from '../../../include/replication/snapbuild.ts';
import { SnapBuild, SnapBuildOnDisk } from '../../../include/replication/snapbuild_internal.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { XLTW_None } from '../../../include/storage/lmgr.ts';
import { LWLockPadded, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { ENOENT, ENOSPC, O_CREAT, O_EXCL, O_RDONLY, O_WRONLY, stat_ } from '../../../include/system.ts';
import { DEBUG1 } from '../../../include/utils/elog.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { SNAPSHOT_HISTORIC_MVCC, SNAPSHOT_MVCC, SnapshotData } from '../../../include/utils/snapshot.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_SNAPBUILD_READ, WAIT_EVENT_SNAPBUILD_SYNC, WAIT_EVENT_SNAPBUILD_WRITE } from '../../../include/utils/wait_event_types.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, allocArr, allocSome, arrAt, containerOf, copyAs, copyNumbers, elemAt, memOf, memcpy, newBytes, numbers, offOf, ptrTo, rawOf, reallocArr, samePtr, scalarBox, setPlain, shr64, subArr, typed } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { read, rename, stat, unlink, write } from '../../../runtime/io.ts';
import { bsearch, errno, set_errno, strcmp } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, palloc0, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf, pg_sprintf, sscanf } from '../../../runtime/printf.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import { pg_comp_crc32c_sb8 } from '../../../runtime/sums.ts';
import type { xl_heap_new_cid } from '../../../include/access/heapam_xlog.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { CommandId, TransactionId } from '../../../include/c.ts';
import type { PGFileType } from '../../../include/common/file_utils.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { pg_crc32c } from '../../../include/port/pg_crc32c.ts';
import type { ReorderBuffer } from '../../../include/replication/reorderbuffer.ts';
import type { SnapBuildState } from '../../../include/replication/snapbuild.ts';
import type { SharedInvalidationMessage } from '../../../include/storage/sinval.ts';
import type { RunningTransactionsData } from '../../../include/storage/standby.ts';
import type { xl_running_xacts } from '../../../include/storage/standbydefs.ts';
import type { DIR, dirent } from '../../../include/system.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';

export const SNAPBUILD_MAGIC = 1369563137;
export const SNAPBUILD_VERSION = 6;
export const SnapBuildOnDiskConstantSize = 16;

/** For error reports. */
const $c = 'snapbuild.c';

// Starting a transaction -- which we need to do while exporting a snapshot --
// removes knowledge about the previously used resowner, so we save it here.
export let SavedResourceOwnerDuringExport: ResourceOwnerData = null;
export function set_SavedResourceOwnerDuringExport(v: ResourceOwnerData): ResourceOwnerData { return (SavedResourceOwnerDuringExport = v); }

export let ExportInProgress: boolean = false;
export function set_ExportInProgress(v: boolean): boolean { return (ExportInProgress = v); }

// ->committed and ->catchange manipulation

// snapshot building/manipulation/distribution functions

// xlog reading helper functions for SnapBuildProcessRunningXacts

// serialization functions

/**
 * Allocate a new snapshot builder.
 *
 * xmin_horizon is the xid >= which we can be sure no catalog rows have been
 * removed, start_lsn is the LSN >= we want to replay commits.
 */
export function AllocateSnapshotBuilder(reorder_: ReorderBuffer, xmin_horizon: TransactionId, start_lsn: XLogRecPtr, need_full_snapshot: boolean, in_slot_creation: boolean, two_phase_at: XLogRecPtr): SnapBuild {
  let context: MemoryContextData = null;
  let oldcontext: MemoryContextData = null;
  let builder: SnapBuild = null;
  // allocate memory in own context, to have better accountability
  context = AllocSetContextCreateInternal(CurrentMemoryContext, $("snapshot builder context"), 0, 8192, 8388608);
  oldcontext = MemoryContextSwitchTo(context);
  builder = SnapBuild.palloc();
  builder.state = 4294967295;
  builder.context = context;
  builder.reorder = reorder_;
  // Other struct members initialized by zeroing via palloc0 above
  builder.$m.setUn64(builder.$o + 80 /* committed.xcnt */, 0);
  builder.$m.setUn64(builder.$o + 88 /* committed.xcnt_space */, 128); // arbitrary number
  builder.committed.xip = numbers(Uint32Array, builder.$m.getUn64(builder.$o + 88 /* committed.xcnt_space */));
  builder.$m.setBool(builder.$o + 96 /* committed.includes_all_transactions */, true);
  builder.$m.setUn64(builder.$o + 112 /* catchange.xcnt */, 0);
  builder.catchange.xip = null;
  builder.initial_xmin_horizon = xmin_horizon;
  builder.start_decoding_at = start_lsn;
  builder.in_slot_creation = in_slot_creation;
  builder.building_full_snapshot = need_full_snapshot;
  builder.two_phase_at = two_phase_at;
  MemoryContextSwitchTo(oldcontext);
  return builder;
}

/** Free a snapshot builder. */
export function FreeSnapshotBuilder(builder: SnapBuild): void {
  const context: MemoryContextData = builder.context;
  // free snapshot explicitly, that contains some error checking
  if (builder.snapshot !== null) {
    SnapBuildSnapDecRefcount(builder.snapshot);
    builder.snapshot = null;
  }
  // other resources are deallocated via memory context reset
  MemoryContextDelete(context);
}

/** Free an unreferenced snapshot that has previously been built by us. */
export function SnapBuildFreeSnapshot(snap: SnapshotData): void {
  // make sure we don't get passed an external snapshot
  // make sure nobody modified our snapshot
  // slightly more likely, so it's checked even without c-asserts
  if (snap.copied) {
    throw elog(21, $c, 269, 'SnapBuildFreeSnapshot')("cannot free a copied snapshot");
  }
  if (snap.active_count) {
    throw elog(21, $c, 272, 'SnapBuildFreeSnapshot')("cannot free an active snapshot");
  }
  pfree(snap);
}

/** In which state of snapshot building are we? */
export function SnapBuildCurrentState(builder: SnapBuild): SnapBuildState {
  return builder.state;
}

/** Return the LSN at which the two-phase decoding was first enabled. */
export function SnapBuildGetTwoPhaseAt(builder: SnapBuild): XLogRecPtr {
  return builder.two_phase_at;
}

/** Set the LSN at which two-phase decoding is enabled. */
export function SnapBuildSetTwoPhaseAt(builder: SnapBuild, ptr: XLogRecPtr): void {
  builder.two_phase_at = ptr;
}

/** Should the contents of transaction ending at 'ptr' be decoded? */
export function SnapBuildXactNeedsSkip(builder: SnapBuild, ptr: XLogRecPtr): boolean {
  return ptr < builder.start_decoding_at;
}

/**
 * Increase refcount of a snapshot.
 *
 * This is used when handing out a snapshot to some external resource or when
 * adding a Snapshot as builder->snapshot.
 */
export function SnapBuildSnapIncRefcount(snap: SnapshotData): void {
  snap.active_count = (snap.active_count + 1) >>> 0;
}

/**
 * Decrease refcount of a snapshot and free if the refcount reaches zero.
 *
 * Externally visible, so that external resources that have been handed an
 * IncRef'ed Snapshot can adjust its refcount easily.
 */
export function SnapBuildSnapDecRefcount(snap: SnapshotData): void {
  // make sure we don't get passed an external snapshot
  // make sure nobody modified our snapshot
  // slightly more likely, so it's checked even without casserts
  if (snap.copied) {
    throw elog(21, $c, 348, 'SnapBuildSnapDecRefcount')("cannot free a copied snapshot");
  }
  snap.active_count = (snap.active_count - 1) >>> 0;
  if (snap.active_count === 0) {
    SnapBuildFreeSnapshot(snap);
  }
}

/**
 * Build a new snapshot, based on currently committed catalog-modifying
 * transactions.
 *
 * In-progress transactions with catalog access are *not* allowed to modify
 * these snapshots; they have to copy them and fill in appropriate ->curcid
 * and ->subxip/subxcnt values.
 *
 * Note that some of the transactions in the returned snapshot->xip might not
 * have finished committing yet (we saw their commit WAL records, but we don't
 * know if they've removed themselves from procarray).  Callers that want to
 * use the returned snapshot as an MVCC one must wait for this to happen; see
 * SnapBuildInitialSnapshot().
 */
export function SnapBuildBuildSnapshot(builder: SnapBuild): SnapshotData {
  let snapshot: SnapshotData = null;
  let ssize: number = 0;
  ssize = SnapshotData.$size + 4 * builder.$m.getUn64(builder.$o + 80 /* committed.xcnt */) + 4; // toplevel xid
  snapshot = allocSome(SnapshotData, ssize);
  snapshot.snapshot_type = SNAPSHOT_HISTORIC_MVCC;
  // We misuse the original meaning of SnapshotData's xip and subxip fields
  // to make the more fitting for our needs.
  //
  // In the 'xip' array we store transactions that have to be treated as
  // committed. Since we will only ever look at tuples from transactions
  // that have modified the catalog it's more efficient to store those few
  // that exist between xmin and xmax (frequently there are none).
  //
  // Snapshots that are used in transactions that have modified the catalog
  // also use the 'subxip' array to store their toplevel xid and all the
  // subtransaction xids so we can recognize when we need to treat rows as
  // visible that are not in xip but still need to be visible. Subxip only
  // gets filled when the transaction is copied into the context of a
  // catalog modifying transaction since we otherwise share a snapshot
  // between transactions. As long as a txn hasn't modified the catalog it
  // doesn't need to treat any uncommitted rows as visible, so there is no
  // need for those xids.
  //
  // Both arrays are qsort'ed so that we can use bsearch() on them.
  snapshot.xmin = builder.xmin;
  snapshot.xmax = builder.xmax;
  // store all transactions to be treated as committed by this snapshot
  snapshot.xip = arrAt(rawOf(snapshot).$add(SnapshotData.$size), "u32");
  snapshot.xcnt = builder.$m.getUn64(builder.$o + 80 /* committed.xcnt */) >>> 0;
  copyNumbers(snapshot.xip, 0, builder.committed.xip, 0, "u32", builder.$m.getUn64(builder.$o + 80 /* committed.xcnt */) * 4);
  // sort so we can bsearch()
  pg_qsort(typed(snapshot.xip, "u32"), snapshot.xcnt, 4, xidComparator);
  // Initially, subxip is empty, i.e. it's a snapshot to be used by
  // transactions that don't modify the catalog. Will be filled by
  // ReorderBufferCopySnap() if necessary.
  snapshot.subxcnt = 0;
  snapshot.subxip = null;
  snapshot.suboverflowed = false;
  snapshot.takenDuringRecovery = false;
  snapshot.copied = false;
  snapshot.curcid = FirstCommandId;
  snapshot.active_count = 0;
  snapshot.regd_count = 0;
  snapshot.snapXactCompletionCount = 0n;
  return snapshot;
}

/**
 * Build the initial slot snapshot and convert it to a normal snapshot that
 * is understood by HeapTupleSatisfiesMVCC.
 *
 * The snapshot will be usable directly in current transaction or exported
 * for loading in different transaction.
 */
export function SnapBuildInitialSnapshot(builder: SnapBuild): SnapshotData {
  let snap: SnapshotData = null;
  const xid = scalarBox("u32", 0);
  let safeXid: TransactionId = 0;
  let newxip: Arr<TransactionId> = null;
  let newxcnt: number = 0;
  // don't allow older snapshots
  InvalidateCatalogSnapshot(); // about to overwrite MyProc->xmin
  if (HaveRegisteredOrActiveSnapshot()) {
    throw elog(21, $c, 464, 'SnapBuildInitialSnapshot')("cannot build an initial slot snapshot when snapshots exist");
  }
  if ((builder.state | 0) !== SNAPBUILD_CONSISTENT) {
    throw elog(21, $c, 468, 'SnapBuildInitialSnapshot')("cannot build an initial slot snapshot before reaching a consistent state");
  }
  if (!builder.$m.getBool(builder.$o + 96 /* committed.includes_all_transactions */)) {
    throw elog(21, $c, 471, 'SnapBuildInitialSnapshot')("cannot build an initial slot snapshot, not all transactions are monitored anymore");
  }
  // so we don't overwrite the existing value
  if (MyProc.xmin !== 0) {
    throw elog(21, $c, 475, 'SnapBuildInitialSnapshot')("cannot build an initial slot snapshot when MyProc->xmin already is valid");
  }
  snap = SnapBuildBuildSnapshot(builder);
  // Transactions appear in snap->xip as soon as their commit WAL records
  // are decoded, but that doesn't imply they can be considered committed in
  // a regular MVCC snapshot: that happens only when they remove themselves
  // from procarray.  Wait for this to happen; otherwise somebody using the
  // snapshot might set hint bits incorrectly.
  //
  // This is not needed during recovery, because the decoded commit record
  // has been replayed already.
  if (!RecoveryInProgress()) {
    let running: RunningTransactionsData = null;
    running = GetRunningTransactionData();
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 3).lock);
    // Note we walk the array up to running->xcnt only, omitting this wait
    // for subtransactions: the subxacts are covered by their top-level
    // transaction already, there's no need for an additional wait.
    for (let i: number = 0; i < running.xcnt; i++) {
      const running_xid = scalarBox("u32", running.xids[i]);
      if (bsearch(typed(running_xid, "u32"), typed(snap.xip, "u32"), snap.xcnt, 4, xidComparator) !== null) {
        XactLockTableWait(running_xid[0], null, null, XLTW_None);
      }
    }
  }
  // Building an initial snapshot is expensive and an unenforced xmin
  // horizon would have bad consequences, therefore always double-check that
  // the horizon is enforced.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
  safeXid = GetOldestSafeDecodingTransactionId(false);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  if (TransactionIdFollows(safeXid, snap.xmin)) {
    throw elog(21, $c, 522, 'SnapBuildInitialSnapshot')("cannot build an initial slot snapshot as oldest safe xid %u follows snapshot's xmin %u", safeXid, snap.xmin);
  }
  // We know that snap->xmin is alive, enforced by the logical xmin
  // mechanism. Due to that we can do this without locks, we're only
  // changing our own value.
  MyProc.xmin = snap.xmin;
  // allocate in transaction context
  newxip = numbers(Uint32Array, GetMaxSnapshotXidCount());
  // snapbuild.c builds transactions in an "inverted" manner, which means it
  // stores committed transactions in ->xip, not ones in progress. Build a
  // classical snapshot by marking all non-committed transactions as
  // in-progress. This can be expensive.
  for (xid[0] = snap.xmin; ((xid[0] - snap.xmax) >>> 0 | 0) < 0; ) {
    let test: any = null;
    // Check whether transaction committed using the decoding snapshot
    // meaning of ->xip.
    test = bsearch(typed(xid, "u32"), typed(snap.xip, "u32"), snap.xcnt, 4, xidComparator);
    if (test === null) {
      if (newxcnt >= GetMaxSnapshotXidCount()) {
        throw ereport(21, $c, 555, 'SnapBuildInitialSnapshot')(errcode(16777220), errmsg("initial slot snapshot too large"));
      }
      newxip[newxcnt++] = xid[0];
    }
    xid[0] = (xid[0] + 1) >>> 0;
    if (xid[0] < 3) {
      xid[0] = 3;
    }
  }
  // adjust remaining snapshot fields as needed
  snap.snapshot_type = SNAPSHOT_MVCC;
  snap.xcnt = newxcnt >>> 0;
  snap.xip = newxip;
  return snap;
}

/**
 * Export a snapshot so it can be set in another session with SET TRANSACTION
 * SNAPSHOT.
 *
 * For that we need to start a transaction in the current backend as the
 * importing side checks whether the source transaction is still open to make
 * sure the xmin horizon hasn't advanced since then.
 */
export function SnapBuildExportSnapshot(builder: SnapBuild): Ptr {
  let snap: SnapshotData = null;
  let snapname: Ptr = null;
  if (IsTransactionOrTransactionBlock()) {
    throw elog(21, $c, 588, 'SnapBuildExportSnapshot')("cannot export a snapshot from within a transaction");
  }
  if (SavedResourceOwnerDuringExport) {
    throw elog(21, $c, 591, 'SnapBuildExportSnapshot')("can only export one snapshot at a time");
  }
  SavedResourceOwnerDuringExport = CurrentResourceOwner;
  ExportInProgress = true;
  StartTransactionCommand();
  // There doesn't seem to a nice API to set these
  set_XactIsoLevel(XACT_REPEATABLE_READ);
  set_XactReadOnly(true);
  snap = SnapBuildInitialSnapshot(builder);
  // now that we've built a plain snapshot, make it active and use the
  // normal mechanisms for exporting it
  snapname = ExportSnapshot(snap);
  ereport(15, $c, 610, 'SnapBuildExportSnapshot')?.(errmsg_plural($("exported logical decoding snapshot: \"%s\" with %u transaction ID"), $("exported logical decoding snapshot: \"%s\" with %u transaction IDs"), snap.xcnt, snapname, snap.xcnt));
  return snapname;
}

/** Ensure there is a snapshot and if not build one for current transaction. */
export function SnapBuildGetOrBuildSnapshot(builder: SnapBuild): SnapshotData {
  // only build a new snapshot if we don't have a prebuilt one
  if (builder.snapshot === null) {
    builder.snapshot = SnapBuildBuildSnapshot(builder);
    // increase refcount for the snapshot builder
    SnapBuildSnapIncRefcount(builder.snapshot);
  }
  return builder.snapshot;
}

/**
 * Reset a previously SnapBuildExportSnapshot()'ed snapshot if there is
 * any. Aborts the previously started transaction and resets the resource
 * owner back to its original value.
 */
export function SnapBuildClearExportedSnapshot(): void {
  let tmpResOwner: ResourceOwnerData = null;
  // nothing exported, that is the usual case
  if (!ExportInProgress) {
    return;
  }
  if (!IsTransactionState()) {
    throw elog(21, $c, 652, 'SnapBuildClearExportedSnapshot')("clearing exported snapshot in wrong transaction state");
  }
  // AbortCurrentTransaction() takes care of resetting the snapshot state,
  // so remember SavedResourceOwnerDuringExport.
  tmpResOwner = SavedResourceOwnerDuringExport;
  // make sure nothing could have ever happened
  AbortCurrentTransaction();
  set_CurrentResourceOwner(tmpResOwner);
}

/** Clear snapshot export state during transaction abort. */
export function SnapBuildResetExportedSnapshotState(): void {
  SavedResourceOwnerDuringExport = null;
  ExportInProgress = false;
}

/**
 * Handle the effects of a single heap change, appropriate to the current state
 * of the snapshot builder and returns whether changes made at (xid, lsn) can
 * be decoded.
 */
export function SnapBuildProcessChange(builder: SnapBuild, xid: TransactionId, lsn: XLogRecPtr): boolean {
  // We can't handle data in transactions if we haven't built a snapshot
  // yet, so don't store them.
  if ((builder.state | 0) < SNAPBUILD_FULL_SNAPSHOT) {
    return false;
  }
  // No point in keeping track of changes in transactions that we don't have
  // enough information about to decode. This means that they started before
  // we got into the SNAPBUILD_FULL_SNAPSHOT state.
  if ((builder.state | 0) < SNAPBUILD_CONSISTENT && TransactionIdPrecedes(xid, builder.next_phase_at)) {
    return false;
  }
  // If the reorderbuffer doesn't yet have a snapshot, add one now, it will
  // be needed to decode the change we're currently processing.
  if (!ReorderBufferXidHasBaseSnapshot(builder.reorder, xid)) {
    // only build a new snapshot if we don't have a prebuilt one
    if (builder.snapshot === null) {
      builder.snapshot = SnapBuildBuildSnapshot(builder);
      // increase refcount for the snapshot builder
      SnapBuildSnapIncRefcount(builder.snapshot);
    }
    // Increase refcount for the transaction we're handing the snapshot
    // out to.
    SnapBuildSnapIncRefcount(builder.snapshot);
    ReorderBufferSetBaseSnapshot(builder.reorder, xid, lsn, builder.snapshot);
  }
  return true;
}

/**
 * Do CommandId/combo CID handling after reading an xl_heap_new_cid record.
 * This implies that a transaction has done some form of write to system
 * catalogs.
 */
export function SnapBuildProcessNewCid(builder: SnapBuild, xid: TransactionId, lsn: XLogRecPtr, xlrec: xl_heap_new_cid): void {
  let cid: CommandId = 0;
  // we only log new_cid's if a catalog tuple was modified, so mark the
  // transaction as containing catalog modifications
  ReorderBufferXidSetCatalogChanges(builder.reorder, xid, lsn);
  ReorderBufferAddNewTupleCids(builder.reorder, xlrec.top_xid, xid, lsn, setPlain(RelFileLocator.alloc(), xlrec.target_locator, 12), setPlain(ItemPointerData.alloc(), xlrec.target_tid, 6), xlrec.cmin, xlrec.cmax, xlrec.combocid);
  // figure out new command id
  if (xlrec.cmin !== InvalidCommandId && xlrec.cmax !== InvalidCommandId) {
    cid = xlrec.cmin > xlrec.cmax ? xlrec.cmin : xlrec.cmax;
  } else if (xlrec.cmax !== InvalidCommandId) {
    cid = xlrec.cmax;
  } else if (xlrec.cmin !== InvalidCommandId) {
    cid = xlrec.cmin;
  } else {
    cid = InvalidCommandId; // silence compiler
    throw elog(21, $c, 759, 'SnapBuildProcessNewCid')("xl_heap_new_cid record without a valid CommandId");
  }
  ReorderBufferAddNewCommandId(builder.reorder, xid, lsn, (cid + 1) >>> 0);
}

/**
 * Add a new Snapshot and invalidation messages to all transactions we're
 * decoding that currently are in-progress so they can see new catalog contents
 * made by the transaction that just committed. This is necessary because those
 * in-progress transactions will use the new catalog's contents from here on
 * (at the very least everything they do needs to be compatible with newer
 * catalog contents).
 */
export function SnapBuildDistributeSnapshotAndInval(builder: SnapBuild, lsn: XLogRecPtr, xid: TransactionId): void {
  let txn: ReorderBufferTXN = null;
  const txn_i = new dlist_iter();
  // Iterate through all toplevel transactions. This can include
  // subtransactions which we just don't yet know to be that, but that's
  // fine, they will just get an unnecessary snapshot and invalidations
  // queued.
  for (txn_i.end = builder.reorder.toplevel_by_lsn, txn_i.cur = txn_i.end.next ? txn_i.end.next : txn_i.end; !samePtr(txn_i.cur, txn_i.end); txn_i.cur = txn_i.cur.next) {
    txn = containerOf(txn_i.cur, ReorderBufferTXN, 256);
    // If we don't have a base snapshot yet, there are no changes in this
    // transaction which in turn implies we don't yet need a snapshot at
    // all. We'll add a snapshot when the first change gets queued.
    //
    // Similarly, we don't need to add invalidations to a transaction
    // whose base snapshot is not yet set. Once a base snapshot is built,
    // it will include the xids of committed transactions that have
    // modified the catalog, thus reflecting the new catalog contents. The
    // existing catalog cache will have already been invalidated after
    // processing the invalidations in the transaction that modified
    // catalogs, ensuring that a fresh cache is constructed during
    // decoding.
    //
    // NB: This works correctly even for subtransactions because
    // ReorderBufferAssignChild() takes care to transfer the base snapshot
    // to the top-level transaction, and while iterating the changequeue
    // we'll get the change from the subtxn.
    if (!ReorderBufferXidHasBaseSnapshot(builder.reorder, txn.xid)) {
      continue;
    }
    // We don't need to add snapshot or invalidations to prepared
    // transactions as they should not see the new catalog contents.
    if ((txn.txn_flags & 0x40) !== 0) {
      continue;
    }
    elog(13, $c, 820, 'SnapBuildDistributeSnapshotAndInval')?.("adding a new snapshot and invalidations to %u at %X/%08X", txn.xid, shr64(lsn, 32) >>> 0, lsn >>> 0);
    // increase the snapshot's refcount for the transaction we are handing
    // it out to
    SnapBuildSnapIncRefcount(builder.snapshot);
    ReorderBufferAddSnapshot(builder.reorder, txn.xid, lsn, builder.snapshot);
    // Add invalidation messages to the reorder buffer of in-progress
    // transactions except the current committed transaction, for which we
    // will execute invalidations at the end.
    //
    // It is required, otherwise, we will end up using the stale catcache
    // contents built by the current transaction even after its decoding,
    // which should have been invalidated due to concurrent catalog
    // changing transaction.
    //
    // Distribute only the invalidation messages generated by the current
    // committed transaction. Invalidation messages received from other
    // transactions would have already been propagated to the relevant
    // in-progress transactions. This transaction would have processed
    // those invalidations, ensuring that subsequent transactions observe
    // a consistent cache state.
    if (txn.xid !== xid) {
      let ninvalidations: number = 0;
      const msgs = [null] as Arr<SharedInvalidationMessage>;
      ninvalidations = ReorderBufferGetInvalidations(builder.reorder, xid, msgs);
      if (ninvalidations > 0) {
        ReorderBufferAddDistributedInvalidations(builder.reorder, txn.xid, lsn, ninvalidations, msgs[0]);
      }
    }
  }
}

/** Keep track of a new catalog changing transaction that has committed. */
export function SnapBuildAddCommittedTxn(builder: SnapBuild, xid: TransactionId): void {
  if (builder.$m.getUn64(builder.$o + 80 /* committed.xcnt */) === builder.$m.getUn64(builder.$o + 88 /* committed.xcnt_space */)) {
    builder.$m.setUn64(builder.$o + 88 /* committed.xcnt_space */, builder.$m.getUn64(builder.$o + 88 /* committed.xcnt_space */) * 2 + 1);
    elog(14, $c, 880, 'SnapBuildAddCommittedTxn')?.("increasing space for committed transactions to %u", builder.$m.getUn64(builder.$o + 88 /* committed.xcnt_space */) >>> 0);
    builder.committed.xip = reallocArr(builder.committed.xip, "u32", 4 * builder.$m.getUn64(builder.$o + 88 /* committed.xcnt_space */));
  }
  // TODO: It might make sense to keep the array sorted here instead of
  // doing it every time we build a new snapshot. On the other hand this
  // gets called repeatedly when a transaction with subtransactions commits.
  builder.committed.xip[builder.$m.setUn64(builder.$o + 80 /* committed.xcnt */, builder.$m.getUn64(builder.$o + 80 /* committed.xcnt */) + 1) - 1] = xid;
}

/**
 * Remove knowledge about transactions we treat as committed or containing catalog
 * changes that are smaller than ->xmin. Those won't ever get checked via
 * the ->committed or ->catchange array, respectively. The committed xids will
 * get checked via the clog machinery.
 *
 * We can ideally remove the transaction from catchange array once it is
 * finished (committed/aborted) but that could be costly as we need to maintain
 * the xids order in the array.
 */
export function SnapBuildPurgeOlderTxn(builder: SnapBuild): void {
  let off: number = 0;
  let workspace: Arr<TransactionId> = null;
  let surviving_xids: number = 0;
  // not ready yet
  if (!(builder.xmin >= 3)) {
    return;
  }
  // TODO: Neater algorithm than just copying and iterating?
  workspace = numbers(Uint32Array, builder.$m.getUn64(builder.$o + 80 /* committed.xcnt */));
  // copy xids that still are interesting to workspace
  for (off = 0; off < builder.$m.getUn64(builder.$o + 80 /* committed.xcnt */); off++) {
    if (((builder.committed.xip[off] - builder.xmin) >>> 0 | 0) < 0) {
    } else {
      // remove
      workspace[surviving_xids++] = builder.committed.xip[off];
    }
  }
  // copy workspace back to persistent state
  copyNumbers(builder.committed.xip, 0, workspace, 0, "u32", surviving_xids * 4);
  elog(12, $c, 936, 'SnapBuildPurgeOlderTxn')?.("purged committed transactions from %u to %u, xmin: %u, xmax: %u", builder.$m.getUn64(builder.$o + 80 /* committed.xcnt */) >>> 0, surviving_xids >>> 0, builder.xmin, builder.xmax);
  builder.$m.setUn64(builder.$o + 80 /* committed.xcnt */, surviving_xids);
  pfree(typed(workspace, "u32"));
  // Purge xids in ->catchange as well. The purged array must also be sorted
  // in xidComparator order.
  if (builder.$m.getUn64(builder.$o + 112 /* catchange.xcnt */) > 0) {
    // Since catchange.xip is sorted, we find the lower bound of xids that
    // are still interesting.
    for (off = 0; off < builder.$m.getUn64(builder.$o + 112 /* catchange.xcnt */); off++) {
      if (TransactionIdFollowsOrEquals(builder.catchange.xip[off], builder.xmin)) {
        break;
      }
    }
    surviving_xids = builder.$m.getUn64(builder.$o + 112 /* catchange.xcnt */) - off | 0;
    if (surviving_xids > 0) {
      copyNumbers(builder.catchange.xip, 0, builder.catchange.xip, off, "u32", surviving_xids * 4);
    } else {
      pfree(typed(builder.catchange.xip, "u32"));
      builder.catchange.xip = null;
    }
    elog(12, $c, 973, 'SnapBuildPurgeOlderTxn')?.("purged catalog modifying transactions from %u to %u, xmin: %u, xmax: %u", builder.$m.getUn64(builder.$o + 112 /* catchange.xcnt */) >>> 0, surviving_xids >>> 0, builder.xmin, builder.xmax);
    builder.$m.setUn64(builder.$o + 112 /* catchange.xcnt */, surviving_xids);
  }
}

/** Handle everything that needs to be done when a transaction commits */
export function SnapBuildCommitTxn(builder: SnapBuild, lsn: XLogRecPtr, xid: TransactionId, nsubxacts: number, subxacts: Arr<TransactionId>, xinfo: number): void {
  let nxact: number = 0;
  let needs_snapshot: boolean = false;
  let needs_timetravel: boolean = false;
  let sub_needs_timetravel: boolean = false;
  let xmax: TransactionId = xid;
  // Transactions preceding BUILDING_SNAPSHOT will neither be decoded, nor
  // will they be part of a snapshot.  So we don't need to record anything.
  if ((builder.state | 0) === SNAPBUILD_START || (builder.state | 0) === SNAPBUILD_BUILDING_SNAPSHOT && TransactionIdPrecedes(xid, builder.next_phase_at)) {
    // ensure that only commits after this are getting replayed
    if (builder.start_decoding_at <= lsn) {
      builder.start_decoding_at = lsn + 1;
    }
    return;
  }
  if ((builder.state | 0) < SNAPBUILD_CONSISTENT) {
    // ensure that only commits after this are getting replayed
    if (builder.start_decoding_at <= lsn) {
      builder.start_decoding_at = lsn + 1;
    }
    // If building an exportable snapshot, force xid to be tracked, even
    // if the transaction didn't modify the catalog.
    if (builder.building_full_snapshot) {
      needs_timetravel = true;
    }
  }
  for (nxact = 0; nxact < nsubxacts; nxact++) {
    const subxid: TransactionId = subxacts[nxact];
    // Add subtransaction to base snapshot if catalog modifying, we don't
    // distinguish to toplevel transactions there.
    if (SnapBuildXidHasCatalogChanges(builder, subxid, xinfo)) {
      sub_needs_timetravel = true;
      needs_snapshot = true;
      elog(14, $c, 1038, 'SnapBuildCommitTxn')?.("found subtransaction %u:%u with catalog changes", xid, subxid);
      SnapBuildAddCommittedTxn(builder, subxid);
      if (((subxid - xmax) >>> 0 | 0) > 0) {
        xmax = subxid;
      }
    // If we're forcing timetravel we also need visibility information
    // about subtransaction, so keep track of subtransaction's state, even
    // if not catalog modifying.  Don't need to distribute a snapshot in
    // that case.
    } else if (needs_timetravel) {
      SnapBuildAddCommittedTxn(builder, subxid);
      if (((subxid - xmax) >>> 0 | 0) > 0) {
        xmax = subxid;
      }
    }
  }
  // if top-level modified catalog, it'll need a snapshot
  if (SnapBuildXidHasCatalogChanges(builder, xid, xinfo)) {
    elog(13, $c, 1064, 'SnapBuildCommitTxn')?.("found top level transaction %u, with catalog changes", xid);
    needs_snapshot = true;
    needs_timetravel = true;
    SnapBuildAddCommittedTxn(builder, xid);
  } else if (sub_needs_timetravel) {
    // track toplevel txn as well, subxact alone isn't meaningful
    elog(13, $c, 1073, 'SnapBuildCommitTxn')?.("forced transaction %u to do timetravel due to one of its subtransactions", xid);
    needs_timetravel = true;
    SnapBuildAddCommittedTxn(builder, xid);
  } else if (needs_timetravel) {
    elog(13, $c, 1080, 'SnapBuildCommitTxn')?.("forced transaction %u to do timetravel", xid);
    SnapBuildAddCommittedTxn(builder, xid);
  }
  if (!needs_timetravel) {
    // record that we cannot export a general snapshot anymore
    builder.$m.setBool(builder.$o + 96 /* committed.includes_all_transactions */, false);
  }
  // Adjust xmax of the snapshot builder, we only do that for committed,
  // catalog modifying, transactions, everything else isn't interesting for
  // us since we'll never look at the respective rows.
  if (needs_timetravel && (builder.xmax === 0 || TransactionIdFollowsOrEquals(xmax, builder.xmax))) {
    builder.xmax = xmax;
    builder.xmax = (builder.xmax + 1) >>> 0;
    if (builder.xmax < 3) {
      builder.xmax = 3;
    }
  }
  // if there's any reason to build a historic snapshot, do so now
  if (needs_snapshot) {
    // If we haven't built a complete snapshot yet there's no need to hand
    // it out, it wouldn't (and couldn't) be used anyway.
    if ((builder.state | 0) < SNAPBUILD_FULL_SNAPSHOT) {
      return;
    }
    // Decrease the snapshot builder's refcount of the old snapshot, note
    // that it still will be used if it has been handed out to the
    // reorderbuffer earlier.
    if (builder.snapshot) {
      SnapBuildSnapDecRefcount(builder.snapshot);
    }
    builder.snapshot = SnapBuildBuildSnapshot(builder);
    // we might need to execute invalidations, add snapshot
    if (!ReorderBufferXidHasBaseSnapshot(builder.reorder, xid)) {
      SnapBuildSnapIncRefcount(builder.snapshot);
      ReorderBufferSetBaseSnapshot(builder.reorder, xid, lsn, builder.snapshot);
    }
    // refcount of the snapshot builder for the new snapshot
    SnapBuildSnapIncRefcount(builder.snapshot);
    // Add a new catalog snapshot and invalidations messages to all
    // currently running transactions.
    SnapBuildDistributeSnapshotAndInval(builder, lsn, xid);
  }
}

/**
 * Check the reorder buffer and the snapshot to see if the given transaction has
 * modified catalogs.
 */
export function SnapBuildXidHasCatalogChanges(builder: SnapBuild, xid_in: TransactionId, xinfo: number): boolean {
  const xid = scalarBox("u32", xid_in);
  if (ReorderBufferXidHasCatalogChanges(builder.reorder, xid[0])) {
    return true;
  }
  // The transactions that have changed catalogs must have invalidation
  // info.
  if ((xinfo & XACT_XINFO_HAS_INVALS) === 0) {
    return false;
  }
  // Check the catchange XID array
  return builder.$m.getUn64(builder.$o + 112 /* catchange.xcnt */) > 0 && bsearch(typed(xid, "u32"), typed(builder.catchange.xip, "u32"), builder.$m.getUn64(builder.$o + 112 /* catchange.xcnt */), 4, xidComparator) !== null;
}

// Snapshot building functions dealing with xlog records

/**
 * Process a running xacts record, and use its information to first build a
 * historic snapshot and later to release resources that aren't needed
 * anymore.
 */
export function SnapBuildProcessRunningXacts(builder: SnapBuild, lsn: XLogRecPtr, running: xl_running_xacts): void {
  let txn: ReorderBufferTXN = null;
  let xmin: TransactionId = 0;
  // If we're not consistent yet, inspect the record to see whether it
  // allows to get closer to being consistent. If we are consistent, dump
  // our snapshot so others or we, after a restart, can use it.
  if ((builder.state | 0) < SNAPBUILD_CONSISTENT) {
    // returns false if there's no point in performing cleanup just yet
    if (!SnapBuildFindSnapshot(builder, lsn, running)) {
      return;
    }
  } else {
    SnapBuildSerialize(builder, lsn);
  }
  // Update range of interesting xids based on the running xacts
  // information. We don't increase ->xmax using it, because once we are in
  // a consistent state we can do that ourselves and much more efficiently
  // so, because we only need to do it for catalog transactions since we
  // only ever look at those.
  //
  // NB: We only increase xmax when a catalog modifying transaction commits
  // (see SnapBuildCommitTxn).  Because of this, xmax can be lower than
  // xmin, which looks odd but is correct and actually more efficient, since
  // we hit fast paths in heapam_visibility.c.
  builder.xmin = running.oldestRunningXid;
  // Remove transactions we don't need to keep track off anymore
  SnapBuildPurgeOlderTxn(builder);
  // Advance the xmin limit for the current replication slot, to allow
  // vacuum to clean up the tuples this slot has been protecting.
  //
  // The reorderbuffer might have an xmin among the currently running
  // snapshots; use it if so.  If not, we need only consider the snapshots
  // we'll produce later, which can't be less than the oldest running xid in
  // the record we're reading now.
  xmin = ReorderBufferGetOldestXmin(builder.reorder);
  if (xmin === InvalidTransactionId) {
    xmin = running.oldestRunningXid;
  }
  elog(12, $c, 1228, 'SnapBuildProcessRunningXacts')?.("xmin: %u, xmax: %u, oldest running: %u, oldest xmin: %u", builder.xmin, builder.xmax, running.oldestRunningXid, xmin);
  LogicalIncreaseXminForSlot(lsn, xmin);
  // Also tell the slot where we can restart decoding from. We don't want to
  // do that after every commit because changing that implies an fsync of
  // the logical slot's state file, so we only do it every time we see a
  // running xacts record.
  //
  // Do so by looking for the oldest in progress transaction (determined by
  // the first LSN of any of its relevant records). Every transaction
  // remembers the last location we stored the snapshot to disk before its
  // beginning. That point is where we can restart from.
  // Can't know about a serialized snapshot's location if we're not
  // consistent.
  if ((builder.state | 0) < SNAPBUILD_CONSISTENT) {
    return;
  }
  txn = ReorderBufferGetOldestTXN(builder.reorder);
  // oldest ongoing txn might have started when we didn't yet serialize
  // anything because we hadn't reached a consistent state yet.
  if (txn !== null && txn.restart_decoding_lsn !== 0) {
    LogicalIncreaseRestartDecodingForSlot(lsn, txn.restart_decoding_lsn);
  // No in-progress transaction, can reuse the last serialized snapshot if
  // we have one.
  } else if (txn === null && builder.reorder.current_restart_decoding_lsn !== 0 && builder.last_serialized_snapshot !== 0) {
    LogicalIncreaseRestartDecodingForSlot(lsn, builder.last_serialized_snapshot);
  }
}

/**
 * Build the start of a snapshot that's capable of decoding the catalog.
 *
 * Helper function for SnapBuildProcessRunningXacts() while we're not yet
 * consistent.
 *
 * Returns true if there is a point in performing internal maintenance/cleanup
 * using the xl_running_xacts record.
 */
export function SnapBuildFindSnapshot(builder: SnapBuild, lsn: XLogRecPtr, running: xl_running_xacts): boolean {
  // ---
  // Build catalog decoding snapshot incrementally using information about
  // the currently running transactions. There are several ways to do that:
  //
  // a) There were no running transactions when the xl_running_xacts record
  //   was inserted, jump to CONSISTENT immediately. We might find such a
  //   state while waiting on c)'s sub-states.
  //
  // b) This (in a previous run) or another decoding slot serialized a
  //   snapshot to disk that we can use. Can't use this method while finding
  //   the start point for decoding changes as the restart LSN would be an
  //   arbitrary LSN but we need to find the start point to extract changes
  //   where we won't see the data for partial transactions. Also, we cannot
  //   use this method when a slot needs a full snapshot for export or direct
  //   use, as that snapshot will only contain catalog modifying transactions.
  //
  // c) First incrementally build a snapshot for catalog tuples
  //   (BUILDING_SNAPSHOT), that requires all, already in-progress,
  //   transactions to finish.  Every transaction starting after that
  //   (FULL_SNAPSHOT state), has enough information to be decoded.  But
  //   for older running transactions no viable snapshot exists yet, so
  //   CONSISTENT will only be reached once all of those have finished.
  // ---
  // xl_running_xacts record is older than what we can use, we might not
  // have all necessary catalog rows anymore.
  if (builder.initial_xmin_horizon >= 3 && ((running.oldestRunningXid - builder.initial_xmin_horizon) >>> 0 | 0) < 0) {
    ereport(14, $c, 1317, 'SnapBuildFindSnapshot')?.(errmsg_internal("skipping snapshot at %X/%08X while building logical decoding snapshot, xmin horizon too low", shr64(lsn, 32) >>> 0, lsn >>> 0), errdetail_internal("initial xmin horizon of %u vs the snapshot's %u", builder.initial_xmin_horizon, running.oldestRunningXid));
    SnapBuildWaitSnapshot(running, builder.initial_xmin_horizon);
    return true;
  }
  // a) No transaction were running, we can jump to consistent.
  //
  // This is not affected by races around xl_running_xacts, because we can
  // miss transaction commits, but currently not transactions starting.
  //
  // NB: We might have already started to incrementally assemble a snapshot,
  // so we need to be careful to deal with that.
  if (running.oldestRunningXid === running.nextXid) {
    if (builder.start_decoding_at === 0 || builder.start_decoding_at <= lsn) {
      // can decode everything after this
      builder.start_decoding_at = lsn + 1;
    }
    // As no transactions were running xmin/xmax can be trivially set.
    builder.xmin = running.nextXid; // < are finished
    builder.xmax = running.nextXid; // >= are running
    // so we can safely use the faster comparisons
    builder.state = SNAPBUILD_CONSISTENT;
    builder.next_phase_at = InvalidTransactionId;
    ereport(MyBackendType === B_BACKEND ? 14 : 15, $c, 1356, 'SnapBuildFindSnapshot')?.(errmsg("logical decoding found consistent point at %X/%08X", shr64(lsn, 32) >>> 0, lsn >>> 0), errdetail("There are no running transactions."));
    return false;
  // b) valid on disk state and while neither building full snapshot nor
  // creating a slot.
  } else if (!builder.building_full_snapshot && !builder.in_slot_creation && SnapBuildRestore(builder, lsn)) {
    // there won't be any state to cleanup
    return false;
  // c) transition from START to BUILDING_SNAPSHOT.
  //
  // In START state, and a xl_running_xacts record with running xacts is
  // encountered.  In that case, switch to BUILDING_SNAPSHOT state, and
  // record xl_running_xacts->nextXid.  Once all running xacts have finished
  // (i.e. they're all >= nextXid), we have a complete catalog snapshot.  It
  // might look that we could use xl_running_xacts's ->xids information to
  // get there quicker, but that is problematic because transactions marked
  // as running, might already have inserted their commit record - it's
  // infeasible to change that with locking.
  } else if ((builder.state | 0) === SNAPBUILD_START) {
    builder.state = SNAPBUILD_BUILDING_SNAPSHOT;
    builder.next_phase_at = running.nextXid;
    // Start with an xmin/xmax that's correct for future, when all the
    // currently running transactions have finished. We'll update both
    // while waiting for the pending transactions to finish.
    builder.xmin = running.nextXid; // < are finished
    builder.xmax = running.nextXid; // >= are running
    // so we can safely use the faster comparisons
    ereport(15, $c, 1405, 'SnapBuildFindSnapshot')?.(errmsg("logical decoding found initial starting point at %X/%08X", shr64(lsn, 32) >>> 0, lsn >>> 0), errdetail("Waiting for transactions (approximately %d) older than %u to end.", running.xcnt, running.nextXid));
    SnapBuildWaitSnapshot(running, running.nextXid);
  // c) transition from BUILDING_SNAPSHOT to FULL_SNAPSHOT.
  //
  // In BUILDING_SNAPSHOT state, and this xl_running_xacts' oldestRunningXid
  // is >= than nextXid from when we switched to BUILDING_SNAPSHOT.  This
  // means all transactions starting afterwards have enough information to
  // be decoded.  Switch to FULL_SNAPSHOT.
  } else if ((builder.state | 0) === SNAPBUILD_BUILDING_SNAPSHOT && TransactionIdPrecedesOrEquals(builder.next_phase_at, running.oldestRunningXid)) {
    builder.state = SNAPBUILD_FULL_SNAPSHOT;
    builder.next_phase_at = running.nextXid;
    ereport(15, $c, 1429, 'SnapBuildFindSnapshot')?.(errmsg("logical decoding found initial consistent point at %X/%08X", shr64(lsn, 32) >>> 0, lsn >>> 0), errdetail("Waiting for transactions (approximately %d) older than %u to end.", running.xcnt, running.nextXid));
    SnapBuildWaitSnapshot(running, running.nextXid);
  // c) transition from FULL_SNAPSHOT to CONSISTENT.
  //
  // In FULL_SNAPSHOT state, and this xl_running_xacts' oldestRunningXid is
  // >= than nextXid from when we switched to FULL_SNAPSHOT.  This means all
  // transactions that are currently in progress have a catalog snapshot,
  // and all their changes have been collected.  Switch to CONSISTENT.
  } else if ((builder.state | 0) === SNAPBUILD_FULL_SNAPSHOT && TransactionIdPrecedesOrEquals(builder.next_phase_at, running.oldestRunningXid)) {
    builder.state = SNAPBUILD_CONSISTENT;
    builder.next_phase_at = InvalidTransactionId;
    ereport(MyBackendType === B_BACKEND ? 14 : 15, $c, 1453, 'SnapBuildFindSnapshot')?.(errmsg("logical decoding found consistent point at %X/%08X", shr64(lsn, 32) >>> 0, lsn >>> 0), errdetail("There are no old transactions anymore."));
  }
  // We already started to track running xacts and need to wait for all
  // in-progress ones to finish. We fall through to the normal processing of
  // records so incremental cleanup can be performed.
  return true;
}

/**
 * ---
 * Iterate through xids in record, wait for all older than the cutoff to
 * finish.  Then, if possible, log a new xl_running_xacts record.
 *
 * This isn't required for the correctness of decoding, but to:
 * a) allow isolationtester to notice that we're currently waiting for
 *   something.
 * b) log a new xl_running_xacts record where it'd be helpful, without having
 *   to wait for bgwriter or checkpointer.
 * ---
 */
export function SnapBuildWaitSnapshot(running: xl_running_xacts, cutoff: TransactionId): void {
  let off: number = 0;
  for (off = 0; off < running.xcnt; off++) {
    const xid: TransactionId = running.xids$at(off);
    // Upper layers should prevent that we ever need to wait on ourselves.
    // Check anyway, since failing to do so would either result in an
    // endless wait or an Assert() failure.
    if (TransactionIdIsCurrentTransactionId(xid)) {
      throw elog(21, $c, 1493, 'SnapBuildWaitSnapshot')("waiting for ourselves");
    }
    if (TransactionIdFollows(xid, cutoff)) {
      continue;
    }
    XactLockTableWait(xid, null, null, XLTW_None);
  }
  // All transactions we needed to finish finished - try to ensure there is
  // another xl_running_xacts record in a timely manner, without having to
  // wait for bgwriter or checkpointer to log one.  During recovery we can't
  // enforce that, so we'll have to wait.
  if (!RecoveryInProgress()) {
    LogStandbySnapshot();
  }
}

/**
 * Store/Load a snapshot from disk, depending on the snapshot builder's state.
 *
 * Supposed to be used by external (i.e. not snapbuild.c) code that just read
 * a record that's a potential location for a serialized snapshot.
 */
export function SnapBuildSerializationPoint(builder: SnapBuild, lsn: XLogRecPtr): void {
  if ((builder.state | 0) < SNAPBUILD_CONSISTENT) {
    SnapBuildRestore(builder, lsn);
  } else {
    SnapBuildSerialize(builder, lsn);
  }
}

/**
 * Serialize the snapshot 'builder' at the location 'lsn' if it hasn't already
 * been done by another decoding process.
 */
export function SnapBuildSerialize(builder: SnapBuild, lsn: XLogRecPtr): void {
  let $tmp: Ptr;
  let needed_length: number = 0;
  let ondisk: SnapBuildOnDisk = null;
  let catchange_xip: Arr<TransactionId> = null;
  let old_ctx: MemoryContextData = null;
  let catchange_xcnt: number = 0;
  let ondisk_c$: Mem = null, ondisk_c = 0;
  let fd: number = 0;
  let tmppath: Ptr;
  let path: Ptr;
  let ret: number = 0;
  let stat_buf: stat_;
  let sz: number = 0;
  out: {
    ondisk = null;
    catchange_xip = null;
    tmppath = newBytes(1024);
    path = newBytes(1024);
    stat_buf = new stat_();
    // no point in serializing if we cannot continue to work immediately after
    // restoring the snapshot
    if ((builder.state | 0) < SNAPBUILD_CONSISTENT) {
      return;
    }
    // consistent snapshots have no next phase
    // We identify snapshots by the LSN they are valid for. We don't need to
    // include timelines in the name as each LSN maps to exactly one timeline
    // unless the user used pg_resetwal or similar. If a user did so, there's
    // no hope continuing to decode anyway.
    pg_sprintf(path, "%s/%X-%X.snap", "pg_logical/snapshots", shr64(lsn, 32) >>> 0, lsn >>> 0);
    // first check whether some other backend already has written the snapshot
    // for this LSN. It's perfectly fine if there's none, so we accept ENOENT
    // as a valid state. Everything else is an unexpected error.
    ret = stat(path, stat_buf);
    if (ret !== 0 && errno !== ENOENT) {
      throw ereport(21, $c, 1588, 'SnapBuildSerialize')(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", path));
    } else if (ret === 0) {
      // somebody else has already serialized to this point, don't overwrite
      // but remember location, so we don't need to read old data again.
      //
      // To be sure it has been synced to disk after the rename() from the
      // tempfile filename to the real filename, we just repeat the fsync.
      // That ought to be cheap because in most scenarios it should already
      // be safely on disk.
      fsync_fname(path, false);
      fsync_fname($("pg_logical/snapshots"), true);
      builder.last_serialized_snapshot = lsn;
      break out;
    }
    // there is an obvious race condition here between the time we stat(2) the
    // file and us writing the file. But we rename the file into place
    // atomically and all files created need to contain the same data anyway,
    // so this is perfectly fine, although a bit of a resource waste. Locking
    // seems like pointless complication.
    elog(14, $c, 1617, 'SnapBuildSerialize')?.("serializing snapshot to %s", path);
    // to make sure only we will write to this tempfile, include pid
    pg_sprintf(tmppath, "%s/%X-%X.snap.%d.tmp", "pg_logical/snapshots", shr64(lsn, 32) >>> 0, lsn >>> 0, MyProcPid);
    // Unlink temporary file if it already exists, needs to have been before a
    // crash/error since we won't enter this function twice from within a
    // single decoding slot/backend and the temporary file contains the pid of
    // the current process.
    if (unlink(tmppath) !== 0 && errno !== ENOENT) {
      throw ereport(21, $c, 1631, 'SnapBuildSerialize')(errcode_for_file_access(), errmsg("could not remove file \"%s\": %m", tmppath));
    }
    old_ctx = MemoryContextSwitchTo(builder.context);
    // Get the catalog modifying transactions that are yet not committed
    catchange_xip = ReorderBufferGetCatalogChangesXacts(builder.reorder);
    catchange_xcnt = dclist_count(builder.reorder.catchange_txns);
    needed_length = SnapBuildOnDisk.$size + 4 * (builder.$m.getUn64(builder.$o + 80 /* committed.xcnt */) + catchange_xcnt);
    ondisk_c$ = memOf($tmp = palloc0(needed_length)), ondisk_c = offOf($tmp);
    ondisk = SnapBuildOnDisk.of(ptrTo(ondisk_c$, ondisk_c));
    ondisk.magic = SNAPBUILD_MAGIC;
    ondisk.version = SNAPBUILD_VERSION;
    ondisk.length = needed_length >>> 0;
    ondisk.checksum = 0xffffffff;
    ondisk.checksum = pg_comp_crc32c_sb8(ondisk.checksum, ondisk.$add(8 /* version */), 8);
    ondisk_c += SnapBuildOnDisk.$size;
    memcpy(ondisk.builder, builder, SnapBuild.$size);
    // NULL-ify memory-only data
    ondisk.builder.context = null;
    ondisk.builder.snapshot = null;
    ondisk.builder.reorder = null;
    ondisk.builder.committed.xip = null;
    ondisk.builder.catchange.xip = null;
    // update catchange only on disk data
    ondisk.$m.setUn64(ondisk.$o + 128 /* builder.catchange.xcnt */, catchange_xcnt);
    ondisk.checksum = pg_comp_crc32c_sb8(ondisk.checksum, ondisk.builder, SnapBuild.$size);
    // copy committed xacts
    if (builder.$m.getUn64(builder.$o + 80 /* committed.xcnt */) > 0) {
      sz = 4 * builder.$m.getUn64(builder.$o + 80 /* committed.xcnt */);
      copyAs(ptrTo(ondisk_c$, ondisk_c), "mem", builder.committed.xip, "u32", sz);
      ondisk.checksum = pg_comp_crc32c_sb8(ondisk.checksum, ptrTo(ondisk_c$, ondisk_c), sz);
      ondisk_c += sz;
    }
    // copy catalog modifying xacts
    if (catchange_xcnt > 0) {
      sz = 4 * catchange_xcnt;
      copyAs(ptrTo(ondisk_c$, ondisk_c), "mem", catchange_xip, "u32", sz);
      ondisk.checksum = pg_comp_crc32c_sb8(ondisk.checksum, ptrTo(ondisk_c$, ondisk_c), sz);
      ondisk_c += sz;
    }
    ondisk.checksum = (ondisk.checksum ^ 0xffffffff) >>> 0;
    // we have valid data now, open tempfile and write it there
    fd = OpenTransientFile(tmppath, O_CREAT | O_EXCL | O_WRONLY | PG_BINARY);
    if (fd < 0) {
      throw ereport(21, $c, 1693, 'SnapBuildSerialize')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", tmppath));
    }
    set_errno(0);
    pgstat_report_wait_start(WAIT_EVENT_SNAPBUILD_WRITE);
    if (write(fd, ondisk, needed_length) !== needed_length) {
      const save_errno: number = errno;
      CloseTransientFile(fd);
      // if write didn't set errno, assume problem is no disk space
      set_errno(save_errno ? save_errno : ENOSPC);
      throw ereport(21, $c, 1707, 'SnapBuildSerialize')(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", tmppath));
    }
    pgstat_report_wait_end();
    // fsync the file before renaming so that even if we crash after this we
    // have either a fully valid file or nothing.
    //
    // It's safe to just ERROR on fsync() here because we'll retry the whole
    // operation including the writes.
    //
    // TODO: Do the fsync() via checkpoints/restartpoints, doing it here has
    // some noticeable overhead since it's performed synchronously during
    // decoding?
    pgstat_report_wait_start(WAIT_EVENT_SNAPBUILD_SYNC);
    if (pg_fsync(fd) !== 0) {
      const save_errno: number = errno;
      CloseTransientFile(fd);
      set_errno(save_errno);
      throw ereport(21, $c, 1731, 'SnapBuildSerialize')(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", tmppath));
    }
    pgstat_report_wait_end();
    if (CloseTransientFile(fd) !== 0) {
      throw ereport(21, $c, 1738, 'SnapBuildSerialize')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", tmppath));
    }
    fsync_fname($("pg_logical/snapshots"), true);
    // We may overwrite the work from some other backend, but that's ok, our
    // snapshot is valid as well, we'll just have done some superfluous work.
    if (rename(tmppath, path) !== 0) {
      throw ereport(21, $c, 1750, 'SnapBuildSerialize')(errcode_for_file_access(), errmsg("could not rename file \"%s\" to \"%s\": %m", tmppath, path));
    }
    // make sure we persist
    fsync_fname(path, false);
    fsync_fname($("pg_logical/snapshots"), true);
    // Now there's no way we can lose the dumped state anymore, remember this
    // as a serialization point.
    builder.last_serialized_snapshot = lsn;
    MemoryContextSwitchTo(old_ctx);
  }
  ReorderBufferSetRestartPoint(builder.reorder, builder.last_serialized_snapshot);
  // be tidy
  if (ondisk) {
    pfree(ondisk);
  }
  if (catchange_xip) {
    pfree(typed(catchange_xip, "u32"));
  }
}

/**
 * Restore the logical snapshot file contents to 'ondisk'.
 *
 * 'context' is the memory context where the catalog modifying/committed xid
 * will live.
 * If 'missing_ok' is true, will not throw an error if the file is not found.
 */
export function SnapBuildRestoreSnapshot(ondisk: SnapBuildOnDisk, lsn: XLogRecPtr, context: MemoryContextData, missing_ok: boolean): boolean {
  let fd: number = 0;
  let checksum: pg_crc32c = 0;
  let sz: number = 0;
  const path = newBytes(1024);
  pg_sprintf(path, "%s/%X-%X.snap", "pg_logical/snapshots", shr64(lsn, 32) >>> 0, lsn >>> 0);
  fd = OpenTransientFile(path, O_RDONLY | PG_BINARY);
  if (fd < 0) {
    if (missing_ok && errno === ENOENT) {
      return false;
    }
    throw ereport(21, $c, 1805, 'SnapBuildRestoreSnapshot')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", path));
  }
  // Make sure the snapshot had been stored safely to disk, that's normally
  // cheap.
  // Note that we do not need PANIC here, nobody will be able to use the
  // slot without fsyncing, and saving it won't succeed without an fsync()
  // either...
  fsync_fname(path, false);
  fsync_fname($("pg_logical/snapshots"), true);
  // read statically sized portion of snapshot
  SnapBuildRestoreContents(fd, ondisk, SnapBuildOnDiskConstantSize, path);
  if (ondisk.magic !== SNAPBUILD_MAGIC) {
    throw ereport(21, $c, 1825, 'SnapBuildRestoreSnapshot')(errcode(16779816), errmsg("snapbuild state file \"%s\" has wrong magic number: %u instead of %u", path, ondisk.magic, 0x51a1e001));
  }
  if (ondisk.version !== SNAPBUILD_VERSION) {
    throw ereport(21, $c, 1831, 'SnapBuildRestoreSnapshot')(errcode(16779816), errmsg("snapbuild state file \"%s\" has unsupported version: %u instead of %u", path, ondisk.version, 6));
  }
  checksum = 0xffffffff;
  checksum = pg_comp_crc32c_sb8(checksum, ondisk.$add(8 /* version */), 8);
  // read SnapBuild
  SnapBuildRestoreContents(fd, ondisk.builder, SnapBuild.$size, path);
  checksum = pg_comp_crc32c_sb8(checksum, ondisk.builder, SnapBuild.$size);
  // restore committed xacts information
  if (ondisk.$m.getUn64(ondisk.$o + 96 /* builder.committed.xcnt */) > 0) {
    sz = 4 * ondisk.$m.getUn64(ondisk.$o + 96 /* builder.committed.xcnt */);
    ondisk.builder.committed.xip = allocArr("u32", sz);
    SnapBuildRestoreContents(fd, typed(ondisk.builder.committed.xip, "u32"), sz, path);
    checksum = pg_comp_crc32c_sb8(checksum, typed(ondisk.builder.committed.xip, "u32"), sz);
  }
  // restore catalog modifying xacts information
  if (ondisk.$m.getUn64(ondisk.$o + 128 /* builder.catchange.xcnt */) > 0) {
    sz = 4 * ondisk.$m.getUn64(ondisk.$o + 128 /* builder.catchange.xcnt */);
    ondisk.builder.catchange.xip = allocArr("u32", sz);
    SnapBuildRestoreContents(fd, typed(ondisk.builder.catchange.xip, "u32"), sz, path);
    checksum = pg_comp_crc32c_sb8(checksum, typed(ondisk.builder.catchange.xip, "u32"), sz);
  }
  if (CloseTransientFile(fd) !== 0) {
    throw ereport(21, $c, 1864, 'SnapBuildRestoreSnapshot')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", path));
  }
  checksum = (checksum ^ 0xffffffff) >>> 0;
  // verify checksum of what we've read
  if (checksum !== ondisk.checksum) {
    throw ereport(21, $c, 1872, 'SnapBuildRestoreSnapshot')(errcode(16779816), errmsg("checksum mismatch for snapbuild state file \"%s\": is %u, should be %u", path, checksum, ondisk.checksum));
  }
  return true;
}

/**
 * Restore a snapshot into 'builder' if previously one has been stored at the
 * location indicated by 'lsn'. Returns true if successful, false otherwise.
 */
export function SnapBuildRestore(builder: SnapBuild, lsn: XLogRecPtr): boolean {
  let ondisk: SnapBuildOnDisk;
  snapshot_not_interesting: {
    ondisk = SnapBuildOnDisk.alloc();
    // no point in loading a snapshot if we're already there
    if ((builder.state | 0) === SNAPBUILD_CONSISTENT) {
      return false;
    }
    // validate and restore the snapshot to 'ondisk'
    if (!SnapBuildRestoreSnapshot(ondisk, lsn, builder.context, true)) {
      return false;
    }
    // ok, we now have a sensible snapshot here, figure out if it has more
    // information than we have.
    // We are only interested in consistent snapshots for now, comparing
    // whether one incomplete snapshot is more "advanced" seems to be
    // unnecessarily complex.
    if ((ondisk.$m.getI32(ondisk.$o + 16 /* builder.state */) | 0) < SNAPBUILD_CONSISTENT) {
      break snapshot_not_interesting;
    }
    // Don't use a snapshot that requires an xmin that we cannot guarantee to
    // be available.
    if (TransactionIdPrecedes(ondisk.$m.getU32(ondisk.$o + 32 /* builder.xmin */), builder.initial_xmin_horizon)) {
      break snapshot_not_interesting;
    }
    // Consistent snapshots have no next phase. Reset next_phase_at as it is
    // possible that an old value may remain.
    builder.next_phase_at = InvalidTransactionId;
    // ok, we think the snapshot is sensible, copy over everything important
    builder.xmin = ondisk.$m.getU32(ondisk.$o + 32 /* builder.xmin */);
    builder.xmax = ondisk.$m.getU32(ondisk.$o + 36 /* builder.xmax */);
    builder.state = ondisk.$m.getI32(ondisk.$o + 16 /* builder.state */);
    builder.$m.setUn64(builder.$o + 80 /* committed.xcnt */, ondisk.$m.getUn64(ondisk.$o + 96 /* builder.committed.xcnt */));
    // We only allocated/stored xcnt, not xcnt_space xids !
    // don't overwrite preallocated xip, if we don't have anything here
    if (builder.$m.getUn64(builder.$o + 80 /* committed.xcnt */) > 0) {
      pfree(typed(builder.committed.xip, "u32"));
      builder.$m.setUn64(builder.$o + 88 /* committed.xcnt_space */, ondisk.$m.getUn64(ondisk.$o + 96 /* builder.committed.xcnt */));
      builder.committed.xip = ondisk.builder.committed.xip;
    }
    ondisk.builder.committed.xip = null;
    // set catalog modifying transactions
    if (builder.catchange.xip) {
      pfree(typed(builder.catchange.xip, "u32"));
    }
    builder.$m.setUn64(builder.$o + 112 /* catchange.xcnt */, ondisk.$m.getUn64(ondisk.$o + 128 /* builder.catchange.xcnt */));
    builder.catchange.xip = ondisk.builder.catchange.xip;
    ondisk.builder.catchange.xip = null;
    // our snapshot is not interesting anymore, build a new one
    if (builder.snapshot !== null) {
      SnapBuildSnapDecRefcount(builder.snapshot);
    }
    builder.snapshot = SnapBuildBuildSnapshot(builder);
    SnapBuildSnapIncRefcount(builder.snapshot);
    ReorderBufferSetRestartPoint(builder.reorder, lsn);
    ereport(MyBackendType === B_BACKEND ? 14 : 15, $c, 1959, 'SnapBuildRestore')?.(errmsg("logical decoding found consistent point at %X/%08X", shr64(lsn, 32) >>> 0, lsn >>> 0), errdetail("Logical decoding will begin using saved snapshot."));
    return true;
  }
  if (ondisk.builder.committed.xip !== null) {
    pfree(typed(ondisk.builder.committed.xip, "u32"));
  }
  if (ondisk.builder.catchange.xip !== null) {
    pfree(typed(ondisk.builder.catchange.xip, "u32"));
  }
  return false;
}

/** Read the contents of the serialized snapshot to 'dest'. */
export function SnapBuildRestoreContents(fd: number, dest: any, size: number, path: Ptr): void {
  let readBytes: number = 0;
  pgstat_report_wait_start(WAIT_EVENT_SNAPBUILD_READ);
  readBytes = read(fd, dest, size) | 0;
  pgstat_report_wait_end();
  if (readBytes !== size) {
    const save_errno: number = errno;
    CloseTransientFile(fd);
    if (readBytes < 0) {
      set_errno(save_errno);
      throw ereport(21, $c, 1993, 'SnapBuildRestoreContents')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", path));
    } else {
      throw ereport(21, $c, 1998, 'SnapBuildRestoreContents')(errcode(16779816), errmsg("could not read file \"%s\": read %d of %zu", path, readBytes, size));
    }
  }
}

/**
 * Remove all serialized snapshots that are not required anymore because no
 * slot can need them. This doesn't actually have to run during a checkpoint,
 * but it's a convenient point to schedule this.
 *
 * NB: We run this during checkpoints even if logical decoding is disabled so
 * we cleanup old slots at some point after it got disabled.
 */
export function CheckPointSnapBuild(): void {
  let cutoff: XLogRecPtr = 0;
  let redo: XLogRecPtr = 0;
  let snap_dir: DIR = null;
  let snap_de: dirent = null;
  // We start off with a minimum of the last redo pointer. No new
  // replication slot will start before that, so that's a safe upper bound
  // for removal.
  redo = GetRedoRecPtr();
  // now check for the restart ptrs from existing slots
  cutoff = ReplicationSlotsComputeLogicalRestartLSN();
  // don't start earlier than the restart lsn
  if (redo < cutoff) {
    cutoff = redo;
  }
  snap_dir = AllocateDir($("pg_logical/snapshots"));
  const path = newBytes(1045);
  while ((snap_de = ReadDir(snap_dir, $("pg_logical/snapshots"))) !== null) {
    const hi = [0];
    const lo = [0];
    let lsn: XLogRecPtr = 0;
    let de_type: PGFileType = 0;
    if (strcmp(snap_de.d_name, $(".")) === 0 || strcmp(snap_de.d_name, $("..")) === 0) {
      continue;
    }
    pg_snprintf(path, 1045, "%s/%s", "pg_logical/snapshots", snap_de.d_name);
    de_type = get_dirent_type(path, snap_de, false, DEBUG1);
    if (de_type !== PGFILETYPE_ERROR && de_type !== PGFILETYPE_REG) {
      elog(14, $c, 2053, 'CheckPointSnapBuild')?.("only regular files expected: %s", path);
      continue;
    }
    // temporary filenames from SnapBuildSerialize() include the LSN and
    // everything but are postfixed by .$pid.tmp. We can just remove them
    // the same as other files because there can be none that are
    // currently being written that are older than cutoff.
    //
    // We just log a message if a file doesn't fit the pattern, it's
    // probably some editors lock/state file or similar...
    if (sscanf(snap_de.d_name, "%X-%X.snap", hi, lo) !== 2) {
      ereport(15, $c, 2068, 'CheckPointSnapBuild')?.(errmsg("could not parse file name \"%s\"", path));
      continue;
    }
    lsn = Number(BigInt.asUintN(64, BigInt(hi[0]) << 32n) | BigInt(lo[0]));
    // check whether we still need it
    if (lsn < cutoff || cutoff === 0) {
      elog(14, $c, 2078, 'CheckPointSnapBuild')?.("removing snapbuild snapshot %s", path);
      // It's not particularly harmful, though strange, if we can't
      // remove the file here. Don't prevent the checkpoint from
      // completing, that'd be a cure worse than the disease.
      if (unlink(path) < 0) {
        ereport(15, $c, 2087, 'CheckPointSnapBuild')?.(errcode_for_file_access(), errmsg("could not remove file \"%s\": %m", path));
        continue;
      }
    }
  }
  FreeDir(snap_dir);
}

/** Check if a logical snapshot at the specified point has been serialized. */
export function SnapBuildSnapshotExists(lsn: XLogRecPtr): boolean {
  let ret: number = 0;
  const path = newBytes(1024);
  pg_sprintf(path, "%s/%X-%X.snap", "pg_logical/snapshots", shr64(lsn, 32) >>> 0, lsn >>> 0);
  const stat_buf = new stat_();
  ret = stat(path, stat_buf);
  if (ret !== 0 && errno !== ENOENT) {
    throw ereport(21, $c, 2115, 'SnapBuildSnapshotExists')(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", path));
  }
  return ret === 0;
}

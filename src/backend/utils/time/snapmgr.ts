// snapmgr.c
//   PostgreSQL snapshot manager
//
// The following functions return an MVCC snapshot that can be used in tuple
// visibility checks:
//
// - GetTransactionSnapshot
// - GetLatestSnapshot
// - GetCatalogSnapshot
// - GetNonHistoricCatalogSnapshot
//
// Each of these functions returns a reference to a statically allocated
// snapshot.  The statically allocated snapshot is subject to change on any
// snapshot-related function call, and should not be used directly.  Instead,
// call PushActiveSnapshot() or RegisterSnapshot() to create a longer-lived
// copy and use that.
//
// We keep track of snapshots in two ways: those "registered" by resowner.c,
// and the "active snapshot" stack.  All snapshots in either of them live in
// persistent memory.  When a snapshot is no longer in any of these lists
// (tracked by separate refcounts on each snapshot), its memory can be freed.
//
// In addition to the above-mentioned MVCC snapshots, there are some special
// snapshots like SnapshotSelf, SnapshotAny, and "dirty" snapshots.  They can
// only be used in limited contexts and cannot be registered or pushed to the
// active stack.
//
// ActiveSnapshot stack
//
// Most visibility checks use the current "active snapshot" returned by
// GetActiveSnapshot().  When running normal queries, the active snapshot is
// set when query execution begins based on the transaction isolation level.
//
// The active snapshot is tracked in a stack so that the currently active one
// is at the top of the stack.  It mirrors the process call stack: whenever we
// recurse or switch context to fetch rows from a different portal for
// example, the appropriate snapshot is pushed to become the active snapshot,
// and popped on return.  Once upon a time, ActiveSnapshot was just a global
// variable that was saved and restored similar to CurrentMemoryContext, but
// nowadays it's managed as a separate data structure so that we can keep
// track of which snapshots are in use and reset MyProc->xmin when there is no
// active snapshot.
//
// However, there are a couple of exceptions where the active snapshot stack
// does not strictly mirror the call stack:
//
// - VACUUM and a few other utility commands manage their own transactions,
//   which take their own snapshots.  They are called with an active snapshot
//   set, like most utility commands, but they pop the active snapshot that
//   was pushed by the caller.  PortalRunUtility knows about the possibility
//   that the snapshot it pushed is no longer active on return.
//
// - When COMMIT or ROLLBACK is executed within a procedure or DO-block, the
//   active snapshot stack is destroyed, and re-established later when
//   subsequent statements in the procedure are executed.  There are many
//   limitations on when in-procedure COMMIT/ROLLBACK is allowed; one such
//   limitation is that all the snapshots on the active snapshot stack are
//   known to portals that are being executed, which makes it safe to reset
//   the stack.  See EnsurePortalSnapshotExists().
//
// Registered snapshots
//
// In addition to snapshots pushed to the active snapshot stack, a snapshot
// can be registered with a resource owner.
//
// The FirstXactSnapshot, if any, is treated a bit specially: we increment its
// regd_count and list it in RegisteredSnapshots, but this reference is not
// tracked by a resource owner. We used to use the TopTransactionResourceOwner
// to track this snapshot reference, but that introduces logical circularity
// and thus makes it impossible to clean up in a sane fashion.  It's better to
// handle this reference as an internally-tracked registration, so that this
// module is entirely lower-level than ResourceOwners.
//
// Likewise, any snapshots that have been exported by pg_export_snapshot
// have regd_count = 1 and are listed in RegisteredSnapshots, but are not
// tracked by any resource owner.
//
// Likewise, the CatalogSnapshot is listed in RegisteredSnapshots when it
// is valid, but is not tracked by any resource owner.
//
// The same is true for historic snapshots used during logical decoding,
// their lifetime is managed separately (as they live longer than one xact.c
// transaction).
//
// These arrangements let us reset MyProc->xmin when there are no snapshots
// referenced by this transaction, and advance it when the one with oldest
// Xmin is no longer referenced.  For simplicity however, only registered
// snapshots not active snapshots participate in tracking which one is oldest;
// we don't try to change MyProc->xmin except when the active-snapshot
// stack is empty.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/time/snapmgr.c
import { SubTransGetTopmostTransaction } from '../../access/transam/subtrans.ts';
import { GetCurrentCommandId, GetCurrentTransactionNestLevel, GetTopTransactionIdIfAny, IsInParallelMode, IsSubTransaction, XactIsoLevel, XactReadOnly, xactGetCommittedChildren } from '../../access/transam/xact.ts';
import { pairingheap_add, pairingheap_first, pairingheap_remove } from '../../lib/pairingheap.ts';
import { lappend } from '../../nodes/list.ts';
import { AllocateDir, AllocateFile, FreeDir, FreeFile, ReadDirExtended } from '../../storage/file/fd.ts';
import { GetMaxSnapshotSubxidCount, GetMaxSnapshotXidCount, GetSnapshotData, ProcArrayInstallImportedXmin, ProcArrayInstallRestoredXmin } from '../../storage/ipc/procarray.ts';
import { GetSerializableTransactionSnapshot, SetSerializableTransactionSnapshot } from '../../storage/lmgr/predicate.ts';
import { MyProc } from '../../storage/lmgr/proc.ts';
import { cstring_to_text } from '../adt/varlena.ts';
import { RelationHasSysCache, RelationInvalidatesSnapshotsOnly } from '../cache/syscache.ts';
import { errcode, errcode_for_file_access, errdetail, errdetail_plural, errmsg, errmsg_plural } from '../error/elog.ts';
import { MyDatabaseId, MyProcPid } from '../init/globals.ts';
import { InjectionPointRun } from '../misc/injection_point.ts';
import { TopTransactionContext, add_size, mul_size, pstrdup } from '../mmgr/mcxt.ts';
import { CurrentResourceOwner, ResourceOwnerEnlarge, ResourceOwnerForget, ResourceOwnerRemember } from '../resowner/resowner.ts';
import { appendStringInfo, initStringInfo } from '../../../common/stringinfo.ts';
import { FirstNormalTransactionId, InvalidTransactionId } from '../../../include/access/transam.ts';
import { TransactionIdFollows, TransactionIdFollowsOrEquals, TransactionIdPrecedes } from '../../../include/access/transam.inline.ts';
import { XACT_SERIALIZABLE } from '../../../include/access/xact.ts';
import { pairingheap } from '../../../include/lib/pairingheap.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { InvalidPid } from '../../../include/miscadmin.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length } from '../../../include/nodes/pg_list.inline.ts';
import { MAXPGPATH } from '../../../include/pg_config_manual.ts';
import { pg_lfind32 } from '../../../include/port/pg_lfind.inline.ts';
import { VirtualTransactionId } from '../../../include/storage/lock.ts';
import { ENOENT, stat_ } from '../../../include/system.ts';
import { LOG } from '../../../include/utils/elog.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { RELEASE_PRIO_SNAPSHOT_REFS, RESOURCE_RELEASE_AFTER_LOCKS, ResourceOwnerDesc } from '../../../include/utils/resowner.ts';
import { SNAPSHOT_ANY, SNAPSHOT_MVCC, SNAPSHOT_SELF, SNAPSHOT_TOAST, SnapshotData } from '../../../include/utils/snapshot.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, allocSome, arrAt, containerOf, copyAs, copyNumbers, elemAt, memOf, newBytes, numbers, offOf, ptrTo, rawAt, rawOf, refAt, struct, subArr } from '../../../runtime/c.ts';
import { DatumGetPointer } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { fstat, rename, unlink } from '../../../runtime/io.ts';
import { errno, strchr, strcmp, strlen, strncmp, strspn } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf, sscanf } from '../../../runtime/printf.ts';
import { fileno, fread, fwrite } from '../../../runtime/stdio.ts';
import { testing } from '../../../runtime/testing.ts';
import type { CommandId, TransactionId } from '../../../include/c.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { pairingheap_node } from '../../../include/lib/pairingheap.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { PGPROC } from '../../../include/storage/proc.ts';
import type { DIR, dirent } from '../../../include/system.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';
import type { HTAB } from '../../../runtime/hash.ts';
import type { FILE } from '../../../runtime/stdio.ts';

/**
 * Elements of the active snapshot stack.
 *
 * Each element here accounts for exactly one active_count on SnapshotData.
 *
 * NB: the code assumes that elements in this list are in non-increasing
 * order of as_level; also, the list must be NULL-terminated.
 */
export class ActiveSnapshotElt extends Struct {
  as_snap: SnapshotData = null;
  as_level: number = 0;
  as_next: ActiveSnapshotElt = null;
  $copy(s: any): void { this.as_snap = s.as_snap; this.as_level = s.as_level; this.as_next = s.as_next; }
  $clear(): void { this.as_snap = null; this.as_level = 0; this.as_next = null; }
  static at(p: ActiveSnapshotElt, i: number): ActiveSnapshotElt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["as_snap", 0, "ptr", 0], ["as_level", 8, "i32", 0], ["as_next", 16, "ptr", 0]];
}

/** Structure holding info about exported snapshot. */
export class ExportedSnapshot extends Struct {
  snapfile: Ptr = null;
  snapshot: SnapshotData = null;
  $copy(s: any): void { this.snapfile = s.snapfile; this.snapshot = s.snapshot; }
  $clear(): void { this.snapfile = null; this.snapshot = null; }
  static at(p: ExportedSnapshot, i: number): ExportedSnapshot { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["snapfile", 0, "ptr", 0], ["snapshot", 8, "ptr", 0]];
}

/**
 * Snapshot fields to be serialized.
 *
 * Only these fields need to be sent to the cooperating backend; the
 * remaining ones can (and must) be set by the receiver upon restore.
 */
export class SerializedSnapshotData extends Struct {
  xmin: TransactionId = 0;
  xmax: TransactionId = 0;
  xcnt: number = 0;
  subxcnt: number = 0;
  suboverflowed: boolean = false;
  takenDuringRecovery: boolean = false;
  curcid: CommandId = 0;
  $copy(s: any): void { this.xmin = s.xmin; this.xmax = s.xmax; this.xcnt = s.xcnt; this.subxcnt = s.subxcnt; this.suboverflowed = s.suboverflowed; this.takenDuringRecovery = s.takenDuringRecovery; this.curcid = s.curcid; }
  $clear(): void { this.xmin = 0; this.xmax = 0; this.xcnt = 0; this.subxcnt = 0; this.suboverflowed = false; this.takenDuringRecovery = false; this.curcid = 0; }
  static at(p: SerializedSnapshotData, i: number): SerializedSnapshotData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["xmin", 0, "u32", 0], ["xmax", 4, "u32", 0], ["xcnt", 8, "u32", 0], ["subxcnt", 12, "i32", 0], ["suboverflowed", 16, "bool", 0], ["takenDuringRecovery", 17, "bool", 0], ["curcid", 20, "u32", 0]];
}

/** For error reports. */
const $c = 'snapmgr.c';

// CurrentSnapshot points to the only snapshot taken in transaction-snapshot
// mode, and to the latest one taken in a read-committed transaction.
// SecondarySnapshot is a snapshot that's always up-to-date as of the current
// instant, even in transaction-snapshot mode.  It should only be used for
// special-purpose code (say, RI checking.)  CatalogSnapshot points to an
// MVCC snapshot intended to be used for catalog scans; we must invalidate it
// whenever a system catalog change occurs.
//
// These SnapshotData structs are static to simplify memory allocation
// (see the hack in GetSnapshotData to avoid repeated malloc/free).
export const CurrentSnapshotData: SnapshotData = struct(SnapshotData, { snapshot_type: SNAPSHOT_MVCC });
export const SecondarySnapshotData: SnapshotData = struct(SnapshotData, { snapshot_type: SNAPSHOT_MVCC });
export const CatalogSnapshotData: SnapshotData = struct(SnapshotData, { snapshot_type: SNAPSHOT_MVCC });
export const SnapshotSelfData: SnapshotData = struct(SnapshotData, { snapshot_type: SNAPSHOT_SELF });
export const SnapshotAnyData: SnapshotData = struct(SnapshotData, { snapshot_type: SNAPSHOT_ANY });
export const SnapshotToastData: SnapshotData = struct(SnapshotData, { snapshot_type: SNAPSHOT_TOAST });

// Pointers to valid snapshots
export let CurrentSnapshot: SnapshotData = null;
export function set_CurrentSnapshot(v: SnapshotData): SnapshotData { return (CurrentSnapshot = v); }

export let SecondarySnapshot: SnapshotData = null;
export function set_SecondarySnapshot(v: SnapshotData): SnapshotData { return (SecondarySnapshot = v); }

export let CatalogSnapshot: SnapshotData = null;
export function set_CatalogSnapshot(v: SnapshotData): SnapshotData { return (CatalogSnapshot = v); }

export let HistoricSnapshot: SnapshotData = null;
export function set_HistoricSnapshot(v: SnapshotData): SnapshotData { return (HistoricSnapshot = v); }

// These are updated by GetSnapshotData.  We initialize them this way
// for the convenience of TransactionIdIsInProgress: even in bootstrap
// mode, we don't want it to say that BootstrapTransactionId is in progress.
export let TransactionXmin: TransactionId = FirstNormalTransactionId;
export function set_TransactionXmin(v: TransactionId): TransactionId { return (TransactionXmin = v); }

export let RecentXmin: TransactionId = FirstNormalTransactionId;
export function set_RecentXmin(v: TransactionId): TransactionId { return (RecentXmin = v); }

// (table, ctid) => (cmin, cmax) mapping during timetravel
export let HistoricTupleCidHash: HTAB = null;
export function set_HistoricTupleCidHash(v: HTAB): HTAB { return (HistoricTupleCidHash = v); }

// Elements of the active snapshot stack.
//
// Each element here accounts for exactly one active_count on SnapshotData.
//
// NB: the code assumes that elements in this list are in non-increasing
// order of as_level; also, the list must be NULL-terminated.
// Top of the stack of active snapshots
export let ActiveSnapshot: ActiveSnapshotElt = null;
export function set_ActiveSnapshot(v: ActiveSnapshotElt): ActiveSnapshotElt { return (ActiveSnapshot = v); }

// Currently registered Snapshots.  Ordered in a heap by xmin, so that we can
// quickly find the one with lowest xmin, to advance our MyProc->xmin.
export const RegisteredSnapshots: pairingheap = struct(pairingheap, { ph_compare: xmin_cmp, ph_arg: null, ph_root: null });

// first GetTransactionSnapshot call in a transaction?
export let FirstSnapshotSet: boolean = false;
export function set_FirstSnapshotSet(v: boolean): boolean { return (FirstSnapshotSet = v); }

// Remember the serializable transaction snapshot, if any.  We cannot trust
// FirstSnapshotSet in combination with IsolationUsesXactSnapshot(), because
// GUC may be reset before us, changing the value of IsolationUsesXactSnapshot.
export let FirstXactSnapshot: SnapshotData = null;
export function set_FirstXactSnapshot(v: SnapshotData): SnapshotData { return (FirstXactSnapshot = v); }

// Define pathname of exported-snapshot files
// Structure holding info about exported snapshot.
// Current xact's exported snapshots (a list of ExportedSnapshot structs)
export let exportedSnapshots: List = null;
export function set_exportedSnapshots(v: List): List { return (exportedSnapshots = v); }

// Prototypes for local functions
// ResourceOwner callbacks to track snapshot references
export const snapshot_resowner_desc: ResourceOwnerDesc = struct(ResourceOwnerDesc, { name: $("snapshot reference"), release_phase: RESOURCE_RELEASE_AFTER_LOCKS, release_priority: RELEASE_PRIO_SNAPSHOT_REFS, ReleaseResource: ResOwnerReleaseSnapshot, DebugPrint: null });

// the default message is fine

/** Convenience wrappers over ResourceOwnerRemember/Forget */
export function ResourceOwnerRememberSnapshot(owner: ResourceOwnerData, snap: SnapshotData): void {
  ResourceOwnerRemember(owner, snap ?? 0, snapshot_resowner_desc);
}

export function ResourceOwnerForgetSnapshot(owner: ResourceOwnerData, snap: SnapshotData): void {
  ResourceOwnerForget(owner, snap ?? 0, snapshot_resowner_desc);
}

// Snapshot fields to be serialized.
//
// Only these fields need to be sent to the cooperating backend; the
// remaining ones can (and must) be set by the receiver upon restore.

/**
 * GetTransactionSnapshot
 *   Get the appropriate snapshot for a new query in a transaction.
 *
 * Note that the return value points at static storage that will be modified
 * by future calls and by CommandCounterIncrement().  Callers must call
 * RegisterSnapshot or PushActiveSnapshot on the returned snap before doing
 * any other non-trivial work that could invalidate it.
 */
export function GetTransactionSnapshot(): SnapshotData {
  // Return historic snapshot if doing logical decoding.
  //
  // Historic snapshots are only usable for catalog access, not for
  // general-purpose queries.  The caller is responsible for ensuring that
  // the snapshot is used correctly! (PostgreSQL code never calls this
  // during logical decoding, but extensions can do it.)
  if (HistoricSnapshotActive()) {
    // We'll never need a non-historic transaction snapshot in this
    // (sub-)transaction, so there's no need to be careful to set one up
    // for later calls to GetTransactionSnapshot().
    return HistoricSnapshot;
  }
  // First call in transaction?
  if (!FirstSnapshotSet) {
    // Don't allow catalog snapshot to be older than xact snapshot.  Must
    // do this first to allow the empty-heap Assert to succeed.
    InvalidateCatalogSnapshot();
    if (IsInParallelMode()) {
      throw elog(21, $c, 306, 'GetTransactionSnapshot')("cannot take query snapshot during a parallel operation");
    }
    // In transaction-snapshot mode, the first snapshot must live until
    // end of xact regardless of what the caller does with it, so we must
    // make a copy of it rather than returning CurrentSnapshotData
    // directly.  Furthermore, if we're running in serializable mode,
    // predicate.c needs to wrap the snapshot fetch in its own processing.
    if (XactIsoLevel >= 2) {
      // First, create the snapshot in CurrentSnapshotData
      if (XactIsoLevel === 3) {
        CurrentSnapshot = GetSerializableTransactionSnapshot(CurrentSnapshotData);
      } else {
        CurrentSnapshot = GetSnapshotData(CurrentSnapshotData);
      }
      // Make a saved copy
      CurrentSnapshot = CopySnapshot(CurrentSnapshot);
      FirstXactSnapshot = CurrentSnapshot;
      // Mark it as "registered" in FirstXactSnapshot
      FirstXactSnapshot.regd_count = (FirstXactSnapshot.regd_count + 1) >>> 0;
      pairingheap_add(RegisteredSnapshots, FirstXactSnapshot.ph_node);
    } else {
      CurrentSnapshot = GetSnapshotData(CurrentSnapshotData);
    }
    FirstSnapshotSet = true;
    return CurrentSnapshot;
  }
  if (XactIsoLevel >= 2) {
    return CurrentSnapshot;
  }
  // Don't allow catalog snapshot to be older than xact snapshot.
  InvalidateCatalogSnapshot();
  CurrentSnapshot = GetSnapshotData(CurrentSnapshotData);
  return CurrentSnapshot;
}

/**
 * GetLatestSnapshot
 *   Get a snapshot that is up-to-date as of the current instant,
 *   even if we are executing in transaction-snapshot mode.
 */
export function GetLatestSnapshot(): SnapshotData {
  // We might be able to relax this, but nothing that could otherwise work
  // needs it.
  if (IsInParallelMode()) {
    throw elog(21, $c, 361, 'GetLatestSnapshot')("cannot update SecondarySnapshot during a parallel operation");
  }
  // So far there are no cases requiring support for GetLatestSnapshot()
  // during logical decoding, but it wouldn't be hard to add if required.
  // If first call in transaction, go ahead and set the xact snapshot
  if (!FirstSnapshotSet) {
    return GetTransactionSnapshot();
  }
  SecondarySnapshot = GetSnapshotData(SecondarySnapshotData);
  return SecondarySnapshot;
}

/**
 * GetCatalogSnapshot
 *   Get a snapshot that is sufficiently up-to-date for scan of the
 *   system catalog with the specified OID.
 */
export function GetCatalogSnapshot(relid: Oid): SnapshotData {
  // Return historic snapshot while we're doing logical decoding, so we can
  // see the appropriate state of the catalog.
  //
  // This is the primary reason for needing to reset the system caches after
  // finishing decoding.
  if (HistoricSnapshotActive()) {
    return HistoricSnapshot;
  }
  return GetNonHistoricCatalogSnapshot(relid);
}

/**
 * GetNonHistoricCatalogSnapshot
 *   Get a snapshot that is sufficiently up-to-date for scan of the system
 *   catalog with the specified OID, even while historic snapshots are set
 *   up.
 */
export function GetNonHistoricCatalogSnapshot(relid: Oid): SnapshotData {
  // If the caller is trying to scan a relation that has no syscache, no
  // catcache invalidations will be sent when it is updated.  For a few key
  // relations, snapshot invalidations are sent instead.  If we're trying to
  // scan a relation for which neither catcache nor snapshot invalidations
  // are sent, we must refresh the snapshot every time.
  if (CatalogSnapshot !== null && !RelationInvalidatesSnapshotsOnly(relid) && !RelationHasSysCache(relid)) {
    InvalidateCatalogSnapshot();
  }
  if (CatalogSnapshot === null) {
    // Get new snapshot.
    CatalogSnapshot = GetSnapshotData(CatalogSnapshotData);
    // Make sure the catalog snapshot will be accounted for in decisions
    // about advancing PGPROC->xmin.  We could apply RegisterSnapshot, but
    // that would result in making a physical copy, which is overkill; and
    // it would also create a dependency on some resource owner, which we
    // do not want for reasons explained at the head of this file. Instead
    // just shove the CatalogSnapshot into the pairing heap manually. This
    // has to be reversed in InvalidateCatalogSnapshot, of course.
    //
    // NB: it had better be impossible for this to throw error, since the
    // CatalogSnapshot pointer is already valid.
    pairingheap_add(RegisteredSnapshots, CatalogSnapshot.ph_node);
  }
  return CatalogSnapshot;
}

/**
 * InvalidateCatalogSnapshot
 *   Mark the current catalog snapshot, if any, as invalid
 *
 * We could change this API to allow the caller to provide more fine-grained
 * invalidation details, so that a change to relation A wouldn't prevent us
 * from using our cached snapshot to scan relation B, but so far there's no
 * evidence that the CPU cycles we spent tracking such fine details would be
 * well-spent.
 */
export function InvalidateCatalogSnapshot(): void {
  if (CatalogSnapshot) {
    pairingheap_remove(RegisteredSnapshots, CatalogSnapshot.ph_node);
    CatalogSnapshot = null;
    SnapshotResetXmin();
    if (testing) {
      InjectionPointRun($("invalidate-catalog-snapshot-end"), null);
    }
  }
}

/**
 * InvalidateCatalogSnapshotConditionally
 *   Drop catalog snapshot if it's the only one we have
 *
 * This is called when we are about to wait for client input, so we don't
 * want to continue holding the catalog snapshot if it might mean that the
 * global xmin horizon can't advance.  However, if there are other snapshots
 * still active or registered, the catalog snapshot isn't likely to be the
 * oldest one, so we might as well keep it.
 */
export function InvalidateCatalogSnapshotConditionally(): void {
  if (CatalogSnapshot !== null && ActiveSnapshot === null && (RegisteredSnapshots.ph_root !== null && RegisteredSnapshots.ph_root.first_child === null)) {
    InvalidateCatalogSnapshot();
  }
}

/**
 * SnapshotSetCommandId
 *   Propagate CommandCounterIncrement into the static snapshots, if set
 */
export function SnapshotSetCommandId(curcid: CommandId): void {
  if (!FirstSnapshotSet) {
    return;
  }
  if (CurrentSnapshot) {
    CurrentSnapshot.curcid = curcid;
  }
  if (SecondarySnapshot) {
    SecondarySnapshot.curcid = curcid;
  }
  // Should we do the same with CatalogSnapshot?
}

/**
 * SetTransactionSnapshot
 *   Set the transaction's snapshot from an imported MVCC snapshot.
 *
 * Note that this is very closely tied to GetTransactionSnapshot --- it
 * must take care of all the same considerations as the first-snapshot case
 * in GetTransactionSnapshot.
 */
export function SetTransactionSnapshot(sourcesnap: SnapshotData, sourcevxid: VirtualTransactionId, sourcepid: number, sourceproc: PGPROC): void {
  // Caller should have checked this already
  // Better do this to ensure following Assert succeeds.
  InvalidateCatalogSnapshot();
  // Even though we are not going to use the snapshot it computes, we must
  // call GetSnapshotData, for two reasons: (1) to be sure that
  // CurrentSnapshotData's XID arrays have been allocated, and (2) to update
  // the state for GlobalVis*.
  CurrentSnapshot = GetSnapshotData(CurrentSnapshotData);
  // Now copy appropriate fields from the source snapshot.
  CurrentSnapshot.xmin = sourcesnap.xmin;
  CurrentSnapshot.xmax = sourcesnap.xmax;
  CurrentSnapshot.xcnt = sourcesnap.xcnt;
  if (sourcesnap.xcnt > 0) {
    copyNumbers(CurrentSnapshot.xip, 0, sourcesnap.xip, 0, "u32", sourcesnap.xcnt * 4);
  }
  CurrentSnapshot.subxcnt = sourcesnap.subxcnt;
  if (sourcesnap.subxcnt > 0) {
    copyNumbers(CurrentSnapshot.subxip, 0, sourcesnap.subxip, 0, "u32", sourcesnap.subxcnt * 4);
  }
  CurrentSnapshot.suboverflowed = sourcesnap.suboverflowed;
  CurrentSnapshot.takenDuringRecovery = sourcesnap.takenDuringRecovery;
  // NB: curcid should NOT be copied, it's a local matter
  CurrentSnapshot.snapXactCompletionCount = 0n;
  // Now we have to fix what GetSnapshotData did with MyProc->xmin and
  // TransactionXmin.  There is a race condition: to make sure we are not
  // causing the global xmin to go backwards, we have to test that the
  // source transaction is still running, and that has to be done
  // atomically. So let procarray.c do it.
  //
  // Note: in serializable mode, predicate.c will do this a second time. It
  // doesn't seem worth contorting the logic here to avoid two calls,
  // especially since it's not clear that predicate.c *must* do this.
  if (sourceproc !== null) {
    if (!ProcArrayInstallRestoredXmin(CurrentSnapshot.xmin, sourceproc)) {
      throw ereport(21, $c, 567, 'SetTransactionSnapshot')(errcode(325), errmsg("could not import the requested snapshot"), errdetail("The source transaction is not running anymore."));
    }
  } else if (!ProcArrayInstallImportedXmin(CurrentSnapshot.xmin, sourcevxid)) {
    throw ereport(21, $c, 573, 'SetTransactionSnapshot')(errcode(325), errmsg("could not import the requested snapshot"), errdetail("The source process with PID %d is not running anymore.", sourcepid));
  }
  // In transaction-snapshot mode, the first snapshot must live until end of
  // xact, so we must make a copy of it.  Furthermore, if we're running in
  // serializable mode, predicate.c needs to do its own processing.
  if (XactIsoLevel >= 2) {
    if (XactIsoLevel === 3) {
      SetSerializableTransactionSnapshot(CurrentSnapshot, sourcevxid, sourcepid);
    }
    // Make a saved copy
    CurrentSnapshot = CopySnapshot(CurrentSnapshot);
    FirstXactSnapshot = CurrentSnapshot;
    // Mark it as "registered" in FirstXactSnapshot
    FirstXactSnapshot.regd_count = (FirstXactSnapshot.regd_count + 1) >>> 0;
    pairingheap_add(RegisteredSnapshots, FirstXactSnapshot.ph_node);
  }
  FirstSnapshotSet = true;
}

/**
 * CopySnapshot
 *   Copy the given snapshot.
 *
 * The copy is palloc'd in TopTransactionContext and has initial refcounts set
 * to 0.  The returned snapshot has the copied flag set.
 */
export function CopySnapshot(snapshot: SnapshotData): SnapshotData {
  let newsnap: SnapshotData = null;
  let subxipoff: number = 0;
  let size: number = 0;
  // We allocate any XID arrays needed in the same palloc block.
  size = subxipoff = SnapshotData.$size + snapshot.xcnt * 4;
  if (snapshot.subxcnt > 0) {
    size += snapshot.subxcnt * 4;
  }
  newsnap = allocSome(SnapshotData, size);
  newsnap.$set(snapshot);
  newsnap.regd_count = 0;
  newsnap.active_count = 0;
  newsnap.copied = true;
  newsnap.snapXactCompletionCount = 0n;
  // setup XID array
  if (snapshot.xcnt > 0) {
    newsnap.xip = arrAt(rawAt(newsnap, 1), "u32");
    copyNumbers(newsnap.xip, 0, snapshot.xip, 0, "u32", snapshot.xcnt * 4);
  } else {
    newsnap.xip = null;
  }
  // Setup subXID array. Don't bother to copy it if it had overflowed,
  // though, because it's not used anywhere in that case. Except if it's a
  // snapshot taken during recovery; all the top-level XIDs are in subxip as
  // well in that case, so we mustn't lose them.
  if (snapshot.subxcnt > 0 && (!snapshot.suboverflowed || snapshot.takenDuringRecovery)) {
    newsnap.subxip = arrAt(rawOf(newsnap).$add(subxipoff), "u32");
    copyNumbers(newsnap.subxip, 0, snapshot.subxip, 0, "u32", snapshot.subxcnt * 4);
  } else {
    newsnap.subxip = null;
  }
  return newsnap;
}

/**
 * FreeSnapshot
 *   Free the memory associated with a snapshot.
 */
export function FreeSnapshot(snapshot: SnapshotData): void {
  pfree(snapshot);
}

/**
 * PushActiveSnapshot
 *   Set the given snapshot as the current active snapshot
 *
 * If the passed snapshot is a statically-allocated one, or it is possibly
 * subject to a future command counter update, create a new long-lived copy
 * with active refcount=1.  Otherwise, only increment the refcount.
 */
export function PushActiveSnapshot(snapshot: SnapshotData): void {
  PushActiveSnapshotWithLevel(snapshot, GetCurrentTransactionNestLevel());
}

/**
 * PushActiveSnapshotWithLevel
 *   Set the given snapshot as the current active snapshot
 *
 * Same as PushActiveSnapshot except that caller can specify the
 * transaction nesting level that "owns" the snapshot.  This level
 * must not be deeper than the current top of the snapshot stack.
 */
export function PushActiveSnapshotWithLevel(snapshot: SnapshotData, snap_level: number): void {
  let newactive: ActiveSnapshotElt = null;
  newactive = new ActiveSnapshotElt();
  // Checking SecondarySnapshot is probably useless here, but it seems
  // better to be sure.
  if (snapshot === CurrentSnapshot || snapshot === SecondarySnapshot || !snapshot.copied) {
    newactive.as_snap = CopySnapshot(snapshot);
  } else {
    newactive.as_snap = snapshot;
  }
  newactive.as_next = ActiveSnapshot;
  newactive.as_level = snap_level;
  newactive.as_snap.active_count = (newactive.as_snap.active_count + 1) >>> 0;
  ActiveSnapshot = newactive;
}

/**
 * PushCopiedSnapshot
 *   As above, except forcibly copy the presented snapshot.
 *
 * This should be used when the ActiveSnapshot has to be modifiable, for
 * example if the caller intends to call UpdateActiveSnapshotCommandId.
 * The new snapshot will be released when popped from the stack.
 */
export function PushCopiedSnapshot(snapshot: SnapshotData): void {
  PushActiveSnapshot(CopySnapshot(snapshot));
}

/**
 * UpdateActiveSnapshotCommandId
 *
 * Update the current CID of the active snapshot.  This can only be applied
 * to a snapshot that is not referenced elsewhere.
 */
export function UpdateActiveSnapshotCommandId(): void {
  let save_curcid: CommandId = 0;
  let curcid: CommandId = 0;
  // Don't allow modification of the active snapshot during parallel
  // operation.  We share the snapshot to worker backends at the beginning
  // of parallel operation, so any change to the snapshot can lead to
  // inconsistencies.  We have other defenses against
  // CommandCounterIncrement, but there are a few places that call this
  // directly, so we put an additional guard here.
  save_curcid = ActiveSnapshot.as_snap.curcid;
  curcid = GetCurrentCommandId(false);
  if (IsInParallelMode() && save_curcid !== curcid) {
    throw elog(21, $c, 764, 'UpdateActiveSnapshotCommandId')("cannot modify commandid in active snapshot during a parallel operation");
  }
  ActiveSnapshot.as_snap.curcid = curcid;
}

/**
 * PopActiveSnapshot
 *
 * Remove the topmost snapshot from the active snapshot stack, decrementing the
 * reference count, and free it if this was the last reference.
 */
export function PopActiveSnapshot(): void {
  let newstack: ActiveSnapshotElt = null;
  newstack = ActiveSnapshot.as_next;
  ActiveSnapshot.as_snap.active_count = (ActiveSnapshot.as_snap.active_count - 1) >>> 0;
  if (ActiveSnapshot.as_snap.active_count === 0 && ActiveSnapshot.as_snap.regd_count === 0) {
    FreeSnapshot(ActiveSnapshot.as_snap);
  }
  pfree(ActiveSnapshot);
  ActiveSnapshot = newstack;
  SnapshotResetXmin();
}

/**
 * GetActiveSnapshot
 *   Return the topmost snapshot in the Active stack.
 */
export function GetActiveSnapshot(): SnapshotData {
  return ActiveSnapshot.as_snap;
}

/**
 * ActiveSnapshotSet
 *   Return whether there is at least one snapshot in the Active stack
 */
export function ActiveSnapshotSet(): boolean {
  return ActiveSnapshot !== null;
}

/**
 * RegisterSnapshot
 *   Register a snapshot as being in use by the current resource owner
 *
 * If InvalidSnapshot is passed, it is not registered.
 */
export function RegisterSnapshot(snapshot: SnapshotData): SnapshotData {
  if (snapshot === null) {
    return null;
  }
  return RegisterSnapshotOnOwner(snapshot, CurrentResourceOwner);
}

/**
 * RegisterSnapshotOnOwner
 *   As above, but use the specified resource owner
 */
export function RegisterSnapshotOnOwner(snapshot: SnapshotData, owner: ResourceOwnerData): SnapshotData {
  let snap: SnapshotData = null;
  if (snapshot === null) {
    return null;
  }
  // Static snapshot?  Create a persistent copy
  snap = snapshot.copied ? snapshot : CopySnapshot(snapshot);
  // and tell resowner.c about it
  ResourceOwnerEnlarge(owner);
  snap.regd_count = (snap.regd_count + 1) >>> 0;
  ResourceOwnerRememberSnapshot(owner, snap);
  if (snap.regd_count === 1) {
    pairingheap_add(RegisteredSnapshots, snap.ph_node);
  }
  return snap;
}

/**
 * UnregisterSnapshot
 *
 * Decrement the reference count of a snapshot, remove the corresponding
 * reference from CurrentResourceOwner, and free the snapshot if no more
 * references remain.
 */
export function UnregisterSnapshot(snapshot: SnapshotData): void {
  if (snapshot === null) {
    return;
  }
  UnregisterSnapshotFromOwner(snapshot, CurrentResourceOwner);
}

/**
 * UnregisterSnapshotFromOwner
 *   As above, but use the specified resource owner
 */
export function UnregisterSnapshotFromOwner(snapshot: SnapshotData, owner: ResourceOwnerData): void {
  if (snapshot === null) {
    return;
  }
  ResourceOwnerForgetSnapshot(owner, snapshot);
  UnregisterSnapshotNoOwner(snapshot);
}

export function UnregisterSnapshotNoOwner(snapshot: SnapshotData): void {
  snapshot.regd_count = (snapshot.regd_count - 1) >>> 0;
  if (snapshot.regd_count === 0) {
    pairingheap_remove(RegisteredSnapshots, snapshot.ph_node);
  }
  if (snapshot.regd_count === 0 && snapshot.active_count === 0) {
    FreeSnapshot(snapshot);
    SnapshotResetXmin();
  }
}

/**
 * Comparison function for RegisteredSnapshots heap.  Snapshots are ordered
 * by xmin, so that the snapshot with smallest xmin is at the top.
 */
export function xmin_cmp(a: pairingheap_node, b: pairingheap_node, arg: any): number {
  const asnap: SnapshotData = containerOf(a, SnapshotData, 72);
  const bsnap: SnapshotData = containerOf(b, SnapshotData, 72);
  if (TransactionIdPrecedes(asnap.xmin, bsnap.xmin)) {
    return 1;
  } else if (TransactionIdFollows(asnap.xmin, bsnap.xmin)) {
    return -1;
  } else {
    return 0;
  }
}

/**
 * SnapshotResetXmin
 *
 * If there are no more snapshots, we can reset our PGPROC->xmin to
 * InvalidTransactionId. Note we can do this without locking because we assume
 * that storing an Xid is atomic.
 *
 * Even if there are some remaining snapshots, we may be able to advance our
 * PGPROC->xmin to some degree.  This typically happens when a portal is
 * dropped.  For efficiency, we only consider recomputing PGPROC->xmin when
 * the active snapshot stack is empty; this allows us not to need to track
 * which active snapshot is oldest.
 */
export function SnapshotResetXmin(): void {
  let minSnapshot: SnapshotData = null;
  if (ActiveSnapshot !== null) {
    return;
  }
  if (RegisteredSnapshots.ph_root === null) {
    MyProc.xmin = TransactionXmin = InvalidTransactionId;
    return;
  }
  minSnapshot = containerOf(pairingheap_first(RegisteredSnapshots), SnapshotData, 72);
  if (TransactionIdPrecedes(MyProc.xmin, minSnapshot.xmin)) {
    MyProc.xmin = TransactionXmin = minSnapshot.xmin;
  }
}

/** AtSubCommit_Snapshot */
export function AtSubCommit_Snapshot(level: number): void {
  let active: ActiveSnapshotElt = null;
  // Relabel the active snapshots set in this subtransaction as though they
  // are owned by the parent subxact.
  for (active = ActiveSnapshot; active !== null; active = active.as_next) {
    if (active.as_level < level) {
      break;
    }
    active.as_level = level - 1;
  }
}

/**
 * AtSubAbort_Snapshot
 *   Clean up snapshots after a subtransaction abort
 */
export function AtSubAbort_Snapshot(level: number): void {
  // Forget the active snapshots set by this subtransaction
  while (ActiveSnapshot !== null && ActiveSnapshot.as_level >= level) {
    let next: ActiveSnapshotElt = null;
    next = ActiveSnapshot.as_next;
    // Decrement the snapshot's active count.  If it's still registered or
    // marked as active by an outer subtransaction, we can't free it yet.
    ActiveSnapshot.as_snap.active_count = (ActiveSnapshot.as_snap.active_count - 1) >>> 0;
    if (ActiveSnapshot.as_snap.active_count === 0 && ActiveSnapshot.as_snap.regd_count === 0) {
      FreeSnapshot(ActiveSnapshot.as_snap);
    }
    // and free the stack element
    pfree(ActiveSnapshot);
    ActiveSnapshot = next;
  }
  SnapshotResetXmin();
}

/**
 * AtEOXact_Snapshot
 *   Snapshot manager's cleanup function for end of transaction
 */
export function AtEOXact_Snapshot(isCommit: boolean, resetXmin: boolean): void {
  // In transaction-snapshot mode we must release our privately-managed
  // reference to the transaction snapshot.  We must remove it from
  // RegisteredSnapshots to keep the check below happy.  But we don't bother
  // to do FreeSnapshot, for two reasons: the memory will go away with
  // TopTransactionContext anyway, and if someone has left the snapshot
  // stacked as active, we don't want the code below to be chasing through a
  // dangling pointer.
  if (FirstXactSnapshot !== null) {
    pairingheap_remove(RegisteredSnapshots, FirstXactSnapshot.ph_node);
  }
  FirstXactSnapshot = null;
  // If we exported any snapshots, clean them up.
  if (exportedSnapshots !== null) {
    let lc: ListCell = null;
    // Get rid of the files.  Unlink failure is only a WARNING because (1)
    // it's too late to abort the transaction, and (2) leaving a leaked
    // file around has little real consequence anyway.
    //
    // We also need to remove the snapshots from RegisteredSnapshots to
    // prevent a warning below.
    //
    // As with the FirstXactSnapshot, we don't need to free resources of
    // the snapshot itself as it will go away with the memory context.
    for (let lc__state = { l: exportedSnapshots, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const esnap: ExportedSnapshot = lc.ptr_value;
      if (unlink(esnap.snapfile)) {
        elog(19, $c, 1058, 'AtEOXact_Snapshot')?.("could not unlink file \"%s\": %m", esnap.snapfile);
      }
      pairingheap_remove(RegisteredSnapshots, esnap.snapshot.ph_node);
    }
    exportedSnapshots = null;
  }
  // Drop catalog snapshot if any
  InvalidateCatalogSnapshot();
  // On commit, complain about leftover snapshots
  if (isCommit) {
    let active: ActiveSnapshotElt = null;
    if (RegisteredSnapshots.ph_root !== null) {
      elog(19, $c, 1077, 'AtEOXact_Snapshot')?.("registered snapshots seem to remain after cleanup");
    }
    // complain about unpopped active snapshots
    for (active = ActiveSnapshot; active !== null; active = active.as_next) {
      elog(19, $c, 1081, 'AtEOXact_Snapshot')?.("snapshot %p still active", active);
    }
  }
  // And reset our state.  We don't need to free the memory explicitly --
  // it'll go away with TopTransactionContext.
  ActiveSnapshot = null;
  RegisteredSnapshots.ph_root = null;
  CurrentSnapshot = null;
  SecondarySnapshot = null;
  FirstSnapshotSet = false;
  // During normal commit processing, we call ProcArrayEndTransaction() to
  // reset the MyProc->xmin. That call happens prior to the call to
  // AtEOXact_Snapshot(), so we need not touch xmin here at all.
  if (resetXmin) {
    SnapshotResetXmin();
  }
}

/**
 * ExportSnapshot
 *   Export the snapshot to a file so that other backends can import it.
 *   Returns the token (the file name) that can be used to import this
 *   snapshot.
 */
export function ExportSnapshot(snapshot: SnapshotData): Ptr {
  let topXid: TransactionId = 0;
  const children = [null] as Arr<Arr<TransactionId>>;
  let esnap: ExportedSnapshot = null;
  let nsubxids: number = 0;
  let nchildren: number = 0;
  let addTopXid: number = 0;
  let suboverflowed: boolean = false;
  let f: FILE = null;
  let i: number = 0;
  let oldcxt: MemoryContextData = null;
  // It's tempting to call RequireTransactionBlock here, since it's not very
  // useful to export a snapshot that will disappear immediately afterwards.
  // However, we haven't got enough information to do that, since we don't
  // know if we're at top level or not.  For example, we could be inside a
  // plpgsql function that is going to fire off other transactions via
  // dblink.  Rather than disallow perfectly legitimate usages, don't make a
  // check.
  //
  // Also note that we don't make any restriction on the transaction's
  // isolation level; however, importers must check the level if they are
  // serializable.
  // Get our transaction ID if there is one, to include in the snapshot.
  topXid = GetTopTransactionIdIfAny();
  // We cannot export a snapshot from a subtransaction because there's no
  // easy way for importers to verify that the same subtransaction is still
  // running.
  if (IsSubTransaction()) {
    throw ereport(21, $c, 1156, 'ExportSnapshot')(errcode(16777538), errmsg("cannot export a snapshot from a subtransaction"));
  }
  // We do however allow previous committed subtransactions to exist.
  // Importers of the snapshot must see them as still running, so get their
  // XIDs to add them to the snapshot.
  nchildren = xactGetCommittedChildren(children);
  // We export a recovery snapshot's subxip whole (see below), so refuse an
  // export that no importer will accept.  This rare edge case only happens
  // when a snapshot taken during recovery is imported after its standby is
  // promoted, the importing transaction subcommits many subtransactions,
  // and then attempts to export the same snapshot a second time.
  if (snapshot.takenDuringRecovery && snapshot.subxcnt + nchildren > GetMaxSnapshotSubxidCount()) {
    throw ereport(21, $c, 1176, 'ExportSnapshot')(errcode(261), errmsg_plural($("cannot export snapshot with %d running transaction ID"), $("cannot export snapshot with %d running transaction IDs"), snapshot.subxcnt + nchildren, snapshot.subxcnt + nchildren), errdetail_plural($("A snapshot taken during recovery is exported with every transaction ID that it treats as running, and at most %d can be stored."), $("A snapshot taken during recovery is exported with every transaction ID that it treats as running, and at most %d can be stored."), GetMaxSnapshotSubxidCount(), GetMaxSnapshotSubxidCount()));
  }
  const path = newBytes(1024);
  // The singular and plural strings below are identical in English but
  // could differ in translations.
  // Generate file path for the snapshot.  We start numbering of snapshots
  // inside the transaction from 1.
  pg_snprintf(path, 1024, "pg_snapshots/%08X-%08X-%d", MyProc.$m.getI32(MyProc.$o + 52 /* vxid.procNumber */), MyProc.$m.getU32(MyProc.$o + 56 /* vxid.lxid */), list_length(exportedSnapshots) + 1);
  // Copy the snapshot into TopTransactionContext, add it to the
  // exportedSnapshots list, and mark it pseudo-registered.  We do this to
  // ensure that the snapshot's xmin is honored for the rest of the
  // transaction.
  snapshot = CopySnapshot(snapshot);
  oldcxt = MemoryContextSwitchTo(TopTransactionContext);
  esnap = new ExportedSnapshot();
  esnap.snapfile = pstrdup(path);
  esnap.snapshot = snapshot;
  exportedSnapshots = lappend(exportedSnapshots, esnap);
  MemoryContextSwitchTo(oldcxt);
  snapshot.regd_count = (snapshot.regd_count + 1) >>> 0;
  pairingheap_add(RegisteredSnapshots, snapshot.ph_node);
  const buf = new StringInfoData();
  // Fill buf with a text serialization of the snapshot, plus identification
  // data about this transaction.  The format expected by ImportSnapshot is
  // pretty rigid: each line must be fieldname:value.
  initStringInfo(buf);
  appendStringInfo(buf, "vxid:%d/%u\n", MyProc.$m.getI32(MyProc.$o + 52 /* vxid.procNumber */), MyProc.$m.getU32(MyProc.$o + 56 /* vxid.lxid */));
  appendStringInfo(buf, "pid:%d\n", MyProcPid);
  appendStringInfo(buf, "dbid:%u\n", MyDatabaseId);
  appendStringInfo(buf, "iso:%d\n", XactIsoLevel);
  appendStringInfo(buf, "ro:%d\n", XactReadOnly);
  appendStringInfo(buf, "xmin:%u\n", snapshot.xmin);
  appendStringInfo(buf, "xmax:%u\n", snapshot.xmax);
  // We must include our own top transaction ID in the top-xid data, since
  // by definition we will still be running when the importing transaction
  // adopts the snapshot, but GetSnapshotData never includes our own XID in
  // the snapshot.  (There must, therefore, be enough room to add it.)
  //
  // However, it could be that our topXid is after the xmax, in which case
  // we shouldn't include it because xip[] members are expected to be before
  // xmax.  (We need not make the same check for subxip[] members, see
  // snapshot.h.)
  addTopXid = topXid !== 0 && TransactionIdPrecedes(topXid, snapshot.xmax) ? 1 : 0;
  appendStringInfo(buf, "xcnt:%d\n", (snapshot.xcnt + (addTopXid >>> 0)) >>> 0);
  for (i = 0; i >>> 0 < snapshot.xcnt; i++) {
    appendStringInfo(buf, "xip:%u\n", snapshot.xip[i]);
  }
  if (addTopXid) {
    appendStringInfo(buf, "xip:%u\n", topXid);
  }
  // Similarly, we add our subcommitted child XIDs to the subxid data.
  //
  // Report overflow when the snapshot overflowed, and also when our subxids
  // won't fit in what a snapshot can hold.  For a snapshot taken outside
  // recovery, claiming overflow is always safe, since it just makes
  // importers fall back on pg_subtrans.
  nsubxids = snapshot.subxcnt + nchildren;
  suboverflowed = snapshot.suboverflowed || nsubxids > GetMaxSnapshotSubxidCount();
  // Ignore the subxid array if it has overflowed, unless the snapshot was
  // taken during recovery - in that case, top-level XIDs are in subxip as
  // well, and we mustn't lose them.
  if (suboverflowed && !snapshot.takenDuringRecovery) {
    nsubxids = 0;
  }
  appendStringInfo(buf, "sof:%u\n", suboverflowed);
  appendStringInfo(buf, "sxcnt:%d\n", nsubxids);
  if (nsubxids > 0) {
    for (i = 0; i < snapshot.subxcnt; i++) {
      appendStringInfo(buf, "sxp:%u\n", snapshot.subxip[i]);
    }
    for (i = 0; i < nchildren; i++) {
      appendStringInfo(buf, "sxp:%u\n", children[0][i]);
    }
  }
  appendStringInfo(buf, "rec:%u\n", snapshot.takenDuringRecovery);
  const pathtmp = newBytes(1024);
  // Now write the text representation into a file.  We first write to a
  // ".tmp" filename, and rename to final filename if no error.  This
  // ensures that no other backend can read an incomplete file
  // (ImportSnapshot won't allow it because of its valid-characters check).
  pg_snprintf(pathtmp, 1024, "%s.tmp", path);
  if ((f = AllocateFile(pathtmp, $("w"))) === null) {
    throw ereport(21, $c, 1292, 'ExportSnapshot')(errcode_for_file_access(), errmsg("could not create file \"%s\": %m", pathtmp));
  }
  if (fwrite(buf.data, buf.len, 1, f) !== 1) {
    throw ereport(21, $c, 1297, 'ExportSnapshot')(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", pathtmp));
  }
  // no fsync() since file need not survive a system crash
  if (FreeFile(f)) {
    throw ereport(21, $c, 1304, 'ExportSnapshot')(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", pathtmp));
  }
  // Now that we have written everything into a .tmp file, rename the file
  // to remove the .tmp suffix.
  if (rename(pathtmp, path) < 0) {
    throw ereport(21, $c, 1313, 'ExportSnapshot')(errcode_for_file_access(), errmsg("could not rename file \"%s\" to \"%s\": %m", pathtmp, path));
  }
  // The basename of the file is what we return from pg_export_snapshot().
  // It's already in path in a textual format and we know that the path
  // starts with SNAPSHOT_EXPORT_DIR.  Skip over the prefix and the slash
  // and pstrdup it so as not to return the address of a local variable.
  return pstrdup(path.$add(strlen($("pg_snapshots"))).$add(1));
}

/**
 * pg_export_snapshot
 *   SQL-callable wrapper for ExportSnapshot.
 */
export function pg_export_snapshot(fcinfo: FunctionCallInfoBaseData): Datum {
  let snapshotName: Ptr = null;
  snapshotName = ExportSnapshot(GetActiveSnapshot());
  return cstring_to_text(snapshotName) ?? 0;
}

/**
 * Parsing subroutines for ImportSnapshot: parse a line with the given
 * prefix followed by a value, and advance *s to the next line.  The
 * filename is provided for use in error messages.
 */
export function parseIntFromText(prefix: Ptr, s: Arr<Ptr>, filename: Ptr): number {
  let $tmp: Ptr;
  let ptr$: Mem = memOf($tmp = s[0]), ptr = offOf($tmp);
  const prefixlen: number = strlen(prefix) | 0;
  const val = [0];
  if (strncmp(ptrTo(ptr$, ptr), prefix, prefixlen) !== 0) {
    throw ereport(21, $c, 1354, 'parseIntFromText')(errcode(33685634), errmsg("invalid snapshot data in file \"%s\"", filename));
  }
  ptr += prefixlen;
  if (sscanf(ptrTo(ptr$, ptr), "%d", val) !== 1) {
    throw ereport(21, $c, 1359, 'parseIntFromText')(errcode(33685634), errmsg("invalid snapshot data in file \"%s\"", filename));
  }
  ptr$ = memOf($tmp = strchr(ptrTo(ptr$, ptr), 10 /* \xa */)), ptr = offOf($tmp);
  if (ptr$ === null) {
    throw ereport(21, $c, 1364, 'parseIntFromText')(errcode(33685634), errmsg("invalid snapshot data in file \"%s\"", filename));
  }
  s[0] = ptrTo(ptr$, ptr + 1);
  return val[0];
}

export function parseXidFromText(prefix: Ptr, s: Arr<Ptr>, filename: Ptr): TransactionId {
  let $tmp: Ptr;
  let ptr$: Mem = memOf($tmp = s[0]), ptr = offOf($tmp);
  const prefixlen: number = strlen(prefix) | 0;
  const val = [0];
  if (strncmp(ptrTo(ptr$, ptr), prefix, prefixlen) !== 0) {
    throw ereport(21, $c, 1379, 'parseXidFromText')(errcode(33685634), errmsg("invalid snapshot data in file \"%s\"", filename));
  }
  ptr += prefixlen;
  if (sscanf(ptrTo(ptr$, ptr), "%u", val) !== 1) {
    throw ereport(21, $c, 1384, 'parseXidFromText')(errcode(33685634), errmsg("invalid snapshot data in file \"%s\"", filename));
  }
  ptr$ = memOf($tmp = strchr(ptrTo(ptr$, ptr), 10 /* \xa */)), ptr = offOf($tmp);
  if (ptr$ === null) {
    throw ereport(21, $c, 1389, 'parseXidFromText')(errcode(33685634), errmsg("invalid snapshot data in file \"%s\"", filename));
  }
  s[0] = ptrTo(ptr$, ptr + 1);
  return val[0];
}

export function parseVxidFromText(prefix: Ptr, s: Arr<Ptr>, filename: Ptr, vxid: VirtualTransactionId): void {
  let $tmp: Ptr;
  let ptr$: Mem = memOf($tmp = s[0]), ptr = offOf($tmp);
  const prefixlen: number = strlen(prefix) | 0;
  if (strncmp(ptrTo(ptr$, ptr), prefix, prefixlen) !== 0) {
    throw ereport(21, $c, 1404, 'parseVxidFromText')(errcode(33685634), errmsg("invalid snapshot data in file \"%s\"", filename));
  }
  ptr += prefixlen;
  if (sscanf(ptrTo(ptr$, ptr), "%d/%u", refAt(vxid, 0, "i32"), refAt(vxid, 4, "u32")) !== 2) {
    throw ereport(21, $c, 1409, 'parseVxidFromText')(errcode(33685634), errmsg("invalid snapshot data in file \"%s\"", filename));
  }
  ptr$ = memOf($tmp = strchr(ptrTo(ptr$, ptr), 10 /* \xa */)), ptr = offOf($tmp);
  if (ptr$ === null) {
    throw ereport(21, $c, 1414, 'parseVxidFromText')(errcode(33685634), errmsg("invalid snapshot data in file \"%s\"", filename));
  }
  s[0] = ptrTo(ptr$, ptr + 1);
}

/**
 * ImportSnapshot
 *   Import a previously exported snapshot.  The argument should be a
 *   filename in SNAPSHOT_EXPORT_DIR.  Load the snapshot from that file.
 *   This is called by "SET TRANSACTION SNAPSHOT 'foo'".
 */
export function ImportSnapshot(idstr: Ptr): void {
  let f: FILE = null;
  const filebuf = [null] as Arr<Ptr>;
  let xcnt: number = 0;
  let i: number = 0;
  let src_pid: number = 0;
  let src_dbid: Oid = 0;
  let src_isolevel: number = 0;
  let src_readonly: boolean = false;
  // Must be at top level of a fresh transaction.  Note in particular that
  // we check we haven't acquired an XID --- if we have, it's conceivable
  // that the snapshot would show it as not running, making for very screwy
  // behavior.
  if (FirstSnapshotSet || GetTopTransactionIdIfAny() !== InvalidTransactionId || IsSubTransaction()) {
    throw ereport(21, $c, 1451, 'ImportSnapshot')(errcode(16777538), errmsg("SET TRANSACTION SNAPSHOT must be called before any query"));
  }
  // If we are in read committed mode then the next query would execute with
  // a new snapshot thus making this function call quite useless.
  if (!(XactIsoLevel >= 2)) {
    throw ereport(21, $c, 1460, 'ImportSnapshot')(errcode(1088), errmsg("a snapshot-importing transaction must have isolation level SERIALIZABLE or REPEATABLE READ"));
  }
  // Verify the identifier: only 0-9, A-F and hyphens are allowed.  We do
  // this mainly to prevent reading arbitrary files.
  if (strspn(idstr, $("0123456789ABCDEF-")) !== strlen(idstr)) {
    throw ereport(21, $c, 1469, 'ImportSnapshot')(errcode(50856066), errmsg("invalid snapshot identifier: \"%s\"", idstr));
  }
  const path = newBytes(1024);
  // OK, read the file
  pg_snprintf(path, MAXPGPATH, "pg_snapshots/%s", idstr);
  f = AllocateFile(path, $("r"));
  if (f === null) {
    // If file is missing while identifier has a correct format, avoid
    // system errors.
    if (errno === ENOENT) {
      throw ereport(21, $c, 1484, 'ImportSnapshot')(errcode(67137668), errmsg("snapshot \"%s\" does not exist", idstr));
    } else {
      throw ereport(21, $c, 1488, 'ImportSnapshot')(errcode_for_file_access(), errmsg("could not open file \"%s\" for reading: %m", path));
    }
  }
  const stat_buf = new stat_();
  // get the size of the file so that we know how much memory we need
  if (fstat(fileno(f), stat_buf)) {
    throw elog(21, $c, 1496, 'ImportSnapshot')("could not stat file \"%s\": %m", path);
  }
  // and read the file into a palloc'd string
  filebuf[0] = palloc(stat_buf.st_size + 1);
  if (fread(filebuf[0], stat_buf.st_size, 1, f) !== 1) {
    throw elog(21, $c, 1501, 'ImportSnapshot')("could not read file \"%s\": %m", path);
  }
  filebuf[0].$put(stat_buf.st_size, 0 /* \x0 */);
  FreeFile(f);
  const snapshot = new SnapshotData();
  // Construct a snapshot struct by parsing the file content.
  const src_vxid = VirtualTransactionId.alloc();
  parseVxidFromText($("vxid:"), filebuf, path, src_vxid);
  src_pid = parseIntFromText($("pid:"), filebuf, path);
  // we abuse parseXidFromText a bit here ...
  src_dbid = parseXidFromText($("dbid:"), filebuf, path);
  src_isolevel = parseIntFromText($("iso:"), filebuf, path);
  src_readonly = parseIntFromText($("ro:"), filebuf, path) !== 0;
  snapshot.snapshot_type = SNAPSHOT_MVCC;
  snapshot.xmin = parseXidFromText($("xmin:"), filebuf, path);
  snapshot.xmax = parseXidFromText($("xmax:"), filebuf, path);
  snapshot.xcnt = (xcnt = parseIntFromText($("xcnt:"), filebuf, path)) >>> 0;
  // sanity-check the xid count before palloc
  if (xcnt < 0 || xcnt > GetMaxSnapshotXidCount()) {
    throw ereport(21, $c, 1528, 'ImportSnapshot')(errcode(33685634), errmsg("invalid snapshot data in file \"%s\"", path));
  }
  snapshot.xip = numbers(Uint32Array, xcnt);
  for (i = 0; i < xcnt; i++) {
    snapshot.xip[i] = parseXidFromText($("xip:"), filebuf, path);
  }
  snapshot.suboverflowed = parseIntFromText($("sof:"), filebuf, path) !== 0;
  snapshot.subxcnt = xcnt = parseIntFromText($("sxcnt:"), filebuf, path);
  snapshot.subxip = null;
  if (snapshot.subxcnt) {
    // sanity-check the xid count before palloc
    if (xcnt < 0 || xcnt > GetMaxSnapshotSubxidCount()) {
      throw ereport(21, $c, 1544, 'ImportSnapshot')(errcode(33685634), errmsg("invalid snapshot data in file \"%s\"", path));
    }
    snapshot.subxip = numbers(Uint32Array, xcnt);
    for (i = 0; i < xcnt; i++) {
      snapshot.subxip[i] = parseXidFromText($("sxp:"), filebuf, path);
    }
  }
  snapshot.takenDuringRecovery = parseIntFromText($("rec:"), filebuf, path) !== 0;
  // Do some additional sanity checking, just to protect ourselves.  We
  // don't trouble to check the array elements, just the most critical
  // fields.
  if (src_vxid.localTransactionId === 0 || src_dbid === 0 || !(snapshot.xmin >= 3) || !(snapshot.xmax >= 3)) {
    throw ereport(21, $c, 1564, 'ImportSnapshot')(errcode(33685634), errmsg("invalid snapshot data in file \"%s\"", path));
  }
  // If we're serializable, the source transaction must be too, otherwise
  // predicate.c has problems (SxactGlobalXmin could go backwards).  Also, a
  // non-read-only transaction can't adopt a snapshot from a read-only
  // transaction, as predicate.c handles the cases very differently.
  if (XactIsoLevel === 3) {
    if (src_isolevel !== XACT_SERIALIZABLE) {
      throw ereport(21, $c, 1577, 'ImportSnapshot')(errcode(1088), errmsg("a serializable transaction cannot import a snapshot from a non-serializable transaction"));
    }
    if (src_readonly && !XactReadOnly) {
      throw ereport(21, $c, 1581, 'ImportSnapshot')(errcode(1088), errmsg("a non-read-only serializable transaction cannot import a snapshot from a read-only transaction"));
    }
  }
  // We cannot import a snapshot that was taken in a different database,
  // because vacuum calculates OldestXmin on a per-database basis; so the
  // source transaction's xmin doesn't protect us from data loss.  This
  // restriction could be removed if the source transaction were to mark its
  // xmin as being globally applicable.  But that would require some
  // additional syntax, since that has to be known when the snapshot is
  // initially taken.  (See pgsql-hackers discussion of 2011-10-21.)
  if (src_dbid !== MyDatabaseId) {
    throw ereport(21, $c, 1596, 'ImportSnapshot')(errcode(1088), errmsg("cannot import a snapshot from a different database"));
  }
  // OK, install the snapshot
  SetTransactionSnapshot(snapshot, src_vxid, src_pid, null);
}

/**
 * XactHasExportedSnapshots
 *   Test whether current transaction has exported any snapshots.
 */
export function XactHasExportedSnapshots(): boolean {
  return exportedSnapshots !== null;
}

/**
 * DeleteAllExportedSnapshotFiles
 *   Clean up any files that have been left behind by a crashed backend
 *   that had exported snapshots before it died.
 *
 * This should be called during database startup or crash recovery.
 */
export function DeleteAllExportedSnapshotFiles(): void {
  let s_dir: DIR = null;
  let s_de: dirent = null;
  // Problems in reading the directory, or unlinking files, are reported at
  // LOG level.  Since we're running in the startup process, ERROR level
  // would prevent database start, and it's not important enough for that.
  s_dir = AllocateDir($("pg_snapshots"));
  const buf = newBytes(1037);
  while ((s_de = ReadDirExtended(s_dir, $("pg_snapshots"), LOG)) !== null) {
    if (strcmp(s_de.d_name, $(".")) === 0 || strcmp(s_de.d_name, $("..")) === 0) {
      continue;
    }
    pg_snprintf(buf, 1037, "pg_snapshots/%s", s_de.d_name);
    if (unlink(buf) !== 0) {
      ereport(15, $c, 1644, 'DeleteAllExportedSnapshotFiles')?.(errcode_for_file_access(), errmsg("could not remove file \"%s\": %m", buf));
    }
  }
  FreeDir(s_dir);
}

/**
 * ThereAreNoPriorRegisteredSnapshots
 *   Is the registered snapshot count less than or equal to one?
 *
 * Don't use this to settle important decisions.  While zero registrations and
 * no ActiveSnapshot would confirm a certain idleness, the system makes no
 * guarantees about the significance of one registered snapshot.
 */
export function ThereAreNoPriorRegisteredSnapshots(): boolean {
  if (RegisteredSnapshots.ph_root === null || RegisteredSnapshots.ph_root !== null && RegisteredSnapshots.ph_root.first_child === null) {
    return true;
  }
  return false;
}

/**
 * HaveRegisteredOrActiveSnapshot
 *   Is there any registered or active snapshot?
 *
 * NB: Unless pushed or active, the cached catalog snapshot will not cause
 * this function to return true. That allows this function to be used in
 * checks enforcing a longer-lived snapshot.
 */
export function HaveRegisteredOrActiveSnapshot(): boolean {
  if (ActiveSnapshot !== null) {
    return true;
  }
  // The catalog snapshot is in RegisteredSnapshots when valid, but can be
  // removed at any time due to invalidation processing. If explicitly
  // registered more than one snapshot has to be in RegisteredSnapshots.
  if (CatalogSnapshot !== null && (RegisteredSnapshots.ph_root !== null && RegisteredSnapshots.ph_root.first_child === null)) {
    return false;
  }
  return RegisteredSnapshots.ph_root !== null;
}

/**
 * Setup a snapshot that replaces normal catalog snapshots that allows catalog
 * access to behave just like it did at a certain point in the past.
 *
 * Needed for logical decoding.
 */
export function SetupHistoricSnapshot(historic_snapshot: SnapshotData, tuplecids: HTAB): void {
  // setup the timetravel snapshot
  HistoricSnapshot = historic_snapshot;
  // setup (cmin, cmax) lookup hash
  HistoricTupleCidHash = tuplecids;
}

/** Make catalog snapshots behave normally again. */
export function TeardownHistoricSnapshot(is_error: boolean): void {
  HistoricSnapshot = null;
  HistoricTupleCidHash = null;
}

export function HistoricSnapshotActive(): boolean {
  return HistoricSnapshot !== null;
}

export function HistoricSnapshotGetTupleCids(): HTAB {
  return HistoricTupleCidHash;
}

/**
 * EstimateSnapshotSpace
 *   Returns the size needed to store the given snapshot.
 *
 * We are exporting only required fields from the Snapshot, stored in
 * SerializedSnapshotData.
 */
export function EstimateSnapshotSpace(snapshot: SnapshotData): number {
  let size: number = 0;
  // We allocate any XID arrays needed in the same palloc block.
  size = add_size(SerializedSnapshotData.$size, mul_size(snapshot.xcnt, 4));
  if (snapshot.subxcnt > 0 && (!snapshot.suboverflowed || snapshot.takenDuringRecovery)) {
    size = add_size(size, mul_size(snapshot.subxcnt, 4));
  }
  return size;
}

/**
 * SerializeSnapshot
 *   Dumps the serialized snapshot (extracted from given snapshot) onto the
 *   memory location at start_address.
 */
export function SerializeSnapshot(snapshot: SnapshotData, start_address: Ptr): void {
  const serialized_snapshot = new SerializedSnapshotData();
  // Copy all required fields
  serialized_snapshot.xmin = snapshot.xmin;
  serialized_snapshot.xmax = snapshot.xmax;
  serialized_snapshot.xcnt = snapshot.xcnt;
  serialized_snapshot.subxcnt = snapshot.subxcnt;
  serialized_snapshot.suboverflowed = snapshot.suboverflowed;
  serialized_snapshot.takenDuringRecovery = snapshot.takenDuringRecovery;
  serialized_snapshot.curcid = snapshot.curcid;
  // Ignore the SubXID array if it has overflowed, unless the snapshot was
  // taken during recovery - in that case, top-level XIDs are in subxip as
  // well, and we mustn't lose them.
  if (serialized_snapshot.suboverflowed && !snapshot.takenDuringRecovery) {
    serialized_snapshot.subxcnt = 0;
  }
  // Copy struct to possibly-unaligned buffer
  copyAs(start_address, "mem", serialized_snapshot, "obj", SerializedSnapshotData.$size);
  // Copy XID array
  if (snapshot.xcnt > 0) {
    copyNumbers(arrAt(start_address.$add(SerializedSnapshotData.$size), "u32"), 0, snapshot.xip, 0, "u32", snapshot.xcnt * 4);
  }
  // Copy SubXID array. Don't bother to copy it if it had overflowed,
  // though, because it's not used anywhere in that case. Except if it's a
  // snapshot taken during recovery; all the top-level XIDs are in subxip as
  // well in that case, so we mustn't lose them.
  if (serialized_snapshot.subxcnt > 0) {
    const subxipoff: number = SerializedSnapshotData.$size + snapshot.xcnt * 4;
    copyNumbers(arrAt(start_address.$add(subxipoff), "u32"), 0, snapshot.subxip, 0, "u32", snapshot.subxcnt * 4);
  }
}

/**
 * RestoreSnapshot
 *   Restore a serialized snapshot from the specified address.
 *
 * The copy is palloc'd in TopTransactionContext and has initial refcounts set
 * to 0.  The returned snapshot has the copied flag set.
 */
export function RestoreSnapshot(start_address: Ptr): SnapshotData {
  let size: number = 0;
  let snapshot: SnapshotData = null;
  let serialized_xids: Arr<TransactionId> = null;
  const serialized_snapshot = new SerializedSnapshotData();
  copyAs(serialized_snapshot, "obj", start_address, "mem", SerializedSnapshotData.$size);
  serialized_xids = arrAt(start_address.$add(SerializedSnapshotData.$size), "u32");
  // We allocate any XID arrays needed in the same palloc block.
  size = SnapshotData.$size + serialized_snapshot.xcnt * 4 + serialized_snapshot.subxcnt * 4;
  // Copy all required fields
  snapshot = allocSome(SnapshotData, size);
  snapshot.snapshot_type = SNAPSHOT_MVCC;
  snapshot.xmin = serialized_snapshot.xmin;
  snapshot.xmax = serialized_snapshot.xmax;
  snapshot.xip = null;
  snapshot.xcnt = serialized_snapshot.xcnt;
  snapshot.subxip = null;
  snapshot.subxcnt = serialized_snapshot.subxcnt;
  snapshot.suboverflowed = serialized_snapshot.suboverflowed;
  snapshot.takenDuringRecovery = serialized_snapshot.takenDuringRecovery;
  snapshot.curcid = serialized_snapshot.curcid;
  snapshot.snapXactCompletionCount = 0n;
  // Copy XIDs, if present.
  if (serialized_snapshot.xcnt > 0) {
    snapshot.xip = arrAt(rawAt(snapshot, 1), "u32");
    copyNumbers(snapshot.xip, 0, serialized_xids, 0, "u32", serialized_snapshot.xcnt * 4);
  }
  // Copy SubXIDs, if present.
  if (serialized_snapshot.subxcnt > 0) {
    snapshot.subxip = subArr(arrAt(rawAt(snapshot, 1), "u32"), serialized_snapshot.xcnt);
    copyNumbers(snapshot.subxip, 0, serialized_xids, serialized_snapshot.xcnt, "u32", serialized_snapshot.subxcnt * 4);
  }
  // Set the copied flag so that the caller will set refcounts correctly.
  snapshot.regd_count = 0;
  snapshot.active_count = 0;
  snapshot.copied = true;
  return snapshot;
}

/** Install a restored snapshot as the transaction snapshot. */
export function RestoreTransactionSnapshot(snapshot: SnapshotData, source_pgproc: PGPROC): void {
  SetTransactionSnapshot(snapshot, null, InvalidPid, source_pgproc);
}

/**
 * XidInMVCCSnapshot
 *   Is the given XID still-in-progress according to the snapshot?
 *
 * Note: GetSnapshotData never stores either top xid or subxids of our own
 * backend into a snapshot, so these xids will not be reported as "running"
 * by this function.  This is OK for current uses, because we always check
 * TransactionIdIsCurrentTransactionId first, except when it's known the
 * XID could not be ours anyway.
 */
export function XidInMVCCSnapshot(xid: TransactionId, snapshot: SnapshotData): boolean {
  // Make a quick range check to eliminate most XIDs without looking at the
  // xip arrays.  Note that this is OK even if we convert a subxact XID to
  // its parent below, because a subxact with XID < xmin has surely also got
  // a parent with XID < xmin, while one with XID >= xmax must belong to a
  // parent that was not yet committed at the time of this snapshot.
  // Any xid < xmin is not in-progress
  if (TransactionIdPrecedes(xid, snapshot.xmin)) {
    return false;
  }
  // Any xid >= xmax is in-progress
  if (TransactionIdFollowsOrEquals(xid, snapshot.xmax)) {
    return true;
  }
  // Snapshot information is stored slightly differently in snapshots taken
  // during recovery.
  if (!snapshot.takenDuringRecovery) {
    // If the snapshot contains full subxact data, the fastest way to
    // check things is just to compare the given XID against both subxact
    // XIDs and top-level XIDs.  If the snapshot overflowed, we have to
    // use pg_subtrans to convert a subxact XID to its parent XID, but
    // then we need only look at top-level XIDs not subxacts.
    if (!snapshot.suboverflowed) {
      // we have full data, so search subxip
      if (pg_lfind32(xid, snapshot.subxip, snapshot.subxcnt >>> 0)) {
        return true;
      }
      // not there, fall through to search xip[]
    } else {
      // Snapshot overflowed, so convert xid to top-level.  This is safe
      // because we eliminated too-old XIDs above.
      xid = SubTransGetTopmostTransaction(xid);
      // If xid was indeed a subxact, we might now have an xid < xmin,
      // so recheck to avoid an array scan.  No point in rechecking
      // xmax.
      if (TransactionIdPrecedes(xid, snapshot.xmin)) {
        return false;
      }
    }
    if (pg_lfind32(xid, snapshot.xip, snapshot.xcnt)) {
      return true;
    }
  } else {
    // In recovery we store all xids in the subxip array because it is by
    // far the bigger array, and we mostly don't know which xids are
    // top-level and which are subxacts. The xip array is empty.
    //
    // We start by searching subtrans, if we overflowed.
    if (snapshot.suboverflowed) {
      // Snapshot overflowed, so convert xid to top-level.  This is safe
      // because we eliminated too-old XIDs above.
      xid = SubTransGetTopmostTransaction(xid);
      // If xid was indeed a subxact, we might now have an xid < xmin,
      // so recheck to avoid an array scan.  No point in rechecking
      // xmax.
      if (TransactionIdPrecedes(xid, snapshot.xmin)) {
        return false;
      }
    }
    // We now have either a top-level xid higher than xmin or an
    // indeterminate xid. We don't know whether it's top level or subxact
    // but it doesn't matter. If it's present, the xid is visible.
    if (pg_lfind32(xid, snapshot.subxip, snapshot.subxcnt >>> 0)) {
      return true;
    }
  }
  return false;
}

/** ResourceOwner callbacks */
export function ResOwnerReleaseSnapshot(res: Datum): void {
  UnregisterSnapshotNoOwner(DatumGetPointer(res));
}

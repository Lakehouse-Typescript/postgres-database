// origin.c
//   Logical replication progress tracking support.
//
// Copyright (c) 2013-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/replication/logical/origin.c
//
// NOTES
//
// This file provides the following:
// * An infrastructure to name nodes in a replication setup
// * A facility to efficiently store and persist replication progress in an
//  efficient and durable manner.
//
// Replication origin consists of a descriptive, user defined, external
// name and a short, thus space efficient, internal 2 byte one. This split
// exists because replication origin have to be stored in WAL and shared
// memory and long descriptors would be inefficient.  For now only use 2 bytes
// for the internal id of a replication origin as it seems unlikely that there
// soon will be more than 65k nodes in one replication setup; and using only
// two bytes allow us to be more space efficient.
//
// Replication progress is tracked in a shared memory table
// (ReplicationState) that's dumped to disk every checkpoint. Entries
// ('slots') in this table are identified by the internal id. That's the case
// because it allows to increase replication progress during crash
// recovery. To allow doing so we store the original LSN (from the originating
// system) of a transaction in the commit record. That allows to recover the
// precise replayed state after crash recovery; without requiring synchronous
// commits. Allowing logical replication to use asynchronous commit is
// generally good for performance, but especially important as it allows a
// single threaded replay process to keep up with a source that has multiple
// backends generating changes concurrently.  For efficiency and simplicity
// reasons a backend can setup one replication origin that's from then used as
// the source of changes produced by the backend, until reset again.
//
// This infrastructure is intended to be used in cooperation with logical
// decoding. When replaying from a remote system the configured origin is
// provided to output plugins, allowing prevention of replication loops and
// other filtering.
//
// There are several levels of locking at work:
//
// * To create and drop replication origins an exclusive lock on
//  pg_replication_slot is required for the duration. That allows us to
//  safely and conflict free assign new origins using a dirty snapshot.
//
// * When creating an in-memory replication progress slot the ReplicationOrigin
//  LWLock has to be held exclusively; when iterating over the replication
//  progress a shared lock has to be held, the same when advancing the
//  replication progress of an individual backend that has not setup as the
//  session's replication origin.
//
// * When manipulating or looking at the remote_lsn and local_lsn fields of a
//  replication progress slot that slot's lwlock has to be held. That's
//  primarily because we do not assume 8 byte writes (the LSN) is atomic on
//  all our platforms, but it also simplifies memory ordering concerns
//  between the remote and local lsn. We use a lwlock instead of a spinlock
//  so it's less harmful to hold the lock over a WAL write
//  (cf. AdvanceReplicationProgress).
import { heap_form_tuple, heap_freetuple } from '../../access/common/heaptuple.ts';
import { ScanKeyInit } from '../../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../../access/index/genam.ts';
import { table_close, table_open } from '../../access/table/table.ts';
import { CommandCounterIncrement } from '../../access/transam/xact.ts';
import { RecoveryInProgress, XLogFlush } from '../../access/transam/xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterData } from '../../access/transam/xloginsert.ts';
import { IsReservedName } from '../../catalog/catalog.ts';
import { CatalogTupleDelete, CatalogTupleInsert } from '../../catalog/indexing.ts';
import { CloseTransientFile, OpenTransientFile, durable_rename } from '../../storage/file/fd.ts';
import { on_shmem_exit } from '../../storage/ipc/ipc.ts';
import { ShmemRequestStructWithOpts } from '../../storage/ipc/shmem.ts';
import { ConditionVariableBroadcast, ConditionVariableCancelSleep, ConditionVariableInit, ConditionVariableSleep } from '../../storage/lmgr/condition_variable.ts';
import { LockRelationOid, LockSharedObject, UnlockRelationOid, UnlockSharedObject } from '../../storage/lmgr/lmgr.ts';
import { LWLockAcquire, LWLockInitialize, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { cstring_to_text, text_to_cstring } from '../../utils/adt/varlena.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../../utils/cache/syscache.ts';
import { errcode, errcode_for_file_access, errdetail, errhint, errmsg } from '../../utils/error/elog.ts';
import { pg_detoast_datum_packed } from '../../utils/fmgr/fmgr.ts';
import { InitMaterializedSRF } from '../../utils/fmgr/funcapi.ts';
import { MyProcPid } from '../../utils/init/globals.ts';
import { add_size, mul_size } from '../../utils/mmgr/mcxt.ts';
import { tuplestore_putvalues } from '../../utils/sort/tuplestore.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { RM_REPLORIGIN_ID } from '../../../include/access/rmgr.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../../include/access/stratnum.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { PG_BINARY, PG_UINT16_MAX } from '../../../include/c.ts';
import { FormData_pg_replication_origin } from '../../../include/catalog/pg_replication_origin.ts';
import { Anum_pg_replication_origin_roident, Anum_pg_replication_origin_roname, ReplicationOriginIdentIndex, ReplicationOriginRelationId } from '../../../include/catalog/pg_replication_origin_d.ts';
import { REPLORIGIDENT, REPLORIGNAME } from '../../../include/catalog/syscache_ids.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { DoNotReplicateId, InvalidReplOriginId, MAX_RONAME_LEN, ReplOriginXactState, XLOG_REPLORIGIN_DROP, XLOG_REPLORIGIN_SET, xl_replorigin_drop, xl_replorigin_set } from '../../../include/replication/origin.ts';
import { ConditionVariable } from '../../../include/storage/condition_variable.ts';
import { AccessExclusiveLock, ExclusiveLock, NoLock, RowExclusiveLock } from '../../../include/storage/lockdefs.ts';
import { LWLock, LWLockPadded, LWTRANCHE_REPLICATION_ORIGIN_STATE, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { ENOENT, ENOSPC, O_CREAT, O_EXCL, O_RDONLY, O_WRONLY } from '../../../include/system.ts';
import { PANIC } from '../../../include/utils/elog.ts';
import { F_OIDEQ } from '../../../include/utils/fmgroids.ts';
import { DatumGetLSN, LSNGetDatum } from '../../../include/utils/pg_lsn.inline.ts';
import { SNAPSHOT_DIRTY, SnapshotData } from '../../../include/utils/snapshot.ts';
import { DatumGetTimestampTz } from '../../../include/utils/timestamp.inline.ts';
import { WAIT_EVENT_REPLICATION_ORIGIN_DROP } from '../../../include/utils/wait_event_types.ts';
import { pg_strcasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, fillAs, globalRef, memset, newArray, peek, reserve, reserved, scalarBox, setArr, shr64, signed64, struct, typed, viewRef } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetInt32, DatumGetPointer, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { read, unlink, write } from '../../../runtime/io.ts';
import { errno, set_errno, strlen } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import { pg_comp_crc32c_sb8 } from '../../../runtime/sums.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { SysScanDescData } from '../../../include/access/relscan.ts';
import type { ReplOriginId, XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { pg_crc32c } from '../../../include/port/pg_crc32c.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export const REPLICATION_STATE_MAGIC = 307747550;

/** Replay progress of a single remote node. */
export class ReplicationState extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get roident(): ReplOriginId { return this.$m.getU16(this.$o); }
  set roident(v: ReplOriginId) { this.$m.setU16(this.$o, v); }
  get remote_lsn(): XLogRecPtr { return this.$m.getUn64(this.$o + 8); }
  set remote_lsn(v: XLogRecPtr) { this.$m.setUn64(this.$o + 8, v); }
  get local_lsn(): XLogRecPtr { return this.$m.getUn64(this.$o + 16); }
  set local_lsn(v: XLogRecPtr) { this.$m.setUn64(this.$o + 16, v); }
  get acquired_by(): number { return this.$m.getI32(this.$o + 24); }
  set acquired_by(v: number) { this.$m.setI32(this.$o + 24, v); }
  get refcount(): number { return this.$m.getI32(this.$o + 28); }
  set refcount(v: number) { this.$m.setI32(this.$o + 28, v); }
  get origin_cv(): ConditionVariable { return new ConditionVariable(this.$m, this.$o + 32); }
  set origin_cv(v: ConditionVariable) { this.origin_cv.$set(v); }
  get lock(): LWLock { return new LWLock(this.$m, this.$o + 44); }
  set lock(v: LWLock) { this.lock.$set(v); }
  static of(p: any): ReplicationState { return p === null || p.constructor === ReplicationState ? p : p.$m !== undefined ? new ReplicationState(p.$m, p.$o) : asView(ReplicationState, p); }
  static at(p: Ptr, i: number): ReplicationState { return new ReplicationState(p.$m, p.$o + i * 64); }
  static from(p: Ptr, n: number): ReplicationState { return new ReplicationState(p.$m, p.$o + n); }
  static alloc(n: number = 64): ReplicationState { const o = reserve(n); return new ReplicationState(reserved, o); }
  static palloc(n: number = 64): ReplicationState { const o = allocator.take(allocator.current(), n); return new ReplicationState(reserved, o); }
  static $size = 64;
}

/** On disk version of ReplicationState. */
export class ReplicationStateOnDisk extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get roident(): ReplOriginId { return this.$m.getU16(this.$o); }
  set roident(v: ReplOriginId) { this.$m.setU16(this.$o, v); }
  get remote_lsn(): XLogRecPtr { return this.$m.getUn64(this.$o + 8); }
  set remote_lsn(v: XLogRecPtr) { this.$m.setUn64(this.$o + 8, v); }
  static of(p: any): ReplicationStateOnDisk { return p === null || p.constructor === ReplicationStateOnDisk ? p : p.$m !== undefined ? new ReplicationStateOnDisk(p.$m, p.$o) : asView(ReplicationStateOnDisk, p); }
  static at(p: Ptr, i: number): ReplicationStateOnDisk { return new ReplicationStateOnDisk(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): ReplicationStateOnDisk { return new ReplicationStateOnDisk(p.$m, p.$o + n); }
  static alloc(n: number = 16): ReplicationStateOnDisk { const o = reserve(n); return new ReplicationStateOnDisk(reserved, o); }
  static palloc(n: number = 16): ReplicationStateOnDisk { const o = allocator.take(allocator.current(), n); return new ReplicationStateOnDisk(reserved, o); }
  static $size = 16;
}

export class ReplicationStateCtl extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get tranche_id(): number { return this.$m.getI32(this.$o); }
  set tranche_id(v: number) { this.$m.setI32(this.$o, v); }
  get states(): ReplicationState { return new ReplicationState(this.$m, this.$o + 8); }
  set states(v: ReplicationState) { setArr(this.states, v, -1); }
  static of(p: any): ReplicationStateCtl { return p === null || p.constructor === ReplicationStateCtl ? p : p.$m !== undefined ? new ReplicationStateCtl(p.$m, p.$o) : asView(ReplicationStateCtl, p); }
  static at(p: Ptr, i: number): ReplicationStateCtl { return new ReplicationStateCtl(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): ReplicationStateCtl { return new ReplicationStateCtl(p.$m, p.$o + n); }
  static alloc(n: number = 8): ReplicationStateCtl { const o = reserve(n); return new ReplicationStateCtl(reserved, o); }
  static palloc(n: number = 8): ReplicationStateCtl { const o = allocator.take(allocator.current(), n); return new ReplicationStateCtl(reserved, o); }
  static $size = 8;
}

/** For error reports. */
const $c = 'origin.c';

// paths for replication origin checkpoint files
// GUC variables
export let max_active_replication_origins: number = 10;
export function set_max_active_replication_origins(v: number): number { return (max_active_replication_origins = v); }

// Replay progress of a single remote node.
// Local identifier for the remote node.
// Location of the latest commit from the remote side.
// Remember the local lsn of the commit record so we can XLogFlush() to it
// during a checkpoint so we know the commit record actually is safe on
// disk.
// PID of backend that's acquired slot, or 0 if none.
// Count of processes that are currently using this origin.
// Condition variable that's signaled when acquired_by changes.
// Lock protecting remote_lsn and local_lsn.
// On disk version of ReplicationState.
// Tranche to use for per-origin LWLocks
// Array of length max_active_replication_origins
// Global variable for per-transaction replication origin state
export const replorigin_xact_state: ReplOriginXactState = struct(ReplOriginXactState, { origin: InvalidReplOriginId, origin_lsn: InvalidXLogRecPtr, origin_timestamp: 0n });

// assumed identity
// Base address into a shared memory array of replication states of size
// max_active_replication_origins.
export let replication_states: ReplicationState = null;
export function set_replication_states(v: ReplicationState): ReplicationState { return (replication_states = v); }

export const ReplicationOriginShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: ReplicationOriginShmemRequest, init_fn: ReplicationOriginShmemInit, attach_fn: ReplicationOriginShmemAttach });

// Actual shared memory block (replication_states[] is now part of this).
export let replication_states_ctl: ReplicationStateCtl = null;
export function set_replication_states_ctl(v: ReplicationStateCtl): ReplicationStateCtl { return (replication_states_ctl = v); }

// We keep a pointer to this backend's ReplicationState to avoid having to
// search the replication_states array in replorigin_session_advance for each
// remote commit.  (Ownership of a backend's own entry can only be changed by
// that backend.)
export let session_replication_state: ReplicationState = null;
export function set_session_replication_state(v: ReplicationState): ReplicationState { return (session_replication_state = v); }

/** Magic for on disk files. */
export function replorigin_check_prerequisites(check_origins: boolean, recoveryOK: boolean): void {
  if (check_origins && max_active_replication_origins === 0) {
    throw ereport(21, $c, 210, 'replorigin_check_prerequisites')(errcode(325), errmsg("cannot query or manipulate replication origin when \"max_active_replication_origins\" is 0"));
  }
  if (!recoveryOK && RecoveryInProgress()) {
    throw ereport(21, $c, 215, 'replorigin_check_prerequisites')(errcode(100663618), errmsg("cannot manipulate replication origins during recovery"));
  }
}

/**
 * IsReservedOriginName
 *   True iff name is either "none" or "any".
 */
export function IsReservedOriginName(name: Ptr): boolean {
  return pg_strcasecmp(name, $("none")) === 0 || pg_strcasecmp(name, $("any")) === 0;
}

// Functions for working with replication origins themselves.

/**
 * Check for a persistent replication origin identified by name.
 *
 * Returns InvalidOid if the node isn't known yet and missing_ok is true.
 */
export function replorigin_by_name(roname: Ptr, missing_ok: boolean): ReplOriginId {
  let ident: FormData_pg_replication_origin = null;
  let roident: Oid = InvalidOid;
  let tuple: HeapTupleData = null;
  let roname_d: Datum = 0;
  roname_d = cstring_to_text(roname) ?? 0;
  tuple = SearchSysCache1(REPLORIGNAME, roname_d);
  if (tuple !== null) {
    ident = FormData_pg_replication_origin.of(GETSTRUCT(tuple));
    roident = ident.roident;
    ReleaseSysCache(tuple);
  } else if (!missing_ok) {
    throw ereport(21, $c, 260, 'replorigin_by_name')(errcode(67137668), errmsg("replication origin \"%s\" does not exist", roname));
  }
  return roident & 0xffff;
}

/**
 * Create a replication origin.
 *
 * Needs to be called in a transaction.
 */
export function replorigin_create(roname: Ptr): ReplOriginId {
  let roident: Oid = 0;
  let tuple: HeapTupleData = null;
  let rel: RelationData = null;
  let roname_d: Datum = 0;
  let scan: SysScanDescData = null;
  // To avoid needing a TOAST table for pg_replication_origin, we limit
  // replication origin names to 512 bytes.  This should be more than enough
  // for all practical use.
  if (strlen(roname) > MAX_RONAME_LEN) {
    throw ereport(21, $c, 290, 'replorigin_create')(errcode(261), errmsg("replication origin name is too long"), errdetail("Replication origin names must be no longer than %d bytes.", 512));
  }
  roname_d = cstring_to_text(roname) ?? 0;
  const SnapshotDirty = new SnapshotData();
  // We need the numeric replication origin to be 16bit wide, so we cannot
  // rely on the normal oid allocation. Instead we simply scan
  // pg_replication_origin for the first unused id. That's not particularly
  // efficient, but this should be a fairly infrequent operation - we can
  // easily spend a bit more code on this when it turns out it needs to be
  // faster.
  //
  // We handle concurrency by taking an exclusive lock (allowing reads!)
  // over the table for the duration of the search. Because we use a "dirty
  // snapshot" we can read rows that other in-progress sessions have
  // written, even though they would be invisible with normal snapshots. Due
  // to the exclusive lock there's no danger that new rows can appear while
  // we're checking.
  SnapshotDirty.snapshot_type = SNAPSHOT_DIRTY;
  rel = table_open(ReplicationOriginRelationId, ExclusiveLock);
  // We want to be able to access pg_replication_origin without setting up a
  // snapshot.  To make that safe, it needs to not have a TOAST table, since
  // TOASTed data cannot be fetched without a snapshot.  As of this writing,
  // its only varlena column is roname, which we limit to 512 bytes to avoid
  // needing out-of-line storage.  If you add a TOAST table to this catalog,
  // be sure to set up a snapshot everywhere it might be needed.  For more
  // information, see https://postgr.es/m/ZvMSUPOqUU-VNADN%40nathan.
  const key = new ScanKeyData();
  for (roident = (InvalidOid + 1) >>> 0; roident < PG_UINT16_MAX; roident++) {
    let collides: boolean = false;
    CHECK_FOR_INTERRUPTS();
    ScanKeyInit(key, Anum_pg_replication_origin_roident, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(roident));
    scan = systable_beginscan(rel, ReplicationOriginIdentIndex, true, SnapshotDirty, 1, key);
    // indexOK
    collides = systable_getnext(scan) !== null;
    systable_endscan(scan);
    if (!collides) {
      const nulls = newArray(2, false);
      // Ok, found an unused roident, insert the new row and do a CCI,
      // so our callers can look it up if they want to.
      fillAs(nulls, "bool", 0, 2);
      const values = newArray<Datum>(2, 0);
      values[Anum_pg_replication_origin_roident - 1] = ObjectIdGetDatum(roident);
      values[Anum_pg_replication_origin_roname - 1] = roname_d;
      tuple = heap_form_tuple(rel.rd_att, values, nulls);
      CatalogTupleInsert(rel, tuple);
      CommandCounterIncrement();
      break;
    }
  }
  // now release lock again,
  table_close(rel, ExclusiveLock);
  if (tuple === null) {
    throw ereport(21, $c, 374, 'replorigin_create')(errcode(261), errmsg("could not find free replication origin ID"));
  }
  heap_freetuple(tuple);
  return roident & 0xffff;
}

/** Helper function to drop a replication origin. */
export function replorigin_state_clear(roident: ReplOriginId, nowait: boolean): void {
  let i: number = 0;
  restart$again: for (;;) {
    // Clean up the slot state info, if there is any matching slot.
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 40).lock, LW_EXCLUSIVE);
    for (i = 0; i < max_active_replication_origins; i++) {
      const state_: ReplicationState = ReplicationState.at(replication_states, i);
      if (state_.roident === roident) {
        // found our slot, is it busy?
        if (state_.refcount > 0) {
          let cv: ConditionVariable = null;
          if (nowait) {
            throw ereport(21, $c, 408, 'replorigin_state_clear')(errcode(100663621), state_.acquired_by !== 0 ? errmsg("could not drop replication origin with ID %d, in use by PID %d", state_.roident, state_.acquired_by) : errmsg("could not drop replication origin with ID %d, in use by another process", state_.roident));
          }
          // We must wait and then retry.  Since we don't know which CV
          // to wait on until here, we can't readily use
          // ConditionVariablePrepareToSleep (calling it here would be
          // wrong, since we could miss the signal if we did so); just
          // use ConditionVariableSleep directly.
          cv = state_.origin_cv;
          LWLockRelease(LWLockPadded.at(MainLWLockArray, 40).lock);
          ConditionVariableSleep(cv, WAIT_EVENT_REPLICATION_ORIGIN_DROP);
          continue restart$again;
        }
        {
          // first make a WAL log entry
          const xlrec = xl_replorigin_drop.alloc();
          xlrec.node_id = roident;
          XLogBeginInsert();
          XLogRegisterData(xlrec, xl_replorigin_drop.$size);
          XLogInsert(RM_REPLORIGIN_ID, XLOG_REPLORIGIN_DROP);
        }
        // then clear the in-memory slot
        state_.roident = InvalidReplOriginId;
        state_.remote_lsn = InvalidXLogRecPtr;
        state_.local_lsn = InvalidXLogRecPtr;
        break;
      }
    }
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 40).lock);
    ConditionVariableCancelSleep();
    break;
  }
}

/**
 * Drop replication origin (by name).
 *
 * Needs to be called in a transaction.
 */
export function replorigin_drop_by_name(name: Ptr, missing_ok: boolean, nowait: boolean): void {
  let roident: ReplOriginId = 0;
  let rel: RelationData = null;
  let tuple: HeapTupleData = null;
  rel = table_open(ReplicationOriginRelationId, RowExclusiveLock);
  roident = replorigin_by_name(name, missing_ok);
  // Lock the origin to prevent concurrent drops.
  LockSharedObject(ReplicationOriginRelationId, roident, 0, AccessExclusiveLock);
  tuple = SearchSysCache1(REPLORIGIDENT, ObjectIdGetDatum(roident));
  if (tuple === null) {
    if (!missing_ok) {
      throw elog(21, $c, 479, 'replorigin_drop_by_name')("cache lookup failed for replication origin with ID %d", roident);
    }
    // We don't need to retain the locks if the origin is already dropped.
    UnlockSharedObject(ReplicationOriginRelationId, roident, 0, AccessExclusiveLock);
    table_close(rel, RowExclusiveLock);
    return;
  }
  replorigin_state_clear(roident, nowait);
  // Now, we can delete the catalog entry.
  CatalogTupleDelete(rel, tuple.t_self);
  ReleaseSysCache(tuple);
  CommandCounterIncrement();
  // We keep the lock on pg_replication_origin until commit
  table_close(rel, NoLock);
}

/**
 * Lookup replication origin via its oid and return the name.
 *
 * The external name is palloc'd in the calling context.
 *
 * Returns true if the origin is known, false otherwise.
 */
export function replorigin_by_oid(roident: ReplOriginId, missing_ok: boolean, roname: Arr<Ptr>): boolean {
  let tuple: HeapTupleData = null;
  let ric: FormData_pg_replication_origin = null;
  tuple = SearchSysCache1(REPLORIGIDENT, ObjectIdGetDatum(roident));
  if (tuple !== null) {
    ric = FormData_pg_replication_origin.of(GETSTRUCT(tuple));
    roname[0] = text_to_cstring(ric.roname);
    ReleaseSysCache(tuple);
    return true;
  } else {
    roname[0] = null;
    if (!missing_ok) {
      throw ereport(21, $c, 538, 'replorigin_by_oid')(errcode(67137668), errmsg("replication origin with ID %d does not exist", roident));
    }
    return false;
  }
}

/** Functions for handling replication progress. */
export function ReplicationOriginShmemRequest(arg: any): void {
  let size: number = 0;
  if (max_active_replication_origins === 0) {
    return;
  }
  size = add_size(size, 8 /* states */);
  size = add_size(size, mul_size(max_active_replication_origins, ReplicationState.$size));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("ReplicationOriginState"), size: signed64(size), ptr: viewRef(globalRef(() => replication_states_ctl, (v) => { replication_states_ctl = v; }, "ptr"), ReplicationStateCtl) }));
}

export function ReplicationOriginShmemInit(arg: any): void {
  if (max_active_replication_origins === 0) {
    return;
  }
  replication_states = replication_states_ctl.states;
  replication_states_ctl.tranche_id = LWTRANCHE_REPLICATION_ORIGIN_STATE;
  for (let i: number = 0; i < max_active_replication_origins; i++) {
    LWLockInitialize(ReplicationState.at(replication_states, i).lock, replication_states_ctl.tranche_id);
    ConditionVariableInit(ReplicationState.at(replication_states, i).origin_cv);
  }
}

export function ReplicationOriginShmemAttach(arg: any): void {
  if (max_active_replication_origins === 0) {
    return;
  }
  replication_states = replication_states_ctl.states;
}

/**
 * Perform a checkpoint of each replication origin's progress with respect to
 * the replayed remote_lsn. Make sure that all transactions we refer to in the
 * checkpoint (local_lsn) are actually on-disk. This might not yet be the case
 * if the transactions were originally committed asynchronously.
 *
 * We store checkpoints in the following format:
 * +-------+------------------------+------------------+-----+--------+
 * | MAGIC | ReplicationStateOnDisk | struct Replic... | ... | CRC32C | EOF
 * +-------+------------------------+------------------+-----+--------+
 *
 * So its just the magic, followed by the statically sized
 * ReplicationStateOnDisk structs. Note that the maximum number of
 * ReplicationState is determined by max_active_replication_origins.
 */
export function CheckPointReplicationOrigin(): void {
  const tmppath: Ptr = $("pg_logical/replorigin_checkpoint.tmp");
  const path: Ptr = $("pg_logical/replorigin_checkpoint");
  let tmpfd: number = 0;
  let i: number = 0;
  const magic = scalarBox("u32", REPLICATION_STATE_MAGIC);
  const crc = scalarBox("u32", 0);
  if (max_active_replication_origins === 0) {
    return;
  }
  crc[0] = 0xffffffff;
  // make sure no old temp file is remaining
  if (unlink(tmppath) < 0 && errno !== ENOENT) {
    throw ereport(24, $c, 630, 'CheckPointReplicationOrigin')(errcode_for_file_access(), errmsg("could not remove file \"%s\": %m", tmppath));
  }
  // no other backend can perform this at the same time; only one checkpoint
  // can happen at a time.
  tmpfd = OpenTransientFile(tmppath, O_CREAT | O_EXCL | O_WRONLY | PG_BINARY);
  if (tmpfd < 0) {
    throw ereport(24, $c, 642, 'CheckPointReplicationOrigin')(errcode_for_file_access(), errmsg("could not create file \"%s\": %m", tmppath));
  }
  // write magic
  set_errno(0);
  if (write(tmpfd, typed(magic, "u32"), 4) !== 4) {
    // if write didn't set errno, assume problem is no disk space
    if (errno === 0) {
      set_errno(ENOSPC);
    }
    throw ereport(24, $c, 654, 'CheckPointReplicationOrigin')(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", tmppath));
  }
  crc[0] = pg_comp_crc32c_sb8(crc[0], typed(magic, "u32"), 4);
  // prevent concurrent creations/drops
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 40).lock, LW_SHARED);
  // write actual data
  for (i = 0; i < max_active_replication_origins; i++) {
    const curstate: ReplicationState = ReplicationState.at(replication_states, i);
    let local_lsn: XLogRecPtr = 0;
    if (curstate.roident === InvalidReplOriginId) {
      continue;
    }
    const disk_state = ReplicationStateOnDisk.alloc();
    // zero, to avoid uninitialized padding bytes
    memset(disk_state, 0, ReplicationStateOnDisk.$size);
    LWLockAcquire(curstate.lock, LW_SHARED);
    disk_state.roident = curstate.roident;
    disk_state.remote_lsn = curstate.remote_lsn;
    local_lsn = curstate.local_lsn;
    LWLockRelease(curstate.lock);
    // make sure we only write out a commit that's persistent
    XLogFlush(local_lsn);
    set_errno(0);
    if (write(tmpfd, disk_state, ReplicationStateOnDisk.$size) !== ReplicationStateOnDisk.$size) {
      // if write didn't set errno, assume problem is no disk space
      if (errno === 0) {
        set_errno(ENOSPC);
      }
      throw ereport(24, $c, 696, 'CheckPointReplicationOrigin')(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", tmppath));
    }
    crc[0] = pg_comp_crc32c_sb8(crc[0], disk_state, ReplicationStateOnDisk.$size);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 40).lock);
  // write out the CRC
  crc[0] = (crc[0] ^ 0xffffffff) >>> 0;
  set_errno(0);
  if (write(tmpfd, typed(crc, "u32"), 4) !== 4) {
    // if write didn't set errno, assume problem is no disk space
    if (errno === 0) {
      set_errno(ENOSPC);
    }
    throw ereport(24, $c, 715, 'CheckPointReplicationOrigin')(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", tmppath));
  }
  if (CloseTransientFile(tmpfd) !== 0) {
    throw ereport(24, $c, 722, 'CheckPointReplicationOrigin')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", tmppath));
  }
  // fsync, rename to permanent file, fsync file and directory
  durable_rename(tmppath, path, PANIC);
}

/**
 * Recover replication replay status from checkpoint data saved earlier by
 * CheckPointReplicationOrigin.
 *
 * This only needs to be called at startup and *not* during every checkpoint
 * read during recovery (e.g. in HS or PITR from a base backup) afterwards. All
 * state thereafter can be recovered by looking at commit records.
 */
export function StartupReplicationOrigin(): void {
  const path: Ptr = $("pg_logical/replorigin_checkpoint");
  let fd: number = 0;
  let readBytes: number = 0;
  const magic = scalarBox("u32", REPLICATION_STATE_MAGIC);
  let last_state: number = 0;
  const file_crc = scalarBox("u32", 0);
  let crc: pg_crc32c = 0;
  // don't want to overwrite already existing state
  if (max_active_replication_origins === 0) {
    return;
  }
  crc = 0xffffffff;
  elog(13, $c, 763, 'StartupReplicationOrigin')?.("starting up replication origin progress state");
  fd = OpenTransientFile(path, O_RDONLY | PG_BINARY);
  // might have had max_active_replication_origins == 0 last run, or we just
  // brought up a standby.
  if (fd < 0 && errno === ENOENT) {
    return;
  } else if (fd < 0) {
    throw ereport(24, $c, 774, 'StartupReplicationOrigin')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", path));
  }
  // verify magic, that is written even if nothing was active
  readBytes = read(fd, typed(magic, "u32"), 4) | 0;
  if (readBytes !== 4) {
    if (readBytes < 0) {
      throw ereport(24, $c, 784, 'StartupReplicationOrigin')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", path));
    } else {
      throw ereport(24, $c, 789, 'StartupReplicationOrigin')(errcode(16779816), errmsg("could not read file \"%s\": read %d of %zu", path, readBytes, 4));
    }
  }
  crc = pg_comp_crc32c_sb8(crc, typed(magic, "u32"), 4);
  if (magic[0] !== REPLICATION_STATE_MAGIC) {
    throw ereport(24, $c, 797, 'StartupReplicationOrigin')(errmsg("replication checkpoint has wrong magic %u instead of %u", magic[0], 0x1257dade));
  }
  // we can skip locking here, no other access is possible
  // recover individual states, until there are no more to be found
  while (true) {
    const disk_state = ReplicationStateOnDisk.alloc();
    readBytes = read(fd, disk_state, ReplicationStateOnDisk.$size) | 0;
    if (readBytes < 0) {
      throw ereport(24, $c, 812, 'StartupReplicationOrigin')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", path));
    }
    // no further data
    if (readBytes === 4) {
      file_crc[0] = peek(disk_state, "u32");
      break;
    }
    if (readBytes !== ReplicationStateOnDisk.$size) {
      throw ereport(24, $c, 827, 'StartupReplicationOrigin')(errcode_for_file_access(), errmsg("could not read file \"%s\": read %d of %zu", path, readBytes, ReplicationStateOnDisk.$size));
    }
    crc = pg_comp_crc32c_sb8(crc, disk_state, ReplicationStateOnDisk.$size);
    if (last_state === max_active_replication_origins) {
      throw ereport(24, $c, 836, 'StartupReplicationOrigin')(errcode(16581), errmsg("could not find free replication state, increase \"max_active_replication_origins\""));
    }
    // copy data to shared memory
    ReplicationState.at(replication_states, last_state).roident = disk_state.roident;
    ReplicationState.at(replication_states, last_state).remote_lsn = disk_state.remote_lsn;
    last_state++;
    ereport(15, $c, 845, 'StartupReplicationOrigin')?.(errmsg("recovered replication state of node %d to %X/%08X", disk_state.roident, shr64(disk_state.remote_lsn, 32) >>> 0, disk_state.remote_lsn >>> 0));
  }
  // now check checksum
  crc = (crc ^ 0xffffffff) >>> 0;
  if (file_crc[0] !== crc) {
    throw ereport(24, $c, 854, 'StartupReplicationOrigin')(errcode(16779816), errmsg("replication slot checkpoint has wrong checksum %u, expected %u", crc, file_crc[0]));
  }
  if (CloseTransientFile(fd) !== 0) {
    throw ereport(24, $c, 860, 'StartupReplicationOrigin')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", path));
  }
}

export function replorigin_redo(record: XLogReaderState): void {
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  switch (info) {
    case XLOG_REPLORIGIN_SET:
      {
        const xlrec: xl_replorigin_set = xl_replorigin_set.of(record.record.main_data);
        replorigin_advance(xlrec.node_id, xlrec.remote_lsn, record.EndRecPtr, xlrec.force, false);
        // backward
        // WAL log
        break;
      }
    case XLOG_REPLORIGIN_DROP:
      {
        let xlrec: xl_replorigin_drop = null;
        let i: number = 0;
        xlrec = xl_replorigin_drop.of(record.record.main_data);
        for (i = 0; i < max_active_replication_origins; i++) {
          const state_: ReplicationState = ReplicationState.at(replication_states, i);
          // found our slot
          if (state_.roident === xlrec.node_id) {
            // reset entry
            state_.roident = InvalidReplOriginId;
            state_.remote_lsn = InvalidXLogRecPtr;
            state_.local_lsn = InvalidXLogRecPtr;
            break;
          }
        }
        break;
      }
    default:
      throw elog(24, $c, 908, 'replorigin_redo')("replorigin_redo: unknown op code %u", info);
  }
}

/**
 * Tell the replication origin progress machinery that a commit from 'node'
 * that originated at the LSN remote_commit on the remote node was replayed
 * successfully and that we don't need to do so again. In combination with
 * setting up replorigin_xact_state {.origin_lsn, .origin_timestamp}
 * that ensures we won't lose knowledge about that after a crash if the
 * transaction had a persistent effect (think of asynchronous commits).
 *
 * local_commit needs to be a local LSN of the commit so that we can make sure
 * upon a checkpoint that enough WAL has been persisted to disk.
 *
 * Needs to be called with a RowExclusiveLock on pg_replication_origin,
 * unless running in recovery.
 */
export function replorigin_advance(node: ReplOriginId, remote_commit: XLogRecPtr, local_commit: XLogRecPtr, go_backward: boolean, wal_log: boolean): void {
  let i: number = 0;
  let replication_state: ReplicationState = null;
  let free_state: ReplicationState = null;
  // we don't track DoNotReplicateId
  if (node === DoNotReplicateId) {
    return;
  }
  // XXX: For the case where this is called by WAL replay, it'd be more
  // efficient to restore into a backend local hashtable and only dump into
  // shmem after recovery is finished. Let's wait with implementing that
  // till it's shown to be a measurable expense
  // Lock exclusively, as we may have to create a new table entry.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 40).lock, LW_EXCLUSIVE);
  // Search for either an existing slot for the origin, or a free one we can
  // use.
  for (i = 0; i < max_active_replication_origins; i++) {
    const curstate: ReplicationState = ReplicationState.at(replication_states, i);
    // remember where to insert if necessary
    if (curstate.roident === InvalidReplOriginId && free_state === null) {
      free_state = curstate;
      continue;
    }
    // not our slot
    if (curstate.roident !== node) {
      continue;
    }
    // ok, found slot
    replication_state = curstate;
    LWLockAcquire(replication_state.lock, LW_EXCLUSIVE);
    // Make sure it's not used by somebody else
    if (replication_state.refcount > 0) {
      throw ereport(21, $c, 982, 'replorigin_advance')(errcode(100663621), replication_state.acquired_by !== 0 ? errmsg("replication origin with ID %d is already active for PID %d", replication_state.roident, replication_state.acquired_by) : errmsg("replication origin with ID %d is already active in another process", replication_state.roident));
    }
    break;
  }
  if (replication_state === null && free_state === null) {
    throw ereport(21, $c, 996, 'replorigin_advance')(errcode(16581), errmsg("could not find free replication state slot for replication origin with ID %d", node), errhint("Increase \"max_active_replication_origins\" and try again."));
  }
  if (replication_state === null) {
    // initialize new slot
    LWLockAcquire(free_state.lock, LW_EXCLUSIVE);
    replication_state = free_state;
    replication_state.roident = node;
  }
  // If somebody "forcefully" sets this slot, WAL log it, so it's durable
  // and the standby gets the message. Primarily this will be called during
  // WAL replay (of commit records) where no WAL logging is necessary.
  if (wal_log) {
    const xlrec = xl_replorigin_set.alloc();
    xlrec.remote_lsn = remote_commit;
    xlrec.node_id = node;
    xlrec.force = go_backward;
    XLogBeginInsert();
    XLogRegisterData(xlrec, xl_replorigin_set.$size);
    XLogInsert(RM_REPLORIGIN_ID, XLOG_REPLORIGIN_SET);
  }
  // Due to - harmless - race conditions during a checkpoint we could see
  // values here that are older than the ones we already have in memory. We
  // could also see older values for prepared transactions when the prepare
  // is sent at a later point of time along with commit prepared and there
  // are other transactions commits between prepare and commit prepared. See
  // ReorderBufferFinishPrepared. Don't overwrite those.
  if (go_backward || replication_state.remote_lsn < remote_commit) {
    replication_state.remote_lsn = remote_commit;
  }
  if (local_commit !== 0 && (go_backward || replication_state.local_lsn < local_commit)) {
    replication_state.local_lsn = local_commit;
  }
  LWLockRelease(replication_state.lock);
  // Release *after* changing the LSNs, slot isn't acquired and thus could
  // otherwise be dropped anytime.
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 40).lock);
}

export function replorigin_get_progress(node: ReplOriginId, flush: boolean): XLogRecPtr {
  let i: number = 0;
  let local_lsn: XLogRecPtr = InvalidXLogRecPtr;
  let remote_lsn: XLogRecPtr = InvalidXLogRecPtr;
  // prevent slots from being concurrently dropped
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 40).lock, LW_SHARED);
  for (i = 0; i < max_active_replication_origins; i++) {
    let state_: ReplicationState = null;
    state_ = ReplicationState.at(replication_states, i);
    if (state_.roident === node) {
      LWLockAcquire(state_.lock, LW_SHARED);
      remote_lsn = state_.remote_lsn;
      local_lsn = state_.local_lsn;
      LWLockRelease(state_.lock);
      break;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 40).lock);
  if (flush && local_lsn !== 0) {
    XLogFlush(local_lsn);
  }
  return remote_lsn;
}

/** Helper function to reset the session replication origin */
export function replorigin_session_reset_internal(): void {
  let cv: ConditionVariable = null;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 40).lock, LW_EXCLUSIVE);
  // The origin must be held by at least one process at this point.
  // Reset the PID only if the current session is the first to set up this
  // origin. This avoids clearing the first process's PID when any other
  // session releases the origin.
  if (session_replication_state.acquired_by === MyProcPid) {
    session_replication_state.acquired_by = 0;
  }
  session_replication_state.refcount--;
  cv = session_replication_state.origin_cv;
  session_replication_state = null;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 40).lock);
  ConditionVariableBroadcast(cv);
}

/**
 * Tear down a (possibly) configured session replication origin during process
 * exit.
 */
export function ReplicationOriginExitCleanup(code: number, arg: Datum): void {
  if (session_replication_state === null) {
    return;
  }
  replorigin_session_reset_internal();
}

/**
 * Setup a replication origin in the shared memory struct if it doesn't
 * already exist and cache access to the specific ReplicationSlot so the
 * array doesn't have to be searched when calling
 * replorigin_session_advance().
 *
 * Normally only one such cached origin can exist per process so the cached
 * value can only be set again after the previous value is torn down with
 * replorigin_session_reset(). For this normal case pass acquired_by = 0
 * (meaning the slot is not allowed to be already acquired by another process).
 *
 * However, sometimes multiple processes can safely re-use the same origin slot
 * (for example, multiple parallel apply processes can safely use the same
 * origin, provided they maintain commit order by allowing only one process to
 * commit at a time). For this case the first process must pass acquired_by =
 * 0, and then the other processes sharing that same origin can pass
 * acquired_by = PID of the first process.
 */
let replorigin_session_setup$registered_cleanup: boolean = false;

export function replorigin_session_setup(node: ReplOriginId, acquired_by: number): void {
  let i: number = 0;
  let free_slot: number = -1;
  if (!replorigin_session_setup$registered_cleanup) {
    on_shmem_exit(ReplicationOriginExitCleanup, 0);
    replorigin_session_setup$registered_cleanup = true;
  }
  if (session_replication_state !== null) {
    throw ereport(21, $c, 1171, 'replorigin_session_setup')(errcode(325), errmsg("cannot setup replication origin when one is already setup"));
  }
  // Lock exclusively, as we may have to create a new table entry.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 40).lock, LW_EXCLUSIVE);
  // Search for either an existing slot for the origin, or a free one we can
  // use.
  for (i = 0; i < max_active_replication_origins; i++) {
    const curstate: ReplicationState = ReplicationState.at(replication_states, i);
    // remember where to insert if necessary
    if (curstate.roident === InvalidReplOriginId && free_slot === -1) {
      free_slot = i;
      continue;
    }
    // not our slot
    if (curstate.roident !== node) {
      continue;
    }
    if (acquired_by === 0) {
      // With acquired_by == 0, we need the origin to be free
      if (curstate.acquired_by !== 0) {
        throw ereport(21, $c, 1203, 'replorigin_session_setup')(errcode(100663621), errmsg("replication origin with ID %d is already active for PID %d", curstate.roident, curstate.acquired_by));
      } else if (curstate.refcount > 0) {
        // The origin is in use, but PID is not recorded. This can
        // happen if the process that originally acquired the origin
        // exited without releasing it. To ensure correctness, other
        // processes cannot acquire the origin until all processes
        // currently using it have released it.
        throw ereport(21, $c, 1217, 'replorigin_session_setup')(errcode(100663621), errmsg("replication origin with ID %d is already active in another process", curstate.roident));
      }
    } else {
      // With acquired_by != 0, we need the origin to be active by the
      // given PID
      if (curstate.acquired_by !== acquired_by) {
        throw ereport(21, $c, 1230, 'replorigin_session_setup')(errcode(100663621), errmsg("replication origin with ID %d is not active for PID %d", curstate.roident, acquired_by));
      }
      // Here, it is okay to have refcount > 0 as more than one process
      // can safely re-use the origin.
    }
    // ok, found slot
    session_replication_state = curstate;
    break;
  }
  if (session_replication_state === null) {
    if (acquired_by !== 0) {
      throw ereport(21, $c, 1249, 'replorigin_session_setup')(errcode(325), errmsg("cannot use PID %d for inactive replication origin with ID %d", acquired_by, node));
    }
    // initialize new slot
    if (free_slot === -1) {
      throw ereport(21, $c, 1256, 'replorigin_session_setup')(errcode(16581), errmsg("could not find free replication state slot for replication origin with ID %d", node), errhint("Increase \"max_active_replication_origins\" and try again."));
    }
    session_replication_state = ReplicationState.at(replication_states, free_slot);
    session_replication_state.roident = node;
  }
  if (acquired_by === 0) {
    session_replication_state.acquired_by = MyProcPid;
  } else {
    // Sanity check: the origin must already be acquired by the process
    // passed as input, and at least one process must be using it.
  }
  session_replication_state.refcount++;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 40).lock);
  // probably this one is pointless
  ConditionVariableBroadcast(session_replication_state.origin_cv);
}

/**
 * Reset replay state previously setup in this session.
 *
 * This function may only be called if an origin was setup with
 * replorigin_session_setup().
 */
export function replorigin_session_reset(): void {
  if (session_replication_state === null) {
    throw ereport(21, $c, 1306, 'replorigin_session_reset')(errcode(325), errmsg("no replication origin is configured"));
  }
  // Restrict explicit resetting of the replication origin if it was first
  // acquired by this process and others are still using it. While the
  // system handles this safely (as happens if the first session exits
  // without calling reset), it is best to avoid doing so.
  if (session_replication_state.acquired_by === MyProcPid && session_replication_state.refcount > 1) {
    throw ereport(21, $c, 1318, 'replorigin_session_reset')(errcode(325), errmsg("cannot reset replication origin with ID %d because it is still in use by other processes", session_replication_state.roident), errdetail("This session is the first process for this replication origin, and other processes are currently sharing it."), errhint("Reset the replication origin in all other processes before retrying."));
  }
  replorigin_session_reset_internal();
}

/**
 * Do the same work replorigin_advance() does, just on the session's
 * configured origin.
 *
 * This is noticeably cheaper than using replorigin_advance().
 */
export function replorigin_session_advance(remote_commit: XLogRecPtr, local_commit: XLogRecPtr): void {
  LWLockAcquire(session_replication_state.lock, LW_EXCLUSIVE);
  if (session_replication_state.local_lsn < local_commit) {
    session_replication_state.local_lsn = local_commit;
  }
  if (session_replication_state.remote_lsn < remote_commit) {
    session_replication_state.remote_lsn = remote_commit;
  }
  LWLockRelease(session_replication_state.lock);
}

/**
 * Ask the machinery about the point up to which we successfully replayed
 * changes from an already setup replication origin.
 */
export function replorigin_session_get_progress(flush: boolean): XLogRecPtr {
  let remote_lsn: XLogRecPtr = 0;
  let local_lsn: XLogRecPtr = 0;
  LWLockAcquire(session_replication_state.lock, LW_SHARED);
  remote_lsn = session_replication_state.remote_lsn;
  local_lsn = session_replication_state.local_lsn;
  LWLockRelease(session_replication_state.lock);
  if (flush && local_lsn !== 0) {
    XLogFlush(local_lsn);
  }
  return remote_lsn;
}

/**
 * Clear the per-transaction replication origin state.
 *
 * replorigin_xact_state.origin is also cleared if clear_origin is set.
 */
export function replorigin_xact_clear(clear_origin: boolean): void {
  replorigin_xact_state.origin_lsn = InvalidXLogRecPtr;
  replorigin_xact_state.origin_timestamp = 0n;
  if (clear_origin) {
    replorigin_xact_state.origin = InvalidReplOriginId;
  }
}

// SQL functions for working with replication origin.
//
// These mostly should be fairly short wrappers around more generic functions.

/**
 * Create replication origin for the passed in name, and return the assigned
 * oid.
 */
export function pg_replication_origin_create(fcinfo: FunctionCallInfoBaseData): Datum {
  let name: Ptr = null;
  let roident: ReplOriginId = 0;
  replorigin_check_prerequisites(false, false);
  name = text_to_cstring(DatumGetPointer(fcinfo.args[0].value));
  // Replication origins "any and "none" are reserved for system options.
  // The origins "pg_xxx" are reserved for internal use.
  if (IsReservedName(name) || IsReservedOriginName(name)) {
    throw ereport(21, $c, 1412, 'pg_replication_origin_create')(errcode(151818372), errmsg("replication origin name \"%s\" is reserved", name), errdetail("Origin names \"%s\", \"%s\", and names starting with \"pg_\" are reserved.", "any", "none"));
  }
  // If built with appropriate switch, whine when regression-testing
  // conventions for replication origin names are violated.
  roident = replorigin_create(name);
  pfree(name);
  return ObjectIdGetDatum(roident);
}

/** Drop replication origin. */
export function pg_replication_origin_drop(fcinfo: FunctionCallInfoBaseData): Datum {
  let name: Ptr = null;
  replorigin_check_prerequisites(false, false);
  name = text_to_cstring(DatumGetPointer(fcinfo.args[0].value));
  replorigin_drop_by_name(name, false, true);
  pfree(name);
  return 0;
}

/** Return oid of a replication origin. */
export function pg_replication_origin_oid(fcinfo: FunctionCallInfoBaseData): Datum {
  let name: Ptr = null;
  let roident: ReplOriginId = 0;
  replorigin_check_prerequisites(false, false);
  name = text_to_cstring(DatumGetPointer(fcinfo.args[0].value));
  roident = replorigin_by_name(name, true);
  pfree(name);
  if (roident !== 0) {
    return ObjectIdGetDatum(roident);
  }
  fcinfo.isnull = true;
  return 0;
}

/** Setup a replication origin for this session. */
export function pg_replication_origin_session_setup(fcinfo: FunctionCallInfoBaseData): Datum {
  let name: Ptr = null;
  let origin: ReplOriginId = 0;
  let pid: number = 0;
  replorigin_check_prerequisites(true, false);
  name = text_to_cstring(DatumGetPointer(fcinfo.args[0].value));
  origin = replorigin_by_name(name, false);
  pid = DatumGetInt32(fcinfo.args[1].value);
  replorigin_session_setup(origin, pid);
  replorigin_xact_state.origin = origin;
  pfree(name);
  return 0;
}

/** Reset previously setup origin in this session */
export function pg_replication_origin_session_reset(fcinfo: FunctionCallInfoBaseData): Datum {
  replorigin_check_prerequisites(true, false);
  replorigin_session_reset();
  replorigin_xact_clear(true);
  return 0;
}

/** Has a replication origin been setup for this session. */
export function pg_replication_origin_session_is_setup(fcinfo: FunctionCallInfoBaseData): Datum {
  replorigin_check_prerequisites(false, false);
  return BoolGetDatum(replorigin_xact_state.origin !== 0);
}

/**
 * Return the replication progress for origin setup in the current session.
 *
 * If 'flush' is set to true it is ensured that the returned value corresponds
 * to a local transaction that has been flushed. This is useful if asynchronous
 * commits are used when replaying replicated transactions.
 */
export function pg_replication_origin_session_progress(fcinfo: FunctionCallInfoBaseData): Datum {
  let remote_lsn: XLogRecPtr = InvalidXLogRecPtr;
  const flush: boolean = DatumGetBool(fcinfo.args[0].value);
  replorigin_check_prerequisites(true, false);
  if (session_replication_state === null) {
    throw ereport(21, $c, 1542, 'pg_replication_origin_session_progress')(errcode(325), errmsg("no replication origin is configured"));
  }
  remote_lsn = replorigin_session_get_progress(flush);
  if (remote_lsn === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return LSNGetDatum(remote_lsn);
}

export function pg_replication_origin_xact_setup(fcinfo: FunctionCallInfoBaseData): Datum {
  const location: XLogRecPtr = DatumGetLSN(fcinfo.args[0].value);
  replorigin_check_prerequisites(true, false);
  if (session_replication_state === null) {
    throw ereport(21, $c, 1562, 'pg_replication_origin_xact_setup')(errcode(325), errmsg("no replication origin is configured"));
  }
  replorigin_xact_state.origin_lsn = location;
  replorigin_xact_state.origin_timestamp = DatumGetTimestampTz(fcinfo.args[1].value);
  return 0;
}

export function pg_replication_origin_xact_reset(fcinfo: FunctionCallInfoBaseData): Datum {
  replorigin_check_prerequisites(true, false);
  // Do not clear the session origin
  replorigin_xact_clear(false);
  return 0;
}

export function pg_replication_origin_advance(fcinfo: FunctionCallInfoBaseData): Datum {
  const name: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const remote_commit: XLogRecPtr = DatumGetLSN(fcinfo.args[1].value);
  let node: ReplOriginId = 0;
  replorigin_check_prerequisites(true, false);
  // lock to prevent the replication origin from vanishing
  LockRelationOid(ReplicationOriginRelationId, RowExclusiveLock);
  node = replorigin_by_name(text_to_cstring(name), false);
  // Can't sensibly pass a local commit to be flushed at checkpoint - this
  // xact hasn't committed yet. This is why this function should be used to
  // set up the initial replication state, but not for replay.
  replorigin_advance(node, remote_commit, InvalidXLogRecPtr, true, true); // go backward
  // WAL log
  UnlockRelationOid(ReplicationOriginRelationId, RowExclusiveLock);
  return 0;
}

/**
 * Return the replication progress for an individual replication origin.
 *
 * If 'flush' is set to true it is ensured that the returned value corresponds
 * to a local transaction that has been flushed. This is useful if asynchronous
 * commits are used when replaying replicated transactions.
 */
export function pg_replication_origin_progress(fcinfo: FunctionCallInfoBaseData): Datum {
  let name: Ptr = null;
  let flush: boolean = false;
  let roident: ReplOriginId = 0;
  let remote_lsn: XLogRecPtr = InvalidXLogRecPtr;
  replorigin_check_prerequisites(true, true);
  name = text_to_cstring(DatumGetPointer(fcinfo.args[0].value));
  flush = DatumGetBool(fcinfo.args[1].value);
  roident = replorigin_by_name(name, false);
  remote_lsn = replorigin_get_progress(roident, flush);
  if (remote_lsn === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return LSNGetDatum(remote_lsn);
}

export function pg_show_replication_origin_status(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let i: number = 0;
  // we want to return 0 rows if slot is set to zero
  replorigin_check_prerequisites(false, true);
  InitMaterializedSRF(fcinfo, 0);
  // prevent slots from being concurrently dropped
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 40).lock, LW_SHARED);
  // Iterate through all possible replication_states, display if they are
  // filled. Note that we do not take any locks, so slightly corrupted/out
  // of date values are a possibility.
  for (i = 0; i < max_active_replication_origins; i++) {
    let state_: ReplicationState = null;
    const roname = [null] as Arr<Ptr>;
    state_ = ReplicationState.at(replication_states, i);
    // unused slot, nothing to display
    if (state_.roident === InvalidReplOriginId) {
      continue;
    }
    const values = newArray<Datum>(4, 0);
    fillAs(values, "datum", 0, 32);
    const nulls = newArray(4, false);
    fillAs(nulls, "bool", 1, 4);
    values[0] = ObjectIdGetDatum(state_.roident);
    nulls[0] = false;
    // We're not preventing the origin to be dropped concurrently, so
    // silently accept that it might be gone.
    if (replorigin_by_oid(state_.roident, true, roname)) {
      values[1] = cstring_to_text(roname[0]) ?? 0;
      nulls[1] = false;
    }
    LWLockAcquire(state_.lock, LW_SHARED);
    values[2] = LSNGetDatum(state_.remote_lsn);
    nulls[2] = false;
    values[3] = LSNGetDatum(state_.local_lsn);
    nulls[3] = false;
    LWLockRelease(state_.lock);
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 40).lock);
  return 0;
}

// tablesync.c
//   PostgreSQL logical replication: initial table data synchronization
//
// Copyright (c) 2012-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/replication/logical/tablesync.c
//
// NOTES
//   This file contains code for initial table data synchronization for
//   logical replication.
//
//   The initial data synchronization is done separately for each table,
//   in a separate apply worker that only fetches the initial snapshot data
//   from the publisher and then synchronizes the position in the stream with
//   the leader apply worker.
//
//   There are several reasons for doing the synchronization this way:
//    - It allows us to parallelize the initial data synchronization
//    which lowers the time needed for it to happen.
//    - The initial synchronization does not have to hold the xid and LSN
//    for the time it takes to copy data of all tables, causing less
//    bloat and lower disk consumption compared to doing the
//    synchronization in a single process for the whole database.
//    - It allows us to synchronize any tables added after the initial
//    synchronization has finished.
//
//   The stream position synchronization works in multiple steps:
//    - Apply worker requests a tablesync worker to start, setting the new
//    table state to INIT.
//    - Tablesync worker starts; changes table state from INIT to DATASYNC while
//    copying.
//    - Tablesync worker does initial table copy; there is a FINISHEDCOPY (sync
//    worker specific) state to indicate when the copy phase has completed, so
//    if the worker crashes with this (non-memory) state then the copy will not
//    be re-attempted.
//    - Tablesync worker then sets table state to SYNCWAIT; waits for state change.
//    - Apply worker periodically checks for tables in SYNCWAIT state.  When
//    any appear, it sets the table state to CATCHUP and starts loop-waiting
//    until either the table state is set to SYNCDONE or the sync worker
//    exits.
//    - After the sync worker has seen the state change to CATCHUP, it will
//    read the stream and apply changes (acting like an apply worker) until
//    it catches up to the specified stream position.  Then it sets the
//    state to SYNCDONE.  There might be zero changes applied between
//    CATCHUP and SYNCDONE, because the sync worker might be ahead of the
//    apply worker.
//    - Once the state is set to SYNCDONE, the apply will continue tracking
//    the table until it reaches the SYNCDONE stream position, at which
//    point it sets state to READY and stops tracking.  Again, there might
//    be zero changes in between.
//
//   So the state progression is always: INIT -> DATASYNC -> FINISHEDCOPY
//   -> SYNCWAIT -> CATCHUP -> SYNCDONE -> READY.
//
//   The catalog pg_subscription_rel is used to keep information about
//   subscribed tables and their state.  The catalog holds all states
//   except SYNCWAIT and CATCHUP which are only in shared memory.
//
//   Example flows look like this:
//    - Apply is in front:
//     sync:8
//     -> set in catalog FINISHEDCOPY
//     -> set in memory SYNCWAIT
//     apply:10
//     -> set in memory CATCHUP
//     -> enter wait-loop
//     sync:10
//     -> set in catalog SYNCDONE
//     -> exit
//     apply:10
//     -> exit wait-loop
//     -> continue rep
//     apply:11
//     -> set in catalog READY
//
//    - Sync is in front:
//     sync:10
//     -> set in catalog FINISHEDCOPY
//     -> set in memory SYNCWAIT
//     apply:8
//     -> set in memory CATCHUP
//     -> continue per-table filtering
//     sync:10
//     -> set in catalog SYNCDONE
//     -> exit
//     apply:10
//     -> set in catalog READY
//     -> stop per-table filtering
//     -> continue rep
import { heap_freetuple, heap_modify_tuple } from '../../access/common/heaptuple.ts';
import { table_close, table_open } from '../../access/table/table.ts';
import { AbortOutOfAnyTransaction, CommandCounterIncrement, CommitTransactionCommand, IsTransactionState, StartTransactionCommand } from '../../access/transam/xact.ts';
import { GetSystemIdentifier } from '../../access/transam/xlog.ts';
import { aclcheck_error, pg_class_aclcheck } from '../../catalog/aclchk.ts';
import { CatalogTupleUpdate } from '../../catalog/indexing.ts';
import { get_relkind_objtype } from '../../catalog/objectaddress.ts';
import { GetPublicationsStr, GetSubscriptionRelState, UpdateSubscriptionRelState } from '../../catalog/pg_subscription.ts';
import { BeginCopyFrom, CopyFrom, EndCopyFrom } from '../../commands/copyfrom.ts';
import { ReplicationSlotDropAtPubNode } from '../../commands/subscriptioncmds.ts';
import { ExecDropSingleTupleTableSlot, MakeSingleTupleTableSlot, TTSOpsMinimalTuple } from '../../executor/execTuples.ts';
import { bms_add_member, bms_is_member } from '../../nodes/bitmapset.ts';
import { lappend, list_free_deep, list_make1_impl } from '../../nodes/list.ts';
import { makeDefElem } from '../../nodes/makefuncs.ts';
import { makeString } from '../../nodes/value.ts';
import { make_parsestate } from '../../parser/parse_node.ts';
import { addRangeTableEntryForRelation } from '../../parser/parse_relation.ts';
import { ApplyLauncherForgetWorkerStartTime, MyLogicalRepWorker, logicalrep_sync_worker_count, logicalrep_worker_find, logicalrep_worker_wakeup_ptr } from './launcher.ts';
import { replorigin_advance, replorigin_by_name, replorigin_create, replorigin_drop_by_name, replorigin_session_get_progress, replorigin_session_reset, replorigin_session_setup, replorigin_xact_clear, replorigin_xact_state } from './origin.ts';
import { logicalrep_rel_close, logicalrep_rel_open, logicalrep_relmap_update } from './relation.ts';
import { FetchRelationStates, FinishSyncWorker, launch_sync_worker } from './syncutils.ts';
import { ApplyContext, DisableSubscriptionAndExit, LogRepWorkerWalRcvConn, MySubscription, MySubscriptionConninfo, ReplicationOriginNameForLogicalRep, SetupApplyOrSyncWorker, set_LogRepWorkerWalRcvConn, set_apply_error_context_origin, set_stream_options, start_apply } from './worker.ts';
import { WalReceiverFunctions } from '../walreceiver.ts';
import { proc_exit } from '../../storage/ipc/ipc.ts';
import { ResetLatch, WaitLatch, WaitLatchOrSocket } from '../../storage/ipc/latch.ts';
import { LockRelationOid, LockSharedObject, UnlockRelationOid } from '../../storage/lmgr/lmgr.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { pgstat_report_stat } from '../../utils/activity/pgstat.ts';
import { pgstat_report_subscription_error } from '../../utils/activity/pgstat_subscription.ts';
import { quote_literal_cstr } from '../../utils/adt/quote.ts';
import { quote_identifier, quote_qualified_identifier } from '../../utils/adt/ruleutils.ts';
import { text_to_cstring } from '../../utils/adt/varlena.ts';
import { get_namespace_name } from '../../utils/cache/lsyscache.ts';
import { SearchSysCacheCopy } from '../../utils/cache/syscache.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { pg_detoast_datum } from '../../utils/fmgr/fmgr.ts';
import { MyLatch } from '../../utils/init/globals.ts';
import { GetUserId, GetUserNameFromId } from '../../utils/init/miscinit.ts';
import { RestoreUserContext, SwitchToUntrustedUser } from '../../utils/init/usercontext.ts';
import { check_enable_rls } from '../../utils/misc/rls.ts';
import { MemoryContextStrdup } from '../../utils/mmgr/mcxt.ts';
import { tuplestore_gettupleslot, tuplestore_tuple_count } from '../../utils/sort/tuplestore.ts';
import { GetTransactionSnapshot, InvalidateCatalogSnapshot, PopActiveSnapshot, PushActiveSnapshot } from '../../utils/time/snapmgr.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoString, destroyStringInfo, initStringInfo, makeStringInfo, resetStringInfo } from '../../../common/stringinfo.ts';
import { MaxTupleAttributeNumber } from '../../../include/access/htup_details.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { RELKIND_PARTITIONED_TABLE, RELKIND_RELATION } from '../../../include/catalog/pg_class_d.ts';
import { ReplicationOriginRelationId } from '../../../include/catalog/pg_replication_origin_d.ts';
import { Anum_pg_subscription_subtwophasestate, LOGICALREP_TWOPHASE_STATE_PENDING, SubscriptionRelationId } from '../../../include/catalog/pg_subscription_d.ts';
import { SUBREL_STATE_CATCHUP, SUBREL_STATE_DATASYNC, SUBREL_STATE_FINISHEDCOPY, SUBREL_STATE_READY, SUBREL_STATE_SYNCDONE, SUBREL_STATE_SYNCWAIT, SUBREL_STATE_UNKNOWN, SubscriptionRelRelationId } from '../../../include/catalog/pg_subscription_rel_d.ts';
import { BOOLOID, CHAROID, INT2OID, INT2VECTOROID, OIDOID, TEXTOID } from '../../../include/catalog/pg_type_d.ts';
import { SUBSCRIPTIONOID } from '../../../include/catalog/syscache_ids.ts';
import { ExecClearTuple, slot_getattr } from '../../../include/executor/tuptable.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { T_List } from '../../../include/nodes/nodes.ts';
import { ACL_INSERT } from '../../../include/nodes/parsenodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { for_each_from_setup, list_make_ptr_cell, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { NAMEDATALEN } from '../../../include/pg_config_manual.ts';
import { PGINVALID_SOCKET } from '../../../include/port.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { LogicalRepRelation } from '../../../include/replication/logicalproto.ts';
import { WALRCV_OK_COMMAND, WALRCV_OK_COPY_OUT, WALRCV_OK_TUPLES, WalRcvStreamOptions } from '../../../include/replication/walreceiver.ts';
import { walrcv_clear_result } from '../../../include/replication/walreceiver.inline.ts';
import { CRS_USE_SNAPSHOT } from '../../../include/replication/walsender.ts';
import { WORKERTYPE_APPLY, WORKERTYPE_TABLESYNC } from '../../../include/replication/worker_internal.ts';
import { AccessShareLock, NoLock, RowExclusiveLock } from '../../../include/storage/lockdefs.ts';
import { LWLockPadded, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET, WL_SOCKET_READABLE, WL_TIMEOUT } from '../../../include/storage/waiteventset.ts';
import { ACLCHECK_OK } from '../../../include/utils/acl.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { HASHCTL, HASH_BLOBS, HASH_ELEM, HASH_ENTER } from '../../../include/utils/hsearch.ts';
import { RLS_ENABLED } from '../../../include/utils/rls.ts';
import { UserContext } from '../../../include/utils/usercontext.ts';
import { WAIT_EVENT_LOGICAL_SYNC_DATA, WAIT_EVENT_LOGICAL_SYNC_STATE_CHANGE } from '../../../include/utils/wait_event_types.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, alignDown, arrAt, byteArray, copyAs, elemAt, fieldBox, fillAs, newArray, newBytes, numbers, readI32, refAt, shr64, typed } from '../../../runtime/c.ts';
import { CharGetDatum, DatumGetBool, DatumGetChar, DatumGetInt16, DatumGetInt32, DatumGetObjectId, DatumGetPointer, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { catchError, elog, ereport, rethrow, tryEnd, tryStart } from '../../../runtime/error.ts';
import { hash_create, hash_destroy, hash_search } from '../../../runtime/hash.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, spinOff, spinOn } from '../../../runtime/process.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { ReplOriginId, TimeLineID, XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { SubscriptionRelState } from '../../../include/catalog/pg_subscription_rel.ts';
import type { CopyFromStateData } from '../../../include/commands/copyfrom_internal.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { TupleTableSlot } from '../../../include/executor/tuptable.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { ParseState } from '../../../include/parser/parse_node.ts';
import type { pgsocket } from '../../../include/port.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { LogicalRepRelMapEntry } from '../../../include/replication/logicalrelation.ts';
import type { WalRcvExecResult } from '../../../include/replication/walreceiver.ts';
import type { LogicalRepWorker } from '../../../include/replication/worker_internal.ts';
import type { AclResult } from '../../../include/utils/acl.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export class tablesync_start_time_mapping extends Struct {
  relid: Oid = 0;
  last_start_time$v: TimestampTz = 0n;
  last_start_time$p: Arr<TimestampTz> = null;
  get last_start_time(): TimestampTz { const p = this.last_start_time$p; return p === null ? this.last_start_time$v : p[0]; }
  set last_start_time(v: TimestampTz) { const p = this.last_start_time$p; if (p === null) this.last_start_time$v = v; else p[0] = v; }
  get last_start_time$(): Arr<TimestampTz> { return (this.last_start_time$p ??= fieldBox(this.last_start_time$v, "i64")); }
  $copy(s: any): void { this.relid = s.relid; this.last_start_time = s.last_start_time; }
  $clear(): void { this.relid = 0; this.last_start_time = 0n; }
  static at(p: tablesync_start_time_mapping, i: number): tablesync_start_time_mapping { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["relid", 0, "u32", 0], ["last_start_time", 8, "i64", 0]];
}

/** For error reports. */
const $c = 'tablesync.c';

export let table_states_not_ready: List = null;
export function set_table_states_not_ready(v: List): List { return (table_states_not_ready = v); }

export let copybuf: StringInfoData = null;
export function set_copybuf(v: StringInfoData): StringInfoData { return (copybuf = v); }

/**
 * Wait until the relation sync state is set in the catalog to the expected
 * one; return true when it happens.
 *
 * Returns false if the table sync worker or the table itself have
 * disappeared, or the table state has been reset.
 *
 * Currently, this is used in the apply worker when transitioning from
 * CATCHUP state to SYNCDONE.
 */
export function wait_for_table_state_change(relid: Oid, expected_state: number): boolean {
  let state_: number = 0;
  for (;;) {
    let worker: LogicalRepWorker = null;
    const statelsn = [0];
    CHECK_FOR_INTERRUPTS();
    InvalidateCatalogSnapshot();
    state_ = GetSubscriptionRelState(MyLogicalRepWorker.subid, relid, statelsn);
    if (state_ === SUBREL_STATE_UNKNOWN) {
      break;
    }
    if (state_ === expected_state) {
      return true;
    }
    // Check if the sync worker is still running and bail if not.
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_SHARED);
    worker = logicalrep_worker_find(WORKERTYPE_TABLESYNC, MyLogicalRepWorker.subid, relid, false);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
    if (worker === null) {
      break;
    }
    WaitLatch(MyLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, 1000, WAIT_EVENT_LOGICAL_SYNC_STATE_CHANGE);
    ResetLatch(MyLatch);
  }
  return false;
}

/**
 * Wait until the apply worker changes the state of our synchronization
 * worker to the expected one.
 *
 * Used when transitioning from SYNCWAIT state to CATCHUP.
 *
 * Returns false if the apply worker has disappeared.
 */
export function wait_for_worker_state_change(expected_state: number): boolean {
  let rc: number = 0;
  for (;;) {
    let worker: LogicalRepWorker = null;
    CHECK_FOR_INTERRUPTS();
    // Done if already in correct state.  (We assume this fetch is atomic
    // enough to not give a misleading answer if we do it with no lock.)
    if (MyLogicalRepWorker.relstate === expected_state) {
      return true;
    }
    // Bail out if the apply worker has died, else signal it we're
    // waiting.
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_SHARED);
    worker = logicalrep_worker_find(WORKERTYPE_APPLY, MyLogicalRepWorker.subid, InvalidOid, false);
    if (worker !== null && worker.proc !== null) {
      logicalrep_worker_wakeup_ptr(worker);
    }
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
    if (worker === null) {
      break;
    }
    // Wait.  We expect to get a latch signal back from the apply worker,
    // but use a timeout in case it dies without sending one.
    rc = WaitLatch(MyLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, 1000, WAIT_EVENT_LOGICAL_SYNC_STATE_CHANGE);
    if (rc & WL_LATCH_SET) {
      ResetLatch(MyLatch);
    }
  }
  return false;
}

/**
 * Handle table synchronization cooperation from the synchronization
 * worker.
 *
 * If the sync worker is in CATCHUP state and reached (or passed) the
 * predetermined synchronization point in the WAL stream, mark the table as
 * SYNCDONE and finish.
 */
export function ProcessSyncingTablesForSync(current_lsn: XLogRecPtr): void {
  spinOn(MyLogicalRepWorker.$m, MyLogicalRepWorker.$o + 64);
  if (MyLogicalRepWorker.relstate === SUBREL_STATE_CATCHUP && current_lsn >= MyLogicalRepWorker.relstate_lsn) {
    const tli = [0];
    MyLogicalRepWorker.relstate = SUBREL_STATE_SYNCDONE;
    MyLogicalRepWorker.relstate_lsn = current_lsn;
    spinOff(MyLogicalRepWorker.$m, MyLogicalRepWorker.$o + 64);
    // UpdateSubscriptionRelState must be called within a transaction.
    if (!IsTransactionState()) {
      StartTransactionCommand();
    }
    UpdateSubscriptionRelState(MyLogicalRepWorker.subid, MyLogicalRepWorker.relid, MyLogicalRepWorker.relstate, MyLogicalRepWorker.relstate_lsn, false);
    // End streaming so that LogRepWorkerWalRcvConn can be used to drop
    // the slot.
    WalReceiverFunctions.walrcv_endstreaming(LogRepWorkerWalRcvConn, tli);
    const syncslotname = byteArray([0], 64);
    // Cleanup the tablesync slot.
    //
    // This has to be done after updating the state because otherwise if
    // there is an error while doing the database operations we won't be
    // able to rollback dropped slot.
    ReplicationSlotNameForTablesync(MyLogicalRepWorker.subid, MyLogicalRepWorker.relid, syncslotname, 64);
    // It is important to give an error if we are unable to drop the slot,
    // otherwise, it won't be dropped till the corresponding subscription
    // is dropped. So passing missing_ok = false.
    ReplicationSlotDropAtPubNode(LogRepWorkerWalRcvConn, syncslotname, false);
    CommitTransactionCommand();
    pgstat_report_stat(false);
    // Start a new transaction to clean up the tablesync origin tracking.
    // This transaction will be ended within the FinishSyncWorker(). Now,
    // even, if we fail to remove this here, the apply worker will ensure
    // to clean it up afterward.
    //
    // We need to do this after the table state is set to SYNCDONE.
    // Otherwise, if an error occurs while performing the database
    // operation, the worker will be restarted and the in-memory state of
    // replication progress (remote_lsn) won't be rolled-back which would
    // have been cleared before restart. So, the restarted worker will use
    // invalid replication progress state resulting in replay of
    // transactions that have already been applied.
    StartTransactionCommand();
    const originname = byteArray([0], 64);
    ReplicationOriginNameForLogicalRep(MyLogicalRepWorker.subid, MyLogicalRepWorker.relid, originname, 64);
    // Resetting the origin session removes the ownership of the slot.
    // This is needed to allow the origin to be dropped.
    replorigin_session_reset();
    replorigin_xact_clear(true);
    // Drop the tablesync's origin tracking if exists.
    //
    // There is a chance that the user is concurrently performing refresh
    // for the subscription where we remove the table state and its origin
    // or the apply worker would have removed this origin. So passing
    // missing_ok = true.
    replorigin_drop_by_name(originname, true, false);
    FinishSyncWorker();
  } else {
    spinOff(MyLogicalRepWorker.$m, MyLogicalRepWorker.$o + 64);
  }
}

/**
 * Handle table synchronization cooperation from the apply worker.
 *
 * Walk over all subscription tables that are individually tracked by the
 * apply process (currently, all that have state other than
 * SUBREL_STATE_READY) and manage synchronization for them.
 *
 * If there are tables that need synchronizing and are not being synchronized
 * yet, start sync workers for them (if there are free slots for sync
 * workers).  To prevent starting the sync worker for the same relation at a
 * high frequency after a failure, we store its last start time with each sync
 * state info.  We start the sync worker for the same relation after waiting
 * at least wal_retrieve_retry_interval.
 *
 * For tables that are being synchronized already, check if sync workers
 * either need action from the apply worker or have finished.  This is the
 * SYNCWAIT to CATCHUP transition.
 *
 * If the synchronization position is reached (SYNCDONE), then the table can
 * be marked as READY and is no longer tracked.
 */
let ProcessSyncingTablesForApply$last_start_times: HTAB = null;

export function ProcessSyncingTablesForApply(current_lsn: XLogRecPtr): void {
  let lc: ListCell = null;
  const started_tx = [false];
  let should_exit: boolean = false;
  let rel: RelationData = null;
  // We need up-to-date sync state info for subscription tables here.
  FetchRelationStates(null, null, started_tx);
  // Prepare a hash table for tracking last start times of workers, to avoid
  // immediate restarts.  We don't need it if there are no tables that need
  // syncing.
  if (table_states_not_ready !== null && ProcessSyncingTablesForApply$last_start_times === null) {
    const ctl = new HASHCTL();
    ctl.keysize = 4;
    ctl.entrysize = tablesync_start_time_mapping.$size, ctl.$entry = tablesync_start_time_mapping;
    ProcessSyncingTablesForApply$last_start_times = hash_create($("Logical replication table sync worker start times"), 256n, ctl, HASH_ELEM | HASH_BLOBS);
  // Clean up the hash table when we're done with all tables (just to
  // release the bit of memory).
  } else if (table_states_not_ready === null && ProcessSyncingTablesForApply$last_start_times !== null) {
    hash_destroy(ProcessSyncingTablesForApply$last_start_times);
    ProcessSyncingTablesForApply$last_start_times = null;
  }
  // Process all tables that are being synchronized.
  for (let lc__state = { l: table_states_not_ready, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rstate: SubscriptionRelState = lc.ptr_value;
    if (!started_tx[0]) {
      StartTransactionCommand();
      started_tx[0] = true;
    }
    if (rstate.state === SUBREL_STATE_SYNCDONE) {
      // Apply has caught up to the position where the table sync has
      // finished.  Mark the table as ready so that the apply will just
      // continue to replicate it normally.
      if (current_lsn >= rstate.lsn) {
        rstate.state = SUBREL_STATE_READY;
        rstate.lsn = current_lsn;
        // Remove the tablesync origin tracking if exists.
        //
        // There is a chance that the user is concurrently performing
        // refresh for the subscription where we remove the table
        // state and its origin or the tablesync worker would have
        // already removed this origin. We can't rely on tablesync
        // worker to remove the origin tracking as if there is any
        // error while dropping we won't restart it to drop the
        // origin. So passing missing_ok = true.
        //
        // Lock the subscription and origin in the same order as we
        // are doing during DDL commands to avoid deadlocks. See
        // AlterSubscription_refresh.
        LockSharedObject(SubscriptionRelationId, MyLogicalRepWorker.subid, 0, AccessShareLock);
        if (rel === null) {
          rel = table_open(SubscriptionRelRelationId, RowExclusiveLock);
        }
        const originname = newBytes(64);
        ReplicationOriginNameForLogicalRep(MyLogicalRepWorker.subid, rstate.relid, originname, 64);
        replorigin_drop_by_name(originname, true, false);
        // Update the state to READY only after the origin cleanup.
        UpdateSubscriptionRelState(MyLogicalRepWorker.subid, rstate.relid, rstate.state, rstate.lsn, true);
      }
    } else {
      let syncworker: LogicalRepWorker = null;
      // Look for a sync worker for this relation.
      LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_SHARED);
      syncworker = logicalrep_worker_find(WORKERTYPE_TABLESYNC, MyLogicalRepWorker.subid, rstate.relid, false);
      if (syncworker) {
        // Found one, update our copy of its state
        spinOn(syncworker.$m, syncworker.$o + 64);
        rstate.state = syncworker.relstate;
        rstate.lsn = syncworker.relstate_lsn;
        if (rstate.state === SUBREL_STATE_SYNCWAIT) {
          // Sync worker is waiting for apply.  Tell sync worker it
          // can catchup now.
          syncworker.relstate = SUBREL_STATE_CATCHUP;
          syncworker.relstate_lsn = syncworker.relstate_lsn > current_lsn ? syncworker.relstate_lsn : current_lsn;
        }
        spinOff(syncworker.$m, syncworker.$o + 64);
        // If we told worker to catch up, wait for it.
        if (rstate.state === SUBREL_STATE_SYNCWAIT) {
          // Signal the sync worker, as it may be waiting for us.
          if (syncworker.proc) {
            logicalrep_worker_wakeup_ptr(syncworker);
          }
          // Now safe to release the LWLock
          LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
          if (started_tx[0]) {
            // We must commit the existing transaction to release
            // the existing locks before entering a busy loop.
            // This is required to avoid any undetected deadlocks
            // due to any existing lock as deadlock detector won't
            // be able to detect the waits on the latch.
            //
            // Also close any tables prior to the commit.
            if (rel) {
              table_close(rel, NoLock);
              rel = null;
            }
            CommitTransactionCommand();
            pgstat_report_stat(false);
          }
          // Enter busy loop and wait for synchronization worker to
          // reach expected state (or die trying).
          StartTransactionCommand();
          started_tx[0] = true;
          wait_for_table_state_change(rstate.relid, SUBREL_STATE_SYNCDONE);
        } else {
          LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
        }
      } else {
        // If there is no sync worker for this table yet, count
        // running sync workers for this subscription, while we have
        // the lock.
        const nsyncworkers: number = logicalrep_sync_worker_count(MyLogicalRepWorker.subid);
        let hentry: tablesync_start_time_mapping = null;
        const found = [false];
        // Now safe to release the LWLock
        LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
        hentry = hash_search(ProcessSyncingTablesForApply$last_start_times, typed(rstate.relid$, "u32"), HASH_ENTER, found);
        if (!found[0]) {
          hentry.last_start_time = 0n;
        }
        launch_sync_worker(WORKERTYPE_TABLESYNC, nsyncworkers, rstate.relid, hentry.last_start_time$);
      }
    }
  }
  // Close table if opened
  if (rel) {
    table_close(rel, NoLock);
  }
  if (started_tx[0]) {
    // Even when the two_phase mode is requested by the user, it remains
    // as 'pending' until all tablesyncs have reached READY state.
    //
    // When this happens, we restart the apply worker and (if the
    // conditions are still ok) then the two_phase tri-state will become
    // 'enabled' at that time.
    //
    // Note: If the subscription has no tables then leave the state as
    // PENDING, which allows ALTER SUBSCRIPTION ... REFRESH PUBLICATION to
    // work.
    if (MySubscription.twophasestate === LOGICALREP_TWOPHASE_STATE_PENDING) {
      CommandCounterIncrement(); // make updates visible
      if (AllTablesyncsReady()) {
        ereport(15, $c, 599, 'ProcessSyncingTablesForApply')?.(errmsg("logical replication apply worker for subscription \"%s\" will restart so that two_phase can be enabled", MySubscription.name));
        should_exit = true;
      }
    }
    CommitTransactionCommand();
    pgstat_report_stat(true);
  }
  if (should_exit) {
    // Reset the last-start time for this worker so that the launcher will
    // restart it without waiting for wal_retrieve_retry_interval.
    ApplyLauncherForgetWorkerStartTime(MySubscription.oid);
    proc_exit(0);
  }
}

/** Create list of columns for COPY based on logical relation mapping. */
export function make_copy_attnamelist(rel: LogicalRepRelMapEntry): List {
  let attnamelist: List = null;
  let i: number = 0;
  for (i = 0; i < rel.natts; i++) {
    attnamelist = lappend(attnamelist, makeString(rel.attnames[i]));
  }
  return attnamelist;
}

/**
 * Data source callback for the COPY FROM, which reads from the remote
 * connection and passes the data back to our local COPY.
 */
export function copy_read_data(outbuf: any, minread: number, maxread: number): number {
  let bytesread: number = 0;
  let avail: number = 0;
  // If there are some leftover data from previous read, use it.
  avail = copybuf.len - copybuf.cursor;
  if (avail) {
    if (avail > maxread) {
      avail = maxread;
    }
    copyAs(outbuf, "any", copybuf.data.$add(copybuf.cursor), "mem", avail);
    copybuf.cursor += avail;
    maxread -= avail;
    bytesread += avail;
  }
  while (maxread > 0 && bytesread < minread) {
    const fd = [PGINVALID_SOCKET];
    let len: number = 0;
    const buf = [null] as Arr<Ptr>;
    for (;;) {
      // Try read the data.
      len = WalReceiverFunctions.walrcv_receive(LogRepWorkerWalRcvConn, buf, fd);
      CHECK_FOR_INTERRUPTS();
      if (len === 0) {
        break;
      } else if (len < 0) {
        return bytesread;
      } else {
        // Process the data
        copybuf.data = buf[0];
        copybuf.len = len;
        copybuf.cursor = 0;
        avail = copybuf.len - copybuf.cursor;
        if (avail > maxread) {
          avail = maxread;
        }
        copyAs(outbuf, "any", copybuf.data.$add(copybuf.cursor), "mem", avail);
        outbuf = outbuf.$add(avail);
        copybuf.cursor += avail;
        maxread -= avail;
        bytesread += avail;
      }
      if (maxread <= 0 || bytesread >= minread) {
        return bytesread;
      }
    }
    // Wait for more data or latch.
    WaitLatchOrSocket(MyLatch, WL_SOCKET_READABLE | WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, fd[0], 1000, WAIT_EVENT_LOGICAL_SYNC_DATA);
    ResetLatch(MyLatch);
  }
  return bytesread;
}

/**
 * Get information about remote relation in similar fashion the RELATION
 * message provides during replication.
 *
 * This function also returns (a) the relation qualifications to be used in
 * the COPY command, and (b) whether the remote relation has published any
 * generated column.
 */
export function fetch_remote_table_info(nspname: Ptr, relname: Ptr, lrel: LogicalRepRelation, qual: Arr<List>, gencol_published: Arr<boolean>): void {
  let res: WalRcvExecResult = null;
  let slot: TupleTableSlot = null;
  const isnull = [false];
  let natt: number = 0;
  let pub_names: StringInfoData = null;
  let included_cols: Bitmapset = null;
  const server_version: number = WalReceiverFunctions.walrcv_server_version(LogRepWorkerWalRcvConn);
  lrel.nspname = nspname;
  lrel.relname = relname;
  const cmd = new StringInfoData();
  // First fetch Oid and replica identity.
  initStringInfo(cmd);
  appendStringInfo(cmd, "SELECT c.oid, c.relreplident, c.relkind  FROM pg_catalog.pg_class c  INNER JOIN pg_catalog.pg_namespace n        ON (c.relnamespace = n.oid) WHERE n.nspname = %s   AND c.relname = %s", quote_literal_cstr(nspname), quote_literal_cstr(relname));
  const tableRow = new Uint32Array([OIDOID, CHAROID, CHAROID]);
  res = WalReceiverFunctions.walrcv_exec(LogRepWorkerWalRcvConn, cmd.data, 3, tableRow);
  if (res.status !== WALRCV_OK_TUPLES) {
    throw ereport(21, $c, 757, 'fetch_remote_table_info')(errcode(100663808), errmsg("could not fetch table info for table \"%s.%s\" from publisher: %s", nspname, relname, res.err));
  }
  slot = MakeSingleTupleTableSlot(res.tupledesc, TTSOpsMinimalTuple);
  if (!tuplestore_gettupleslot(res.tuplestore, true, false, slot)) {
    throw ereport(21, $c, 764, 'fetch_remote_table_info')(errcode(67137668), errmsg("table \"%s.%s\" not found on publisher", nspname, relname));
  }
  lrel.remoteid = DatumGetObjectId(slot_getattr(slot, 1, isnull));
  lrel.replident = DatumGetChar(slot_getattr(slot, 2, isnull));
  lrel.relkind = DatumGetChar(slot_getattr(slot, 3, isnull));
  ExecDropSingleTupleTableSlot(slot);
  walrcv_clear_result(res);
  // Get column lists for each relation.
  //
  // We need to do this before fetching info about column names and types,
  // so that we can skip columns that should not be replicated.
  if (server_version >= 150000) {
    let pubres: WalRcvExecResult = null;
    let tslot: TupleTableSlot = null;
    // Build the pub_names comma-separated string.
    pub_names = makeStringInfo();
    GetPublicationsStr(MySubscription.publications, pub_names, true);
    // Fetch info about column lists for the relation (from all the
    // publications).
    resetStringInfo(cmd);
    if (server_version >= 190000) {
      // We can pass both publication names and relid to
      // pg_get_publication_tables() since version 19.
      appendStringInfo(cmd, "SELECT DISTINCT  (CASE WHEN (array_length(gpt.attrs, 1) = c.relnatts)   THEN NULL ELSE gpt.attrs END)  FROM pg_get_publication_tables(ARRAY[%s], %u) gpt,  pg_class c WHERE c.oid = gpt.relid", pub_names.data, lrel.remoteid);
    } else {
      appendStringInfo(cmd, "SELECT DISTINCT  (CASE WHEN (array_length(gpt.attrs, 1) = c.relnatts)   THEN NULL ELSE gpt.attrs END)  FROM pg_publication p,  LATERAL pg_get_publication_tables(p.pubname) gpt,  pg_class c WHERE gpt.relid = %u AND c.oid = gpt.relid   AND p.pubname IN ( %s )", lrel.remoteid, pub_names.data);
    }
    const attrsRow = new Uint32Array([INT2VECTOROID]);
    pubres = WalReceiverFunctions.walrcv_exec(LogRepWorkerWalRcvConn, cmd.data, 1, attrsRow);
    if (pubres.status !== WALRCV_OK_TUPLES) {
      throw ereport(21, $c, 835, 'fetch_remote_table_info')(errcode(100663808), errmsg("could not fetch column list info for table \"%s.%s\" from publisher: %s", nspname, relname, pubres.err));
    }
    // We don't support the case where the column list is different for
    // the same table when combining publications. See comments atop
    // fetch_relation_list. So there should be only one row returned.
    // Although we already checked this when creating the subscription, we
    // still need to check here in case the column list was changed after
    // creating the subscription and before the sync worker is started.
    if (tuplestore_tuple_count(pubres.tuplestore) > 1n) {
      throw ereport(21, $c, 849, 'fetch_remote_table_info')(errcode(1088), errmsg("cannot use different column lists for table \"%s.%s\" in different publications", nspname, relname));
    }
    // Get the column list and build a single bitmap with the attnums.
    //
    // If we find a NULL value, it means all the columns should be
    // replicated.
    tslot = MakeSingleTupleTableSlot(pubres.tupledesc, TTSOpsMinimalTuple);
    if (tuplestore_gettupleslot(pubres.tuplestore, true, false, tslot)) {
      const cfval: Datum = slot_getattr(tslot, 1, isnull);
      if (!isnull[0]) {
        let arr: ArrayType = null;
        let nelems: number = 0;
        let elems: Arr<number> = null;
        arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(cfval)));
        nelems = readI32(arr.$add(ArrayType.$size));
        elems = arrAt(arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8)), "i16");
        for (natt = 0; natt < nelems; natt++) {
          included_cols = bms_add_member(included_cols, elems[natt]);
        }
      }
      ExecClearTuple(tslot);
    }
    ExecDropSingleTupleTableSlot(tslot);
    walrcv_clear_result(pubres);
  }
  // Now fetch column names and types.
  resetStringInfo(cmd);
  appendStringInfoString(cmd, $("SELECT a.attnum,       a.attname,       a.atttypid,       a.attnum = ANY(i.indkey)"));
  // Generated columns can be replicated since version 18.
  if (server_version >= 180000) {
    appendStringInfoString(cmd, $(", a.attgenerated != ''"));
  }
  appendStringInfo(cmd, "  FROM pg_catalog.pg_attribute a  LEFT JOIN pg_catalog.pg_index i       ON (i.indexrelid = pg_get_replica_identity_index(%u)) WHERE a.attnum > 0::pg_catalog.int2   AND NOT a.attisdropped %s   AND a.attrelid = %u ORDER BY a.attnum", lrel.remoteid, server_version >= 120000 && server_version < 180000 ? $("AND a.attgenerated = ''") : $(""), lrel.remoteid);
  const attrRow = new Uint32Array([INT2OID, TEXTOID, OIDOID, BOOLOID, BOOLOID]);
  res = WalReceiverFunctions.walrcv_exec(LogRepWorkerWalRcvConn, cmd.data, (server_version >= 180000 ? 5 : 4) | 0, attrRow);
  if (res.status !== WALRCV_OK_TUPLES) {
    throw ereport(21, $c, 916, 'fetch_remote_table_info')(errcode(100663808), errmsg("could not fetch table info for table \"%s.%s\" from publisher: %s", nspname, relname, res.err));
  }
  // We don't know the number of rows coming, so allocate enough space.
  lrel.attnames = newArray(1664, null);
  lrel.atttyps = numbers(Uint32Array, 1664);
  lrel.attkeys = null;
  // Store the columns as a list of names.  Ignore those that are not
  // present in the column list, if there is one.
  natt = 0;
  slot = MakeSingleTupleTableSlot(res.tupledesc, TTSOpsMinimalTuple);
  while (tuplestore_gettupleslot(res.tuplestore, true, false, slot)) {
    let rel_colname: Ptr = null;
    let attnum: AttrNumber = 0;
    attnum = DatumGetInt16(slot_getattr(slot, 1, isnull));
    // If the column is not in the column list, skip it.
    if (included_cols !== null && !bms_is_member(attnum, included_cols)) {
      ExecClearTuple(slot);
      continue;
    }
    rel_colname = text_to_cstring(DatumGetPointer(slot_getattr(slot, 2, isnull)));
    lrel.attnames[natt] = rel_colname;
    lrel.atttyps[natt] = DatumGetObjectId(slot_getattr(slot, 3, isnull));
    if (DatumGetBool(slot_getattr(slot, 4, isnull))) {
      lrel.attkeys = bms_add_member(lrel.attkeys, natt);
    }
    // Remember if the remote table has published any generated column.
    if (server_version >= 180000 && !gencol_published[0]) {
      gencol_published[0] = DatumGetBool(slot_getattr(slot, 5, isnull));
    }
    // Should never happen.
    if (++natt >= MaxTupleAttributeNumber) {
      throw elog(21, $c, 966, 'fetch_remote_table_info')("too many columns in remote table \"%s.%s\"", nspname, relname);
    }
    ExecClearTuple(slot);
  }
  ExecDropSingleTupleTableSlot(slot);
  lrel.natts = natt;
  walrcv_clear_result(res);
  // Get relation's row filter expressions. DISTINCT avoids the same
  // expression of a table in multiple publications from being included
  // multiple times in the final expression.
  //
  // We need to copy the row even if it matches just one of the
  // publications, so we later combine all the quals with OR.
  //
  // For initial synchronization, row filtering can be ignored in following
  // cases:
  //
  // 1) one of the subscribed publications for the table hasn't specified
  // any row filter
  //
  // 2) one of the subscribed publications has puballtables set to true
  //
  // 3) one of the subscribed publications is declared as TABLES IN SCHEMA
  // that includes this relation
  if (server_version >= 150000) {
    // Reuse the already-built pub_names.
    // Check for row filters.
    resetStringInfo(cmd);
    if (server_version >= 190000) {
      // We can pass both publication names and relid to
      // pg_get_publication_tables() since version 19.
      appendStringInfo(cmd, "SELECT DISTINCT pg_get_expr(gpt.qual, gpt.relid)  FROM pg_get_publication_tables(ARRAY[%s], %u) gpt", pub_names.data, lrel.remoteid);
    } else {
      appendStringInfo(cmd, "SELECT DISTINCT pg_get_expr(gpt.qual, gpt.relid)  FROM pg_publication p,  LATERAL pg_get_publication_tables(p.pubname) gpt WHERE gpt.relid = %u   AND p.pubname IN ( %s )", lrel.remoteid, pub_names.data);
    }
    const qualRow = new Uint32Array([TEXTOID]);
    res = WalReceiverFunctions.walrcv_exec(LogRepWorkerWalRcvConn, cmd.data, 1, qualRow);
    if (res.status !== WALRCV_OK_TUPLES) {
      throw ereport(21, $c, 1029, 'fetch_remote_table_info')(errmsg("could not fetch table WHERE clause info for table \"%s.%s\" from publisher: %s", nspname, relname, res.err));
    }
    // Multiple row filter expressions for the same table will be combined
    // by COPY using OR. If any of the filter expressions for this table
    // are null, it means the whole table will be copied. In this case it
    // is not necessary to construct a unified row filter expression at
    // all.
    slot = MakeSingleTupleTableSlot(res.tupledesc, TTSOpsMinimalTuple);
    while (tuplestore_gettupleslot(res.tuplestore, true, false, slot)) {
      const rf: Datum = slot_getattr(slot, 1, isnull);
      if (!isnull[0]) {
        qual[0] = lappend(qual[0], makeString(text_to_cstring(DatumGetPointer(rf))));
      } else {
        // Ignore filters and cleanup as necessary.
        if (qual[0]) {
          list_free_deep(qual[0]);
          qual[0] = null;
        }
        break;
      }
      ExecClearTuple(slot);
    }
    ExecDropSingleTupleTableSlot(slot);
    walrcv_clear_result(res);
    destroyStringInfo(pub_names);
  }
  pfree(cmd.data);
}

/**
 * Copy existing data of a table from publisher.
 *
 * Caller is responsible for locking the local relation.
 */
export function copy_table(rel: RelationData): void {
  let relmapentry: LogicalRepRelMapEntry = null;
  const qual = [null] as Arr<List>;
  let res: WalRcvExecResult = null;
  let cstate: CopyFromStateData = null;
  let attnamelist: List = null;
  let pstate: ParseState = null;
  let options: List = null;
  const gencol_published = [false];
  const server_version: number = WalReceiverFunctions.walrcv_server_version(LogRepWorkerWalRcvConn);
  const lrel = new LogicalRepRelation();
  // Get the publisher relation info.
  fetch_remote_table_info(get_namespace_name(rel.rd_rel.relnamespace), rel.rd_rel.relname.data, lrel, qual, gencol_published);
  // Put the relation into relmap.
  logicalrep_relmap_update(lrel);
  // Map the publisher relation to local one.
  relmapentry = logicalrep_rel_open(lrel.remoteid, NoLock);
  const cmd = new StringInfoData();
  // Start copy on the publisher.
  initStringInfo(cmd);
  // Regular or partitioned table with no row filter or generated columns.
  //
  // "COPY table TO" on a partitioned table is supported since v19.
  if ((lrel.relkind === RELKIND_RELATION || lrel.relkind === RELKIND_PARTITIONED_TABLE && server_version >= 190000) && qual[0] === null && !gencol_published[0]) {
    appendStringInfo(cmd, "COPY %s", quote_qualified_identifier(lrel.nspname, lrel.relname));
    // If the table has columns, then specify the columns
    if (lrel.natts) {
      appendStringInfoString(cmd, $(" ("));
      // XXX Do we need to list the columns in all cases? Maybe we're
      // replicating all columns?
      for (let i: number = 0; i < lrel.natts; i++) {
        if (i > 0) {
          appendStringInfoString(cmd, $(", "));
        }
        appendStringInfoString(cmd, quote_identifier(lrel.attnames[i]));
      }
      appendStringInfoChar(cmd, 41 /* ')' */);
    }
    appendStringInfoString(cmd, $(" TO STDOUT"));
  } else {
    // For non-tables and tables with row filters, we need to do COPY
    // (SELECT ...), but we can't just do SELECT * because we may need to
    // copy only subset of columns including generated columns. For tables
    // with any row filters, build a SELECT query with OR'ed row filters
    // for COPY.
    //
    // We also need to use this same COPY (SELECT ...) syntax when
    // generated columns are published, because copy of generated columns
    // is not supported by the normal COPY.
    appendStringInfoString(cmd, $("COPY (SELECT "));
    for (let i: number = 0; i < lrel.natts; i++) {
      appendStringInfoString(cmd, quote_identifier(lrel.attnames[i]));
      if (i < lrel.natts - 1) {
        appendStringInfoString(cmd, $(", "));
      }
    }
    appendStringInfoString(cmd, $(" FROM "));
    // For regular tables, make sure we don't copy data from a child that
    // inherits the named table as those will be copied separately.
    if (lrel.relkind === RELKIND_RELATION) {
      appendStringInfoString(cmd, $("ONLY "));
    }
    appendStringInfoString(cmd, quote_qualified_identifier(lrel.nspname, lrel.relname));
    // list of OR'ed filters
    if (qual[0] !== null) {
      let lc: ListCell = null;
      let q: Ptr = list_nth_cell(qual[0], 0).ptr_value.sval;
      appendStringInfo(cmd, " WHERE %s", q);
      for (let lc__state = for_each_from_setup(qual[0], 1); lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        q = lc.ptr_value.sval;
        appendStringInfo(cmd, " OR %s", q);
      }
      list_free_deep(qual[0]);
    }
    appendStringInfoString(cmd, $(") TO STDOUT"));
  }
  // Prior to v16, initial table synchronization will use text format even
  // if the binary option is enabled for a subscription.
  if (server_version >= 160000 && MySubscription.binary) {
    appendStringInfoString(cmd, $(" WITH (FORMAT binary)"));
    options = list_make1_impl(T_List, list_make_ptr_cell(makeDefElem($("format"), makeString($("binary")) as any as Node, -1)));
  }
  res = WalReceiverFunctions.walrcv_exec(LogRepWorkerWalRcvConn, cmd.data, 0, null);
  pfree(cmd.data);
  if (res.status !== WALRCV_OK_COPY_OUT) {
    throw ereport(21, $c, 1201, 'copy_table')(errcode(100663808), errmsg("could not start initial contents copy for table \"%s.%s\": %s", lrel.nspname, lrel.relname, res.err));
  }
  walrcv_clear_result(res);
  copybuf = makeStringInfo();
  pstate = make_parsestate(null);
  addRangeTableEntryForRelation(pstate, rel, AccessShareLock, null, false, false);
  attnamelist = make_copy_attnamelist(relmapentry);
  cstate = BeginCopyFrom(pstate, rel, null, null, false, copy_read_data, attnamelist, options);
  // Do the copy
  CopyFrom(cstate);
  EndCopyFrom(cstate);
  logicalrep_rel_close(relmapentry, NoLock);
}

/**
 * Determine the tablesync slot name.
 *
 * The name must not exceed NAMEDATALEN - 1 because of remote node constraints
 * on slot name length. We append system_identifier to avoid slot_name
 * collision with subscriptions in other clusters. With the current scheme
 * pg_%u_sync_%u_UINT64_FORMAT (3 + 10 + 6 + 10 + 20 + '\0'), the maximum
 * length of slot_name will be 50.
 *
 * The returned slot name is stored in the supplied buffer (syncslotname) with
 * the given size.
 *
 * Note: We don't use the subscription slot name as part of tablesync slot name
 * because we are responsible for cleaning up these slots and it could become
 * impossible to recalculate what name to cleanup if the subscription slot name
 * had changed.
 */
export function ReplicationSlotNameForTablesync(suboid: Oid, relid: Oid, syncslotname: Ptr, szslot: number): void {
  pg_snprintf(syncslotname, szslot, "pg_%u_sync_%u_%lu", suboid, relid, GetSystemIdentifier());
}

/**
 * Start syncing the table in the sync worker.
 *
 * If nothing needs to be done to sync the table, we exit the worker without
 * any further action.
 *
 * The returned slot name is palloc'ed in current memory context.
 */
export function LogicalRepSyncTableStart(origin_startpos: Arr<XLogRecPtr>): Ptr {
  let slotname: Ptr = null;
  let err = [null] as Arr<Ptr>;
  let relstate: number = 0;
  let relstate_lsn = [0];
  let rel: RelationData = null;
  let aclresult: AclResult = 0;
  let res: WalRcvExecResult = null;
  let originname: Ptr;
  let originid: ReplOriginId = 0;
  let ucxt: UserContext;
  let must_use_password: boolean = false;
  let run_as_owner: boolean = false;
  copy_table_done: {
    originname = newBytes(64);
    ucxt = new UserContext();
    // Check the state of the table synchronization.
    StartTransactionCommand();
    relstate = GetSubscriptionRelState(MyLogicalRepWorker.subid, MyLogicalRepWorker.relid, relstate_lsn);
    CommitTransactionCommand();
    // Is the use of a password mandatory?
    must_use_password = MySubscription.passwordrequired && !MySubscription.ownersuperuser;
    spinOn(MyLogicalRepWorker.$m, MyLogicalRepWorker.$o + 64);
    MyLogicalRepWorker.relstate = relstate;
    MyLogicalRepWorker.relstate_lsn = relstate_lsn[0];
    spinOff(MyLogicalRepWorker.$m, MyLogicalRepWorker.$o + 64);
    // If synchronization is already done or no longer necessary, exit now
    // that we've updated shared memory state.
    switch (relstate) {
      case SUBREL_STATE_SYNCDONE:
      case SUBREL_STATE_READY:
      case SUBREL_STATE_UNKNOWN:
        FinishSyncWorker(); // doesn't return
    }
    // Calculate the name of the tablesync slot.
    slotname = palloc(NAMEDATALEN);
    ReplicationSlotNameForTablesync(MySubscription.oid, MyLogicalRepWorker.relid, slotname, NAMEDATALEN);
    // Here we use the slot name instead of the subscription name as the
    // application_name, so that it is different from the leader apply worker,
    // so that synchronous replication can distinguish them.
    set_LogRepWorkerWalRcvConn(WalReceiverFunctions.walrcv_connect(MySubscriptionConninfo, true, true, must_use_password, slotname, err));
    if (LogRepWorkerWalRcvConn === null) {
      throw ereport(21, $c, 1317, 'LogicalRepSyncTableStart')(errcode(100663808), errmsg("table synchronization worker for subscription \"%s\" could not connect to the publisher: %s", MySubscription.name, err[0]));
    }
    // Assign the origin tracking record name.
    ReplicationOriginNameForLogicalRep(MySubscription.oid, MyLogicalRepWorker.relid, originname, 64);
    if (MyLogicalRepWorker.relstate === SUBREL_STATE_DATASYNC) {
      // We have previously errored out before finishing the copy so the
      // replication slot might exist. We want to remove the slot if it
      // already exists and proceed.
      //
      // XXX We could also instead try to drop the slot, last time we failed
      // but for that, we might need to clean up the copy state as it might
      // be in the middle of fetching the rows. Also, if there is a network
      // breakdown then it wouldn't have succeeded so trying it next time
      // seems like a better bet.
      ReplicationSlotDropAtPubNode(LogRepWorkerWalRcvConn, slotname, true);
    } else if (MyLogicalRepWorker.relstate === SUBREL_STATE_FINISHEDCOPY) {
      // The COPY phase was previously done, but tablesync then crashed
      // before it was able to finish normally.
      StartTransactionCommand();
      // The origin tracking name must already exist. It was created first
      // time this tablesync was launched.
      originid = replorigin_by_name(originname, false);
      replorigin_session_setup(originid, 0);
      replorigin_xact_state.origin = originid;
      origin_startpos[0] = replorigin_session_get_progress(false);
      CommitTransactionCommand();
      break copy_table_done;
    }
    spinOn(MyLogicalRepWorker.$m, MyLogicalRepWorker.$o + 64);
    MyLogicalRepWorker.relstate = SUBREL_STATE_DATASYNC;
    MyLogicalRepWorker.relstate_lsn = InvalidXLogRecPtr;
    spinOff(MyLogicalRepWorker.$m, MyLogicalRepWorker.$o + 64);
    // Update the state, create the replication origin, and make them visible
    // to others.
    StartTransactionCommand();
    UpdateSubscriptionRelState(MyLogicalRepWorker.subid, MyLogicalRepWorker.relid, MyLogicalRepWorker.relstate, MyLogicalRepWorker.relstate_lsn, false);
    // Create the replication origin in a separate transaction from the one
    // that sets up the origin in shared memory. This prevents the risk that
    // changes to the origin in shared memory cannot be rolled back if the
    // transaction aborts.
    originid = replorigin_by_name(originname, true);
    if (originid === 0) {
      originid = replorigin_create(originname);
    }
    CommitTransactionCommand();
    pgstat_report_stat(true);
    StartTransactionCommand();
    // Use a standard write lock here. It might be better to disallow access
    // to the table while it's being synchronized. But we don't want to block
    // the main apply process from working and it has to open the relation in
    // RowExclusiveLock when remapping remote relation id to local one.
    rel = table_open(MyLogicalRepWorker.relid, RowExclusiveLock);
    // Start a transaction in the remote node in REPEATABLE READ mode.  This
    // ensures that both the replication slot we create (see below) and the
    // COPY are consistent with each other.
    res = WalReceiverFunctions.walrcv_exec(LogRepWorkerWalRcvConn, $("BEGIN READ ONLY ISOLATION LEVEL REPEATABLE READ"), 0, null);
    if (res.status !== WALRCV_OK_COMMAND) {
      throw ereport(21, $c, 1417, 'LogicalRepSyncTableStart')(errcode(100663808), errmsg("table copy could not start transaction on publisher: %s", res.err));
    }
    walrcv_clear_result(res);
    // Create a new permanent logical decoding slot. This slot will be used
    // for the catchup phase after COPY is done, so tell it to use the
    // snapshot to make the final data consistent.
    WalReceiverFunctions.walrcv_create_slot(LogRepWorkerWalRcvConn, slotname, false, false, MySubscription.failover, CRS_USE_SNAPSHOT, origin_startpos);
    // permanent
    // two_phase
    // Advance the origin to the LSN got from walrcv_create_slot and then set
    // up the origin. The advancement is WAL logged for the purpose of
    // recovery. Locks are to prevent the replication origin from vanishing
    // while advancing.
    //
    // The purpose of doing these before the copy is to avoid doing the copy
    // again due to any error in advancing or setting up origin tracking.
    LockRelationOid(ReplicationOriginRelationId, RowExclusiveLock);
    replorigin_advance(originid, origin_startpos[0], InvalidXLogRecPtr, true, true); // go backward
    // WAL log
    UnlockRelationOid(ReplicationOriginRelationId, RowExclusiveLock);
    replorigin_session_setup(originid, 0);
    replorigin_xact_state.origin = originid;
    // If the user did not opt to run as the owner of the subscription
    // ('run_as_owner'), then copy the table as the owner of the table.
    run_as_owner = MySubscription.runasowner;
    if (!run_as_owner) {
      SwitchToUntrustedUser(rel.rd_rel.relowner, ucxt);
    }
    // Check that our table sync worker has permission to insert into the
    // target table.
    aclresult = pg_class_aclcheck(rel.rd_id, GetUserId(), 1n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, get_relkind_objtype(rel.rd_rel.relkind), rel.rd_rel.relname.data);
    }
    // COPY FROM does not honor RLS policies.  That is not a problem for
    // subscriptions owned by roles with BYPASSRLS privilege (or superuser,
    // who has it implicitly), but other roles should not be able to
    // circumvent RLS.  Disallow logical replication into RLS enabled
    // relations for such roles.
    if (check_enable_rls(rel.rd_id, InvalidOid, false) === RLS_ENABLED) {
      throw ereport(21, $c, 1477, 'LogicalRepSyncTableStart')(errcode(1088), errmsg("user \"%s\" cannot replicate into relation with row-level security enabled: \"%s\"", GetUserNameFromId(GetUserId(), true), rel.rd_rel.relname.data));
    }
    // Now do the initial data copy
    PushActiveSnapshot(GetTransactionSnapshot());
    copy_table(rel);
    PopActiveSnapshot();
    res = WalReceiverFunctions.walrcv_exec(LogRepWorkerWalRcvConn, $("COMMIT"), 0, null);
    if (res.status !== WALRCV_OK_COMMAND) {
      throw ereport(21, $c, 1490, 'LogicalRepSyncTableStart')(errcode(100663808), errmsg("table copy could not finish transaction on publisher: %s", res.err));
    }
    walrcv_clear_result(res);
    if (!run_as_owner) {
      RestoreUserContext(ucxt);
    }
    table_close(rel, NoLock);
    // Make the copy visible.
    CommandCounterIncrement();
    // Update the persisted state to indicate the COPY phase is done; make it
    // visible to others.
    UpdateSubscriptionRelState(MyLogicalRepWorker.subid, MyLogicalRepWorker.relid, SUBREL_STATE_FINISHEDCOPY, MyLogicalRepWorker.relstate_lsn, false);
    CommitTransactionCommand();
  }
  elog(14, $c, 1518, 'LogicalRepSyncTableStart')?.("LogicalRepSyncTableStart: '%s' origin_startpos lsn %X/%08X", originname, shr64(origin_startpos[0], 32) >>> 0, origin_startpos[0] >>> 0);
  // We are done with the initial data synchronization, update the state.
  spinOn(MyLogicalRepWorker.$m, MyLogicalRepWorker.$o + 64);
  MyLogicalRepWorker.relstate = SUBREL_STATE_SYNCWAIT;
  MyLogicalRepWorker.relstate_lsn = origin_startpos[0];
  spinOff(MyLogicalRepWorker.$m, MyLogicalRepWorker.$o + 64);
  // Finally, wait until the leader apply worker tells us to catch up and
  // then return to let LogicalRepApplyLoop do it.
  wait_for_worker_state_change(SUBREL_STATE_CATCHUP);
  return slotname;
}

/**
 * Execute the initial sync with error handling. Disable the subscription,
 * if it's required.
 *
 * Allocate the slot name in long-lived context on return. Note that we don't
 * handle FATAL errors which are probably because of system resource error and
 * are not repeatable.
 */
export function start_table_sync(origin_startpos: Arr<XLogRecPtr>, slotname: Arr<Ptr>): void {
  let sync_slotname: Ptr = null;
  const $ctx1 = tryStart();
  try {
    {
      // Call initial sync.
      sync_slotname = LogicalRepSyncTableStart(origin_startpos);
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      if (MySubscription.disableonerr) {
        DisableSubscriptionAndExit();
      } else {
        // Report the worker failed during table synchronization. Abort
        // the current transaction so that the stats message is sent in an
        // idle state.
        AbortOutOfAnyTransaction();
        pgstat_report_subscription_error(MySubscription.oid);
        throw rethrow();
      }
    }
  }
  tryEnd($ctx1);
  // allocate slot name in long-lived context
  slotname[0] = MemoryContextStrdup(ApplyContext, sync_slotname);
  pfree(sync_slotname);
}

/**
 * Runs the tablesync worker.
 *
 * It starts syncing tables. After a successful sync, sets streaming options
 * and starts streaming to catchup with apply worker.
 */
export function run_tablesync_worker(): void {
  const origin_startpos = [InvalidXLogRecPtr];
  const slotname = [null] as Arr<Ptr>;
  start_table_sync(origin_startpos, slotname);
  const originname = newBytes(64);
  ReplicationOriginNameForLogicalRep(MySubscription.oid, MyLogicalRepWorker.relid, originname, 64);
  set_apply_error_context_origin(originname);
  const options = new WalRcvStreamOptions();
  set_stream_options(options, slotname[0], origin_startpos);
  WalReceiverFunctions.walrcv_startstreaming(LogRepWorkerWalRcvConn, options);
  // Apply the changes till we catchup with the apply worker.
  start_apply(origin_startpos[0]);
}

/** Logical Replication Tablesync worker entry point */
export function TableSyncWorkerMain(main_arg: Datum): void {
  const worker_slot: number = DatumGetInt32(main_arg);
  SetupApplyOrSyncWorker(worker_slot);
  run_tablesync_worker();
  FinishSyncWorker();
}

/**
 * If the subscription has no tables then return false.
 *
 * Otherwise, are all tablesyncs READY?
 *
 * Note: This function is not suitable to be called from outside of apply or
 * tablesync workers because MySubscription needs to be already initialized.
 */
export function AllTablesyncsReady(): boolean {
  const started_tx = [false];
  const has_tables = [false];
  // We need up-to-date sync state info for subscription tables here.
  FetchRelationStates(has_tables, null, started_tx);
  if (started_tx[0]) {
    CommitTransactionCommand();
    pgstat_report_stat(true);
  }
  // Return false when there are no tables in subscription or not all tables
  // are in ready state; true otherwise.
  return has_tables[0] && table_states_not_ready === null;
}

/**
 * Return whether the subscription currently has any tables.
 *
 * Note: Unlike HasSubscriptionTables(), this function relies on cached
 * information for subscription tables. Additionally, it should not be
 * invoked outside of apply or tablesync workers, as MySubscription must be
 * initialized first.
 */
export function HasSubscriptionTablesCached(): boolean {
  const started_tx = [false];
  const has_tables = [false];
  // We need up-to-date subscription tables info here
  FetchRelationStates(has_tables, null, started_tx);
  if (started_tx[0]) {
    CommitTransactionCommand();
    pgstat_report_stat(true);
  }
  return has_tables[0];
}

/** Update the two_phase state of the specified subscription in pg_subscription. */
export function UpdateTwoPhaseState(suboid: Oid, new_state: number): void {
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  rel = table_open(SubscriptionRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(SUBSCRIPTIONOID, ObjectIdGetDatum(suboid), 0, 0, 0);
  if (tup === null) {
    throw elog(21, $c, 1701, 'UpdateTwoPhaseState')("cache lookup failed for subscription oid %u", suboid);
  }
  const values = newArray<Datum>(23, 0);
  // Form a new tuple.
  fillAs(values, "datum", 0, 184);
  const nulls = newArray(23, false);
  fillAs(nulls, "bool", 0, 23);
  const replaces = newArray(23, false);
  fillAs(replaces, "bool", 0, 23);
  // And update/set two_phase state
  values[Anum_pg_subscription_subtwophasestate - 1] = CharGetDatum(new_state);
  replaces[Anum_pg_subscription_subtwophasestate - 1] = true;
  tup = heap_modify_tuple(tup, rel.rd_att, values, nulls, replaces);
  CatalogTupleUpdate(rel, tup.t_self, tup);
  heap_freetuple(tup);
  table_close(rel, RowExclusiveLock);
}

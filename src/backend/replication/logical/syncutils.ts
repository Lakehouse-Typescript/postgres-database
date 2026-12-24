// syncutils.c
//   PostgreSQL logical replication: common synchronization code
//
// Copyright (c) 2025-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/replication/logical/syncutils.c
//
// NOTES
//   This file contains code common for synchronization workers.
import { CommitTransactionCommand, IsTransactionState, StartTransactionCommand } from '../../access/transam/xact.ts';
import { GetXLogWriteRecPtr, XLogFlush, wal_retrieve_retry_interval } from '../../access/transam/xlog.ts';
import { GetSubscriptionRelations, HasSubscriptionTables } from '../../catalog/pg_subscription.ts';
import { lappend, list_free_deep } from '../../nodes/list.ts';
import { MyLogicalRepWorker, logicalrep_reset_seqsync_start_time, logicalrep_worker_launch, logicalrep_worker_wakeup, max_sync_workers_per_subscription } from './launcher.ts';
import { ProcessSequencesForSync } from './sequencesync.ts';
import { ProcessSyncingTablesForApply, ProcessSyncingTablesForSync, set_table_states_not_ready, table_states_not_ready } from './tablesync.ts';
import { MySubscription } from './worker.ts';
import { proc_exit } from '../../storage/ipc/ipc.ts';
import { pgstat_report_stat } from '../../utils/activity/pgstat.ts';
import { GetCurrentTimestamp, TimestampDifferenceExceeds } from '../../utils/adt/timestamp.ts';
import { get_rel_name, get_rel_relkind } from '../../utils/cache/lsyscache.ts';
import { errmsg } from '../../utils/error/elog.ts';
import { CacheMemoryContext } from '../../utils/mmgr/mcxt.ts';
import { RELKIND_SEQUENCE } from '../../../include/catalog/pg_class_d.ts';
import { SubscriptionRelState } from '../../../include/catalog/pg_subscription_rel.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { WORKERTYPE_APPLY, WORKERTYPE_PARALLEL_APPLY, WORKERTYPE_SEQUENCESYNC, WORKERTYPE_TABLESYNC, WORKERTYPE_UNKNOWN } from '../../../include/replication/worker_internal.ts';
import { am_sequencesync_worker } from '../../../include/replication/worker_internal.inline.ts';
import { DSM_HANDLE_INVALID } from '../../../include/storage/dsm_impl.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { Arr, Datum, intPtr } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { SysCacheIdentifier } from '../../../include/catalog/syscache_ids.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { LogicalRepWorkerType } from '../../../include/replication/worker_internal.ts';

/**
 * Enum for phases of the subscription relations state.
 *
 * SYNC_RELATIONS_STATE_NEEDS_REBUILD indicates that the subscription relations
 * state is no longer valid, and the subscription relations should be rebuilt.
 *
 * SYNC_RELATIONS_STATE_REBUILD_STARTED indicates that the subscription
 * relations state is being rebuilt.
 *
 * SYNC_RELATIONS_STATE_VALID indicates that the subscription relation state is
 * up-to-date and valid.
 */

export const SYNC_RELATIONS_STATE_NEEDS_REBUILD: number = 0;
export const SYNC_RELATIONS_STATE_REBUILD_STARTED: number = 1;
export const SYNC_RELATIONS_STATE_VALID: number = 2;

export type SyncingRelationsState = number;

/** For error reports. */
const $c = 'syncutils.c';

// Enum for phases of the subscription relations state.
//
// SYNC_RELATIONS_STATE_NEEDS_REBUILD indicates that the subscription relations
// state is no longer valid, and the subscription relations should be rebuilt.
//
// SYNC_RELATIONS_STATE_REBUILD_STARTED indicates that the subscription
// relations state is being rebuilt.
//
// SYNC_RELATIONS_STATE_VALID indicates that the subscription relation state is
// up-to-date and valid.
export let relation_states_validity: number = SYNC_RELATIONS_STATE_NEEDS_REBUILD;
export function set_relation_states_validity(v: number): number { return (relation_states_validity = v); }

/** Exit routine for synchronization worker. */
export function FinishSyncWorker(): never {
  // Commit any outstanding transaction. This is the usual case, unless
  // there was nothing to do for the table.
  if (IsTransactionState()) {
    CommitTransactionCommand();
    pgstat_report_stat(true);
  }
  // And flush all writes.
  XLogFlush(GetXLogWriteRecPtr());
  if (am_sequencesync_worker()) {
    ereport(15, $c, 69, 'FinishSyncWorker')?.(errmsg("logical replication sequence synchronization worker for subscription \"%s\" has finished", MySubscription.name));
    // Reset last_seqsync_start_time, so that next time a sequencesync
    // worker is needed it can be started promptly.
    logicalrep_reset_seqsync_start_time();
  } else {
    StartTransactionCommand();
    ereport(15, $c, 82, 'FinishSyncWorker')?.(errmsg("logical replication table synchronization worker for subscription \"%s\", table \"%s\" has finished", MySubscription.name, get_rel_name(MyLogicalRepWorker.relid)));
    CommitTransactionCommand();
    // Find the leader apply worker and signal it.
    logicalrep_worker_wakeup(WORKERTYPE_APPLY, MyLogicalRepWorker.subid, InvalidOid);
  }
  // Stop gracefully
  proc_exit(0);
  throw new Error('unreachable');
}

/** Callback from syscache invalidation. */
export function InvalidateSyncingRelStates(arg: Datum, cacheid: SysCacheIdentifier, hashvalue: number): void {
  relation_states_validity = SYNC_RELATIONS_STATE_NEEDS_REBUILD;
}

/**
 * Attempt to launch a sync worker for one or more sequences or a table, if
 * a worker slot is available and the retry interval has elapsed.
 *
 * wtype: sync worker type.
 * nsyncworkers: Number of currently running sync workers for the subscription.
 * relid:  InvalidOid for sequencesync worker, actual relid for tablesync
 * worker.
 * last_start_time: Pointer to the last start time of the worker.
 */
export function launch_sync_worker(wtype: LogicalRepWorkerType, nsyncworkers: number, relid: Oid, last_start_time: Arr<TimestampTz>): void {
  let now: TimestampTz = 0n;
  // If there is a free sync worker slot, start a new sync worker
  if (nsyncworkers >= max_sync_workers_per_subscription) {
    return;
  }
  now = GetCurrentTimestamp();
  if (!last_start_time[0] || TimestampDifferenceExceeds(last_start_time[0], now, wal_retrieve_retry_interval)) {
    // Set the last_start_time even if we fail to start the worker, so
    // that we won't retry until wal_retrieve_retry_interval has elapsed.
    last_start_time[0] = now;
    logicalrep_worker_launch(wtype, MyLogicalRepWorker.dbid, MySubscription.oid, MySubscription.name, MyLogicalRepWorker.userid, relid, DSM_HANDLE_INVALID, false);
  }
}

/**
 * Process possible state change(s) of relations that are being synchronized
 * and start new tablesync workers for the newly added tables. Also, start a
 * new sequencesync worker for the newly added sequences.
 */
export function ProcessSyncingRelations(current_lsn: XLogRecPtr): void {
  switch (MyLogicalRepWorker.type) {
    case WORKERTYPE_PARALLEL_APPLY:
      // Skip for parallel apply workers because they only operate on
      // tables that are in a READY state. See pa_can_start() and
      // should_apply_changes_for_rel().
      break;
    case WORKERTYPE_TABLESYNC:
      ProcessSyncingTablesForSync(current_lsn);
      break;
    case WORKERTYPE_APPLY:
      ProcessSyncingTablesForApply(current_lsn);
      ProcessSequencesForSync();
      break;
    case WORKERTYPE_SEQUENCESYNC:
      // Should never happen.
      throw elog(21, $c, 180, 'ProcessSyncingRelations')("sequence synchronization worker is not expected to process relations");
      break;
    case WORKERTYPE_UNKNOWN:
      // Should never happen.
      throw elog(21, $c, 185, 'ProcessSyncingRelations')("Unknown worker type");
  }
}

/**
 * Common code to fetch the up-to-date sync state info for tables and sequences.
 *
 * The pg_subscription_rel catalog is shared by tables and sequences. Changes
 * to either sequences or tables can affect the validity of relation states, so
 * we identify non-READY tables and non-READY sequences together to ensure
 * consistency.
 *
 * has_pending_subtables: true if the subscription has one or more tables that
 * are not in READY state, otherwise false.
 * has_pending_subsequences: true if the subscription has one or more sequences
 * that are not in READY state, otherwise false.
 */
let FetchRelationStates$has_subtables: boolean = false;
let FetchRelationStates$has_subsequences_non_ready: boolean = false;

export function FetchRelationStates(has_pending_subtables: Arr<boolean>, has_pending_subsequences: Arr<boolean>, started_tx: Arr<boolean>): void {
  // has_subtables and has_subsequences_non_ready are declared as static,
  // since the same value can be used until the system table is invalidated.
  started_tx[0] = false;
  if (relation_states_validity !== SYNC_RELATIONS_STATE_VALID) {
    let oldctx: MemoryContextData = null;
    let rstates: List = null;
    let rstate: SubscriptionRelState = null;
    relation_states_validity = SYNC_RELATIONS_STATE_REBUILD_STARTED;
    FetchRelationStates$has_subsequences_non_ready = false;
    // Clean the old lists.
    list_free_deep(table_states_not_ready);
    set_table_states_not_ready(null);
    if (!IsTransactionState()) {
      StartTransactionCommand();
      started_tx[0] = true;
    }
    // Fetch tables and sequences that are in non-READY state.
    rstates = GetSubscriptionRelations(MySubscription.oid, true, true, true);
    // Allocate the tracking info in a permanent memory context.
    oldctx = MemoryContextSwitchTo(CacheMemoryContext);
    {
      let subrel: SubscriptionRelState = null;
      let subrel__outerloop: SubscriptionRelState = intPtr(1);
      for (; subrel__outerloop; subrel__outerloop = null) {
        for (let subrel__state = { l: rstates, i: 0 } as ForEachState; subrel__state.l !== null && subrel__state.i < subrel__state.l.length && (subrel = ListCell.at(subrel__state.l.elements, subrel__state.i).ptr_value, true); subrel__state.i++) {
          if (get_rel_relkind(subrel.relid) === RELKIND_SEQUENCE) {
            FetchRelationStates$has_subsequences_non_ready = true;
          } else {
            rstate = new SubscriptionRelState();
            rstate.$set(subrel);
            set_table_states_not_ready(lappend(table_states_not_ready, rstate));
          }
        }
      }
    }
    MemoryContextSwitchTo(oldctx);
    // Does the subscription have tables?
    //
    // If there were not-READY tables found then we know it does. But if
    // table_states_not_ready was empty we still need to check again to
    // see if there are 0 tables.
    FetchRelationStates$has_subtables = table_states_not_ready !== null || HasSubscriptionTables(MySubscription.oid);
    // If the subscription relation cache has been invalidated since we
    // entered this routine, we still use and return the relations we just
    // finished constructing, to avoid infinite loops, but we leave the
    // table states marked as stale so that we'll rebuild it again on next
    // access. Otherwise, we mark the table states as valid.
    if (relation_states_validity === SYNC_RELATIONS_STATE_REBUILD_STARTED) {
      relation_states_validity = SYNC_RELATIONS_STATE_VALID;
    }
  }
  if (has_pending_subtables) {
    has_pending_subtables[0] = FetchRelationStates$has_subtables;
  }
  if (has_pending_subsequences) {
    has_pending_subsequences[0] = FetchRelationStates$has_subsequences_non_ready;
  }
}

// pgstat_subscription.c
//   Implementation of subscription statistics.
//
// This file contains the implementation of subscription statistics. It is kept
// separate from pgstat.c to enforce the line between the statistics access /
// storage implementation and the details about individual types of
// statistics.
//
// Copyright (c) 2001-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/activity/pgstat_subscription.c
import { pgstat_fetch_entry, pgstat_prep_pending_entry } from './pgstat.ts';
import { pgstat_get_entry_ref, pgstat_lock_entry, pgstat_reset_entry, pgstat_unlock_entry } from './pgstat_shmem.ts';
import { pgstat_create_transactional, pgstat_drop_transactional } from './pgstat_xact.ts';
import { PgStat_BackendSubEntry, PgStat_StatSubEntry } from '../../../include/pgstat.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { CONFLICT_NUM_TYPES } from '../../../include/replication/conflict.ts';
import { WORKERTYPE_APPLY, WORKERTYPE_SEQUENCESYNC, WORKERTYPE_TABLESYNC } from '../../../include/replication/worker_internal.ts';
import { get_logical_worker_type } from '../../../include/replication/worker_internal.inline.ts';
import { PgStatShared_Subscription } from '../../../include/utils/pgstat_internal.ts';
import { PGSTAT_KIND_SUBSCRIPTION } from '../../../include/utils/pgstat_kind.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { ConflictType } from '../../../include/replication/conflict.ts';
import type { LogicalRepWorkerType } from '../../../include/replication/worker_internal.ts';
import type { PgStatShared_Common, PgStat_EntryRef } from '../../../include/utils/pgstat_internal.ts';

/** Report a subscription error. */
export function pgstat_report_subscription_error(subid: Oid): void {
  let entry_ref: PgStat_EntryRef = null;
  let pending: PgStat_BackendSubEntry = null;
  const wtype: LogicalRepWorkerType = get_logical_worker_type();
  entry_ref = pgstat_prep_pending_entry(PGSTAT_KIND_SUBSCRIPTION, InvalidOid, BigInt(subid), null);
  pending = PgStat_BackendSubEntry.of(entry_ref.pending);
  switch (wtype) {
    case WORKERTYPE_APPLY:
      pending.apply_error_count++;
      break;
    case WORKERTYPE_SEQUENCESYNC:
      pending.sync_seq_error_count++;
      break;
    case WORKERTYPE_TABLESYNC:
      pending.sync_table_error_count++;
      break;
    default:
      // Should never happen.
      break;
  }
}

/** Report a subscription conflict. */
export function pgstat_report_subscription_conflict(subid: Oid, type: ConflictType): void {
  let entry_ref: PgStat_EntryRef = null;
  let pending: PgStat_BackendSubEntry = null;
  entry_ref = pgstat_prep_pending_entry(PGSTAT_KIND_SUBSCRIPTION, InvalidOid, BigInt(subid), null);
  pending = PgStat_BackendSubEntry.of(entry_ref.pending);
  pending.conflict_count$put(type, pending.conflict_count$at(type) + 1);
}

/** Report creating the subscription. */
export function pgstat_create_subscription(subid: Oid): void {
  // Ensures that stats are dropped if transaction rolls back
  pgstat_create_transactional(PGSTAT_KIND_SUBSCRIPTION, InvalidOid, BigInt(subid));
  // Create and initialize the subscription stats entry
  pgstat_get_entry_ref(PGSTAT_KIND_SUBSCRIPTION, InvalidOid, BigInt(subid), true, null);
  pgstat_reset_entry(PGSTAT_KIND_SUBSCRIPTION, InvalidOid, BigInt(subid), 0n);
}

/**
 * Report dropping the subscription.
 *
 * Ensures that stats are dropped if transaction commits.
 */
export function pgstat_drop_subscription(subid: Oid): void {
  pgstat_drop_transactional(PGSTAT_KIND_SUBSCRIPTION, InvalidOid, BigInt(subid));
}

/**
 * Support function for the SQL-callable pgstat* functions. Returns
 * the collected statistics for one subscription or NULL.
 */
export function pgstat_fetch_stat_subscription(subid: Oid): PgStat_StatSubEntry {
  return PgStat_StatSubEntry.of(pgstat_fetch_entry(PGSTAT_KIND_SUBSCRIPTION, InvalidOid, BigInt(subid), null));
}

/**
 * Flush out pending stats for the entry
 *
 * If nowait is true and the lock could not be immediately acquired, returns
 * false without flushing the entry.  Otherwise returns true.
 */
export function pgstat_subscription_flush_cb(entry_ref: PgStat_EntryRef, nowait: boolean): boolean {
  let localent: PgStat_BackendSubEntry = null;
  let shsubent: PgStatShared_Subscription = null;
  localent = PgStat_BackendSubEntry.of(entry_ref.pending);
  shsubent = PgStatShared_Subscription.of(entry_ref.shared_stats);
  // localent always has non-zero content
  if (!pgstat_lock_entry(entry_ref, nowait)) {
    return false;
  }
  shsubent.$m.setN64(shsubent.$o + 24 /* stats.apply_error_count */, shsubent.$m.getN64(shsubent.$o + 24 /* stats.apply_error_count */) + localent.apply_error_count);
  shsubent.$m.setN64(shsubent.$o + 32 /* stats.sync_seq_error_count */, shsubent.$m.getN64(shsubent.$o + 32 /* stats.sync_seq_error_count */) + localent.sync_seq_error_count);
  shsubent.$m.setN64(shsubent.$o + 40 /* stats.sync_table_error_count */, shsubent.$m.getN64(shsubent.$o + 40 /* stats.sync_table_error_count */) + localent.sync_table_error_count);
  for (let i: number = 0; i < CONFLICT_NUM_TYPES; i++) {
    shsubent.stats.conflict_count$put(i, shsubent.stats.conflict_count$at(i) + localent.conflict_count$at(i));
  }
  pgstat_unlock_entry(entry_ref);
  return true;
}

export function pgstat_subscription_reset_timestamp_cb(header: PgStatShared_Common, ts: TimestampTz): void {
  PgStatShared_Subscription.of(header).stats.stat_reset_timestamp = ts;
}

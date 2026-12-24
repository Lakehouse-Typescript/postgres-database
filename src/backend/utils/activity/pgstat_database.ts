// pgstat_database.c
//   Implementation of database statistics.
//
// This file contains the implementation of database statistics. It is kept
// separate from pgstat.c to enforce the line between the statistics access /
// storage implementation and the details about individual types of
// statistics.
//
// Copyright (c) 2001-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/activity/pgstat_database.c
import { pgstat_fetch_entry, pgstat_prep_pending_entry, pgstat_track_counts } from './pgstat.ts';
import { pgstat_get_entry_ref, pgstat_get_entry_ref_locked, pgstat_lock_entry, pgstat_unlock_entry } from './pgstat_shmem.ts';
import { pgstat_drop_transactional } from './pgstat_xact.ts';
import { GetCurrentTimestamp, TimestampDifference } from '../adt/timestamp.ts';
import { MyDatabaseId, MyStartTimestamp } from '../init/globals.ts';
import { MyBackendType } from '../init/miscinit.ts';
import { B_BACKEND } from '../../../include/miscadmin.ts';
import { DISCONNECT_CLIENT_EOF, DISCONNECT_FATAL, DISCONNECT_KILLED, DISCONNECT_NORMAL, DISCONNECT_NOT_YET, PgStat_StatDBEntry } from '../../../include/pgstat.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { RECOVERY_CONFLICT_BUFFERPIN, RECOVERY_CONFLICT_BUFFERPIN_DEADLOCK, RECOVERY_CONFLICT_DATABASE, RECOVERY_CONFLICT_LOCK, RECOVERY_CONFLICT_LOGICALSLOT, RECOVERY_CONFLICT_SNAPSHOT, RECOVERY_CONFLICT_STARTUP_DEADLOCK, RECOVERY_CONFLICT_TABLESPACE } from '../../../include/storage/standby.ts';
import { PgStatShared_Database } from '../../../include/utils/pgstat_internal.ts';
import { PGSTAT_KIND_DATABASE } from '../../../include/utils/pgstat_kind.ts';
import { memset } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { PgStat_Counter, SessionEndType } from '../../../include/pgstat.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { PgStatShared_Common, PgStat_EntryRef } from '../../../include/utils/pgstat_internal.ts';

/** For error reports. */
const $c = 'pgstat_database.c';

export let pgStatBlockReadTime: PgStat_Counter = 0;
export function set_pgStatBlockReadTime(v: PgStat_Counter): PgStat_Counter { return (pgStatBlockReadTime = v); }

export let pgStatBlockWriteTime: PgStat_Counter = 0;
export function set_pgStatBlockWriteTime(v: PgStat_Counter): PgStat_Counter { return (pgStatBlockWriteTime = v); }

export let pgStatActiveTime: PgStat_Counter = 0;
export function set_pgStatActiveTime(v: PgStat_Counter): PgStat_Counter { return (pgStatActiveTime = v); }

export let pgStatTransactionIdleTime: PgStat_Counter = 0;
export function set_pgStatTransactionIdleTime(v: PgStat_Counter): PgStat_Counter { return (pgStatTransactionIdleTime = v); }

export let pgStatSessionEndCause: SessionEndType = DISCONNECT_NORMAL;
export function set_pgStatSessionEndCause(v: SessionEndType): SessionEndType { return (pgStatSessionEndCause = v); }

export let pgStatXactCommit: number = 0;
export function set_pgStatXactCommit(v: number): number { return (pgStatXactCommit = v); }

export let pgStatXactRollback: number = 0;
export function set_pgStatXactRollback(v: number): number { return (pgStatXactRollback = v); }

export let pgLastSessionReportTime: PgStat_Counter = 0;
export function set_pgLastSessionReportTime(v: PgStat_Counter): PgStat_Counter { return (pgLastSessionReportTime = v); }

/** Remove entry for the database being dropped. */
export function pgstat_drop_database(databaseid: Oid): void {
  pgstat_drop_transactional(PGSTAT_KIND_DATABASE, databaseid, 0n);
}

/**
 * Called from autovacuum.c to report startup of an autovacuum process.
 * We are called before InitPostgres is done, so can't rely on MyDatabaseId;
 * the db OID must be passed in, instead.
 */
export function pgstat_report_autovac(dboid: Oid): void {
  let entry_ref: PgStat_EntryRef = null;
  let dbentry: PgStatShared_Database = null;
  // can't get here in single user mode
  // End-of-vacuum is reported instantly. Report the start the same way for
  // consistency. Vacuum doesn't run frequently and is a long-lasting
  // operation so it doesn't matter if we get blocked here a little.
  entry_ref = pgstat_get_entry_ref_locked(PGSTAT_KIND_DATABASE, dboid, 0n, false);
  dbentry = PgStatShared_Database.of(entry_ref.shared_stats);
  dbentry.$m.setI64(dbentry.$o + 96 /* stats.last_autovac_time */, GetCurrentTimestamp());
  pgstat_unlock_entry(entry_ref);
}

/** Report a Hot Standby recovery conflict. */
export function pgstat_report_recovery_conflict(reason: number): void {
  let dbentry: PgStat_StatDBEntry = null;
  if (!pgstat_track_counts) {
    return;
  }
  dbentry = pgstat_prep_database_pending(MyDatabaseId);
  switch (reason >>> 0) {
    case RECOVERY_CONFLICT_DATABASE:
      // Since we drop the information about the database as soon as it
      // replicates, there is no point in counting these conflicts.
      break;
    case RECOVERY_CONFLICT_TABLESPACE:
      dbentry.conflict_tablespace++;
      break;
    case RECOVERY_CONFLICT_LOCK:
      dbentry.conflict_lock++;
      break;
    case RECOVERY_CONFLICT_SNAPSHOT:
      dbentry.conflict_snapshot++;
      break;
    case RECOVERY_CONFLICT_BUFFERPIN:
      dbentry.conflict_bufferpin++;
      break;
    case RECOVERY_CONFLICT_LOGICALSLOT:
      dbentry.conflict_logicalslot++;
      break;
    case RECOVERY_CONFLICT_STARTUP_DEADLOCK:
      dbentry.conflict_startup_deadlock++;
      break;
    case RECOVERY_CONFLICT_BUFFERPIN_DEADLOCK:
      // The difference between RECOVERY_CONFLICT_STARTUP_DEADLOCK and
      // RECOVERY_CONFLICT_BUFFERPIN_DEADLOCK is merely whether a buffer
      // pin was part of the deadlock. We use the same counter for both
      // reasons.
      dbentry.conflict_startup_deadlock++;
      break;
  }
}

/** Report a detected deadlock. */
export function pgstat_report_deadlock(): void {
  let dbent: PgStat_StatDBEntry = null;
  if (!pgstat_track_counts) {
    return;
  }
  dbent = pgstat_prep_database_pending(MyDatabaseId);
  dbent.deadlocks++;
}

/**
 * Allow this backend to later report checksum failures for dboid, even if in
 * a critical section at the time of the report.
 *
 * Without this function having been called first, the backend might need to
 * allocate an EntryRef or might need to map in DSM segments. Neither should
 * happen in a critical section.
 */
export function pgstat_prepare_report_checksum_failure(dboid: Oid): void {
  // Just need to ensure this backend has an entry ref for the database.
  // That will allows us to report checksum failures without e.g. needing to
  // map in DSM segments.
  pgstat_get_entry_ref(PGSTAT_KIND_DATABASE, dboid, 0n, true, null);
}

/**
 * Report one or more checksum failures.
 *
 * To be allowed to report checksum failures in critical sections, we require
 * pgstat_prepare_report_checksum_failure() to have been called before this
 * function is called.
 */
export function pgstat_report_checksum_failures_in_db(dboid: Oid, failurecount: number): void {
  let entry_ref: PgStat_EntryRef = null;
  let sharedent: PgStatShared_Database = null;
  if (!pgstat_track_counts) {
    return;
  }
  // Update the shared stats directly - checksum failures should never be
  // common enough for that to be a problem. Note that we pass create=false
  // here, as we want to be sure to not require memory allocations, so this
  // can be called in critical sections.
  entry_ref = pgstat_get_entry_ref(PGSTAT_KIND_DATABASE, dboid, 0n, false, null);
  // Should always have been created by
  // pgstat_prepare_report_checksum_failure().
  //
  // When not using assertions, we don't want to crash should something have
  // gone wrong, so just return.
  if (entry_ref === null) {
    elog(19, $c, 203, 'pgstat_report_checksum_failures_in_db')?.("could not report %d checksum failures for database %u", failurecount, dboid);
    return;
  }
  pgstat_lock_entry(entry_ref, false);
  sharedent = PgStatShared_Database.of(entry_ref.shared_stats);
  sharedent.$m.setN64(sharedent.$o + 176 /* stats.checksum_failures */, sharedent.$m.getN64(sharedent.$o + 176 /* stats.checksum_failures */) + failurecount);
  sharedent.$m.setI64(sharedent.$o + 184 /* stats.last_checksum_failure */, GetCurrentTimestamp());
  pgstat_unlock_entry(entry_ref);
}

/** Report creation of temporary file. */
export function pgstat_report_tempfile(filesize: number): void {
  let dbent: PgStat_StatDBEntry = null;
  if (!pgstat_track_counts) {
    return;
  }
  dbent = pgstat_prep_database_pending(MyDatabaseId);
  dbent.temp_bytes += filesize;
  dbent.temp_files++;
}

/** Notify stats system of a new connection. */
export function pgstat_report_connect(dboid: Oid): void {
  let dbentry: PgStat_StatDBEntry = null;
  if (!pgstat_should_report_connstat()) {
    return;
  }
  pgLastSessionReportTime = Number(MyStartTimestamp);
  dbentry = pgstat_prep_database_pending(dboid);
  dbentry.sessions++;
}

/** Notify the stats system of a disconnect. */
export function pgstat_report_disconnect(dboid: Oid): void {
  let dbentry: PgStat_StatDBEntry = null;
  if (!pgstat_should_report_connstat()) {
    return;
  }
  dbentry = pgstat_prep_database_pending(dboid);
  switch (pgStatSessionEndCause) {
    case DISCONNECT_NOT_YET:
    case DISCONNECT_NORMAL:
      // we don't collect these
      break;
    case DISCONNECT_CLIENT_EOF:
      dbentry.sessions_abandoned++;
      break;
    case DISCONNECT_FATAL:
      dbentry.sessions_fatal++;
      break;
    case DISCONNECT_KILLED:
      dbentry.sessions_killed++;
      break;
  }
}

/**
 * Support function for the SQL-callable pgstat* functions. Returns
 * the collected statistics for one database or NULL. NULL doesn't mean
 * that the database doesn't exist, just that there are no statistics, so the
 * caller is better off to report ZERO instead.
 */
export function pgstat_fetch_stat_dbentry(dboid: Oid): PgStat_StatDBEntry {
  return PgStat_StatDBEntry.of(pgstat_fetch_entry(PGSTAT_KIND_DATABASE, dboid, 0n, null));
}

export function AtEOXact_PgStat_Database(isCommit: boolean, parallel: boolean): void {
  // Don't count parallel worker transaction stats
  if (!parallel) {
    // Count transaction commit or abort.  (We use counters, not just
    // bools, in case the reporting message isn't sent right away.)
    if (isCommit) {
      pgStatXactCommit++;
    } else {
      pgStatXactRollback++;
    }
  }
}

/** Notify the stats system about parallel worker information. */
export function pgstat_update_parallel_workers_stats(workers_to_launch: PgStat_Counter, workers_launched: PgStat_Counter): void {
  let dbentry: PgStat_StatDBEntry = null;
  if (MyDatabaseId === 0) {
    return;
  }
  dbentry = pgstat_prep_database_pending(MyDatabaseId);
  dbentry.parallel_workers_to_launch += workers_to_launch;
  dbentry.parallel_workers_launched += workers_launched;
}

/**
 * Subroutine for pgstat_report_stat(): Handle xact commit/rollback and I/O
 * timings.
 */
export function pgstat_update_dbstats(ts: TimestampTz): void {
  let dbentry: PgStat_StatDBEntry = null;
  // If not connected to a database yet, don't attribute time to "shared
  // state" (InvalidOid is used to track stats for shared relations, etc.).
  if (MyDatabaseId === 0) {
    return;
  }
  dbentry = pgstat_prep_database_pending(MyDatabaseId);
  // Accumulate xact commit/rollback and I/O timings to stats entry of the
  // current database.
  dbentry.xact_commit += pgStatXactCommit;
  dbentry.xact_rollback += pgStatXactRollback;
  dbentry.blk_read_time += pgStatBlockReadTime;
  dbentry.blk_write_time += pgStatBlockWriteTime;
  if (pgstat_should_report_connstat()) {
    const secs = [0];
    const usecs = [0];
    // pgLastSessionReportTime is initialized to MyStartTimestamp by
    // pgstat_report_connect().
    TimestampDifference(BigInt(pgLastSessionReportTime), ts, secs, usecs);
    pgLastSessionReportTime = Number(ts);
    dbentry.session_time += secs[0] * 1000000 + usecs[0];
    dbentry.active_time += pgStatActiveTime;
    dbentry.idle_in_transaction_time += pgStatTransactionIdleTime;
  }
  pgStatXactCommit = 0;
  pgStatXactRollback = 0;
  pgStatBlockReadTime = 0;
  pgStatBlockWriteTime = 0;
  pgStatActiveTime = 0;
  pgStatTransactionIdleTime = 0;
}

/**
 * We report session statistics only for normal backend processes.  Parallel
 * workers run in parallel, so they don't contribute to session times, even
 * though they use CPU time. Walsender processes could be considered here,
 * but they have different session characteristics from normal backends (for
 * example, they are always "active"), so they would skew session statistics.
 */
export function pgstat_should_report_connstat(): boolean {
  return MyBackendType === B_BACKEND;
}

/** Find or create a local PgStat_StatDBEntry entry for dboid. */
export function pgstat_prep_database_pending(dboid: Oid): PgStat_StatDBEntry {
  let entry_ref: PgStat_EntryRef = null;
  // This should not report stats on database objects before having
  // connected to a database.
  entry_ref = pgstat_prep_pending_entry(PGSTAT_KIND_DATABASE, dboid, 0n, null);
  return PgStat_StatDBEntry.of(entry_ref.pending);
}

/**
 * Reset the database's reset timestamp, without resetting the contents of the
 * database stats.
 */
export function pgstat_reset_database_timestamp(dboid: Oid, ts: TimestampTz): void {
  let dbref: PgStat_EntryRef = null;
  let dbentry: PgStatShared_Database = null;
  dbref = pgstat_get_entry_ref_locked(PGSTAT_KIND_DATABASE, dboid, 0n, false);
  dbentry = PgStatShared_Database.of(dbref.shared_stats);
  dbentry.$m.setI64(dbentry.$o + 280 /* stats.stat_reset_timestamp */, ts);
  pgstat_unlock_entry(dbref);
}

/**
 * Flush out pending stats for the entry
 *
 * If nowait is true and the lock could not be immediately acquired, returns
 * false without flushing the entry.  Otherwise returns true.
 */
export function pgstat_database_flush_cb(entry_ref: PgStat_EntryRef, nowait: boolean): boolean {
  let sharedent: PgStatShared_Database = null;
  let pendingent: PgStat_StatDBEntry = null;
  pendingent = PgStat_StatDBEntry.of(entry_ref.pending);
  sharedent = PgStatShared_Database.of(entry_ref.shared_stats);
  if (!pgstat_lock_entry(entry_ref, nowait)) {
    return false;
  }
  sharedent.$m.setN64(sharedent.$o + 24 /* stats.xact_commit */, sharedent.$m.getN64(sharedent.$o + 24 /* stats.xact_commit */) + pendingent.xact_commit);
  sharedent.$m.setN64(sharedent.$o + 32 /* stats.xact_rollback */, sharedent.$m.getN64(sharedent.$o + 32 /* stats.xact_rollback */) + pendingent.xact_rollback);
  sharedent.$m.setN64(sharedent.$o + 40 /* stats.blocks_fetched */, sharedent.$m.getN64(sharedent.$o + 40 /* stats.blocks_fetched */) + pendingent.blocks_fetched);
  sharedent.$m.setN64(sharedent.$o + 48 /* stats.blocks_hit */, sharedent.$m.getN64(sharedent.$o + 48 /* stats.blocks_hit */) + pendingent.blocks_hit);
  sharedent.$m.setN64(sharedent.$o + 56 /* stats.tuples_returned */, sharedent.$m.getN64(sharedent.$o + 56 /* stats.tuples_returned */) + pendingent.tuples_returned);
  sharedent.$m.setN64(sharedent.$o + 64 /* stats.tuples_fetched */, sharedent.$m.getN64(sharedent.$o + 64 /* stats.tuples_fetched */) + pendingent.tuples_fetched);
  sharedent.$m.setN64(sharedent.$o + 72 /* stats.tuples_inserted */, sharedent.$m.getN64(sharedent.$o + 72 /* stats.tuples_inserted */) + pendingent.tuples_inserted);
  sharedent.$m.setN64(sharedent.$o + 80 /* stats.tuples_updated */, sharedent.$m.getN64(sharedent.$o + 80 /* stats.tuples_updated */) + pendingent.tuples_updated);
  sharedent.$m.setN64(sharedent.$o + 88 /* stats.tuples_deleted */, sharedent.$m.getN64(sharedent.$o + 88 /* stats.tuples_deleted */) + pendingent.tuples_deleted);
  // last_autovac_time is reported immediately
  sharedent.$m.setN64(sharedent.$o + 104 /* stats.conflict_tablespace */, sharedent.$m.getN64(sharedent.$o + 104 /* stats.conflict_tablespace */) + pendingent.conflict_tablespace);
  sharedent.$m.setN64(sharedent.$o + 112 /* stats.conflict_lock */, sharedent.$m.getN64(sharedent.$o + 112 /* stats.conflict_lock */) + pendingent.conflict_lock);
  sharedent.$m.setN64(sharedent.$o + 120 /* stats.conflict_snapshot */, sharedent.$m.getN64(sharedent.$o + 120 /* stats.conflict_snapshot */) + pendingent.conflict_snapshot);
  sharedent.$m.setN64(sharedent.$o + 128 /* stats.conflict_logicalslot */, sharedent.$m.getN64(sharedent.$o + 128 /* stats.conflict_logicalslot */) + pendingent.conflict_logicalslot);
  sharedent.$m.setN64(sharedent.$o + 136 /* stats.conflict_bufferpin */, sharedent.$m.getN64(sharedent.$o + 136 /* stats.conflict_bufferpin */) + pendingent.conflict_bufferpin);
  sharedent.$m.setN64(sharedent.$o + 144 /* stats.conflict_startup_deadlock */, sharedent.$m.getN64(sharedent.$o + 144 /* stats.conflict_startup_deadlock */) + pendingent.conflict_startup_deadlock);
  sharedent.$m.setN64(sharedent.$o + 160 /* stats.temp_bytes */, sharedent.$m.getN64(sharedent.$o + 160 /* stats.temp_bytes */) + pendingent.temp_bytes);
  sharedent.$m.setN64(sharedent.$o + 152 /* stats.temp_files */, sharedent.$m.getN64(sharedent.$o + 152 /* stats.temp_files */) + pendingent.temp_files);
  sharedent.$m.setN64(sharedent.$o + 168 /* stats.deadlocks */, sharedent.$m.getN64(sharedent.$o + 168 /* stats.deadlocks */) + pendingent.deadlocks);
  // checksum failures are reported immediately
  sharedent.$m.setN64(sharedent.$o + 192 /* stats.blk_read_time */, sharedent.$m.getN64(sharedent.$o + 192 /* stats.blk_read_time */) + pendingent.blk_read_time);
  sharedent.$m.setN64(sharedent.$o + 200 /* stats.blk_write_time */, sharedent.$m.getN64(sharedent.$o + 200 /* stats.blk_write_time */) + pendingent.blk_write_time);
  sharedent.$m.setN64(sharedent.$o + 208 /* stats.sessions */, sharedent.$m.getN64(sharedent.$o + 208 /* stats.sessions */) + pendingent.sessions);
  sharedent.$m.setN64(sharedent.$o + 216 /* stats.session_time */, sharedent.$m.getN64(sharedent.$o + 216 /* stats.session_time */) + pendingent.session_time);
  sharedent.$m.setN64(sharedent.$o + 224 /* stats.active_time */, sharedent.$m.getN64(sharedent.$o + 224 /* stats.active_time */) + pendingent.active_time);
  sharedent.$m.setN64(sharedent.$o + 232 /* stats.idle_in_transaction_time */, sharedent.$m.getN64(sharedent.$o + 232 /* stats.idle_in_transaction_time */) + pendingent.idle_in_transaction_time);
  sharedent.$m.setN64(sharedent.$o + 240 /* stats.sessions_abandoned */, sharedent.$m.getN64(sharedent.$o + 240 /* stats.sessions_abandoned */) + pendingent.sessions_abandoned);
  sharedent.$m.setN64(sharedent.$o + 248 /* stats.sessions_fatal */, sharedent.$m.getN64(sharedent.$o + 248 /* stats.sessions_fatal */) + pendingent.sessions_fatal);
  sharedent.$m.setN64(sharedent.$o + 256 /* stats.sessions_killed */, sharedent.$m.getN64(sharedent.$o + 256 /* stats.sessions_killed */) + pendingent.sessions_killed);
  sharedent.$m.setN64(sharedent.$o + 264 /* stats.parallel_workers_to_launch */, sharedent.$m.getN64(sharedent.$o + 264 /* stats.parallel_workers_to_launch */) + pendingent.parallel_workers_to_launch);
  sharedent.$m.setN64(sharedent.$o + 272 /* stats.parallel_workers_launched */, sharedent.$m.getN64(sharedent.$o + 272 /* stats.parallel_workers_launched */) + pendingent.parallel_workers_launched);
  pgstat_unlock_entry(entry_ref);
  memset(pendingent, 0, PgStat_StatDBEntry.$size);
  return true;
}

export function pgstat_database_reset_timestamp_cb(header: PgStatShared_Common, ts: TimestampTz): void {
  PgStatShared_Database.of(header).stats.stat_reset_timestamp = ts;
}

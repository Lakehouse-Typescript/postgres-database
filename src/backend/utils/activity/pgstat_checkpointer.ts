// pgstat_checkpointer.c
//   Implementation of checkpoint statistics.
//
// This file contains the implementation of checkpoint statistics. It is kept
// separate from pgstat.c to enforce the line between the statistics access /
// storage implementation and the details about individual types of
// statistics.
//
// Copyright (c) 2001-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/activity/pgstat_checkpointer.c
import { LWLockAcquire, LWLockInitialize, LWLockRelease } from '../../storage/lmgr/lwlock.ts';
import { pgStatLocal, pgstat_snapshot_fixed } from './pgstat.ts';
import { pgstat_flush_io } from './pgstat_io.ts';
import { PgStat_CheckpointerStats } from '../../../include/pgstat.ts';
import { LWTRANCHE_PGSTATS_DATA, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { pg_memory_is_all_zeros } from '../../../include/utils/memutils.inline.ts';
import { PgStatShared_Checkpointer } from '../../../include/utils/pgstat_internal.ts';
import { pgstat_begin_changecount_write, pgstat_copy_changecounted_stats, pgstat_end_changecount_write } from '../../../include/utils/pgstat_internal.inline.ts';
import { PGSTAT_KIND_CHECKPOINTER } from '../../../include/utils/pgstat_kind.ts';
import { memcpy, memset, refAt, struct } from '../../../runtime/c.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';

export const PendingCheckpointerStats: PgStat_CheckpointerStats = struct(PgStat_CheckpointerStats, { num_timed: 0 });

/** Report checkpointer and IO statistics */
export function pgstat_report_checkpointer(): void {
  const stats_shmem: PgStatShared_Checkpointer = pgStatLocal.shmem.checkpointer;
  // This function can be called even if nothing at all has happened. In
  // this case, avoid unnecessarily modifying the stats entry.
  if (pg_memory_is_all_zeros(PendingCheckpointerStats, PgStat_CheckpointerStats.$size)) {
    return;
  }
  pgstat_begin_changecount_write(refAt(stats_shmem, 16, "u32"));
  stats_shmem.$m.setN64(stats_shmem.$o + 24 /* stats.num_timed */, stats_shmem.$m.getN64(stats_shmem.$o + 24 /* stats.num_timed */) + PendingCheckpointerStats.num_timed);
  stats_shmem.$m.setN64(stats_shmem.$o + 32 /* stats.num_requested */, stats_shmem.$m.getN64(stats_shmem.$o + 32 /* stats.num_requested */) + PendingCheckpointerStats.num_requested);
  stats_shmem.$m.setN64(stats_shmem.$o + 40 /* stats.num_performed */, stats_shmem.$m.getN64(stats_shmem.$o + 40 /* stats.num_performed */) + PendingCheckpointerStats.num_performed);
  stats_shmem.$m.setN64(stats_shmem.$o + 48 /* stats.restartpoints_timed */, stats_shmem.$m.getN64(stats_shmem.$o + 48 /* stats.restartpoints_timed */) + PendingCheckpointerStats.restartpoints_timed);
  stats_shmem.$m.setN64(stats_shmem.$o + 56 /* stats.restartpoints_requested */, stats_shmem.$m.getN64(stats_shmem.$o + 56 /* stats.restartpoints_requested */) + PendingCheckpointerStats.restartpoints_requested);
  stats_shmem.$m.setN64(stats_shmem.$o + 64 /* stats.restartpoints_performed */, stats_shmem.$m.getN64(stats_shmem.$o + 64 /* stats.restartpoints_performed */) + PendingCheckpointerStats.restartpoints_performed);
  stats_shmem.$m.setN64(stats_shmem.$o + 72 /* stats.write_time */, stats_shmem.$m.getN64(stats_shmem.$o + 72 /* stats.write_time */) + PendingCheckpointerStats.write_time);
  stats_shmem.$m.setN64(stats_shmem.$o + 80 /* stats.sync_time */, stats_shmem.$m.getN64(stats_shmem.$o + 80 /* stats.sync_time */) + PendingCheckpointerStats.sync_time);
  stats_shmem.$m.setN64(stats_shmem.$o + 88 /* stats.buffers_written */, stats_shmem.$m.getN64(stats_shmem.$o + 88 /* stats.buffers_written */) + PendingCheckpointerStats.buffers_written);
  stats_shmem.$m.setN64(stats_shmem.$o + 96 /* stats.slru_written */, stats_shmem.$m.getN64(stats_shmem.$o + 96 /* stats.slru_written */) + PendingCheckpointerStats.slru_written);
  pgstat_end_changecount_write(refAt(stats_shmem, 16, "u32"));
  // Clear out the statistics buffer, so it can be re-used.
  memset(PendingCheckpointerStats, 0, PgStat_CheckpointerStats.$size);
  // Report IO statistics
  pgstat_flush_io(false);
}

/**
 * pgstat_fetch_stat_checkpointer() -
 *
 * Support function for the SQL-callable pgstat* functions. Returns
 * a pointer to the checkpointer statistics struct.
 */
export function pgstat_fetch_stat_checkpointer(): PgStat_CheckpointerStats {
  pgstat_snapshot_fixed(PGSTAT_KIND_CHECKPOINTER);
  return pgStatLocal.snapshot.checkpointer;
}

export function pgstat_checkpointer_init_shmem_cb(stats: any): void {
  const stats_shmem: PgStatShared_Checkpointer = PgStatShared_Checkpointer.of(stats);
  LWLockInitialize(stats_shmem, LWTRANCHE_PGSTATS_DATA);
}

export function pgstat_checkpointer_reset_all_cb(ts: TimestampTz): void {
  const stats_shmem: PgStatShared_Checkpointer = pgStatLocal.shmem.checkpointer;
  // see explanation above PgStatShared_Checkpointer for the reset protocol
  LWLockAcquire(stats_shmem, LW_EXCLUSIVE);
  pgstat_copy_changecounted_stats(stats_shmem.reset_offset, stats_shmem.stats, PgStat_CheckpointerStats.$size, refAt(stats_shmem, 16, "u32"));
  stats_shmem.$m.setI64(stats_shmem.$o + 104 /* stats.stat_reset_timestamp */, ts);
  LWLockRelease(stats_shmem);
}

export function pgstat_checkpointer_snapshot_cb(): void {
  const stats_shmem: PgStatShared_Checkpointer = pgStatLocal.shmem.checkpointer;
  const reset_offset: PgStat_CheckpointerStats = stats_shmem.reset_offset;
  pgstat_copy_changecounted_stats(pgStatLocal.snapshot.checkpointer, stats_shmem.stats, PgStat_CheckpointerStats.$size, refAt(stats_shmem, 16, "u32"));
  LWLockAcquire(stats_shmem, LW_SHARED);
  const reset = PgStat_CheckpointerStats.alloc();
  memcpy(reset, reset_offset, PgStat_CheckpointerStats.$size);
  LWLockRelease(stats_shmem);
  // compensate by reset offsets
  pgStatLocal.snapshot.checkpointer.num_timed -= reset.num_timed;
  pgStatLocal.snapshot.checkpointer.num_requested -= reset.num_requested;
  pgStatLocal.snapshot.checkpointer.num_performed -= reset.num_performed;
  pgStatLocal.snapshot.checkpointer.restartpoints_timed -= reset.restartpoints_timed;
  pgStatLocal.snapshot.checkpointer.restartpoints_requested -= reset.restartpoints_requested;
  pgStatLocal.snapshot.checkpointer.restartpoints_performed -= reset.restartpoints_performed;
  pgStatLocal.snapshot.checkpointer.write_time -= reset.write_time;
  pgStatLocal.snapshot.checkpointer.sync_time -= reset.sync_time;
  pgStatLocal.snapshot.checkpointer.buffers_written -= reset.buffers_written;
  pgStatLocal.snapshot.checkpointer.slru_written -= reset.slru_written;
}

// pgstat_archiver.c
//   Implementation of archiver statistics.
//
// This file contains the implementation of archiver statistics. It is kept
// separate from pgstat.c to enforce the line between the statistics access /
// storage implementation and the details about individual types of
// statistics.
//
// Copyright (c) 2001-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/activity/pgstat_archiver.c
import { LWLockAcquire, LWLockInitialize, LWLockRelease } from '../../storage/lmgr/lwlock.ts';
import { pgStatLocal, pgstat_snapshot_fixed } from './pgstat.ts';
import { GetCurrentTimestamp } from '../adt/timestamp.ts';
import { PgStat_ArchiverStats } from '../../../include/pgstat.ts';
import { LWTRANCHE_PGSTATS_DATA, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { PgStatShared_Archiver } from '../../../include/utils/pgstat_internal.ts';
import { pgstat_begin_changecount_write, pgstat_copy_changecounted_stats, pgstat_end_changecount_write } from '../../../include/utils/pgstat_internal.inline.ts';
import { PGSTAT_KIND_ARCHIVER } from '../../../include/utils/pgstat_kind.ts';
import { Ptr, memcpy, refAt } from '../../../runtime/c.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';

/** Report archiver statistics */
export function pgstat_report_archiver(xlog: Ptr, failed: boolean): void {
  const stats_shmem: PgStatShared_Archiver = pgStatLocal.shmem.archiver;
  const now: TimestampTz = GetCurrentTimestamp();
  pgstat_begin_changecount_write(refAt(stats_shmem, 16, "u32"));
  if (failed) {
    stats_shmem.$m.setN64(stats_shmem.$o + 88 /* stats.failed_count */, stats_shmem.$m.getN64(stats_shmem.$o + 88 /* stats.failed_count */) + 1);
    memcpy(stats_shmem.stats.last_failed_wal, xlog, 41);
    stats_shmem.$m.setI64(stats_shmem.$o + 144 /* stats.last_failed_timestamp */, now);
  } else {
    stats_shmem.$m.setN64(stats_shmem.$o + 24 /* stats.archived_count */, stats_shmem.$m.getN64(stats_shmem.$o + 24 /* stats.archived_count */) + 1);
    memcpy(stats_shmem.stats.last_archived_wal, xlog, 41);
    stats_shmem.$m.setI64(stats_shmem.$o + 80 /* stats.last_archived_timestamp */, now);
  }
  pgstat_end_changecount_write(refAt(stats_shmem, 16, "u32"));
}

/**
 * Support function for the SQL-callable pgstat* functions. Returns
 * a pointer to the archiver statistics struct.
 */
export function pgstat_fetch_stat_archiver(): PgStat_ArchiverStats {
  pgstat_snapshot_fixed(PGSTAT_KIND_ARCHIVER);
  return pgStatLocal.snapshot.archiver;
}

export function pgstat_archiver_init_shmem_cb(stats: any): void {
  const stats_shmem: PgStatShared_Archiver = PgStatShared_Archiver.of(stats);
  LWLockInitialize(stats_shmem, LWTRANCHE_PGSTATS_DATA);
}

export function pgstat_archiver_reset_all_cb(ts: TimestampTz): void {
  const stats_shmem: PgStatShared_Archiver = pgStatLocal.shmem.archiver;
  // see explanation above PgStatShared_Archiver for the reset protocol
  LWLockAcquire(stats_shmem, LW_EXCLUSIVE);
  pgstat_copy_changecounted_stats(stats_shmem.reset_offset, stats_shmem.stats, PgStat_ArchiverStats.$size, refAt(stats_shmem, 16, "u32"));
  stats_shmem.$m.setI64(stats_shmem.$o + 152 /* stats.stat_reset_timestamp */, ts);
  LWLockRelease(stats_shmem);
}

export function pgstat_archiver_snapshot_cb(): void {
  const stats_shmem: PgStatShared_Archiver = pgStatLocal.shmem.archiver;
  const stat_snap: PgStat_ArchiverStats = pgStatLocal.snapshot.archiver;
  const reset_offset: PgStat_ArchiverStats = stats_shmem.reset_offset;
  pgstat_copy_changecounted_stats(stat_snap, stats_shmem.stats, PgStat_ArchiverStats.$size, refAt(stats_shmem, 16, "u32"));
  LWLockAcquire(stats_shmem, LW_SHARED);
  const reset = PgStat_ArchiverStats.alloc();
  memcpy(reset, reset_offset, PgStat_ArchiverStats.$size);
  LWLockRelease(stats_shmem);
  // compensate by reset offsets
  if (stat_snap.archived_count === reset.archived_count) {
    stat_snap.last_archived_wal$put(0, 0);
    stat_snap.last_archived_timestamp = 0n;
  }
  stat_snap.archived_count -= reset.archived_count;
  if (stat_snap.failed_count === reset.failed_count) {
    stat_snap.last_failed_wal$put(0, 0);
    stat_snap.last_failed_timestamp = 0n;
  }
  stat_snap.failed_count -= reset.failed_count;
}

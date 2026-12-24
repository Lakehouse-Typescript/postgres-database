// pgstat_bgwriter.c
//   Implementation of bgwriter statistics.
//
// This file contains the implementation of bgwriter statistics. It is kept
// separate from pgstat.c to enforce the line between the statistics access /
// storage implementation and the details about individual types of
// statistics.
//
// Copyright (c) 2001-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/activity/pgstat_bgwriter.c
import { LWLockAcquire, LWLockInitialize, LWLockRelease } from '../../storage/lmgr/lwlock.ts';
import { pgStatLocal, pgstat_snapshot_fixed } from './pgstat.ts';
import { pgstat_flush_io } from './pgstat_io.ts';
import { PgStat_BgWriterStats } from '../../../include/pgstat.ts';
import { LWTRANCHE_PGSTATS_DATA, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { pg_memory_is_all_zeros } from '../../../include/utils/memutils.inline.ts';
import { PgStatShared_BgWriter } from '../../../include/utils/pgstat_internal.ts';
import { pgstat_begin_changecount_write, pgstat_copy_changecounted_stats, pgstat_end_changecount_write } from '../../../include/utils/pgstat_internal.inline.ts';
import { PGSTAT_KIND_BGWRITER } from '../../../include/utils/pgstat_kind.ts';
import { memcpy, memset, refAt, struct } from '../../../runtime/c.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';

export const PendingBgWriterStats: PgStat_BgWriterStats = struct(PgStat_BgWriterStats, { buf_written_clean: 0 });

/** Report bgwriter and IO statistics */
export function pgstat_report_bgwriter(): void {
  const stats_shmem: PgStatShared_BgWriter = pgStatLocal.shmem.bgwriter;
  // This function can be called even if nothing at all has happened. In
  // this case, avoid unnecessarily modifying the stats entry.
  if (pg_memory_is_all_zeros(PendingBgWriterStats, PgStat_BgWriterStats.$size)) {
    return;
  }
  pgstat_begin_changecount_write(refAt(stats_shmem, 16, "u32"));
  stats_shmem.$m.setN64(stats_shmem.$o + 24 /* stats.buf_written_clean */, stats_shmem.$m.getN64(stats_shmem.$o + 24 /* stats.buf_written_clean */) + PendingBgWriterStats.buf_written_clean);
  stats_shmem.$m.setN64(stats_shmem.$o + 32 /* stats.maxwritten_clean */, stats_shmem.$m.getN64(stats_shmem.$o + 32 /* stats.maxwritten_clean */) + PendingBgWriterStats.maxwritten_clean);
  stats_shmem.$m.setN64(stats_shmem.$o + 40 /* stats.buf_alloc */, stats_shmem.$m.getN64(stats_shmem.$o + 40 /* stats.buf_alloc */) + PendingBgWriterStats.buf_alloc);
  pgstat_end_changecount_write(refAt(stats_shmem, 16, "u32"));
  // Clear out the statistics buffer, so it can be re-used.
  memset(PendingBgWriterStats, 0, PgStat_BgWriterStats.$size);
  // Report IO statistics
  pgstat_flush_io(false);
}

/**
 * Support function for the SQL-callable pgstat* functions. Returns
 * a pointer to the bgwriter statistics struct.
 */
export function pgstat_fetch_stat_bgwriter(): PgStat_BgWriterStats {
  pgstat_snapshot_fixed(PGSTAT_KIND_BGWRITER);
  return pgStatLocal.snapshot.bgwriter;
}

export function pgstat_bgwriter_init_shmem_cb(stats: any): void {
  const stats_shmem: PgStatShared_BgWriter = PgStatShared_BgWriter.of(stats);
  LWLockInitialize(stats_shmem, LWTRANCHE_PGSTATS_DATA);
}

export function pgstat_bgwriter_reset_all_cb(ts: TimestampTz): void {
  const stats_shmem: PgStatShared_BgWriter = pgStatLocal.shmem.bgwriter;
  // see explanation above PgStatShared_BgWriter for the reset protocol
  LWLockAcquire(stats_shmem, LW_EXCLUSIVE);
  pgstat_copy_changecounted_stats(stats_shmem.reset_offset, stats_shmem.stats, PgStat_BgWriterStats.$size, refAt(stats_shmem, 16, "u32"));
  stats_shmem.$m.setI64(stats_shmem.$o + 48 /* stats.stat_reset_timestamp */, ts);
  LWLockRelease(stats_shmem);
}

export function pgstat_bgwriter_snapshot_cb(): void {
  const stats_shmem: PgStatShared_BgWriter = pgStatLocal.shmem.bgwriter;
  const reset_offset: PgStat_BgWriterStats = stats_shmem.reset_offset;
  pgstat_copy_changecounted_stats(pgStatLocal.snapshot.bgwriter, stats_shmem.stats, PgStat_BgWriterStats.$size, refAt(stats_shmem, 16, "u32"));
  LWLockAcquire(stats_shmem, LW_SHARED);
  const reset = PgStat_BgWriterStats.alloc();
  memcpy(reset, reset_offset, PgStat_BgWriterStats.$size);
  LWLockRelease(stats_shmem);
  // compensate by reset offsets
  pgStatLocal.snapshot.bgwriter.buf_written_clean -= reset.buf_written_clean;
  pgStatLocal.snapshot.bgwriter.maxwritten_clean -= reset.maxwritten_clean;
  pgStatLocal.snapshot.bgwriter.buf_alloc -= reset.buf_alloc;
}

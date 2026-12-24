// pgstat_wal.c
//   Implementation of WAL statistics.
//
// This file contains the implementation of WAL statistics. It is kept
// separate from pgstat.c to enforce the line between the statistics access /
// storage implementation and the details about individual types of
// statistics.
//
// Copyright (c) 2001-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/activity/pgstat_wal.c
import { WalUsageAccumDiff, pgWalUsage } from '../../executor/instrument.ts';
import { LWLockAcquire, LWLockConditionalAcquire, LWLockInitialize, LWLockRelease } from '../../storage/lmgr/lwlock.ts';
import { pgStatLocal, pgstat_snapshot_fixed } from './pgstat.ts';
import { pgstat_flush_backend } from './pgstat_backend.ts';
import { pgstat_flush_io } from './pgstat_io.ts';
import { WalUsage } from '../../../include/executor/instrument.ts';
import { PgStat_WalStats } from '../../../include/pgstat.ts';
import { LWTRANCHE_PGSTATS_DATA, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { PGSTAT_BACKEND_FLUSH_IO, PGSTAT_BACKEND_FLUSH_WAL, PgStatShared_Wal } from '../../../include/utils/pgstat_internal.ts';
import { PGSTAT_KIND_WAL } from '../../../include/utils/pgstat_kind.ts';
import { memcpy, memset, setPlain, sizeof } from '../../../runtime/c.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';

// WAL usage counters saved from pgWalUsage at the previous call to
// pgstat_report_wal(). This is used to calculate how much WAL usage
// happens between pgstat_report_wal() calls, by subtracting
// the previous counters from the current ones.
export const prevWalUsage: WalUsage = WalUsage.alloc();

/**
 * Calculate how much WAL usage counters have increased and update
 * shared WAL and IO statistics.
 *
 * Must be called by processes that generate WAL, that do not call
 * pgstat_report_stat(), like walwriter.
 *
 * "force" set to true ensures that the statistics are flushed; note that
 * this needs to acquire the pgstat shmem LWLock, waiting on it.  When
 * set to false, the statistics may not be flushed if the lock could not
 * be acquired.
 */
export function pgstat_report_wal(force: boolean): void {
  let nowait: boolean = false;
  // like in pgstat.c, don't wait for lock acquisition when !force
  nowait = !force;
  // flush wal stats
  pgstat_wal_flush_cb(nowait);
  pgstat_flush_backend(nowait, PGSTAT_BACKEND_FLUSH_WAL);
  // flush IO stats
  pgstat_flush_io(nowait);
  pgstat_flush_backend(nowait, PGSTAT_BACKEND_FLUSH_IO);
}

/**
 * Support function for the SQL-callable pgstat* functions. Returns
 * a pointer to the WAL statistics struct.
 */
export function pgstat_fetch_stat_wal(): PgStat_WalStats {
  pgstat_snapshot_fixed(PGSTAT_KIND_WAL);
  return pgStatLocal.snapshot.wal;
}

/** To determine whether WAL usage happened. */
export function pgstat_wal_have_pending(): boolean {
  return pgWalUsage.wal_records !== prevWalUsage.wal_records;
}

/**
 * Calculate how much WAL usage counters have increased by subtracting the
 * previous counters from the current ones.
 *
 * If nowait is true, this function returns true if the lock could not be
 * acquired. Otherwise return false.
 */
export function pgstat_wal_flush_cb(nowait: boolean): boolean {
  const stats_shmem: PgStatShared_Wal = pgStatLocal.shmem.wal;
  // This function can be called even if nothing at all has happened. Avoid
  // taking lock for nothing in that case.
  if (!pgstat_wal_have_pending()) {
    return false;
  }
  const wal_usage_diff = WalUsage.alloc();
  // We don't update the WAL usage portion of the local WalStats elsewhere.
  // Calculate how much WAL usage counters were increased by subtracting the
  // previous counters from the current ones.
  WalUsageAccumDiff(wal_usage_diff, pgWalUsage, prevWalUsage);
  if (!nowait) {
    LWLockAcquire(stats_shmem, LW_EXCLUSIVE);
  } else if (!LWLockConditionalAcquire(stats_shmem, LW_EXCLUSIVE)) {
    return true;
  }
  stats_shmem.$m.setN64(stats_shmem.$o + 16 /* stats.wal_counters.wal_records */, Number(BigInt.asIntN(64, BigInt(stats_shmem.$m.getN64(stats_shmem.$o + 16 /* stats.wal_counters.wal_records */)) + BigInt(wal_usage_diff.wal_records))));
  stats_shmem.$m.setN64(stats_shmem.$o + 24 /* stats.wal_counters.wal_fpi */, Number(BigInt.asIntN(64, BigInt(stats_shmem.$m.getN64(stats_shmem.$o + 24 /* stats.wal_counters.wal_fpi */)) + BigInt(wal_usage_diff.wal_fpi))));
  stats_shmem.$m.setU64(stats_shmem.$o + 32 /* stats.wal_counters.wal_bytes */, BigInt.asUintN(64, stats_shmem.$m.getU64(stats_shmem.$o + 32 /* stats.wal_counters.wal_bytes */) + BigInt(wal_usage_diff.wal_bytes)));
  stats_shmem.$m.setU64(stats_shmem.$o + 40 /* stats.wal_counters.wal_fpi_bytes */, BigInt.asUintN(64, stats_shmem.$m.getU64(stats_shmem.$o + 40 /* stats.wal_counters.wal_fpi_bytes */) + BigInt(wal_usage_diff.wal_fpi_bytes)));
  stats_shmem.$m.setN64(stats_shmem.$o + 48 /* stats.wal_counters.wal_buffers_full */, Number(BigInt.asIntN(64, BigInt(stats_shmem.$m.getN64(stats_shmem.$o + 48 /* stats.wal_counters.wal_buffers_full */)) + BigInt(wal_usage_diff.wal_buffers_full))));
  LWLockRelease(stats_shmem);
  // Save the current counters for the subsequent calculation of WAL usage.
  setPlain(prevWalUsage, pgWalUsage, 40);
  return false;
}

export function pgstat_wal_init_backend_cb(): void {
  // Initialize prevWalUsage with pgWalUsage so that pgstat_wal_flush_cb()
  // can calculate how much pgWalUsage counters are increased by subtracting
  // prevWalUsage from pgWalUsage.
  setPlain(prevWalUsage, pgWalUsage, 40);
}

export function pgstat_wal_init_shmem_cb(stats: any): void {
  const stats_shmem: PgStatShared_Wal = PgStatShared_Wal.of(stats);
  LWLockInitialize(stats_shmem, LWTRANCHE_PGSTATS_DATA);
}

export function pgstat_wal_reset_all_cb(ts: TimestampTz): void {
  const stats_shmem: PgStatShared_Wal = pgStatLocal.shmem.wal;
  LWLockAcquire(stats_shmem, LW_EXCLUSIVE);
  memset(stats_shmem.stats, 0, sizeof(PgStat_WalStats));
  stats_shmem.$m.setI64(stats_shmem.$o + 56 /* stats.stat_reset_timestamp */, ts);
  LWLockRelease(stats_shmem);
}

export function pgstat_wal_snapshot_cb(): void {
  const stats_shmem: PgStatShared_Wal = pgStatLocal.shmem.wal;
  LWLockAcquire(stats_shmem, LW_SHARED);
  memcpy(pgStatLocal.snapshot.wal, stats_shmem.stats, sizeof(PgStat_WalStats));
  LWLockRelease(stats_shmem);
}

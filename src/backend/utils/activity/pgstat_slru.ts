// pgstat_slru.c
//   Implementation of SLRU statistics.
//
// This file contains the implementation of SLRU statistics. It is kept
// separate from pgstat.c to enforce the line between the statistics access /
// storage implementation and the details about individual types of
// statistics.
//
// Copyright (c) 2001-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/activity/pgstat_slru.c
import { LWLockAcquire, LWLockConditionalAcquire, LWLockInitialize, LWLockRelease } from '../../storage/lmgr/lwlock.ts';
import { pgStatLocal, pgstat_snapshot_fixed, set_pgstat_report_fixed } from './pgstat.ts';
import { GetCurrentTimestamp } from '../adt/timestamp.ts';
import { PgStat_SLRUStats } from '../../../include/pgstat.ts';
import { LWTRANCHE_PGSTATS_DATA, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { PgStatShared_SLRU, SLRU_NUM_ELEMENTS } from '../../../include/utils/pgstat_internal.ts';
import { slru_names } from '../../../include/utils/pgstat_internal.inline.ts';
import { PGSTAT_KIND_SLRU } from '../../../include/utils/pgstat_kind.ts';
import { Ptr, memcpy, memset } from '../../../runtime/c.ts';
import { strcmp } from '../../../runtime/libc.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';

// SLRU statistics counts waiting to be flushed out.  We assume this variable
// inits to zeroes.  Entries are one-to-one with slru_names[].  Changes of
// SLRU counters are reported within critical sections so we use static memory
// in order to avoid memory allocation.
export const pending_SLRUStats: PgStat_SLRUStats = PgStat_SLRUStats.array(8);

export let have_slrustats: boolean = false;
export function set_have_slrustats(v: boolean): boolean { return (have_slrustats = v); }

/**
 * Reset counters for a single SLRU.
 *
 * Permission checking for this function is managed through the normal
 * GRANT system.
 */
export function pgstat_reset_slru(name: Ptr): void {
  const ts: TimestampTz = GetCurrentTimestamp();
  pgstat_reset_slru_counter_internal(pgstat_get_slru_index(name), ts);
}

// SLRU statistics count accumulation functions --- called from slru.c

/** pgstat_count_slru_blocks_zeroed */
export function pgstat_count_slru_blocks_zeroed(slru_idx: number): void {
  get_slru_entry(slru_idx).blocks_zeroed += 1;
}

/** pgstat_count_slru_blocks_hit */
export function pgstat_count_slru_blocks_hit(slru_idx: number): void {
  get_slru_entry(slru_idx).blocks_hit += 1;
}

/** pgstat_count_slru_blocks_exists */
export function pgstat_count_slru_blocks_exists(slru_idx: number): void {
  get_slru_entry(slru_idx).blocks_exists += 1;
}

/** pgstat_count_slru_blocks_read */
export function pgstat_count_slru_blocks_read(slru_idx: number): void {
  get_slru_entry(slru_idx).blocks_read += 1;
}

/** pgstat_count_slru_blocks_written */
export function pgstat_count_slru_blocks_written(slru_idx: number): void {
  get_slru_entry(slru_idx).blocks_written += 1;
}

/** pgstat_count_slru_flush */
export function pgstat_count_slru_flush(slru_idx: number): void {
  get_slru_entry(slru_idx).flush += 1;
}

/** pgstat_count_slru_truncate */
export function pgstat_count_slru_truncate(slru_idx: number): void {
  get_slru_entry(slru_idx).truncate += 1;
}

/**
 * Support function for the SQL-callable pgstat* functions. Returns
 * a pointer to the slru statistics struct.
 */
export function pgstat_fetch_slru(): PgStat_SLRUStats {
  pgstat_snapshot_fixed(PGSTAT_KIND_SLRU);
  return pgStatLocal.snapshot.slru;
}

/**
 * Returns SLRU name for an index. The index may be above SLRU_NUM_ELEMENTS,
 * in which case this returns NULL. This allows writing code that does not
 * know the number of entries in advance.
 */
export function pgstat_get_slru_name(slru_idx: number): Ptr {
  if (slru_idx < 0 || slru_idx >= SLRU_NUM_ELEMENTS) {
    return null;
  }
  return slru_names[slru_idx];
}

/**
 * Determine index of entry for a SLRU with a given name. If there's no exact
 * match, returns index of the last "other" entry used for SLRUs defined in
 * external projects.
 */
export function pgstat_get_slru_index(name: Ptr): number {
  let i: number = 0;
  for (i = 0; i < SLRU_NUM_ELEMENTS; i++) {
    if (strcmp(slru_names[i], name) === 0) {
      return i;
    }
  }
  // return index of the last entry (which is the "other" one)
  return SLRU_NUM_ELEMENTS - 1;
}

/**
 * Flush out locally pending SLRU stats entries
 *
 * If nowait is true, this function returns true if the lock could not be
 * acquired. Otherwise return false.
 */
export function pgstat_slru_flush_cb(nowait: boolean): boolean {
  const stats_shmem: PgStatShared_SLRU = pgStatLocal.shmem.slru;
  let i: number = 0;
  if (!have_slrustats) {
    return false;
  }
  if (!nowait) {
    LWLockAcquire(stats_shmem, LW_EXCLUSIVE);
  } else if (!LWLockConditionalAcquire(stats_shmem, LW_EXCLUSIVE)) {
    return true;
  }
  for (i = 0; i < SLRU_NUM_ELEMENTS; i++) {
    const sharedent: PgStat_SLRUStats = PgStat_SLRUStats.at(stats_shmem.stats, i);
    const pendingent: PgStat_SLRUStats = PgStat_SLRUStats.at(pending_SLRUStats, i);
    sharedent.blocks_zeroed += pendingent.blocks_zeroed;
    sharedent.blocks_hit += pendingent.blocks_hit;
    sharedent.blocks_read += pendingent.blocks_read;
    sharedent.blocks_written += pendingent.blocks_written;
    sharedent.blocks_exists += pendingent.blocks_exists;
    sharedent.flush += pendingent.flush;
    sharedent.truncate += pendingent.truncate;
  }
  // done, clear the pending entry
  memset(pending_SLRUStats, 0, 512);
  LWLockRelease(stats_shmem);
  have_slrustats = false;
  return false;
}

export function pgstat_slru_init_shmem_cb(stats: any): void {
  const stats_shmem: PgStatShared_SLRU = PgStatShared_SLRU.of(stats);
  LWLockInitialize(stats_shmem, LWTRANCHE_PGSTATS_DATA);
}

export function pgstat_slru_reset_all_cb(ts: TimestampTz): void {
  for (let i: number = 0; i < SLRU_NUM_ELEMENTS; i++) {
    pgstat_reset_slru_counter_internal(i, ts);
  }
}

export function pgstat_slru_snapshot_cb(): void {
  const stats_shmem: PgStatShared_SLRU = pgStatLocal.shmem.slru;
  LWLockAcquire(stats_shmem, LW_SHARED);
  memcpy(pgStatLocal.snapshot.slru, stats_shmem.stats, 512);
  LWLockRelease(stats_shmem);
}

/**
 * Returns pointer to entry with counters for given SLRU (based on the name
 * stored in SlruCtl as lwlock tranche name).
 */
export function get_slru_entry(slru_idx: number): PgStat_SLRUStats {
  // The postmaster should never register any SLRU statistics counts; if it
  // did, the counts would be duplicated into child processes via fork().
  have_slrustats = true;
  set_pgstat_report_fixed(true);
  return PgStat_SLRUStats.at(pending_SLRUStats, slru_idx);
}

export function pgstat_reset_slru_counter_internal(index: number, ts: TimestampTz): void {
  const stats_shmem: PgStatShared_SLRU = pgStatLocal.shmem.slru;
  LWLockAcquire(stats_shmem, LW_EXCLUSIVE);
  memset(PgStat_SLRUStats.at(stats_shmem.stats, index), 0, PgStat_SLRUStats.$size);
  PgStat_SLRUStats.at(stats_shmem.stats, index).stat_reset_timestamp = ts;
  LWLockRelease(stats_shmem);
}

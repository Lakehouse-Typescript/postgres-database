// pgstat_lock.c
//   Implementation of lock statistics.
//
// This file contains the implementation of lock statistics.  It is kept
// separate from pgstat.c to enforce the line between the statistics
// access / storage implementation and the details about individual types
// of statistics.
//
// Copyright (c) 2021-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/activity/pgstat_lock.c
import { LWLockAcquire, LWLockConditionalAcquire, LWLockInitialize, LWLockRelease } from '../../storage/lmgr/lwlock.ts';
import { pgStatLocal, pgstat_snapshot_fixed, set_pgstat_report_fixed } from './pgstat.ts';
import { PgStat_LockEntry, PgStat_PendingLock } from '../../../include/pgstat.ts';
import { LOCKTAG_LAST_TYPE } from '../../../include/storage/locktag.ts';
import { LWTRANCHE_PGSTATS_DATA, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { PgStatShared_Lock } from '../../../include/utils/pgstat_internal.ts';
import { PGSTAT_KIND_LOCK } from '../../../include/utils/pgstat_kind.ts';
import { memset, setPlain } from '../../../runtime/c.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { PgStat_Counter, PgStat_Lock } from '../../../include/pgstat.ts';
import type { LWLock } from '../../../include/storage/lwlock.ts';

export const PendingLockStats: PgStat_PendingLock = new PgStat_PendingLock();

export let have_lockstats: boolean = false;
export function set_have_lockstats(v: boolean): boolean { return (have_lockstats = v); }

export function pgstat_fetch_stat_lock(): PgStat_Lock {
  pgstat_snapshot_fixed(PGSTAT_KIND_LOCK);
  return pgStatLocal.snapshot.lock;
}

/** Simpler wrapper of pgstat_lock_flush_cb() */
export function pgstat_lock_flush(nowait: boolean): void {
  pgstat_lock_flush_cb(nowait);
}

/**
 * Flush out locally pending lock statistics
 *
 * If no stats have been recorded, this function returns false.
 *
 * If nowait is true, this function returns true if the lock could not be
 * acquired. Otherwise, return false.
 */
export function pgstat_lock_flush_cb(nowait: boolean): boolean {
  let lckstat_lock: LWLock = null;
  let shstats: PgStatShared_Lock = null;
  if (!have_lockstats) {
    return false;
  }
  shstats = pgStatLocal.shmem.lock;
  lckstat_lock = shstats;
  if (!nowait) {
    LWLockAcquire(lckstat_lock, LW_EXCLUSIVE);
  } else if (!LWLockConditionalAcquire(lckstat_lock, LW_EXCLUSIVE)) {
    return true;
  }
  for (let i: number = 0; i <= LOCKTAG_LAST_TYPE; i++) {
    PgStat_LockEntry.at(shstats.stats.stats, i).waits += PgStat_LockEntry.at(PendingLockStats.stats, i).waits;
    PgStat_LockEntry.at(shstats.stats.stats, i).wait_time += PgStat_LockEntry.at(PendingLockStats.stats, i).wait_time;
    PgStat_LockEntry.at(shstats.stats.stats, i).fastpath_exceeded += PgStat_LockEntry.at(PendingLockStats.stats, i).fastpath_exceeded;
  }
  LWLockRelease(lckstat_lock);
  PendingLockStats.$zero();
  have_lockstats = false;
  return false;
}

export function pgstat_lock_init_shmem_cb(stats: any): void {
  const stat_shmem: PgStatShared_Lock = PgStatShared_Lock.of(stats);
  LWLockInitialize(stat_shmem, LWTRANCHE_PGSTATS_DATA);
}

export function pgstat_lock_reset_all_cb(ts: TimestampTz): void {
  const lckstat_lock: LWLock = pgStatLocal.shmem.lock;
  LWLockAcquire(lckstat_lock, LW_EXCLUSIVE);
  pgStatLocal.shmem.lock.stats.stat_reset_timestamp = ts;
  memset(pgStatLocal.shmem.lock.stats.stats, 0, 288);
  LWLockRelease(lckstat_lock);
}

export function pgstat_lock_snapshot_cb(): void {
  const lckstat_lock: LWLock = pgStatLocal.shmem.lock;
  LWLockAcquire(lckstat_lock, LW_SHARED);
  setPlain(pgStatLocal.snapshot.lock, pgStatLocal.shmem.lock.stats, 296);
  LWLockRelease(lckstat_lock);
}

/**
 * Increment counter for lock not acquired with the fast-path, per lock
 * type, due to the fast-path slot limit reached.
 *
 * Note: This function should not be called in performance-sensitive paths,
 * like lock acquisitions.
 */
export function pgstat_count_lock_fastpath_exceeded(locktag_type: number): void {
  PgStat_LockEntry.at(PendingLockStats.stats, locktag_type).fastpath_exceeded++;
  have_lockstats = true;
  set_pgstat_report_fixed(true);
}

/**
 * Increment the number of waits and wait time, per lock type.
 *
 * Note: This function should not be called in performance-sensitive paths,
 * like lock acquisitions.
 */
export function pgstat_count_lock_waits(locktag_type: number, usecs: PgStat_Counter): void {
  PgStat_LockEntry.at(PendingLockStats.stats, locktag_type).waits++;
  PgStat_LockEntry.at(PendingLockStats.stats, locktag_type).wait_time += usecs;
  have_lockstats = true;
  set_pgstat_report_fixed(true);
}

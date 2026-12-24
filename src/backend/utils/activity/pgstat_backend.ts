// pgstat_backend.c
//   Implementation of backend statistics.
//
// This file contains the implementation of backend statistics.  It is kept
// separate from pgstat.c to enforce the line between the statistics access /
// storage implementation and the details about individual types of
// statistics.
//
// This statistics kind uses a proc number as object ID for the hash table
// of pgstats.  Entries are created each time a process is spawned, and are
// dropped when the process exits.  These are not written to the pgstats file
// on disk.  Pending statistics are managed without direct interactions with
// PgStat_EntryRef->pending, relying on PendingBackendStats instead so as it
// is possible to report data within critical sections.
//
// Copyright (c) 2001-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/activity/pgstat_backend.c
import { WalUsageAccumDiff, pgWalUsage } from '../../executor/instrument.ts';
import { BackendPidGetProc } from '../../storage/ipc/procarray.ts';
import { AuxiliaryPidGetProc, ProcGlobal } from '../../storage/lmgr/proc.ts';
import { pgstat_get_beentry_by_proc_number } from './backend_status.ts';
import { pgstat_fetch_entry, set_pgstat_report_fixed } from './pgstat.ts';
import { pgstat_get_entry_ref_locked, pgstat_unlock_entry } from './pgstat_shmem.ts';
import { MyProcNumber } from '../init/globals.ts';
import { MyBackendType } from '../init/miscinit.ts';
import { WalUsage } from '../../../include/executor/instrument.ts';
import { B_ARCHIVER, B_AUTOVAC_LAUNCHER, B_AUTOVAC_WORKER, B_BACKEND, B_BG_WORKER, B_BG_WRITER, B_CHECKPOINTER, B_DEAD_END_BACKEND, B_INVALID, B_IO_WORKER, B_LOGGER, B_SLOTSYNC_WORKER, B_STANDALONE_BACKEND, B_STARTUP, B_WAL_RECEIVER, B_WAL_SENDER, B_WAL_SUMMARIZER, B_WAL_WRITER } from '../../../include/miscadmin.ts';
import { IOCONTEXT_NUM_TYPES, IOOBJECT_NUM_TYPES, IOOP_NUM_TYPES, PgStat_Backend, PgStat_BackendPending, PgStat_PendingIO } from '../../../include/pgstat.ts';
import { instr_time } from '../../../include/portability/instr_time.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { PGSTAT_BACKEND_FLUSH_ALL, PGSTAT_BACKEND_FLUSH_IO, PGSTAT_BACKEND_FLUSH_WAL, PgStatShared_Backend } from '../../../include/utils/pgstat_internal.ts';
import { PGSTAT_KIND_BACKEND } from '../../../include/utils/pgstat_kind.ts';
import { Arr, assignAs, memset, setPlain, sizeof } from '../../../runtime/c.ts';
import { pg_ticks_to_ns } from '../../../runtime/sys.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { BackendType } from '../../../include/miscadmin.ts';
import type { IOContext, IOObject, IOOp, PgStat_BktypeIO, PgStat_Counter, PgStat_WalCounters } from '../../../include/pgstat.ts';
import type { PGPROC } from '../../../include/storage/proc.ts';
import type { ProcNumber } from '../../../include/storage/procnumber.ts';
import type { PgBackendStatus } from '../../../include/utils/backend_status.ts';
import type { PgStatShared_Common, PgStat_EntryRef } from '../../../include/utils/pgstat_internal.ts';

// Backend statistics counts waiting to be flushed out. These counters may be
// reported within critical sections so we use static memory in order to avoid
// memory allocation.
export const PendingBackendStats: PgStat_BackendPending = new PgStat_BackendPending();

export let backend_has_iostats: boolean = false;
export function set_backend_has_iostats(v: boolean): boolean { return (backend_has_iostats = v); }

// WAL usage counters saved from pgWalUsage at the previous call to
// pgstat_flush_backend().  This is used to calculate how much WAL usage
// happens between pgstat_flush_backend() calls, by subtracting the
// previous counters from the current ones.
export const prevBackendWalUsage: WalUsage = WalUsage.alloc();

/**
 * Utility routines to report I/O stats for backends, kept here to avoid
 * exposing PendingBackendStats to the outside world.
 */
export function pgstat_count_backend_io_op_time(io_object: IOObject, io_context: IOContext, io_op: IOOp, io_time: instr_time): void {
  if (!pgstat_tracks_backend_bktype(MyBackendType)) {
    return;
  }
  PendingBackendStats.pending_times[io_object][io_context][io_op].ticks = BigInt.asIntN(64, PendingBackendStats.pending_times[io_object][io_context][io_op].ticks + io_time.ticks);
  backend_has_iostats = true;
  set_pgstat_report_fixed(true);
}

export function pgstat_count_backend_io_op(io_object: IOObject, io_context: IOContext, io_op: IOOp, cnt: number, bytes: PgStat_Counter): void {
  if (bytes === 0) {
    if (MyBackendType === B_BACKEND || pgstat_tracks_backend_bktype(MyBackendType)) {
      PendingBackendStats.counts[io_object][io_context][io_op] += cnt;
      backend_has_iostats = true;
    }
    return;
  }
  if (!pgstat_tracks_backend_bktype(MyBackendType)) {
    return;
  }
  PendingBackendStats.counts[io_object][io_context][io_op] += cnt;
  PendingBackendStats.bytes[io_object][io_context][io_op] += bytes;
  backend_has_iostats = true;
  set_pgstat_report_fixed(true);
}

/** Returns statistics of a backend by proc number. */
export function pgstat_fetch_stat_backend(procNumber: ProcNumber): PgStat_Backend {
  let backend_entry: PgStat_Backend = null;
  backend_entry = PgStat_Backend.of(pgstat_fetch_entry(PGSTAT_KIND_BACKEND, InvalidOid, BigInt.asUintN(64, BigInt(procNumber)), null));
  return backend_entry;
}

/**
 * Returns statistics of a backend by pid.
 *
 * This routine includes sanity checks to ensure that the backend exists and
 * is running.  "bktype" can be optionally defined to return the BackendType
 * of the backend whose statistics are returned.
 */
export function pgstat_fetch_stat_backend_by_pid(pid: number, bktype: Arr<BackendType>): PgStat_Backend {
  let proc: PGPROC = null;
  let beentry: PgBackendStatus = null;
  let procNumber: ProcNumber = 0;
  let backend_stats: PgStat_Backend = null;
  proc = BackendPidGetProc(pid);
  if (bktype) {
    bktype[0] = B_INVALID;
  }
  // this could be an auxiliary process
  if (proc === null) {
    proc = AuxiliaryPidGetProc(pid);
  }
  if (proc === null) {
    return null;
  }
  procNumber = (proc.$o - ProcGlobal.allProcs.$o) / 896 | 0;
  beentry = pgstat_get_beentry_by_proc_number(procNumber);
  if (beentry === null) {
    return null;
  }
  // check if the backend type tracks statistics
  if (!pgstat_tracks_backend_bktype(beentry.st_backendType)) {
    return null;
  }
  // if PID does not match, leave
  if (beentry.st_procpid !== pid) {
    return null;
  }
  if (bktype) {
    bktype[0] = beentry.st_backendType;
  }
  // Retrieve the entry.  Note that "beentry" may be freed depending on the
  // value of stats_fetch_consistency, so do not access it from this point.
  backend_stats = pgstat_fetch_stat_backend(procNumber);
  if (backend_stats === null) {
    if (bktype) {
      bktype[0] = B_INVALID;
    }
    return null;
  }
  return backend_stats;
}

/**
 * Flush out locally pending backend IO statistics.  Locking is managed
 * by the caller.
 */
export function pgstat_flush_backend_entry_io(entry_ref: PgStat_EntryRef): void {
  let shbackendent: PgStatShared_Backend = null;
  let bktype_shstats: PgStat_BktypeIO = null;
  // This function can be called even if nothing at all has happened for IO
  // statistics.  In this case, avoid unnecessarily modifying the stats
  // entry.
  if (!backend_has_iostats) {
    return;
  }
  shbackendent = PgStatShared_Backend.of(entry_ref.shared_stats);
  bktype_shstats = shbackendent.stats.io_stats;
  let pending_io = new PgStat_PendingIO();
  assignAs(PgStat_PendingIO, pending_io, PendingBackendStats);
  for (let io_object: number = 0; io_object < IOOBJECT_NUM_TYPES; io_object++) {
    for (let io_context: number = 0; io_context < IOCONTEXT_NUM_TYPES; io_context++) {
      for (let io_op: number = 0; io_op < IOOP_NUM_TYPES; io_op++) {
        bktype_shstats.counts$put(io_object, io_context, io_op, bktype_shstats.counts$at(io_object, io_context, io_op) + pending_io.counts[io_object][io_context][io_op]);
        bktype_shstats.bytes$put(io_object, io_context, io_op, bktype_shstats.bytes$at(io_object, io_context, io_op) + pending_io.bytes[io_object][io_context][io_op]);
        let time = new instr_time();
        time.$set(pending_io.pending_times[io_object][io_context][io_op]);
        bktype_shstats.times$put(io_object, io_context, io_op, Number(BigInt.asIntN(64, BigInt(bktype_shstats.times$at(io_object, io_context, io_op)) + pg_ticks_to_ns(time.ticks) / 1000n)));
      }
    }
  }
  // Clear out the statistics buffer, so it can be re-used.
  PendingBackendStats.$zero();
  backend_has_iostats = false;
}

/** To determine whether WAL usage happened. */
export function pgstat_backend_wal_have_pending(): boolean {
  return pgWalUsage.wal_records !== prevBackendWalUsage.wal_records;
}

/**
 * Flush out locally pending backend WAL statistics.  Locking is managed
 * by the caller.
 */
export function pgstat_flush_backend_entry_wal(entry_ref: PgStat_EntryRef): void {
  let shbackendent: PgStatShared_Backend = null;
  let bktype_shstats: PgStat_WalCounters = null;
  // This function can be called even if nothing at all has happened for WAL
  // statistics.  In this case, avoid unnecessarily modifying the stats
  // entry.
  if (!pgstat_backend_wal_have_pending()) {
    return;
  }
  shbackendent = PgStatShared_Backend.of(entry_ref.shared_stats);
  bktype_shstats = shbackendent.stats.wal_counters;
  const wal_usage_diff = WalUsage.alloc();
  // Calculate how much WAL usage counters were increased by subtracting the
  // previous counters from the current ones.
  WalUsageAccumDiff(wal_usage_diff, pgWalUsage, prevBackendWalUsage);
  bktype_shstats.wal_buffers_full += wal_usage_diff.wal_buffers_full;
  bktype_shstats.wal_records += wal_usage_diff.wal_records;
  bktype_shstats.wal_fpi += wal_usage_diff.wal_fpi;
  bktype_shstats.wal_bytes = BigInt.asUintN(64, bktype_shstats.wal_bytes + BigInt(wal_usage_diff.wal_bytes));
  bktype_shstats.wal_fpi_bytes = BigInt.asUintN(64, bktype_shstats.wal_fpi_bytes + BigInt(wal_usage_diff.wal_fpi_bytes));
  // Save the current counters for the subsequent calculation of WAL usage.
  setPlain(prevBackendWalUsage, pgWalUsage, 40);
}

/**
 * Flush out locally pending backend statistics
 *
 * "flags" parameter controls which statistics to flush.  Returns true
 * if some statistics could not be flushed due to lock contention.
 */
export function pgstat_flush_backend(nowait: boolean, flags: number): boolean {
  let entry_ref: PgStat_EntryRef = null;
  let has_pending_data: boolean = false;
  if (!pgstat_tracks_backend_bktype(MyBackendType)) {
    return false;
  }
  // Some IO data pending?
  if ((flags & PGSTAT_BACKEND_FLUSH_IO) !== 0 && backend_has_iostats) {
    has_pending_data = true;
  }
  // Some WAL data pending?
  if ((flags & PGSTAT_BACKEND_FLUSH_WAL) !== 0 && pgstat_backend_wal_have_pending()) {
    has_pending_data = true;
  }
  if (!has_pending_data) {
    return false;
  }
  entry_ref = pgstat_get_entry_ref_locked(PGSTAT_KIND_BACKEND, InvalidOid, BigInt.asUintN(64, BigInt(MyProcNumber)), nowait);
  if (entry_ref === null) {
    return true;
  }
  // Flush requested statistics
  if (flags & PGSTAT_BACKEND_FLUSH_IO) {
    pgstat_flush_backend_entry_io(entry_ref);
  }
  if (flags & PGSTAT_BACKEND_FLUSH_WAL) {
    pgstat_flush_backend_entry_wal(entry_ref);
  }
  pgstat_unlock_entry(entry_ref);
  return false;
}

/**
 * Callback to flush out locally pending backend statistics.
 *
 * If some stats could not be flushed due to lock contention, return true.
 */
export function pgstat_backend_flush_cb(nowait: boolean): boolean {
  return pgstat_flush_backend(nowait, PGSTAT_BACKEND_FLUSH_ALL);
}

/** Create backend statistics entry for proc number. */
export function pgstat_create_backend(procnum: ProcNumber): void {
  let entry_ref: PgStat_EntryRef = null;
  let shstatent: PgStatShared_Backend = null;
  entry_ref = pgstat_get_entry_ref_locked(PGSTAT_KIND_BACKEND, InvalidOid, BigInt.asUintN(64, BigInt(procnum)), false);
  shstatent = PgStatShared_Backend.of(entry_ref.shared_stats);
  // NB: need to accept that there might be stats from an older backend,
  // e.g. if we previously used this proc number.
  memset(shstatent.stats, 0, PgStat_Backend.$size);
  pgstat_unlock_entry(entry_ref);
  PendingBackendStats.$zero();
  backend_has_iostats = false;
  // Initialize prevBackendWalUsage with pgWalUsage so that
  // pgstat_backend_flush_cb() can calculate how much pgWalUsage counters
  // are increased by subtracting prevBackendWalUsage from pgWalUsage.
  setPlain(prevBackendWalUsage, pgWalUsage, 40);
}

/**
 * Backend statistics are not collected for all BackendTypes.
 *
 * The following BackendTypes do not participate in the backend stats
 * subsystem:
 * - The same and for the same reasons as in pgstat_tracks_io_bktype().
 * - B_BG_WRITER, B_CHECKPOINTER, B_STARTUP and B_AUTOVAC_LAUNCHER because their
 * I/O stats are already visible in pg_stat_io and there is only one of those.
 *
 * Function returns true if BackendType participates in the backend stats
 * subsystem and false if it does not.
 *
 * When adding a new BackendType, also consider adding relevant restrictions to
 * pgstat_tracks_io_object() and pgstat_tracks_io_op().
 */
export function pgstat_tracks_backend_bktype(bktype: BackendType): boolean {
  // List every type so that new backend types trigger a warning about
  // needing to adjust this switch.
  switch (bktype) {
    case B_INVALID:
    case B_AUTOVAC_LAUNCHER:
    case B_DEAD_END_BACKEND:
    case B_ARCHIVER:
    case B_LOGGER:
    case B_BG_WRITER:
    case B_CHECKPOINTER:
    case B_IO_WORKER:
    case B_STARTUP:
      return false;
    case B_AUTOVAC_WORKER:
    case B_BACKEND:
    case B_BG_WORKER:
    case B_STANDALONE_BACKEND:
    case B_SLOTSYNC_WORKER:
    case B_WAL_RECEIVER:
    case B_WAL_SENDER:
    case B_WAL_SUMMARIZER:
    case B_WAL_WRITER:
      return true;
  }
  return false;
}

export function pgstat_backend_reset_timestamp_cb(header: PgStatShared_Common, ts: TimestampTz): void {
  PgStatShared_Backend.of(header).stats.stat_reset_timestamp = ts;
}

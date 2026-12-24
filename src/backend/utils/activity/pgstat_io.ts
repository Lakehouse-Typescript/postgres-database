// pgstat_io.c
//   Implementation of IO statistics.
//
// This file contains the implementation of IO statistics. It is kept separate
// from pgstat.c to enforce the line between the statistics access / storage
// implementation and the details about individual types of statistics.
//
// Copyright (c) 2021-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/activity/pgstat_io.c
import { pgBufferUsage } from '../../executor/instrument.ts';
import { LWLockAcquire, LWLockConditionalAcquire, LWLockInitialize, LWLockRelease } from '../../storage/lmgr/lwlock.ts';
import { pgStatLocal, pgstat_snapshot_fixed, set_pgstat_report_fixed } from './pgstat.ts';
import { pgstat_count_backend_io_op, pgstat_count_backend_io_op_time } from './pgstat_backend.ts';
import { pgStatBlockReadTime, pgStatBlockWriteTime, set_pgStatBlockReadTime, set_pgStatBlockWriteTime } from './pgstat_database.ts';
import { MyBackendType } from '../init/miscinit.ts';
import { BACKEND_NUM_TYPES, B_ARCHIVER, B_AUTOVAC_LAUNCHER, B_AUTOVAC_WORKER, B_BACKEND, B_BG_WORKER, B_BG_WRITER, B_CHECKPOINTER, B_DEAD_END_BACKEND, B_INVALID, B_IO_WORKER, B_LOGGER, B_SLOTSYNC_WORKER, B_STANDALONE_BACKEND, B_STARTUP, B_WAL_RECEIVER, B_WAL_SENDER, B_WAL_SUMMARIZER, B_WAL_WRITER } from '../../../include/miscadmin.ts';
import { IOCONTEXT_BULKREAD, IOCONTEXT_BULKWRITE, IOCONTEXT_INIT, IOCONTEXT_NORMAL, IOCONTEXT_NUM_TYPES, IOCONTEXT_VACUUM, IOOBJECT_NUM_TYPES, IOOBJECT_RELATION, IOOBJECT_TEMP_RELATION, IOOBJECT_WAL, IOOP_EVICT, IOOP_EXTEND, IOOP_FSYNC, IOOP_HIT, IOOP_NUM_TYPES, IOOP_READ, IOOP_REUSE, IOOP_WRITE, IOOP_WRITEBACK, PgStat_BktypeIO, PgStat_PendingIO } from '../../../include/pgstat.ts';
import { instr_time } from '../../../include/portability/instr_time.ts';
import { LWLock, LWTRANCHE_PGSTATS_DATA, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { PgStatShared_IO } from '../../../include/utils/pgstat_internal.ts';
import { PGSTAT_KIND_IO } from '../../../include/utils/pgstat_kind.ts';
import { $, Ptr, memset, setPlain } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { abort } from '../../../runtime/process.ts';
import { pg_get_ticks, pg_ticks_to_ns } from '../../../runtime/sys.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { BackendType } from '../../../include/miscadmin.ts';
import type { IOContext, IOObject, IOOp, PgStat_Counter, PgStat_IO } from '../../../include/pgstat.ts';

/** For error reports. */
const $c = 'pgstat_io.c';
export const PendingIOStats: PgStat_PendingIO = new PgStat_PendingIO();

export let have_iostats: boolean = false;
export function set_have_iostats(v: boolean): boolean { return (have_iostats = v); }

/**
 * Check that stats have not been counted for any combination of IOObject,
 * IOContext, and IOOp which are not tracked for the passed-in BackendType.
 * Non-zero time with a zero operation count is allowed as there are cases
 * where this may be appropriate -- like when a backend is waiting on IO
 * initiated by another backend.
 *
 * The passed-in PgStat_BktypeIO must contain stats from the BackendType
 * specified by the second parameter. Caller is responsible for locking the
 * passed-in PgStat_BktypeIO, if needed.
 */
export function pgstat_bktype_io_stats_valid(backend_io: PgStat_BktypeIO, bktype: BackendType): boolean {
  for (let io_object: number = 0; io_object < IOOBJECT_NUM_TYPES; io_object++) {
    for (let io_context: number = 0; io_context < IOCONTEXT_NUM_TYPES; io_context++) {
      for (let io_op: number = 0; io_op < IOOP_NUM_TYPES; io_op++) {
        // we don't track it, and it is not 0
        if (!pgstat_tracks_io_op(bktype, io_object >>> 0, io_context >>> 0, io_op >>> 0) && (backend_io.counts$at(io_object, io_context, io_op) !== 0 || backend_io.times$at(io_object, io_context, io_op) !== 0)) {
          return false;
        }
      }
    }
  }
  return true;
}

export function pgstat_count_io_op(io_object: IOObject, io_context: IOContext, io_op: IOOp, cnt: number, bytes: PgStat_Counter): void {
  if (bytes === 0) {
    PendingIOStats.counts[io_object][io_context][io_op] += cnt;
    pgstat_count_backend_io_op(io_object, io_context, io_op, cnt, 0);
    have_iostats = true;
    set_pgstat_report_fixed(true);
    return;
  }
  PendingIOStats.counts[io_object][io_context][io_op] += cnt;
  PendingIOStats.bytes[io_object][io_context][io_op] += bytes;
  // Add the per-backend counts
  pgstat_count_backend_io_op(io_object, io_context, io_op, cnt, bytes);
  have_iostats = true;
  set_pgstat_report_fixed(true);
}

/**
 * Initialize the internal timing for an IO operation, depending on an
 * IO timing GUC.
 */
export function pgstat_prepare_io_time(track_io_guc: boolean): instr_time {
  let io_start = new instr_time();
  if (track_io_guc) {
    io_start.$set(pg_get_ticks());
  } else {
    // There is no need to set io_start when an IO timing GUC is disabled.
    // Initialize it to zero to avoid compiler warnings and to let
    // pgstat_count_io_op_time() know that timings should be ignored.
    io_start.ticks = 0n;
  }
  return io_start;
}

/**
 * Like pgstat_count_io_op() except it also accumulates time.
 *
 * The calls related to pgstat_count_buffer_*() are for pgstat_database.  As
 * pg_stat_database only counts block read and write times, these are done for
 * IOOP_READ, IOOP_WRITE and IOOP_EXTEND.
 *
 * pgBufferUsage is used for EXPLAIN.  pgBufferUsage has write and read stats
 * for shared, local and temporary blocks.  pg_stat_io does not track the
 * activity of temporary blocks, so these are ignored here.
 */
export function pgstat_count_io_op_time(io_object: IOObject, io_context: IOContext, io_op: IOOp, start_time: instr_time, cnt: number, bytes: PgStat_Counter): void {
  if (start_time.ticks !== 0n) {
    let io_time = new instr_time();
    io_time.$set(pg_get_ticks());
    io_time.ticks = BigInt.asIntN(64, io_time.ticks - start_time.ticks);
    if (io_object !== IOOBJECT_WAL) {
      if (io_op === IOOP_WRITE || io_op === IOOP_EXTEND) {
        set_pgStatBlockWriteTime(Number(BigInt.asIntN(64, BigInt(pgStatBlockWriteTime) + pg_ticks_to_ns(io_time.ticks) / 1000n)));
        if (io_object === IOOBJECT_RELATION) {
          pgBufferUsage.shared_blk_write_time.ticks = BigInt.asIntN(64, pgBufferUsage.shared_blk_write_time.ticks + io_time.ticks);
        } else if (io_object === IOOBJECT_TEMP_RELATION) {
          pgBufferUsage.local_blk_write_time.ticks = BigInt.asIntN(64, pgBufferUsage.local_blk_write_time.ticks + io_time.ticks);
        }
      } else if (io_op === IOOP_READ) {
        set_pgStatBlockReadTime(Number(BigInt.asIntN(64, BigInt(pgStatBlockReadTime) + pg_ticks_to_ns(io_time.ticks) / 1000n)));
        if (io_object === IOOBJECT_RELATION) {
          pgBufferUsage.shared_blk_read_time.ticks = BigInt.asIntN(64, pgBufferUsage.shared_blk_read_time.ticks + io_time.ticks);
        } else if (io_object === IOOBJECT_TEMP_RELATION) {
          pgBufferUsage.local_blk_read_time.ticks = BigInt.asIntN(64, pgBufferUsage.local_blk_read_time.ticks + io_time.ticks);
        }
      }
    }
    PendingIOStats.pending_times[io_object][io_context][io_op].ticks = BigInt.asIntN(64, PendingIOStats.pending_times[io_object][io_context][io_op].ticks + io_time.ticks);
    // Add the per-backend count
    pgstat_count_backend_io_op_time(io_object, io_context, io_op, io_time.$clone());
  }
  pgstat_count_io_op(io_object, io_context, io_op, cnt, bytes);
}

export function pgstat_fetch_stat_io(): PgStat_IO {
  pgstat_snapshot_fixed(PGSTAT_KIND_IO);
  return pgStatLocal.snapshot.io;
}

/** Simpler wrapper of pgstat_io_flush_cb() */
export function pgstat_flush_io(nowait: boolean): void {
  pgstat_io_flush_cb(nowait);
}

/**
 * Flush out locally pending IO statistics
 *
 * If no stats have been recorded, this function returns false.
 *
 * If nowait is true, this function returns true if the lock could not be
 * acquired. Otherwise, return false.
 */
export function pgstat_io_flush_cb(nowait: boolean): boolean {
  let bktype_lock: LWLock = null;
  let bktype_shstats: PgStat_BktypeIO = null;
  if (!have_iostats) {
    return false;
  }
  bktype_lock = LWLock.at(pgStatLocal.shmem.io.locks, MyBackendType);
  bktype_shstats = PgStat_BktypeIO.at(pgStatLocal.shmem.io.stats.stats, MyBackendType);
  if (!nowait) {
    LWLockAcquire(bktype_lock, LW_EXCLUSIVE);
  } else if (!LWLockConditionalAcquire(bktype_lock, LW_EXCLUSIVE)) {
    return true;
  }
  for (let io_object: number = 0; io_object < IOOBJECT_NUM_TYPES; io_object++) {
    for (let io_context: number = 0; io_context < IOCONTEXT_NUM_TYPES; io_context++) {
      for (let io_op: number = 0; io_op < IOOP_NUM_TYPES; io_op++) {
        bktype_shstats.counts$put(io_object, io_context, io_op, bktype_shstats.counts$at(io_object, io_context, io_op) + PendingIOStats.counts[io_object][io_context][io_op]);
        bktype_shstats.bytes$put(io_object, io_context, io_op, bktype_shstats.bytes$at(io_object, io_context, io_op) + PendingIOStats.bytes[io_object][io_context][io_op]);
        let time = new instr_time();
        time.$set(PendingIOStats.pending_times[io_object][io_context][io_op]);
        bktype_shstats.times$put(io_object, io_context, io_op, Number(BigInt.asIntN(64, BigInt(bktype_shstats.times$at(io_object, io_context, io_op)) + pg_ticks_to_ns(time.ticks) / 1000n)));
      }
    }
  }
  LWLockRelease(bktype_lock);
  PendingIOStats.$zero();
  have_iostats = false;
  return false;
}

export function pgstat_get_io_context_name(io_context: IOContext): Ptr {
  switch (io_context) {
    case IOCONTEXT_BULKREAD:
      return $("bulkread");
    case IOCONTEXT_BULKWRITE:
      return $("bulkwrite");
    case IOCONTEXT_INIT:
      return $("init");
    case IOCONTEXT_NORMAL:
      return $("normal");
    case IOCONTEXT_VACUUM:
      return $("vacuum");
  }
  throw elog(21, $c, 248, 'pgstat_get_io_context_name')("unrecognized IOContext value: %d", io_context);
  abort();
}

export function pgstat_get_io_object_name(io_object: IOObject): Ptr {
  switch (io_object) {
    case IOOBJECT_RELATION:
      return $("relation");
    case IOOBJECT_TEMP_RELATION:
      return $("temp relation");
    case IOOBJECT_WAL:
      return $("wal");
  }
  throw elog(21, $c, 265, 'pgstat_get_io_object_name')("unrecognized IOObject value: %d", io_object);
  abort();
}

export function pgstat_io_init_shmem_cb(stats: any): void {
  const stat_shmem: PgStatShared_IO = PgStatShared_IO.of(stats);
  for (let i: number = 0; i < BACKEND_NUM_TYPES; i++) {
    LWLockInitialize(LWLock.at(stat_shmem.locks, i), LWTRANCHE_PGSTATS_DATA);
  }
}

export function pgstat_io_reset_all_cb(ts: TimestampTz): void {
  for (let i: number = 0; i < BACKEND_NUM_TYPES; i++) {
    const bktype_lock: LWLock = LWLock.at(pgStatLocal.shmem.io.locks, i);
    const bktype_shstats: PgStat_BktypeIO = PgStat_BktypeIO.at(pgStatLocal.shmem.io.stats.stats, i);
    LWLockAcquire(bktype_lock, LW_EXCLUSIVE);
    // Use the lock in the first BackendType's PgStat_BktypeIO to protect
    // the reset timestamp as well.
    if (i === 0) {
      pgStatLocal.shmem.io.stats.stat_reset_timestamp = ts;
    }
    memset(bktype_shstats, 0, PgStat_BktypeIO.$size);
    LWLockRelease(bktype_lock);
  }
}

export function pgstat_io_snapshot_cb(): void {
  for (let i: number = 0; i < BACKEND_NUM_TYPES; i++) {
    const bktype_lock: LWLock = LWLock.at(pgStatLocal.shmem.io.locks, i);
    const bktype_shstats: PgStat_BktypeIO = PgStat_BktypeIO.at(pgStatLocal.shmem.io.stats.stats, i);
    const bktype_snap: PgStat_BktypeIO = PgStat_BktypeIO.at(pgStatLocal.snapshot.io.stats, i);
    LWLockAcquire(bktype_lock, LW_SHARED);
    // Use the lock in the first BackendType's PgStat_BktypeIO to protect
    // the reset timestamp as well.
    if (i === 0) {
      pgStatLocal.snapshot.io.stat_reset_timestamp = pgStatLocal.shmem.io.stats.stat_reset_timestamp;
    }
    // using struct assignment due to better type safety
    setPlain(bktype_snap, bktype_shstats, 2880);
    LWLockRelease(bktype_lock);
  }
}

/**
 * IO statistics are not collected for all BackendTypes.
 *
 * The following BackendTypes do not participate in the cumulative stats
 * subsystem or do not perform IO on which we currently track:
 * - Dead-end backend because it is not connected to shared memory and
 *   doesn't do any IO
 * - Syslogger because it is not connected to shared memory
 * - Archiver because most relevant archiving IO is delegated to a
 *   specialized command or module
 *
 * Function returns true if BackendType participates in the cumulative stats
 * subsystem for IO and false if it does not.
 *
 * When adding a new BackendType, also consider adding relevant restrictions to
 * pgstat_tracks_io_object() and pgstat_tracks_io_op().
 */
export function pgstat_tracks_io_bktype(bktype: BackendType): boolean {
  // List every type so that new backend types trigger a warning about
  // needing to adjust this switch.
  switch (bktype) {
    case B_INVALID:
    case B_DEAD_END_BACKEND:
    case B_ARCHIVER:
    case B_LOGGER:
      return false;
    case B_AUTOVAC_LAUNCHER:
    case B_AUTOVAC_WORKER:
    case B_BACKEND:
    case B_BG_WORKER:
    case B_BG_WRITER:
    case B_CHECKPOINTER:
    case B_IO_WORKER:
    case B_SLOTSYNC_WORKER:
    case B_STANDALONE_BACKEND:
    case B_STARTUP:
    case B_WAL_RECEIVER:
    case B_WAL_SENDER:
    case B_WAL_SUMMARIZER:
    case B_WAL_WRITER:
      return true;
  }
  return false;
}

/**
 * Some BackendTypes do not perform IO on certain IOObjects or in certain
 * IOContexts. Some IOObjects are never operated on in some IOContexts. Check
 * that the given BackendType is expected to do IO in the given IOContext and
 * on the given IOObject and that the given IOObject is expected to be operated
 * on in the given IOContext.
 */
export function pgstat_tracks_io_object(bktype: BackendType, io_object: IOObject, io_context: IOContext): boolean {
  let no_temp_rel: boolean = false;
  // Some BackendTypes should never track IO statistics.
  if (!pgstat_tracks_io_bktype(bktype)) {
    return false;
  }
  // Currently, IO on IOOBJECT_WAL objects can only occur in the
  // IOCONTEXT_NORMAL and IOCONTEXT_INIT IOContexts.
  if (io_object === IOOBJECT_WAL && (io_context !== IOCONTEXT_NORMAL && io_context !== IOCONTEXT_INIT)) {
    return false;
  }
  // Currently, IO on temporary relations can only occur in the
  // IOCONTEXT_NORMAL IOContext.
  if (io_context !== IOCONTEXT_NORMAL && io_object === IOOBJECT_TEMP_RELATION) {
    return false;
  }
  // In core Postgres, only regular backends and WAL Sender processes
  // executing queries will use local buffers and operate on temporary
  // relations. Parallel workers will not use local buffers (see
  // InitLocalBuffers()); however, extensions leveraging background workers
  // have no such limitation, so track IO on IOOBJECT_TEMP_RELATION for
  // BackendType B_BG_WORKER.
  no_temp_rel = bktype === B_AUTOVAC_LAUNCHER || bktype === B_BG_WRITER || bktype === B_CHECKPOINTER || bktype === B_AUTOVAC_WORKER || bktype === B_STANDALONE_BACKEND || bktype === B_STARTUP || bktype === B_WAL_SUMMARIZER || bktype === B_WAL_WRITER || bktype === B_WAL_RECEIVER;
  if (no_temp_rel && io_context === IOCONTEXT_NORMAL && io_object === IOOBJECT_TEMP_RELATION) {
    return false;
  }
  // Some BackendTypes only perform IO under IOOBJECT_WAL, hence exclude all
  // rows for all the other objects for these.
  if ((bktype === B_WAL_SUMMARIZER || bktype === B_WAL_RECEIVER || bktype === B_WAL_WRITER) && io_object !== IOOBJECT_WAL) {
    return false;
  }
  // Some BackendTypes do not currently perform any IO in certain
  // IOContexts, and, while it may not be inherently incorrect for them to
  // do so, excluding those rows from the view makes the view easier to use.
  if ((bktype === B_CHECKPOINTER || bktype === B_BG_WRITER) && (io_context === IOCONTEXT_BULKREAD || io_context === IOCONTEXT_BULKWRITE || io_context === IOCONTEXT_VACUUM)) {
    return false;
  }
  if (bktype === B_AUTOVAC_LAUNCHER && io_context === IOCONTEXT_VACUUM) {
    return false;
  }
  if ((bktype === B_AUTOVAC_WORKER || bktype === B_AUTOVAC_LAUNCHER) && io_context === IOCONTEXT_BULKWRITE) {
    return false;
  }
  return true;
}

/**
 * Some BackendTypes will never do certain IOOps and some IOOps should not
 * occur in certain IOContexts or on certain IOObjects. Check that the given
 * IOOp is valid for the given BackendType in the given IOContext and on the
 * given IOObject. Note that there are currently no cases of an IOOp being
 * invalid for a particular BackendType only within a certain IOContext and/or
 * only on a certain IOObject.
 */
export function pgstat_tracks_io_op(bktype: BackendType, io_object: IOObject, io_context: IOContext, io_op: IOOp): boolean {
  let strategy_io_context: boolean = false;
  // if (io_context, io_object) will never collect stats, we're done
  if (!pgstat_tracks_io_object(bktype, io_object, io_context)) {
    return false;
  }
  // Some BackendTypes will not do certain IOOps.
  if (bktype === B_BG_WRITER && (io_op === IOOP_READ || io_op === IOOP_EVICT || io_op === IOOP_HIT)) {
    return false;
  }
  if (bktype === B_CHECKPOINTER && (io_object !== IOOBJECT_WAL && io_op === IOOP_READ || (io_op === IOOP_EVICT || io_op === IOOP_HIT))) {
    return false;
  }
  if ((bktype === B_BG_WRITER || bktype === B_CHECKPOINTER) && io_op === IOOP_EXTEND) {
    return false;
  }
  // Some BackendTypes do not perform reads with IOOBJECT_WAL.
  if (io_object === IOOBJECT_WAL && io_op === IOOP_READ && (bktype === B_WAL_RECEIVER || bktype === B_BG_WRITER || bktype === B_AUTOVAC_LAUNCHER || bktype === B_AUTOVAC_WORKER || bktype === B_WAL_WRITER)) {
    return false;
  }
  // Temporary tables are not logged and thus do not require fsync'ing.
  // Writeback is not requested for temporary tables.
  if (io_object === IOOBJECT_TEMP_RELATION && (io_op === IOOP_FSYNC || io_op === IOOP_WRITEBACK)) {
    return false;
  }
  // Some IOOps are not valid in certain IOContexts and some IOOps are only
  // valid in certain contexts.
  if (io_context === IOCONTEXT_BULKREAD && io_op === IOOP_EXTEND) {
    return false;
  }
  strategy_io_context = io_context === IOCONTEXT_BULKREAD || io_context === IOCONTEXT_BULKWRITE || io_context === IOCONTEXT_VACUUM;
  // IOOP_REUSE is only relevant when a BufferAccessStrategy is in use.
  if (!strategy_io_context && io_op === IOOP_REUSE) {
    return false;
  }
  // IOOBJECT_WAL IOObject will not do certain IOOps depending on IOContext.
  if (io_object === IOOBJECT_WAL && io_context === IOCONTEXT_INIT && !(io_op === IOOP_WRITE || io_op === IOOP_FSYNC)) {
    return false;
  }
  if (io_object === IOOBJECT_WAL && io_context === IOCONTEXT_NORMAL && !(io_op === IOOP_WRITE || io_op === IOOP_READ || io_op === IOOP_FSYNC)) {
    return false;
  }
  // IOOP_FSYNC IOOps done by a backend using a BufferAccessStrategy are
  // counted in the IOCONTEXT_NORMAL IOContext. See comment in
  // register_dirty_segment() for more details.
  if (strategy_io_context && io_op === IOOP_FSYNC) {
    return false;
  }
  return true;
}

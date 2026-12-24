// pgstat.c
//   Infrastructure for the cumulative statistics system.
//
// The cumulative statistics system accumulates statistics for different kinds
// of objects. Some kinds of statistics are collected for a fixed number of
// objects (most commonly 1), e.g., checkpointer statistics. Other kinds of
// statistics are collected for a varying number of objects
// (e.g. relations). See PgStat_KindInfo for a list of currently handled
// statistics.
//
// Statistics are loaded from the filesystem during startup (by the startup
// process), unless preceded by a crash, in which case all stats are
// discarded. They are written out by the checkpointer process just before
// shutting down (if the stats kind allows it), except when shutting down in
// immediate mode.
//
// Fixed-numbered stats are stored in plain (non-dynamic) shared memory.
//
// Statistics for variable-numbered objects are stored in dynamic shared
// memory and can be found via a dshash hashtable. The statistics counters are
// not part of the dshash entry (PgStatShared_HashEntry) directly, but are
// separately allocated (PgStatShared_HashEntry->body). The separate
// allocation allows different kinds of statistics to be stored in the same
// hashtable without wasting space in PgStatShared_HashEntry.
//
// Variable-numbered stats are addressed by PgStat_HashKey while running.  It
// is not possible to have statistics for an object that cannot be addressed
// that way at runtime. A wider identifier can be used when serializing to
// disk (used for replication slot stats).
//
// To avoid contention on the shared hashtable, each backend has a
// backend-local hashtable (pgStatEntryRefHash) in front of the shared
// hashtable, containing references (PgStat_EntryRef) to shared hashtable
// entries. The shared hashtable only needs to be accessed when no prior
// reference is found in the local hashtable. Besides pointing to the
// shared hashtable entry (PgStatShared_HashEntry) PgStat_EntryRef also
// contains a pointer to the shared statistics data, as a process-local
// address, to reduce access costs.
//
// The names for structs stored in shared memory are prefixed with
// PgStatShared instead of PgStat. Each stats entry in shared memory is
// protected by a dedicated lwlock.
//
// Most stats updates are first accumulated locally in each process as pending
// entries, then later flushed to shared memory (just after commit, or by
// idle-timeout). This practically eliminates contention on individual stats
// entries. For most kinds of variable-numbered pending stats data is stored
// in PgStat_EntryRef->pending. All entries with pending data are in the
// pgStatPending list. Pending statistics updates are flushed out by
// pgstat_report_stat().
//
// It is possible for external modules to define custom statistics kinds,
// that can use the same properties as any built-in stats kinds.  Each custom
// stats kind needs to assign a unique ID to ensure that it does not overlap
// with other extensions.  In order to reserve a unique stats kind ID, refer
// to https://wiki.postgresql.org/wiki/CustomCumulativeStats.
//
// The behavior of different kinds of statistics is determined by the kind's
// entry in pgstat_kind_builtin_infos for all the built-in statistics kinds
// defined, and pgstat_kind_custom_infos for custom kinds registered at
// startup by pgstat_register_kind().  See PgStat_KindInfo for details.
//
// The consistency of read accesses to statistics can be configured using the
// stats_fetch_consistency GUC (see config.sgml and monitoring.sgml for the
// settings). When using PGSTAT_FETCH_CONSISTENCY_CACHE or
// PGSTAT_FETCH_CONSISTENCY_SNAPSHOT statistics are stored in
// pgStatLocal.snapshot.
//
// To keep things manageable, stats handling is split across several
// files. Infrastructure pieces are in:
// - pgstat.c - this file, to tie it all together
// - pgstat_shmem.c - nearly everything dealing with shared memory, including
//   the maintenance of hashtable entries
// - pgstat_xact.c - transactional integration, including the transactional
//   creation and dropping of stats entries
//
// Each statistics kind is handled in a dedicated file:
// - pgstat_archiver.c
// - pgstat_backend.c
// - pgstat_bgwriter.c
// - pgstat_checkpointer.c
// - pgstat_database.c
// - pgstat_function.c
// - pgstat_io.c
// - pgstat_lock.c
// - pgstat_relation.c
// - pgstat_replslot.c
// - pgstat_slru.c
// - pgstat_subscription.c
// - pgstat_wal.c
//
// Whenever possible infrastructure files should not contain code related to
// specific kinds of stats.
//
//
// Copyright (c) 2001-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/activity/pgstat.c
import { GetCurrentTransactionStopTimestamp } from '../../access/transam/xact.ts';
import { dshash_find_or_insert_extended, dshash_release_lock, dshash_seq_init, dshash_seq_next, dshash_seq_term } from '../../lib/dshash.ts';
import { AllocateFile, FreeFile, durable_rename } from '../../storage/file/fd.ts';
import { before_shmem_exit } from '../../storage/ipc/ipc.ts';
import { LWLockAcquire, LWLockRelease } from '../../storage/lmgr/lwlock.ts';
import { pgstat_clear_backend_activity_snapshot } from './backend_status.ts';
import { pgstat_archiver_init_shmem_cb, pgstat_archiver_reset_all_cb, pgstat_archiver_snapshot_cb } from './pgstat_archiver.ts';
import { pgstat_backend_flush_cb, pgstat_backend_reset_timestamp_cb } from './pgstat_backend.ts';
import { pgstat_bgwriter_init_shmem_cb, pgstat_bgwriter_reset_all_cb, pgstat_bgwriter_snapshot_cb } from './pgstat_bgwriter.ts';
import { pgstat_checkpointer_init_shmem_cb, pgstat_checkpointer_reset_all_cb, pgstat_checkpointer_snapshot_cb } from './pgstat_checkpointer.ts';
import { pgstat_database_flush_cb, pgstat_database_reset_timestamp_cb, pgstat_report_disconnect, pgstat_reset_database_timestamp, pgstat_update_dbstats } from './pgstat_database.ts';
import { pgstat_function_flush_cb, pgstat_function_reset_timestamp_cb } from './pgstat_function.ts';
import { pgstat_io_flush_cb, pgstat_io_init_shmem_cb, pgstat_io_reset_all_cb, pgstat_io_snapshot_cb } from './pgstat_io.ts';
import { pgstat_lock_flush_cb, pgstat_lock_init_shmem_cb, pgstat_lock_reset_all_cb, pgstat_lock_snapshot_cb } from './pgstat_lock.ts';
import { pgstat_relation_delete_pending_cb, pgstat_relation_flush_cb, pgstat_relation_reset_timestamp_cb } from './pgstat_relation.ts';
import { pgstat_replslot_from_serialized_name_cb, pgstat_replslot_reset_timestamp_cb, pgstat_replslot_to_serialized_name_cb } from './pgstat_replslot.ts';
import { pgstat_attach_shmem, pgstat_detach_shmem, pgstat_drop_all_entries, pgstat_drop_entry, pgstat_get_entry_ref, pgstat_init_entry, pgstat_lock_entry_shared, pgstat_request_entry_refs_gc, pgstat_reset_entries_of_kind, pgstat_reset_entry, pgstat_reset_matching_entries, pgstat_unlock_entry } from './pgstat_shmem.ts';
import { pgstat_slru_flush_cb, pgstat_slru_init_shmem_cb, pgstat_slru_reset_all_cb, pgstat_slru_snapshot_cb } from './pgstat_slru.ts';
import { pgstat_subscription_flush_cb, pgstat_subscription_reset_timestamp_cb } from './pgstat_subscription.ts';
import { pgstat_wal_flush_cb, pgstat_wal_init_backend_cb, pgstat_wal_init_shmem_cb, pgstat_wal_reset_all_cb, pgstat_wal_snapshot_cb } from './pgstat_wal.ts';
import { GetCurrentTimestamp, TimestampDifferenceExceeds } from '../adt/timestamp.ts';
import { errcode, errcode_for_file_access, errdetail, errhint, errmsg, errmsg_internal } from '../error/elog.ts';
import { MyDatabaseId, MyProcNumber } from '../init/globals.ts';
import { process_shared_preload_libraries_in_progress } from '../init/miscinit.ts';
import { dsa_get_address } from '../mmgr/dsa.ts';
import { MemoryContextDelete, TopMemoryContext } from '../mmgr/mcxt.ts';
import { NameData } from '../../../include/c.ts';
import { dshash_seq_status } from '../../../include/lib/dshash.ts';
import { pgstat_snapshot_hash } from '../../../include/lib/generated_types.ts';
import { dlist_head } from '../../../include/lib/ilist.ts';
import { dlist_delete, dlist_has_next, dlist_head_node, dlist_init, dlist_is_empty, dlist_next_node, dlist_push_tail } from '../../../include/lib/ilist.inline.ts';
import { PGSTAT_FETCH_CONSISTENCY_CACHE, PGSTAT_FETCH_CONSISTENCY_NONE, PGSTAT_FETCH_CONSISTENCY_SNAPSHOT, PGSTAT_FILE_FORMAT_ID, PgStat_ArchiverStats, PgStat_Backend, PgStat_BackendSubEntry, PgStat_BgWriterStats, PgStat_CheckpointerStats, PgStat_FunctionCounts, PgStat_IO, PgStat_Lock, PgStat_StatDBEntry, PgStat_StatFuncEntry, PgStat_StatReplSlotEntry, PgStat_StatSubEntry, PgStat_StatTabEntry, PgStat_TableStatus, PgStat_WalStats } from '../../../include/pgstat.ts';
import { pg_nextpower2_64 } from '../../../include/port/pg_bitutils.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { LW_SHARED } from '../../../include/storage/lwlock.ts';
import { ENOENT, SEEK_CUR } from '../../../include/system.ts';
import { LOG } from '../../../include/utils/elog.ts';
import { MCXT_ALLOC_HUGE, MCXT_ALLOC_ZERO } from '../../../include/utils/palloc.ts';
import { PgStatShared_Backend, PgStatShared_Common, PgStatShared_Database, PgStatShared_Function, PgStatShared_HashEntry, PgStatShared_Relation, PgStatShared_ReplSlot, PgStatShared_Subscription, PgStat_EntryRef, PgStat_HashKey, PgStat_KindInfo, PgStat_LocalState, STATS_DISCARD, STATS_READ, STATS_WRITE } from '../../../include/utils/pgstat_internal.ts';
import { pgstat_cmp_hash_key, pgstat_get_entry_data, pgstat_get_entry_len, pgstat_hash_hash_key } from '../../../include/utils/pgstat_internal.inline.ts';
import { PGSTAT_KIND_BACKEND, PGSTAT_KIND_BUILTIN_MAX, PGSTAT_KIND_BUILTIN_MIN, PGSTAT_KIND_CUSTOM_MAX, PGSTAT_KIND_CUSTOM_MIN, PGSTAT_KIND_CUSTOM_SIZE, PGSTAT_KIND_INVALID, PGSTAT_KIND_MAX, PGSTAT_KIND_MIN, PGSTAT_KIND_RELATION } from '../../../include/utils/pgstat_kind.ts';
import { pgstat_is_kind_builtin, pgstat_is_kind_custom } from '../../../include/utils/pgstat_kind.inline.ts';
import { pg_strcasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocObjs, containerOf, copyAs, elemAt, fill, fillAs, memberAt, memset, newArray, refAt, scalarBox, setPlain, sizeof, struct, structArray, typed } from '../../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { unlink } from '../../../runtime/io.ts';
import { errno, strlen } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, MemoryContextAlloc, MemoryContextAllocExtended, MemoryContextAllocZero, palloc, pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import { ferror, fgetc, fputc, fread, fseek, fwrite } from '../../../runtime/stdio.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { dlist_node } from '../../../include/lib/ilist.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { PgStat_ShmemControl, PgStat_StatsFileOp } from '../../../include/utils/pgstat_internal.ts';
import type { FILE } from '../../../runtime/stdio.ts';

export const PGSTAT_MAX_INTERVAL = 60000;
export const PGSTAT_MIN_INTERVAL = 1000;
export const PGSTAT_IDLE_INTERVAL = 10000;
export const PGSTAT_SNAPSHOT_HASH_SIZE = 512;
export const PGSTAT_FILE_ENTRY_FIXED = 70;
export const PGSTAT_FILE_ENTRY_HASH = 83;
export const PGSTAT_FILE_ENTRY_NAME = 78;
export const PGSTAT_FILE_ENTRY_END = 69;
export const SH_STATUS_EMPTY = 0;
export const SH_STATUS_IN_USE = 1;
export const SH_GROW_MIN_FILLFACTOR = 0.1;
export const SH_MAX_SIZE = 4294967296;
export const SH_MAX_FILLFACTOR = 0.98;
export const SH_FILLFACTOR = 0.9;

/** hash table for statistics snapshots entry */
export class PgStat_SnapshotEntry extends Struct {
  key: PgStat_HashKey = PgStat_HashKey.alloc();
  /** for simplehash use */
  status: number = 0;
  /** the stats data itself */
  data: any = null;
  $copy(s: any): void { this.key.$set(s.key); this.status = s.status; this.data = s.data; }
  $clear(): void { memset(this.key, 0, PgStat_HashKey.$size); this.status = 0; this.data = null; }
  static at(p: PgStat_SnapshotEntry, i: number): PgStat_SnapshotEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["key", 0, "mem", 0, () => PgStat_HashKey], ["status", 16, "i8", 0], ["data", 24, "ptr", 0]];
}

/** For error reports. */
const $c = 'pgstat.c';

export function pgstat_snapshot_compute_size(newsize: bigint): bigint {
  let size: bigint = 0n;
  size = newsize > 2n ? newsize : 2n;
  size = pg_nextpower2_64(size);
  if (BigInt.asUintN(64, 32n * size) >= 9223372036854775807n) {
    throw elog(21, 'simplehash.h', 332, 'pgstat_snapshot_compute_size')("hash table too large");
  }
  return size;
}

export function pgstat_snapshot_update_parameters(tb: pgstat_snapshot_hash, newsize: bigint): void {
  const size: bigint = pgstat_snapshot_compute_size(newsize);
  tb.size = size;
  tb.sizemask = Number(BigInt.asUintN(32, BigInt.asUintN(64, size - 1n)));
  if (tb.size === 4294967296n) {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_MAX_FILLFACTOR) >>> 0;
  } else {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_FILLFACTOR) >>> 0;
  }
}

export function pgstat_snapshot_initial_bucket(tb: pgstat_snapshot_hash, hash: number): number {
  return (hash & tb.sizemask) >>> 0;
}

export function pgstat_snapshot_next(tb: pgstat_snapshot_hash, curelem: number, startelem: number): number {
  curelem = ((curelem + 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function pgstat_snapshot_prev(tb: pgstat_snapshot_hash, curelem: number, startelem: number): number {
  curelem = ((curelem - 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function pgstat_snapshot_distance(tb: pgstat_snapshot_hash, optimal: number, bucket: number): number {
  if (optimal <= bucket) {
    return (bucket - optimal) >>> 0;
  } else {
    return Number(BigInt.asUintN(32, BigInt.asUintN(64, BigInt.asUintN(64, tb.size + BigInt(bucket)) - BigInt(optimal))));
  }
}

export function pgstat_snapshot_entry_hash(tb: pgstat_snapshot_hash, entry: PgStat_SnapshotEntry): number {
  return pgstat_hash_hash_key(entry.key, PgStat_HashKey.$size, null);
}

export function pgstat_snapshot_allocate(type: pgstat_snapshot_hash, size: number): any {
  return MemoryContextAllocExtended(type.ctx, size, MCXT_ALLOC_HUGE | MCXT_ALLOC_ZERO);
}

export function pgstat_snapshot_free(type: pgstat_snapshot_hash, pointer: any): void {
  pfree(pointer);
}

export function pgstat_snapshot_create(ctx: MemoryContextData, nelements: number, private_data: any): pgstat_snapshot_hash {
  let tb: pgstat_snapshot_hash = null;
  let size: bigint = 0n;
  tb = new pgstat_snapshot_hash();
  tb.ctx = ctx;
  tb.private_data = private_data;
  size = BigInt(Math.trunc(4294967296 < nelements / 0.9 ? 4294967296 : nelements / 0.9));
  size = pgstat_snapshot_compute_size(size);
  tb.data = allocObjs(PgStat_SnapshotEntry, Number(size));
  pgstat_snapshot_update_parameters(tb, size);
  return tb;
}

export function pgstat_snapshot_grow(tb: pgstat_snapshot_hash, newsize: bigint): void {
  const oldsize: bigint = tb.size;
  const olddata: PgStat_SnapshotEntry = tb.data;
  let newdata: PgStat_SnapshotEntry = null;
  let i: number = 0;
  let startelem: number = 0;
  let copyelem: number = 0;
  newsize = pgstat_snapshot_compute_size(newsize);
  tb.data = allocObjs(PgStat_SnapshotEntry, Number(newsize));
  pgstat_snapshot_update_parameters(tb, newsize);
  newdata = tb.data;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: PgStat_SnapshotEntry = PgStat_SnapshotEntry.at(olddata, i);
    let hash: number = 0;
    let optimal: number = 0;
    if (oldentry.status !== SH_STATUS_IN_USE) {
      startelem = i;
      break;
    }
    hash = pgstat_snapshot_entry_hash(tb, oldentry);
    optimal = pgstat_snapshot_initial_bucket(tb, hash);
    if (optimal === i) {
      startelem = i;
      break;
    }
  }
  copyelem = startelem;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: PgStat_SnapshotEntry = PgStat_SnapshotEntry.at(olddata, copyelem);
    if (oldentry.status === SH_STATUS_IN_USE) {
      let hash: number = 0;
      let startelem2: number = 0;
      let curelem: number = 0;
      let newentry: PgStat_SnapshotEntry = null;
      hash = pgstat_snapshot_entry_hash(tb, oldentry);
      startelem2 = pgstat_snapshot_initial_bucket(tb, hash);
      curelem = startelem2;
      while (true) {
        newentry = PgStat_SnapshotEntry.at(newdata, curelem);
        if (newentry.status === SH_STATUS_EMPTY) {
          break;
        }
        curelem = pgstat_snapshot_next(tb, curelem, startelem2);
      }
      newentry.$set(oldentry);
    }
    copyelem = (copyelem + 1) >>> 0;
    if (BigInt(copyelem) >= oldsize) {
      copyelem = 0;
    }
  }
  pgstat_snapshot_free(tb, olddata);
}

export function pgstat_snapshot_insert_hash_internal(tb: pgstat_snapshot_hash, key: PgStat_HashKey, hash: number, found: Arr<boolean>): PgStat_SnapshotEntry {
  let startelem: number = 0;
  let curelem: number = 0;
  let data: PgStat_SnapshotEntry = null;
  let insertdist: number = 0;
  restart$again: for (;;) {
    insertdist = 0;
    if (tb.members >= tb.grow_threshold) {
      if (tb.size === 4294967296n) {
        throw elog(21, 'simplehash.h', 635, 'pgstat_snapshot_insert_hash_internal')("hash table size exceeded");
      }
      pgstat_snapshot_grow(tb, BigInt.asUintN(64, tb.size * 2n));
    }
    data = tb.data;
    startelem = pgstat_snapshot_initial_bucket(tb, hash);
    curelem = startelem;
    while (true) {
      let curdist: number = 0;
      let curhash: number = 0;
      let curoptimal: number = 0;
      const entry: PgStat_SnapshotEntry = PgStat_SnapshotEntry.at(data, curelem);
      if (entry.status === SH_STATUS_EMPTY) {
        tb.members = (tb.members + 1) >>> 0;
        setPlain(entry.key, key, 16);
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      if (pgstat_cmp_hash_key(entry.key, key, PgStat_HashKey.$size, null) === 0) {
        found[0] = true;
        return entry;
      }
      curhash = pgstat_snapshot_entry_hash(tb, entry);
      curoptimal = pgstat_snapshot_initial_bucket(tb, curhash);
      curdist = pgstat_snapshot_distance(tb, curoptimal, curelem);
      if (insertdist > curdist) {
        let lastentry: PgStat_SnapshotEntry = entry;
        let emptyelem: number = curelem;
        let moveelem: number = 0;
        let emptydist: number = 0;
        while (true) {
          let emptyentry: PgStat_SnapshotEntry = null;
          emptyelem = pgstat_snapshot_next(tb, emptyelem, startelem);
          emptyentry = PgStat_SnapshotEntry.at(data, emptyelem);
          if (emptyentry.status === SH_STATUS_EMPTY) {
            lastentry = emptyentry;
            break;
          }
          if (++emptydist > 150 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
            tb.grow_threshold = 0;
            continue restart$again;
          }
        }
        moveelem = emptyelem;
        while (moveelem !== curelem) {
          let moveentry: PgStat_SnapshotEntry = null;
          moveelem = pgstat_snapshot_prev(tb, moveelem, startelem);
          moveentry = PgStat_SnapshotEntry.at(data, moveelem);
          lastentry.$set(moveentry);
          lastentry = moveentry;
        }
        tb.members = (tb.members + 1) >>> 0;
        setPlain(entry.key, key, 16);
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      curelem = pgstat_snapshot_next(tb, curelem, startelem);
      insertdist = (insertdist + 1) >>> 0;
      if (insertdist > 25 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
        tb.grow_threshold = 0;
        continue restart$again;
      }
    }
    break;
  }
}

export function pgstat_snapshot_insert(tb: pgstat_snapshot_hash, key: PgStat_HashKey, found: Arr<boolean>): PgStat_SnapshotEntry {
  const hash: number = pgstat_hash_hash_key(key, PgStat_HashKey.$size, null);
  return pgstat_snapshot_insert_hash_internal(tb, setPlain(PgStat_HashKey.alloc(), key, 16), hash, found);
}

export function pgstat_snapshot_lookup_hash_internal(tb: pgstat_snapshot_hash, key: PgStat_HashKey, hash: number): PgStat_SnapshotEntry {
  const startelem: number = pgstat_snapshot_initial_bucket(tb, hash);
  let curelem: number = startelem;
  while (true) {
    const entry: PgStat_SnapshotEntry = PgStat_SnapshotEntry.at(tb.data, curelem);
    if (entry.status === SH_STATUS_EMPTY) {
      return null;
    }
    if (pgstat_cmp_hash_key(entry.key, key, PgStat_HashKey.$size, null) === 0) {
      return entry;
    }
    curelem = pgstat_snapshot_next(tb, curelem, startelem);
  }
}

export function pgstat_snapshot_lookup(tb: pgstat_snapshot_hash, key: PgStat_HashKey): PgStat_SnapshotEntry {
  const hash: number = pgstat_hash_hash_key(key, PgStat_HashKey.$size, null);
  return pgstat_snapshot_lookup_hash_internal(tb, setPlain(PgStat_HashKey.alloc(), key, 16), hash);
}

// Timer definitions.
//
// In milliseconds.
// minimum interval non-forced stats flushes.
// how long until to block flushing pending stats updates
// when to call pgstat_report_stat() again, even when idle
// Initial size hints for the hash tables used in statistics.
// Identifiers in stats file.
// end of file
// fixed-numbered stats entry
// stats entry identified by name
// stats entry identified by
// PgStat_HashKey
// hash table for statistics snapshots entry
// for simplehash use
// the stats data itself
// Backend-local Hash Table Definitions
// for stats snapshot entries
// Local function forward declarations
// GUC parameters
export let pgstat_track_counts: boolean = false;
export function set_pgstat_track_counts(v: boolean): boolean { return (pgstat_track_counts = v); }

export let pgstat_fetch_consistency: number = PGSTAT_FETCH_CONSISTENCY_CACHE;
export function set_pgstat_fetch_consistency(v: number): number { return (pgstat_fetch_consistency = v); }

// state shared with pgstat_*.c
export const pgStatLocal: PgStat_LocalState = new PgStat_LocalState();

// Track pending reports for fixed-numbered stats, used by
// pgstat_report_stat().
export let pgstat_report_fixed: boolean = false;
export function set_pgstat_report_fixed(v: boolean): boolean { return (pgstat_report_fixed = v); }

// Local data
//
// NB: There should be only variables related to stats infrastructure here,
// not for specific kinds of stats.
// Memory contexts containing the pgStatEntryRefHash table, the
// pgStatSharedRef entries, and pending data respectively. Mostly to make it
// easier to track / attribute memory usage.
export let pgStatPendingContext: MemoryContextData = null;
export function set_pgStatPendingContext(v: MemoryContextData): MemoryContextData { return (pgStatPendingContext = v); }

// Backend local list of PgStat_EntryRef with unflushed pending stats.
//
// Newly pending entries should only ever be added to the end of the list,
// otherwise pgstat_flush_pending_entries() might not see them immediately.
export const pgStatPending: dlist_head = new dlist_head();
fill(pgStatPending, { prev: pgStatPending, next: pgStatPending });

// Force the next stats flush to happen regardless of
// PGSTAT_MIN_INTERVAL. Useful in test scripts.
export let pgStatForceNextFlush: boolean = false;
export function set_pgStatForceNextFlush(v: boolean): boolean { return (pgStatForceNextFlush = v); }

// Force-clear existing snapshot before next use when stats_fetch_consistency
// is changed.
export let force_stats_snapshot_clear: boolean = false;
export function set_force_stats_snapshot_clear(v: boolean): boolean { return (force_stats_snapshot_clear = v); }

// For assertions that check pgstat is not used before initialization / after
// shutdown.
// The different kinds of built-in statistics.
//
// If reasonably possible, handling specific to one kind of stats should go
// through this abstraction, rather than making more of pgstat.c aware.
//
// See comments for struct PgStat_KindInfo for details about the individual
// fields.
//
// XXX: It'd be nicer to define this outside of this file. But there doesn't
// seem to be a great way of doing that, given the split across multiple
// files.
export const pgstat_kind_builtin_infos: PgStat_KindInfo[] = structArray(PgStat_KindInfo, 14, [{}, { fixed_amount: false, accessed_across_databases: true, write_to_file: true, shared_size: sizeof(PgStatShared_Database), shared_data_off: 24 /* stats */, shared_data_len: PgStat_StatDBEntry.$size, pending_size: PgStat_StatDBEntry.$size, flush_pending_cb: pgstat_database_flush_cb, reset_timestamp_cb: pgstat_database_reset_timestamp_cb, name: $("database") }, { fixed_amount: false, write_to_file: true, shared_size: sizeof(PgStatShared_Relation), shared_data_off: 24 /* stats */, shared_data_len: PgStat_StatTabEntry.$size, pending_size: PgStat_TableStatus.$size, flush_pending_cb: pgstat_relation_flush_cb, delete_pending_cb: pgstat_relation_delete_pending_cb, reset_timestamp_cb: pgstat_relation_reset_timestamp_cb, name: $("relation") }, { fixed_amount: false, write_to_file: true, shared_size: sizeof(PgStatShared_Function), shared_data_off: 24 /* stats */, shared_data_len: PgStat_StatFuncEntry.$size, pending_size: PgStat_FunctionCounts.$size, flush_pending_cb: pgstat_function_flush_cb, reset_timestamp_cb: pgstat_function_reset_timestamp_cb, name: $("function") }, { fixed_amount: false, accessed_across_databases: true, write_to_file: true, shared_size: sizeof(PgStatShared_ReplSlot), shared_data_off: 24 /* stats */, shared_data_len: PgStat_StatReplSlotEntry.$size, reset_timestamp_cb: pgstat_replslot_reset_timestamp_cb, to_serialized_name: pgstat_replslot_to_serialized_name_cb, from_serialized_name: pgstat_replslot_from_serialized_name_cb, name: $("replslot") }, { fixed_amount: false, accessed_across_databases: true, write_to_file: true, shared_size: sizeof(PgStatShared_Subscription), shared_data_off: 24 /* stats */, shared_data_len: PgStat_StatSubEntry.$size, pending_size: PgStat_BackendSubEntry.$size, flush_pending_cb: pgstat_subscription_flush_cb, reset_timestamp_cb: pgstat_subscription_reset_timestamp_cb, name: $("subscription") }, { fixed_amount: false, accessed_across_databases: true, write_to_file: false, shared_size: sizeof(PgStatShared_Backend), shared_data_off: 24 /* stats */, shared_data_len: PgStat_Backend.$size, reset_timestamp_cb: pgstat_backend_reset_timestamp_cb, flush_static_cb: pgstat_backend_flush_cb, name: $("backend") }, { fixed_amount: true, write_to_file: true, snapshot_ctl_off: 32 /* archiver */, shared_ctl_off: 280 /* archiver */, shared_data_off: 24 /* stats */, shared_data_len: PgStat_ArchiverStats.$size, init_shmem_cb: pgstat_archiver_init_shmem_cb, reset_all_cb: pgstat_archiver_reset_all_cb, snapshot_cb: pgstat_archiver_snapshot_cb, name: $("archiver") }, { fixed_amount: true, write_to_file: true, snapshot_ctl_off: 168 /* bgwriter */, shared_ctl_off: 576 /* bgwriter */, shared_data_off: 24 /* stats */, shared_data_len: PgStat_BgWriterStats.$size, init_shmem_cb: pgstat_bgwriter_init_shmem_cb, reset_all_cb: pgstat_bgwriter_reset_all_cb, snapshot_cb: pgstat_bgwriter_snapshot_cb, name: $("bgwriter") }, { fixed_amount: true, write_to_file: true, snapshot_ctl_off: 200 /* checkpointer */, shared_ctl_off: 664 /* checkpointer */, shared_data_off: 24 /* stats */, shared_data_len: PgStat_CheckpointerStats.$size, init_shmem_cb: pgstat_checkpointer_init_shmem_cb, reset_all_cb: pgstat_checkpointer_reset_all_cb, snapshot_cb: pgstat_checkpointer_snapshot_cb, name: $("checkpointer") }, { fixed_amount: true, write_to_file: true, snapshot_ctl_off: 288 /* io */, shared_ctl_off: 864 /* io */, shared_data_off: 288 /* stats */, shared_data_len: PgStat_IO.$size, init_shmem_cb: pgstat_io_init_shmem_cb, flush_static_cb: pgstat_io_flush_cb, reset_all_cb: pgstat_io_reset_all_cb, snapshot_cb: pgstat_io_snapshot_cb, name: $("io") }, { fixed_amount: true, write_to_file: true, snapshot_ctl_off: 52136 /* lock */, shared_ctl_off: 53000 /* lock */, shared_data_off: 16 /* stats */, shared_data_len: PgStat_Lock.$size, init_shmem_cb: pgstat_lock_init_shmem_cb, flush_static_cb: pgstat_lock_flush_cb, reset_all_cb: pgstat_lock_reset_all_cb, snapshot_cb: pgstat_lock_snapshot_cb, name: $("lock") }, { fixed_amount: true, write_to_file: true, snapshot_ctl_off: 52432 /* slru */, shared_ctl_off: 53312 /* slru */, shared_data_off: 16 /* stats */, shared_data_len: 512, init_shmem_cb: pgstat_slru_init_shmem_cb, flush_static_cb: pgstat_slru_flush_cb, reset_all_cb: pgstat_slru_reset_all_cb, snapshot_cb: pgstat_slru_snapshot_cb, name: $("slru") }, { fixed_amount: true, write_to_file: true, snapshot_ctl_off: 52944 /* wal */, shared_ctl_off: 53840 /* wal */, shared_data_off: 16 /* stats */, shared_data_len: sizeof(PgStat_WalStats), init_backend_cb: pgstat_wal_init_backend_cb, init_shmem_cb: pgstat_wal_init_shmem_cb, flush_static_cb: pgstat_wal_flush_cb, reset_all_cb: pgstat_wal_reset_all_cb, snapshot_cb: pgstat_wal_snapshot_cb, name: $("wal") }]);

// stats kinds for variable-numbered objects
// so pg_stat_database entries can be seen in all databases
// so pg_stat_subscription_stats entries can be seen in all databases
// stats for fixed-numbered (mostly 1) objects
// Information about custom statistics kinds.
//
// These are saved in a different array than the built-in kinds to save
// in clarity with the initializations.
//
// Indexed by PGSTAT_KIND_CUSTOM_MIN, of size PGSTAT_KIND_CUSTOM_SIZE.
export let pgstat_kind_custom_infos: Arr<PgStat_KindInfo> = null;
export function set_pgstat_kind_custom_infos(v: Arr<PgStat_KindInfo>): Arr<PgStat_KindInfo> { return (pgstat_kind_custom_infos = v); }

// Functions managing the state of the stats system for all backends.

/**
 * Read on-disk stats into memory at server start.
 *
 * Should only be called by the startup process or in single user mode.
 */
export function pgstat_restore_stats(): void {
  pgstat_read_statsfile();
}

/**
 * Remove the stats file.  This is currently used only if WAL recovery is
 * needed after a crash.
 *
 * Should only be called by the startup process or in single user mode.
 */
export function pgstat_discard_stats(): void {
  let ret: number = 0;
  // NB: this needs to be done even in single user mode
  // First, cleanup the main pgstats file
  ret = unlink($("pg_stat/pgstat.stat"));
  if (ret !== 0) {
    if (errno === ENOENT) {
      elog(13, $c, 549, 'pgstat_discard_stats')?.("didn't need to unlink permanent stats file \"%s\" - didn't exist", "pg_stat/pgstat.stat");
    } else {
      ereport(15, $c, 553, 'pgstat_discard_stats')?.(errcode_for_file_access(), errmsg("could not unlink permanent statistics file \"%s\": %m", "pg_stat/pgstat.stat"));
    }
  } else {
    ereport(13, $c, 560, 'pgstat_discard_stats')?.(errcode_for_file_access(), errmsg_internal("unlinked permanent statistics file \"%s\"", "pg_stat/pgstat.stat"));
  }
  // Finish callbacks, if required
  for (let kind: number = PGSTAT_KIND_MIN; kind <= PGSTAT_KIND_MAX; kind++) {
    const kind_info: PgStat_KindInfo = pgstat_get_kind_info(kind);
    if (kind_info !== null && kind_info.finish !== null) {
      kind_info.finish(STATS_DISCARD);
    }
  }
  // Reset stats contents. This will set reset timestamps of fixed-numbered
  // stats to the current time (no variable stats exist).
  pgstat_reset_after_failure();
}

/**
 * pgstat_before_server_shutdown() needs to be called by exactly one process
 * during regular server shutdowns. Otherwise all stats will be lost.
 *
 * We currently only write out stats for proc_exit(0). We might want to change
 * that at some point... But right now pgstat_discard_stats() would be called
 * during the start after a disorderly shutdown, anyway.
 */
export function pgstat_before_server_shutdown(code: number, arg: Datum): void {
  // Stats should only be reported after pgstat_initialize() and before
  // pgstat_shutdown(). This is a convenient point to catch most violations
  // of this rule.
  // flush out our own pending changes before writing out
  pgstat_report_stat(true);
  // Only write out file during normal shutdown. Don't even signal that
  // we've shutdown during irregular shutdowns, because the shutdown
  // sequence isn't coordinated to ensure this backend shuts down last.
  if (code === 0) {
    pgStatLocal.shmem.is_shutdown = true;
    pgstat_write_statsfile();
  }
}

// Backend initialization / shutdown functions

/**
 * Shut down a single backend's statistics reporting at process exit.
 *
 * Flush out any remaining statistics counts.  Without this, operations
 * triggered during backend exit (such as temp table deletions) won't be
 * counted.
 */
export function pgstat_shutdown_hook(code: number, arg: Datum): void {
  // If we got as far as discovering our own database ID, we can flush out
  // what we did so far.  Otherwise, we'd be reporting an invalid database
  // ID, so forget it.  (This means that accesses to pg_database during
  // failed backend starts might never get counted.)
  if (MyDatabaseId !== 0) {
    pgstat_report_disconnect(MyDatabaseId);
  }
  pgstat_report_stat(true);
  // there shouldn't be any pending changes left
  dlist_init(pgStatPending);
  // drop the backend stats entry
  if (!pgstat_drop_entry(PGSTAT_KIND_BACKEND, InvalidOid, BigInt.asUintN(64, BigInt(MyProcNumber)), false)) {
    pgstat_request_entry_refs_gc();
  }
  pgstat_detach_shmem();
}

/**
 * Initialize pgstats state, and set up our on-proc-exit hook. Called from
 * BaseInit().
 *
 * NOTE: MyDatabaseId isn't set yet; so the shutdown hook has to be careful.
 */
export function pgstat_initialize(): void {
  pgstat_attach_shmem();
  pgstat_init_snapshot_fixed();
  // Backend initialization callbacks
  for (let kind: number = PGSTAT_KIND_MIN; kind <= PGSTAT_KIND_MAX; kind++) {
    const kind_info: PgStat_KindInfo = pgstat_get_kind_info(kind);
    if (kind_info === null || kind_info.init_backend_cb === null) {
      continue;
    }
    kind_info.init_backend_cb();
  }
  // Set up a process-exit hook to clean up
  before_shmem_exit(pgstat_shutdown_hook, 0);
}

// Public functions used by backends follow

/**
 * Must be called by processes that performs DML: tcop/postgres.c, logical
 * receiver processes, SPI worker, etc. to flush pending statistics updates to
 * shared memory.
 *
 * Unless called with 'force', pending stats updates are flushed happen once
 * per PGSTAT_MIN_INTERVAL (1000ms). When not forced, stats flushes do not
 * block on lock acquisition, except if stats updates have been pending for
 * longer than PGSTAT_MAX_INTERVAL (60000ms).
 *
 * Whenever pending stats updates remain at the end of pgstat_report_stat() a
 * suggested idle timeout is returned. Currently this is always
 * PGSTAT_IDLE_INTERVAL (10000ms). Callers can use the returned time to set up
 * a timeout after which to call pgstat_report_stat(true), but are not
 * required to do so.
 *
 * Note that this is called only when not within a transaction, so it is fair
 * to use transaction stop time as an approximation of current time.
 */
let pgstat_report_stat$pending_since: TimestampTz = 0n;
let pgstat_report_stat$last_flush: TimestampTz = 0n;

export function pgstat_report_stat(force: boolean): number {
  let partial_flush: boolean = false;
  let now: TimestampTz = 0n;
  let nowait: boolean = false;
  // "absorb" the forced flush even if there's nothing to flush
  if (pgStatForceNextFlush) {
    force = true;
    pgStatForceNextFlush = false;
  }
  // Don't expend a clock check if nothing to do
  if (dlist_is_empty(pgStatPending) && !pgstat_report_fixed) {
    return 0;
  }
  // There should never be stats to report once stats are shut down. Can't
  // assert that before the checks above, as there is an unconditional
  // pgstat_report_stat() call in pgstat_shutdown_hook() - which at least
  // the process that ran pgstat_before_server_shutdown() will still call.
  if (force) {
    // Stats reports are forced either when it's been too long since stats
    // have been reported or in processes that force stats reporting to
    // happen at specific points (including shutdown). In the former case
    // the transaction stop time might be quite old, in the latter it
    // would never get cleared.
    now = GetCurrentTimestamp();
  } else {
    now = GetCurrentTransactionStopTimestamp();
    if (pgstat_report_stat$pending_since > 0n && TimestampDifferenceExceeds(pgstat_report_stat$pending_since, now, PGSTAT_MAX_INTERVAL)) {
      // don't keep pending updates longer than PGSTAT_MAX_INTERVAL
      force = true;
    } else if (pgstat_report_stat$last_flush > 0n && !TimestampDifferenceExceeds(pgstat_report_stat$last_flush, now, PGSTAT_MIN_INTERVAL)) {
      // don't flush too frequently
      if (pgstat_report_stat$pending_since === 0n) {
        pgstat_report_stat$pending_since = now;
      }
      return PGSTAT_IDLE_INTERVAL;
    }
  }
  pgstat_update_dbstats(now);
  // don't wait for lock acquisition when !force
  nowait = !force;
  partial_flush = false;
  // flush of variable-numbered stats tracked in pending entries list
  partial_flush = (+partial_flush | +pgstat_flush_pending_entries(nowait)) !== 0;
  // flush of other stats kinds
  if (pgstat_report_fixed) {
    for (let kind: number = PGSTAT_KIND_MIN; kind <= PGSTAT_KIND_MAX; kind++) {
      const kind_info: PgStat_KindInfo = pgstat_get_kind_info(kind);
      if (kind_info === null) {
        continue;
      }
      if (kind_info.flush_static_cb === null) {
        continue;
      }
      partial_flush = (+partial_flush | +kind_info.flush_static_cb(nowait)) !== 0;
    }
  }
  pgstat_report_stat$last_flush = now;
  // If some of the pending stats could not be flushed due to lock
  // contention, let the caller know when to retry.
  if (partial_flush) {
    // force should have prevented us from getting here
    // remember since when stats have been pending
    if (pgstat_report_stat$pending_since === 0n) {
      pgstat_report_stat$pending_since = now;
    }
    return PGSTAT_IDLE_INTERVAL;
  }
  pgstat_report_stat$pending_since = 0n;
  pgstat_report_fixed = false;
  return 0;
}

/**
 * Force locally pending stats to be flushed during the next
 * pgstat_report_stat() call. This is useful for writing tests.
 */
export function pgstat_force_next_flush(): void {
  pgStatForceNextFlush = true;
}

/** Only for use by pgstat_reset_counters() */
export function match_db_entries(entry: PgStatShared_HashEntry, match_data: Datum): boolean {
  return entry.$m.getU32(entry.$o + 4 /* key.dboid */) === MyDatabaseId;
}

/**
 * Reset counters for our database.
 *
 * Permission checking for this function is managed through the normal
 * GRANT system.
 */
export function pgstat_reset_counters(): void {
  const ts: TimestampTz = GetCurrentTimestamp();
  pgstat_reset_matching_entries(match_db_entries, ObjectIdGetDatum(MyDatabaseId), ts);
}

/**
 * Reset a single variable-numbered entry.
 *
 * If the stats kind is within a database, also reset the database's
 * stat_reset_timestamp.
 *
 * Permission checking for this function is managed through the normal
 * GRANT system.
 */
export function pgstat_reset(kind: number, dboid: Oid, objid: bigint): void {
  const kind_info: PgStat_KindInfo = pgstat_get_kind_info(kind);
  const ts: TimestampTz = GetCurrentTimestamp();
  // not needed atm, and doesn't make sense with the current signature
  // reset the "single counter"
  pgstat_reset_entry(kind, dboid, objid, ts);
  if (!kind_info.accessed_across_databases) {
    pgstat_reset_database_timestamp(dboid, ts);
  }
}

/**
 * Reset stats for all entries of a kind.
 *
 * Permission checking for this function is managed through the normal
 * GRANT system.
 */
export function pgstat_reset_of_kind(kind: number): void {
  const kind_info: PgStat_KindInfo = pgstat_get_kind_info(kind);
  const ts: TimestampTz = GetCurrentTimestamp();
  if (kind_info.fixed_amount) {
    kind_info.reset_all_cb(ts);
  } else {
    pgstat_reset_entries_of_kind(kind, ts);
  }
}

// Fetching of stats

/**
 * Discard any data collected in the current transaction.  Any subsequent
 * request will cause new snapshots to be read.
 *
 * This is also invoked during transaction commit or abort to discard
 * the no-longer-wanted snapshot.  Updates of stats_fetch_consistency can
 * cause this routine to be called.
 */
export function pgstat_clear_snapshot(): void {
  fillAs(pgStatLocal.snapshot.fixed_valid, "bool", 0, 14);
  fillAs(pgStatLocal.snapshot.custom_valid, "bool", 0, 9);
  pgStatLocal.snapshot.stats = null;
  pgStatLocal.snapshot.mode = PGSTAT_FETCH_CONSISTENCY_NONE;
  // Release memory, if any was allocated
  if (pgStatLocal.snapshot.context) {
    MemoryContextDelete(pgStatLocal.snapshot.context);
    // Reset variables
    pgStatLocal.snapshot.context = null;
  }
  // Historically the backend_status.c facilities lived in this file, and
  // were reset with the same function. For now keep it that way, and
  // forward the reset request.
  pgstat_clear_backend_activity_snapshot();
  // Reset this flag, as it may be possible that a cleanup was forced.
  force_stats_snapshot_clear = false;
}

export function pgstat_fetch_entry(kind: number, dboid: Oid, objid: bigint, may_free: Arr<boolean>): any {
  let entry_ref: PgStat_EntryRef = null;
  let stats_data: any = null;
  const kind_info: PgStat_KindInfo = pgstat_get_kind_info(kind);
  // should be called from backends
  // Initialize *may_free to false.  We'll change it to true later if we end
  // up allocating the result in the caller's context and not caching it.
  if (may_free) {
    may_free[0] = false;
  }
  pgstat_prep_snapshot();
  const key = PgStat_HashKey.alloc();
  key.kind = kind;
  key.dboid = dboid;
  key.objid = objid;
  // if we need to build a full snapshot, do so
  if (pgstat_fetch_consistency === PGSTAT_FETCH_CONSISTENCY_SNAPSHOT) {
    pgstat_build_snapshot();
  }
  // if caching is desired, look up in cache
  if (pgstat_fetch_consistency > PGSTAT_FETCH_CONSISTENCY_NONE) {
    let entry: PgStat_SnapshotEntry = null;
    entry = pgstat_snapshot_lookup(pgStatLocal.snapshot.stats, setPlain(PgStat_HashKey.alloc(), key, 16));
    if (entry) {
      return entry.data;
    }
    // If we built a full snapshot and the key is not in
    // pgStatLocal.snapshot.stats, there are no matching stats.
    if (pgstat_fetch_consistency === PGSTAT_FETCH_CONSISTENCY_SNAPSHOT) {
      return null;
    }
  }
  pgStatLocal.snapshot.mode = pgstat_fetch_consistency >>> 0;
  entry_ref = pgstat_get_entry_ref(kind, dboid, objid, false, null);
  if (entry_ref === null || entry_ref.shared_entry.dropped) {
    // create empty entry when using PGSTAT_FETCH_CONSISTENCY_CACHE
    if (pgstat_fetch_consistency === PGSTAT_FETCH_CONSISTENCY_CACHE) {
      let entry: PgStat_SnapshotEntry = null;
      const found = [false];
      entry = pgstat_snapshot_insert(pgStatLocal.snapshot.stats, setPlain(PgStat_HashKey.alloc(), key, 16), found);
      entry.data = null;
    }
    return null;
  }
  // Allocate in caller's context for PGSTAT_FETCH_CONSISTENCY_NONE,
  // otherwise we could quickly end up with a fair bit of memory used due to
  // repeated accesses.
  if (pgstat_fetch_consistency === PGSTAT_FETCH_CONSISTENCY_NONE) {
    stats_data = palloc(kind_info.shared_data_len);
    // Since we allocated the result in the caller's context and aren't
    // caching it, the caller can safely pfree() it.
    if (may_free) {
      may_free[0] = true;
    }
  } else {
    stats_data = MemoryContextAlloc(pgStatLocal.snapshot.context, kind_info.shared_data_len);
  }
  pgstat_lock_entry_shared(entry_ref, false);
  copyAs(stats_data, "any", pgstat_get_entry_data(kind, entry_ref.shared_stats), "any", kind_info.shared_data_len);
  pgstat_unlock_entry(entry_ref);
  if (pgstat_fetch_consistency > PGSTAT_FETCH_CONSISTENCY_NONE) {
    let entry: PgStat_SnapshotEntry = null;
    const found = [false];
    entry = pgstat_snapshot_insert(pgStatLocal.snapshot.stats, setPlain(PgStat_HashKey.alloc(), key, 16), found);
    entry.data = stats_data;
  }
  return stats_data;
}

/**
 * If a stats snapshot has been taken, return the timestamp at which that was
 * done, and set *have_snapshot to true. Otherwise *have_snapshot is set to
 * false.
 */
export function pgstat_get_stat_snapshot_timestamp(have_snapshot: Arr<boolean>): TimestampTz {
  if (force_stats_snapshot_clear) {
    pgstat_clear_snapshot();
  }
  if (pgStatLocal.snapshot.mode === PGSTAT_FETCH_CONSISTENCY_SNAPSHOT) {
    have_snapshot[0] = true;
    return pgStatLocal.snapshot.snapshot_timestamp;
  }
  have_snapshot[0] = false;
  return 0n;
}

export function pgstat_have_entry(kind: number, dboid: Oid, objid: bigint): boolean {
  // fixed-numbered stats always exist
  if (pgstat_get_kind_info(kind).fixed_amount) {
    return true;
  }
  return pgstat_get_entry_ref(kind, dboid, objid, false, null) !== null;
}

/**
 * Ensure snapshot for fixed-numbered 'kind' exists.
 *
 * Typically used by the pgstat_fetch_* functions for a kind of stats, before
 * massaging the data into the desired format.
 */
export function pgstat_snapshot_fixed(kind: number): void {
  if (force_stats_snapshot_clear) {
    pgstat_clear_snapshot();
  }
  if (pgstat_fetch_consistency === PGSTAT_FETCH_CONSISTENCY_SNAPSHOT) {
    pgstat_build_snapshot();
  } else {
    pgstat_build_snapshot_fixed(kind);
  }
  if (pgstat_is_kind_builtin(kind)) {
  } else if (pgstat_is_kind_custom(kind)) {
  }
}

export function pgstat_init_snapshot_fixed(): void {
  // Initialize fixed-numbered statistics data in snapshots, only for custom
  // stats kinds.
  for (let kind: number = PGSTAT_KIND_CUSTOM_MIN; kind <= PGSTAT_KIND_CUSTOM_MAX; kind++) {
    const kind_info: PgStat_KindInfo = pgstat_get_kind_info(kind);
    if (kind_info === null || !kind_info.fixed_amount) {
      continue;
    }
    pgStatLocal.snapshot.custom_data[(kind - PGSTAT_KIND_CUSTOM_MIN) >>> 0] = MemoryContextAlloc(TopMemoryContext, kind_info.shared_data_len);
  }
}

export function pgstat_prep_snapshot(): void {
  if (force_stats_snapshot_clear) {
    pgstat_clear_snapshot();
  }
  if (pgstat_fetch_consistency === PGSTAT_FETCH_CONSISTENCY_NONE || pgStatLocal.snapshot.stats !== null) {
    return;
  }
  if (pgStatLocal.snapshot.context === null) {
    pgStatLocal.snapshot.context = AllocSetContextCreateInternal(TopMemoryContext, $("PgStat Snapshot"), 0, 1024, 8192);
  }
  pgStatLocal.snapshot.stats = pgstat_snapshot_create(pgStatLocal.snapshot.context, PGSTAT_SNAPSHOT_HASH_SIZE, null);
}

export function pgstat_build_snapshot(): void {
  let p: PgStatShared_HashEntry = null;
  // should only be called when we need a snapshot
  // snapshot already built
  if (pgStatLocal.snapshot.mode === PGSTAT_FETCH_CONSISTENCY_SNAPSHOT) {
    return;
  }
  pgstat_prep_snapshot();
  pgStatLocal.snapshot.snapshot_timestamp = GetCurrentTimestamp();
  const hstat = new dshash_seq_status();
  // Snapshot all variable stats.
  dshash_seq_init(hstat, pgStatLocal.shared_hash, false);
  while ((p = PgStatShared_HashEntry.of(dshash_seq_next(hstat))) !== null) {
    const kind: number = p.$m.getU32(p.$o /* key.kind */);
    const kind_info: PgStat_KindInfo = pgstat_get_kind_info(kind);
    const found = [false];
    let entry: PgStat_SnapshotEntry = null;
    let stats_data: PgStatShared_Common = null;
    // Check if the stats object should be included in the snapshot.
    // Unless the stats kind can be accessed from all databases (e.g.,
    // database stats themselves), we only include stats for the current
    // database or objects not associated with a database (e.g. shared
    // relations).
    if (p.$m.getU32(p.$o + 4 /* key.dboid */) !== MyDatabaseId && p.$m.getU32(p.$o + 4 /* key.dboid */) !== InvalidOid && !kind_info.accessed_across_databases) {
      continue;
    }
    if (p.dropped) {
      continue;
    }
    stats_data = PgStatShared_Common.of(dsa_get_address(pgStatLocal.dsa, p.body));
    entry = pgstat_snapshot_insert(pgStatLocal.snapshot.stats, setPlain(PgStat_HashKey.alloc(), p, 16), found);
    entry.data = MemoryContextAlloc(pgStatLocal.snapshot.context, pgstat_get_entry_len(kind));
    // Acquire the LWLock directly instead of using
    // pg_stat_lock_entry_shared() which requires a reference.
    LWLockAcquire(stats_data.lock, LW_SHARED);
    copyAs(entry.data, "any", pgstat_get_entry_data(kind, stats_data), "any", pgstat_get_entry_len(kind));
    LWLockRelease(stats_data.lock);
  }
  dshash_seq_term(hstat);
  // Build snapshot of all fixed-numbered stats.
  for (let kind: number = PGSTAT_KIND_MIN; kind <= PGSTAT_KIND_MAX; kind++) {
    const kind_info: PgStat_KindInfo = pgstat_get_kind_info(kind);
    if (kind_info === null) {
      continue;
    }
    if (!kind_info.fixed_amount) {
      continue;
    }
    pgstat_build_snapshot_fixed(kind);
  }
  pgStatLocal.snapshot.mode = PGSTAT_FETCH_CONSISTENCY_SNAPSHOT;
}

export function pgstat_build_snapshot_fixed(kind: number): void {
  const kind_info: PgStat_KindInfo = pgstat_get_kind_info(kind);
  let idx: number = 0;
  let valid: Arr<boolean> = null;
  // Position in fixed_valid or custom_valid
  if (pgstat_is_kind_builtin(kind)) {
    idx = kind | 0;
    valid = pgStatLocal.snapshot.fixed_valid;
  } else {
    idx = (kind - PGSTAT_KIND_CUSTOM_MIN) >>> 0 | 0;
    valid = pgStatLocal.snapshot.custom_valid;
  }
  if (pgstat_fetch_consistency === PGSTAT_FETCH_CONSISTENCY_NONE) {
    // rebuild every time
    valid[idx] = false;
  } else if (valid[idx]) {
    // in snapshot mode we shouldn't get called again
    return;
  }
  kind_info.snapshot_cb();
  valid[idx] = true;
}

// Backend-local pending stats infrastructure

/**
 * Returns the appropriate PgStat_EntryRef, preparing it to receive pending
 * stats if not already done.
 *
 * If created_entry is non-NULL, it'll be set to true if the entry is newly
 * created, false otherwise.
 */
export function pgstat_prep_pending_entry(kind: number, dboid: Oid, objid: bigint, created_entry: Arr<boolean>): PgStat_EntryRef {
  let entry_ref: PgStat_EntryRef = null;
  // need to be able to flush out
  if (pgStatPendingContext === null) {
    pgStatPendingContext = AllocSetContextCreateInternal(TopMemoryContext, $("PgStat Pending"), 0, 1024, 8192);
  }
  entry_ref = pgstat_get_entry_ref(kind, dboid, objid, true, created_entry);
  if (entry_ref.pending === null) {
    const entrysize: number = pgstat_get_kind_info(kind).pending_size;
    entry_ref.pending = kind === PGSTAT_KIND_RELATION ? new PgStat_TableStatus() : MemoryContextAllocZero(pgStatPendingContext, entrysize);
    dlist_push_tail(pgStatPending, entry_ref.pending_node);
  }
  return entry_ref;
}

/**
 * Return an existing stats entry, or NULL.
 *
 * This should only be used for helper function for pgstatfuncs.c - outside of
 * that it shouldn't be needed.
 */
export function pgstat_fetch_pending_entry(kind: number, dboid: Oid, objid: bigint): PgStat_EntryRef {
  let entry_ref: PgStat_EntryRef = null;
  entry_ref = pgstat_get_entry_ref(kind, dboid, objid, false, null);
  if (entry_ref === null || entry_ref.pending === null) {
    return null;
  }
  return entry_ref;
}

export function pgstat_delete_pending_entry(entry_ref: PgStat_EntryRef): void {
  const kind: number = entry_ref.shared_entry.kind;
  const kind_info: PgStat_KindInfo = pgstat_get_kind_info(kind);
  const pending_data: any = entry_ref.pending;
  // !fixed_amount stats should be handled explicitly
  if (kind_info.delete_pending_cb) {
    kind_info.delete_pending_cb(entry_ref);
  }
  pfree(pending_data);
  entry_ref.pending = null;
  dlist_delete(entry_ref.pending_node);
}

/** Flush out pending variable-numbered stats. */
export function pgstat_flush_pending_entries(nowait: boolean): boolean {
  let have_pending: boolean = false;
  let cur: dlist_node = null;
  // Need to be a bit careful iterating over the list of pending entries.
  // Processing a pending entry may queue further pending entries to the end
  // of the list that we want to process, so a simple iteration won't do.
  // Further complicating matters is that we want to delete the current
  // entry in each iteration from the list if we flushed successfully.
  //
  // So we just keep track of the next pointer in each loop iteration.
  if (!dlist_is_empty(pgStatPending)) {
    cur = dlist_head_node(pgStatPending);
  }
  while (cur) {
    const entry_ref: PgStat_EntryRef = containerOf(cur, PgStat_EntryRef, 32);
    const key = setPlain(PgStat_HashKey.alloc(), entry_ref.shared_entry, 16);
    const kind: number = key.kind;
    const kind_info: PgStat_KindInfo = pgstat_get_kind_info(kind);
    let did_flush: boolean = false;
    let next: dlist_node = null;
    // flush the stats, if possible
    did_flush = kind_info.flush_pending_cb(entry_ref, nowait);
    // determine next entry, before deleting the pending entry
    if (dlist_has_next(pgStatPending, cur)) {
      next = dlist_next_node(pgStatPending, cur);
    } else {
      next = null;
    }
    // if successfully flushed, remove entry
    if (did_flush) {
      pgstat_delete_pending_entry(entry_ref);
    } else {
      have_pending = true;
    }
    cur = next;
  }
  return have_pending;
}

/** Helper / infrastructure functions */
export function pgstat_get_kind_from_str(kind_str: Ptr): number {
  for (let kind: number = PGSTAT_KIND_BUILTIN_MIN; kind <= PGSTAT_KIND_BUILTIN_MAX; kind++) {
    if (pg_strcasecmp(kind_str, pgstat_kind_builtin_infos[kind].name) === 0) {
      return kind;
    }
  }
  // Check the custom set of cumulative stats
  if (pgstat_kind_custom_infos) {
    for (let kind: number = PGSTAT_KIND_CUSTOM_MIN; kind <= PGSTAT_KIND_CUSTOM_MAX; kind++) {
      const idx: number = (kind - PGSTAT_KIND_CUSTOM_MIN) >>> 0;
      if (pgstat_kind_custom_infos[idx] !== null && pg_strcasecmp(kind_str, pgstat_kind_custom_infos[idx].name) === 0) {
        return kind;
      }
    }
  }
  throw ereport(21, $c, 1467, 'pgstat_get_kind_from_str')(errcode(50856066), errmsg("invalid statistics kind: \"%s\"", kind_str));
  return PGSTAT_KIND_INVALID; // avoid compiler warnings
}

export function pgstat_is_kind_valid(kind: number): boolean {
  return pgstat_is_kind_builtin(kind) || pgstat_is_kind_custom(kind);
}

export function pgstat_get_kind_info(kind: number): PgStat_KindInfo {
  if (pgstat_is_kind_builtin(kind)) {
    return pgstat_kind_builtin_infos[kind];
  }
  if (pgstat_is_kind_custom(kind)) {
    const idx: number = (kind - PGSTAT_KIND_CUSTOM_MIN) >>> 0;
    if (pgstat_kind_custom_infos === null || pgstat_kind_custom_infos[idx] === null) {
      return null;
    }
    return pgstat_kind_custom_infos[idx];
  }
  return null;
}

/**
 * Register a new stats kind.
 *
 * PgStat_Kinds must be globally unique across all extensions. Refer
 * to https://wiki.postgresql.org/wiki/CustomCumulativeStats to reserve a
 * unique ID for your extension, to avoid conflicts with other extension
 * developers. During development, use PGSTAT_KIND_EXPERIMENTAL to avoid
 * needlessly reserving a new ID.
 */
export function pgstat_register_kind(kind: number, kind_info: PgStat_KindInfo): void {
  const idx: number = (kind - PGSTAT_KIND_CUSTOM_MIN) >>> 0;
  if (kind_info.name === null || strlen(kind_info.name) === 0) {
    throw ereport(21, $c, 1513, 'pgstat_register_kind')(errmsg("custom cumulative statistics name is invalid"), errhint("Provide a non-empty name for the custom cumulative statistics."));
  }
  if (!pgstat_is_kind_custom(kind)) {
    throw ereport(21, $c, 1518, 'pgstat_register_kind')(errmsg("custom cumulative statistics ID %u is out of range", kind), errhint("Provide a custom cumulative statistics ID between %u and %u.", 24, 32));
  }
  if (!process_shared_preload_libraries_in_progress) {
    throw ereport(21, $c, 1523, 'pgstat_register_kind')(errmsg("failed to register custom cumulative statistics \"%s\" with ID %u", kind_info.name, kind), errdetail("Custom cumulative statistics must be registered while initializing modules in \"shared_preload_libraries\"."));
  }
  // Check some data for fixed-numbered stats.
  if (kind_info.fixed_amount) {
    if (kind_info.shared_size === 0) {
      throw ereport(21, $c, 1533, 'pgstat_register_kind')(errmsg("custom cumulative statistics property is invalid"), errhint("Custom cumulative statistics require a shared memory size for fixed-numbered objects."));
    }
    if (kind_info.track_entry_count) {
      throw ereport(21, $c, 1537, 'pgstat_register_kind')(errmsg("custom cumulative statistics property is invalid"), errhint("Custom cumulative statistics cannot use entry count tracking for fixed-numbered objects."));
    }
  }
  // If pgstat_kind_custom_infos is not available yet, allocate it.
  if (pgstat_kind_custom_infos === null) {
    pgstat_kind_custom_infos = newArray(PGSTAT_KIND_CUSTOM_SIZE, null);
  }
  if (pgstat_kind_custom_infos[idx] !== null && pgstat_kind_custom_infos[idx].name !== null) {
    throw ereport(21, $c, 1554, 'pgstat_register_kind')(errmsg("failed to register custom cumulative statistics \"%s\" with ID %u", kind_info.name, kind), errdetail("Custom cumulative statistics \"%s\" already registered with the same ID.", pgstat_kind_custom_infos[idx].name));
  }
  // check for existing custom stats with the same name
  for (let existing_kind: number = PGSTAT_KIND_CUSTOM_MIN; existing_kind <= PGSTAT_KIND_CUSTOM_MAX; existing_kind++) {
    const existing_idx: number = (existing_kind - PGSTAT_KIND_CUSTOM_MIN) >>> 0;
    if (pgstat_kind_custom_infos[existing_idx] === null) {
      continue;
    }
    if (pg_strcasecmp(pgstat_kind_custom_infos[existing_idx].name, kind_info.name) === 0) {
      throw ereport(21, $c, 1567, 'pgstat_register_kind')(errmsg("failed to register custom cumulative statistics \"%s\" with ID %u", kind_info.name, kind), errdetail("Existing cumulative statistics with ID %u has the same name.", existing_kind));
    }
  }
  // Register it
  pgstat_kind_custom_infos[idx] = kind_info;
  ereport(15, $c, 1574, 'pgstat_register_kind')?.(errmsg("registered custom cumulative statistics \"%s\" with ID %u", kind_info.name, kind));
}

// Stats should only be reported after pgstat_initialize() and before
// pgstat_shutdown(). This check is put in a few central places to catch
// violations of this rule more easily.

// reading and writing of on-disk stats file

/** helpers for pgstat_write_statsfile() */
export function write_chunk(fpout: FILE, ptr: any, len: number): void {
  let rc: number = 0;
  rc = fwrite(ptr, len, 1, fpout) | 0;
  // we'll check for errors with ferror once at the end
}

/**
 * This function is called in the last process that is accessing the shared
 * stats so locking is not required.
 */
export function pgstat_write_statsfile(): void {
  let fpout: FILE = null;
  const format_id = scalarBox("i32", 0);
  const tmpfile: Ptr = $("pg_stat/pgstat.tmp");
  const statfile: Ptr = $("pg_stat/pgstat.stat");
  let ps: PgStatShared_HashEntry = null;
  let status: PgStat_StatsFileOp = STATS_WRITE;
  // should be called only by the checkpointer or single user mode
  // we're shutting down, so it's ok to just override this
  pgstat_fetch_consistency = PGSTAT_FETCH_CONSISTENCY_NONE;
  elog(13, $c, 1636, 'pgstat_write_statsfile')?.("writing stats file \"%s\"", statfile);
  // Open the statistics temp file to write out the current values.
  fpout = AllocateFile(tmpfile, $("w"));
  if (fpout === null) {
    ereport(15, $c, 1644, 'pgstat_write_statsfile')?.(errcode_for_file_access(), errmsg("could not open temporary statistics file \"%s\": %m", tmpfile));
    return;
  }
  // Write the file header --- currently just a format ID.
  format_id[0] = PGSTAT_FILE_FORMAT_ID;
  write_chunk(fpout, typed(format_id, "i32"), 4);
  // Write various stats structs for fixed number of objects
  for (let kind = scalarBox("u32", PGSTAT_KIND_MIN); kind[0] <= PGSTAT_KIND_MAX; kind[0]++) {
    let ptr: Ptr = null;
    const info: PgStat_KindInfo = pgstat_get_kind_info(kind[0]);
    if (info === null || !info.fixed_amount) {
      continue;
    }
    if (pgstat_is_kind_builtin(kind[0])) {
    }
    // skip if no need to write to file
    if (!info.write_to_file) {
      continue;
    }
    pgstat_build_snapshot_fixed(kind[0]);
    if (pgstat_is_kind_builtin(kind[0])) {
      ptr = memberAt(pgStatLocal.snapshot, info.snapshot_ctl_off);
    } else {
      ptr = pgStatLocal.snapshot.custom_data[(kind[0] - PGSTAT_KIND_CUSTOM_MIN) >>> 0];
    }
    fputc(PGSTAT_FILE_ENTRY_FIXED, fpout);
    write_chunk(fpout, typed(kind, "u32"), 4);
    write_chunk(fpout, ptr, info.shared_data_len);
  }
  const hstat = new dshash_seq_status();
  // Walk through the stats entries
  dshash_seq_init(hstat, pgStatLocal.shared_hash, false);
  while ((ps = PgStatShared_HashEntry.of(dshash_seq_next(hstat))) !== null) {
    let shstats: PgStatShared_Common = null;
    let kind_info: PgStat_KindInfo = null;
    CHECK_FOR_INTERRUPTS();
    // We should not see any "dropped" entries when writing the stats
    // file, as all backends and auxiliary processes should have cleaned
    // up their references before they terminated.
    //
    // However, since we are already shutting down, it is not worth
    // crashing the server over any potential cleanup issues, so we simply
    // skip such entries if encountered.
    if (ps.dropped) {
      continue;
    }
    // This discards data related to custom stats kinds that are unknown
    // to this process.
    if (!pgstat_is_kind_valid(ps.$m.getU32(ps.$o /* key.kind */))) {
      elog(19, $c, 1714, 'pgstat_write_statsfile')?.("found unknown stats entry %u/%u/%lu", ps.$m.getU32(ps.$o /* key.kind */), ps.$m.getU32(ps.$o + 4 /* key.dboid */), ps.$m.getU64(ps.$o + 8 /* key.objid */));
      continue;
    }
    shstats = PgStatShared_Common.of(dsa_get_address(pgStatLocal.dsa, ps.body));
    kind_info = pgstat_get_kind_info(ps.$m.getU32(ps.$o /* key.kind */));
    // if not dropped the valid-entry refcount should exist
    // skip if no need to write to file
    if (!kind_info.write_to_file) {
      continue;
    }
    if (kind_info.to_serialized_name === null) {
      // normal stats entry, identified by PgStat_HashKey
      fputc(PGSTAT_FILE_ENTRY_HASH, fpout);
      write_chunk(fpout, ps, PgStat_HashKey.$size);
    } else {
      // stats entry identified by name on disk (e.g. slots)
      const name = NameData.alloc();
      kind_info.to_serialized_name(ps, shstats, name);
      fputc(PGSTAT_FILE_ENTRY_NAME, fpout);
      write_chunk(fpout, refAt(ps, 0, "u32"), 4);
      write_chunk(fpout, name, NameData.$size);
    }
    // Write except the header part of the entry
    write_chunk(fpout, pgstat_get_entry_data(ps.$m.getU32(ps.$o /* key.kind */), shstats), pgstat_get_entry_len(ps.$m.getU32(ps.$o /* key.kind */)));
    // Write more data for the entry, if required
    if (kind_info.to_serialized_data !== null && !kind_info.to_serialized_data(ps, shstats, fpout)) {
      status = STATS_DISCARD;
      break;
    }
  }
  dshash_seq_term(hstat);
  // No more output to be done. Close the temp file and replace the old
  // pgstat.stat with it.  The ferror() check replaces testing for error
  // after each individual fputc or fwrite (in write_chunk()) above.
  fputc(PGSTAT_FILE_ENTRY_END, fpout);
  if (status === STATS_DISCARD) {
    // A to_serialized_data callback failed.  DEBUG2 because the callback
    // already logged the reason.
    elog(13, $c, 1777, 'pgstat_write_statsfile')?.("discarding temporary statistics file \"%s\"", tmpfile);
    FreeFile(fpout);
    unlink(tmpfile);
  } else if (ferror(fpout)) {
    ereport(15, $c, 1783, 'pgstat_write_statsfile')?.(errcode_for_file_access(), errmsg("could not write temporary statistics file \"%s\": %m", tmpfile));
    FreeFile(fpout);
    unlink(tmpfile);
    status = STATS_DISCARD;
  } else if (FreeFile(fpout) < 0) {
    ereport(15, $c, 1793, 'pgstat_write_statsfile')?.(errcode_for_file_access(), errmsg("could not close temporary statistics file \"%s\": %m", tmpfile));
    unlink(tmpfile);
    status = STATS_DISCARD;
  } else if (durable_rename(tmpfile, statfile, LOG) < 0) {
    // durable_rename already emitted log message
    unlink(tmpfile);
    status = STATS_DISCARD;
  }
  // Finish callbacks, if required
  for (let kind: number = PGSTAT_KIND_MIN; kind <= PGSTAT_KIND_MAX; kind++) {
    const kind_info: PgStat_KindInfo = pgstat_get_kind_info(kind);
    if (kind_info !== null && kind_info.finish !== null) {
      kind_info.finish(status);
    }
  }
}

/** helpers for pgstat_read_statsfile() */
export function read_chunk(fpin: FILE, ptr: any, len: number): boolean {
  return fread(ptr, 1, len, fpin) === len;
}

/**
 * Reads in existing statistics file into memory.
 *
 * This function is called in the only process that is accessing the shared
 * stats so locking is not required.
 */
export function pgstat_read_statsfile(): void {
  let fpin: FILE = null;
  let format_id = scalarBox("i32", 0);
  let found = [false];
  let status: PgStat_StatsFileOp = 0;
  let statfile: Ptr = null;
  let shmem: PgStat_ShmemControl = null;
  let $pc = 0;
  jump: for (;;) {
    switch ($pc) {
      case 0:
        status = STATS_READ;
        statfile = $("pg_stat/pgstat.stat");
        shmem = pgStatLocal.shmem;
        // shouldn't be called from postmaster
        elog(13, $c, 1843, 'pgstat_read_statsfile')?.("reading stats file \"%s\"", statfile);
        // Try to open the stats file. If it doesn't exist, the backends simply
        // returns zero for anything and statistics simply starts from scratch
        // with empty counters.
        //
        // ENOENT is a possibility if stats collection was previously disabled or
        // has not yet written the stats file for the first time.  Any other
        // failure condition is suspicious.
        if ((fpin = AllocateFile(statfile, $("r"))) === null) {
          if (errno !== ENOENT) {
            ereport(15, $c, 1857, 'pgstat_read_statsfile')?.(errcode_for_file_access(), errmsg("could not open statistics file \"%s\": %m", statfile));
          }
          pgstat_reset_after_failure();
          status = STATS_DISCARD;
          { $pc = 2; continue jump; }
        }
        // Verify it's of the expected format.
        if (!read_chunk(fpin, typed(format_id, "i32"), 4)) {
          elog(19, $c, 1871, 'pgstat_read_statsfile')?.("could not read format ID");
          { $pc = 3; continue jump; }
        }
        if (format_id[0] !== PGSTAT_FILE_FORMAT_ID) {
          elog(19, $c, 1877, 'pgstat_read_statsfile')?.("found incorrect format ID %d (expected %d)", format_id[0], 0x1a5bcbc);
          { $pc = 3; continue jump; }
        }
        // We found an existing statistics file. Read it and put all the stats
        // data into place.
        for (;;) {
          const t: number = fgetc(fpin);
          switch (t) {
            case PGSTAT_FILE_ENTRY_FIXED:
              {
                const kind = scalarBox("u32", 0);
                let info: PgStat_KindInfo = null;
                let ptr: Ptr = null;
                // entry for fixed-numbered stats
                if (!read_chunk(fpin, typed(kind, "u32"), 4)) {
                  elog(19, $c, 1901, 'pgstat_read_statsfile')?.("could not read stats kind for entry of type %c", t);
                  { $pc = 3; continue jump; }
                }
                if (!pgstat_is_kind_valid(kind[0])) {
                  elog(19, $c, 1907, 'pgstat_read_statsfile')?.("invalid stats kind %u for entry of type %c", kind[0], t);
                  { $pc = 3; continue jump; }
                }
                info = pgstat_get_kind_info(kind[0]);
                if (info === null) {
                  elog(19, $c, 1915, 'pgstat_read_statsfile')?.("could not find information of kind %u for entry of type %c", kind[0], t);
                  { $pc = 3; continue jump; }
                }
                if (!info.fixed_amount) {
                  elog(19, $c, 1922, 'pgstat_read_statsfile')?.("invalid fixed_amount in stats kind %u for entry of type %c", kind[0], t);
                  { $pc = 3; continue jump; }
                }
                // Load back stats into shared memory
                if (pgstat_is_kind_builtin(kind[0])) {
                  ptr = shmem.$add(info.shared_ctl_off + info.shared_data_off);
                } else {
                  const idx: number = (kind[0] - PGSTAT_KIND_CUSTOM_MIN) >>> 0 | 0;
                  ptr = shmem.custom_data[idx].$add(info.shared_data_off);
                }
                if (!read_chunk(fpin, ptr, info.shared_data_len)) {
                  elog(19, $c, 1941, 'pgstat_read_statsfile')?.("could not read data of stats kind %u for entry of type %c with size %u", kind[0], t, info.shared_data_len);
                  { $pc = 3; continue jump; }
                }
                break;
              }
            case PGSTAT_FILE_ENTRY_HASH:
            case PGSTAT_FILE_ENTRY_NAME:
              {
                let p: PgStatShared_HashEntry = null;
                let header: PgStatShared_Common = null;
                let kind_info: PgStat_KindInfo = null;
                CHECK_FOR_INTERRUPTS();
                const key = PgStat_HashKey.alloc();
                if (t === PGSTAT_FILE_ENTRY_HASH) {
                  // normal stats entry, identified by PgStat_HashKey
                  if (!read_chunk(fpin, key, PgStat_HashKey.$size)) {
                    elog(19, $c, 1963, 'pgstat_read_statsfile')?.("could not read key for entry of type %c", t);
                    { $pc = 3; continue jump; }
                  }
                  if (!pgstat_is_kind_valid(key.kind)) {
                    elog(19, $c, 1969, 'pgstat_read_statsfile')?.("invalid stats kind for entry %u/%u/%lu of type %c", key.kind, key.dboid, key.objid, t);
                    { $pc = 3; continue jump; }
                  }
                  kind_info = pgstat_get_kind_info(key.kind);
                  if (kind_info === null) {
                    elog(19, $c, 1978, 'pgstat_read_statsfile')?.("could not find information of kind for entry %u/%u/%lu of type %c", key.kind, key.dboid, key.objid, t);
                    { $pc = 3; continue jump; }
                  }
                } else {
                  // stats entry identified by name on disk (e.g. slots)
                  const kind = scalarBox("u32", 0);
                  if (!read_chunk(fpin, typed(kind, "u32"), 4)) {
                    elog(19, $c, 1992, 'pgstat_read_statsfile')?.("could not read stats kind for entry of type %c", t);
                    { $pc = 3; continue jump; }
                  }
                  const name = NameData.alloc();
                  if (!read_chunk(fpin, name, NameData.$size)) {
                    elog(19, $c, 1997, 'pgstat_read_statsfile')?.("could not read name of stats kind %u for entry of type %c", kind[0], t);
                    { $pc = 3; continue jump; }
                  }
                  if (!pgstat_is_kind_valid(kind[0])) {
                    elog(19, $c, 2003, 'pgstat_read_statsfile')?.("invalid stats kind %u for entry of type %c", kind[0], t);
                    { $pc = 3; continue jump; }
                  }
                  kind_info = pgstat_get_kind_info(kind[0]);
                  if (kind_info === null) {
                    elog(19, $c, 2011, 'pgstat_read_statsfile')?.("could not find information of kind %u for entry of type %c", kind[0], t);
                    { $pc = 3; continue jump; }
                  }
                  if (kind_info.from_serialized_name === null) {
                    elog(19, $c, 2018, 'pgstat_read_statsfile')?.("invalid from_serialized_name in stats kind %u for entry of type %c", kind[0], t);
                    { $pc = 3; continue jump; }
                  }
                  if (!kind_info.from_serialized_name(name, key)) {
                    // skip over data for entry we don't care about
                    if (fseek(fpin, pgstat_get_entry_len(kind[0]), SEEK_CUR) !== 0) {
                      elog(19, $c, 2028, 'pgstat_read_statsfile')?.("could not seek \"%s\" of stats kind %u for entry of type %c", name.data, kind[0], t);
                      { $pc = 3; continue jump; }
                    }
                    continue;
                  }
                }
                // This intentionally doesn't use pgstat_get_entry_ref() -
                // putting all stats into checkpointer's
                // pgStatEntryRefHash would be wasted effort and memory.
                p = PgStatShared_HashEntry.of(dshash_find_or_insert_extended(pgStatLocal.shared_hash, key, found, 0));
                // don't allow duplicate entries
                if (found[0]) {
                  dshash_release_lock(pgStatLocal.shared_hash, p);
                  elog(19, $c, 2050, 'pgstat_read_statsfile')?.("found duplicate stats entry %u/%u/%lu of type %c", key.kind, key.dboid, key.objid, t);
                  { $pc = 3; continue jump; }
                }
                header = pgstat_init_entry(key.kind, p);
                dshash_release_lock(pgStatLocal.shared_hash, p);
                if (header === null) {
                  // It would be tempting to switch this ERROR to a
                  // WARNING, but it would mean that all the statistics
                  // are discarded when the environment fails on OOM.
                  throw elog(21, $c, 2065, 'pgstat_read_statsfile')("could not allocate entry %u/%u/%lu of type %c", key.kind, key.dboid, key.objid, t);
                }
                if (!read_chunk(fpin, pgstat_get_entry_data(key.kind, header), pgstat_get_entry_len(key.kind))) {
                  elog(19, $c, 2074, 'pgstat_read_statsfile')?.("could not read data for entry %u/%u/%lu of type %c", key.kind, key.dboid, key.objid, t);
                  { $pc = 3; continue jump; }
                }
                // read more data for the entry, if required
                if (kind_info.from_serialized_data) {
                  if (!kind_info.from_serialized_data(key, header, fpin)) {
                    elog(19, $c, 2085, 'pgstat_read_statsfile')?.("could not read auxiliary data for entry %u/%u/%lu of type %c", key.kind, key.dboid, key.objid, t);
                    { $pc = 3; continue jump; }
                  }
                }
                break;
              }
            case PGSTAT_FILE_ENTRY_END:
              // check that PGSTAT_FILE_ENTRY_END actually signals end of
              // file
              if (fgetc(fpin) !== -1) {
                elog(19, $c, 2102, 'pgstat_read_statsfile')?.("could not read end-of-file");
                { $pc = 3; continue jump; }
              }
              { $pc = 1; continue jump; }
            default:
              elog(19, $c, 2109, 'pgstat_read_statsfile')?.("could not read entry of type %c", t);
              { $pc = 3; continue jump; }
          }
        }
      case 1: // done
        // First, cleanup the main stats file
        FreeFile(fpin);
        elog(13, $c, 2118, 'pgstat_read_statsfile')?.("removing permanent stats file \"%s\"", statfile);
        unlink(statfile);
      case 2: // finish
        // Finish callbacks, if required
        for (let kind: number = PGSTAT_KIND_MIN; kind <= PGSTAT_KIND_MAX; kind++) {
          const kind_info: PgStat_KindInfo = pgstat_get_kind_info(kind);
          if (kind_info !== null && kind_info.finish !== null) {
            kind_info.finish(status);
          }
        }
        return;
      case 3: // error
        ereport(15, $c, 2134, 'pgstat_read_statsfile')?.(errmsg("corrupted statistics file \"%s\"", statfile));
        pgstat_reset_after_failure();
        status = STATS_DISCARD;
        { $pc = 1; continue jump; }
    }
  }
}

/**
 * Helper to reset / drop stats after a crash or after restoring stats from
 * disk failed, potentially after already loading parts.
 */
export function pgstat_reset_after_failure(): void {
  const ts: TimestampTz = GetCurrentTimestamp();
  // reset fixed-numbered stats
  for (let kind: number = PGSTAT_KIND_MIN; kind <= PGSTAT_KIND_MAX; kind++) {
    const kind_info: PgStat_KindInfo = pgstat_get_kind_info(kind);
    if (kind_info === null || !kind_info.fixed_amount) {
      continue;
    }
    kind_info.reset_all_cb(ts);
  }
  // and drop variable-numbered ones
  pgstat_drop_all_entries();
}

/** GUC assign_hook for stats_fetch_consistency. */
export function assign_stats_fetch_consistency(newval: number, extra: any): void {
  // Changing this value in a transaction may cause snapshot state
  // inconsistencies, so force a clear of the current snapshot on the next
  // snapshot build attempt.
  if (pgstat_fetch_consistency !== newval) {
    force_stats_snapshot_clear = true;
  }
}

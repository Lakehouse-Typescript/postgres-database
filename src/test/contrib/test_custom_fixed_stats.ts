// test_custom_fixed_stats.c
//   Test module for fixed-sized custom pgstats
//
// Copyright (c) 2025-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_custom_stats/test_custom_fixed_stats.c
import { heap_form_tuple } from '../../backend/access/common/heaptuple.ts';
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitEntry } from '../../backend/access/common/tupdesc.ts';
import { BlessTupleDesc } from '../../backend/executor/execTuples.ts';
import { LWLockAcquire, LWLockInitialize, LWLockRelease } from '../../backend/storage/lmgr/lwlock.ts';
import { pgstat_register_kind, pgstat_reset_of_kind, pgstat_snapshot_fixed } from '../../backend/utils/activity/pgstat.ts';
import { INT8OID, TIMESTAMPTZOID } from '../../include/catalog/pg_type_d.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { LWLock, LWTRANCHE_PGSTATS_DATA, LW_EXCLUSIVE, LW_SHARED } from '../../include/storage/lwlock.ts';
import { PgStat_KindInfo } from '../../include/utils/pgstat_internal.ts';
import { pgstat_begin_changecount_write, pgstat_copy_changecounted_stats, pgstat_end_changecount_write, pgstat_get_custom_shmem_data, pgstat_get_custom_snapshot_data } from '../../include/utils/pgstat_internal.inline.ts';
import { TimestampTzGetDatum } from '../../include/utils/timestamp.inline.ts';
import { $, Arr, Datum, Mem, Ptr, View, allocator, asView, bare, charArray, memcpy, newArray, padArray, refAt, reserve, reserved, sizeof, struct } from '../../runtime/c.ts';
import { Int64GetDatum } from '../../runtime/datum.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { TimestampTz } from '../../include/datatype/timestamp.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { PgStat_Counter } from '../../include/pgstat.ts';

export const PGSTAT_KIND_TEST_CUSTOM_FIXED_STATS = 26;

/** Fixed-amount custom statistics entry */
export class PgStat_StatCustomFixedEntry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** # of times update function called */
  get numcalls(): PgStat_Counter { return this.$m.getN64(this.$o); }
  set numcalls(v: PgStat_Counter) { this.$m.setN64(this.$o, v); }
  get stat_reset_timestamp(): TimestampTz { return this.$m.getI64(this.$o + 8); }
  set stat_reset_timestamp(v: TimestampTz) { this.$m.setI64(this.$o + 8, v); }
  static of(p: any): PgStat_StatCustomFixedEntry { return p === null || p.constructor === PgStat_StatCustomFixedEntry ? p : p.$m !== undefined ? new PgStat_StatCustomFixedEntry(p.$m, p.$o) : asView(PgStat_StatCustomFixedEntry, p); }
  static at(p: Ptr, i: number): PgStat_StatCustomFixedEntry { return new PgStat_StatCustomFixedEntry(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): PgStat_StatCustomFixedEntry { return new PgStat_StatCustomFixedEntry(p.$m, p.$o + n); }
  static alloc(n: number = 16): PgStat_StatCustomFixedEntry { const o = reserve(n); return new PgStat_StatCustomFixedEntry(reserved, o); }
  static palloc(n: number = 16): PgStat_StatCustomFixedEntry { const o = allocator.take(allocator.current(), n); return new PgStat_StatCustomFixedEntry(reserved, o); }
  static $size = 16;
}

export class PgStatShared_CustomFixedEntry extends bare(LWLock) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** for atomic reads */
  get changecount(): number { return this.$m.getU32(this.$o + 16); }
  set changecount(v: number) { this.$m.setU32(this.$o + 16, v); }
  /** current counters */
  get stats(): PgStat_StatCustomFixedEntry { return new PgStat_StatCustomFixedEntry(this.$m, this.$o + 24); }
  set stats(v: PgStat_StatCustomFixedEntry) { this.stats.$set(v); }
  /** reset baseline */
  get reset_offset(): PgStat_StatCustomFixedEntry { return new PgStat_StatCustomFixedEntry(this.$m, this.$o + 40); }
  set reset_offset(v: PgStat_StatCustomFixedEntry) { this.reset_offset.$set(v); }
  static of(p: any): PgStatShared_CustomFixedEntry { return p === null || p.constructor === PgStatShared_CustomFixedEntry ? p : p.$m !== undefined ? new PgStatShared_CustomFixedEntry(p.$m, p.$o) : asView(PgStatShared_CustomFixedEntry, p); }
  static at(p: Ptr, i: number): PgStatShared_CustomFixedEntry { return new PgStatShared_CustomFixedEntry(p.$m, p.$o + i * 56); }
  static from(p: Ptr, n: number): PgStatShared_CustomFixedEntry { return new PgStatShared_CustomFixedEntry(p.$m, p.$o + n); }
  static alloc(n: number = 56): PgStatShared_CustomFixedEntry { const o = reserve(n); return new PgStatShared_CustomFixedEntry(reserved, o); }
  static palloc(n: number = 56): PgStatShared_CustomFixedEntry { const o = allocator.take(allocator.current(), n); return new PgStatShared_CustomFixedEntry(reserved, o); }
  static $size = 56;
}

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("test_custom_fixed_stats"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

// Fixed-amount custom statistics entry
// # of times update function called
// protects counters
// for atomic reads
// current counters
// reset baseline
// Callbacks for fixed-amount statistics
export const custom_stats: PgStat_KindInfo = struct(PgStat_KindInfo, { fixed_amount: true, write_to_file: true, shared_size: sizeof(PgStatShared_CustomFixedEntry), shared_data_off: 24 /* stats */, shared_data_len: PgStat_StatCustomFixedEntry.$size, init_shmem_cb: test_custom_stats_fixed_init_shmem_cb, reset_all_cb: test_custom_stats_fixed_reset_all_cb, snapshot_cb: test_custom_stats_fixed_snapshot_cb, name: $("test_custom_fixed_stats") });

// exactly one entry

// persist to stats file

// Kind ID for test_custom_fixed_stats.

/** Module initialization */
export function _PG_init(): void {
  // Register custom statistics kind
  pgstat_register_kind(PGSTAT_KIND_TEST_CUSTOM_FIXED_STATS, custom_stats);
}

/**
 * test_custom_stats_fixed_init_shmem_cb
 *   Initialize shared memory structure
 */
export function test_custom_stats_fixed_init_shmem_cb(stats: any): void {
  const stats_shmem: PgStatShared_CustomFixedEntry = PgStatShared_CustomFixedEntry.of(stats);
  LWLockInitialize(stats_shmem, LWTRANCHE_PGSTATS_DATA);
}

/**
 * test_custom_stats_fixed_reset_all_cb
 *   Reset the fixed-sized stats
 */
export function test_custom_stats_fixed_reset_all_cb(ts: TimestampTz): void {
  const stats_shmem: PgStatShared_CustomFixedEntry = PgStatShared_CustomFixedEntry.of(pgstat_get_custom_shmem_data(PGSTAT_KIND_TEST_CUSTOM_FIXED_STATS));
  // see explanation above PgStatShared_Archiver for the reset protocol
  LWLockAcquire(stats_shmem, LW_EXCLUSIVE);
  pgstat_copy_changecounted_stats(stats_shmem.reset_offset, stats_shmem.stats, PgStat_StatCustomFixedEntry.$size, refAt(stats_shmem, 16, "u32"));
  stats_shmem.$m.setI64(stats_shmem.$o + 32 /* stats.stat_reset_timestamp */, ts);
  LWLockRelease(stats_shmem);
}

/**
 * test_custom_stats_fixed_snapshot_cb
 *   Copy current stats to snapshot area
 */
export function test_custom_stats_fixed_snapshot_cb(): void {
  const stats_shmem: PgStatShared_CustomFixedEntry = PgStatShared_CustomFixedEntry.of(pgstat_get_custom_shmem_data(PGSTAT_KIND_TEST_CUSTOM_FIXED_STATS));
  const stat_snap: PgStat_StatCustomFixedEntry = PgStat_StatCustomFixedEntry.of(pgstat_get_custom_snapshot_data(PGSTAT_KIND_TEST_CUSTOM_FIXED_STATS));
  const reset_offset: PgStat_StatCustomFixedEntry = stats_shmem.reset_offset;
  pgstat_copy_changecounted_stats(stat_snap, stats_shmem.stats, PgStat_StatCustomFixedEntry.$size, refAt(stats_shmem, 16, "u32"));
  LWLockAcquire(stats_shmem, LW_SHARED);
  const reset = PgStat_StatCustomFixedEntry.alloc();
  memcpy(reset, reset_offset, PgStat_StatCustomFixedEntry.$size);
  LWLockRelease(stats_shmem);
  // Apply reset offsets
  stat_snap.numcalls -= reset.numcalls;
}

// SQL-callable functions

/**
 * test_custom_stats_fixed_update
 *   Increment call counter
 */
let pg_finfo_test_custom_stats_fixed_update$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_custom_stats_fixed_update(): Pg_finfo_record {
  return pg_finfo_test_custom_stats_fixed_update$my_finfo;
}

export function test_custom_stats_fixed_update(fcinfo: FunctionCallInfoBaseData): Datum {
  let stats_shmem: PgStatShared_CustomFixedEntry = null;
  stats_shmem = PgStatShared_CustomFixedEntry.of(pgstat_get_custom_shmem_data(PGSTAT_KIND_TEST_CUSTOM_FIXED_STATS));
  LWLockAcquire(stats_shmem, LW_EXCLUSIVE);
  pgstat_begin_changecount_write(refAt(stats_shmem, 16, "u32"));
  stats_shmem.$m.setN64(stats_shmem.$o + 24 /* stats.numcalls */, stats_shmem.$m.getN64(stats_shmem.$o + 24 /* stats.numcalls */) + 1);
  pgstat_end_changecount_write(refAt(stats_shmem, 16, "u32"));
  LWLockRelease(stats_shmem);
  return 0;
}

/**
 * test_custom_stats_fixed_reset
 *   Reset statistics by calling pgstat system
 */
let pg_finfo_test_custom_stats_fixed_reset$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_custom_stats_fixed_reset(): Pg_finfo_record {
  return pg_finfo_test_custom_stats_fixed_reset$my_finfo;
}

export function test_custom_stats_fixed_reset(fcinfo: FunctionCallInfoBaseData): Datum {
  pgstat_reset_of_kind(PGSTAT_KIND_TEST_CUSTOM_FIXED_STATS);
  return 0;
}

/**
 * test_custom_stats_fixed_report
 *   Return current counter values
 */
let pg_finfo_test_custom_stats_fixed_report$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_custom_stats_fixed_report(): Pg_finfo_record {
  return pg_finfo_test_custom_stats_fixed_report$my_finfo;
}

export function test_custom_stats_fixed_report(fcinfo: FunctionCallInfoBaseData): Datum {
  let tupdesc: TupleDescData = null;
  let stats: PgStat_StatCustomFixedEntry = null;
  // Take snapshot (applies reset offsets)
  pgstat_snapshot_fixed(PGSTAT_KIND_TEST_CUSTOM_FIXED_STATS);
  stats = PgStat_StatCustomFixedEntry.of(pgstat_get_custom_snapshot_data(PGSTAT_KIND_TEST_CUSTOM_FIXED_STATS));
  // Build return tuple
  tupdesc = CreateTemplateTupleDesc(2);
  TupleDescInitEntry(tupdesc, 1, $("numcalls"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 2, $("stats_reset"), TIMESTAMPTZOID, -1, 0);
  TupleDescFinalize(tupdesc);
  BlessTupleDesc(tupdesc);
  const values = padArray(newArray<Datum>(2, 0), [0]);
  values[0] = Int64GetDatum(BigInt(stats.numcalls));
  const nulls = padArray(newArray(2, false), [false]);
  // Handle uninitialized timestamp (no reset yet)
  if (stats.stat_reset_timestamp === 0n) {
    nulls[1] = true;
  } else {
    values[1] = TimestampTzGetDatum(stats.stat_reset_timestamp);
  }
  // Return as tuple
  return HeapTupleGetDatum(heap_form_tuple(tupdesc, values, nulls));
}

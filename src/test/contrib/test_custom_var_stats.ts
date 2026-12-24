// test_custom_var_stats.c
//   Test module for variable-sized custom pgstats
//
// Copyright (c) 2025-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_custom_var_stats/test_custom_var_stats.c
import { heap_form_tuple } from '../../backend/access/common/heaptuple.ts';
import { BlessTupleDesc } from '../../backend/executor/execTuples.ts';
import { AllocateFile, FreeFile } from '../../backend/storage/file/fd.ts';
import { GetNamedDSA } from '../../backend/storage/ipc/dsm_registry.ts';
import { pgstat_fetch_entry, pgstat_prep_pending_entry, pgstat_register_kind, pgstat_reset_of_kind } from '../../backend/utils/activity/pgstat.ts';
import { pgstat_drop_entry, pgstat_get_entry_ref, pgstat_get_entry_ref_locked, pgstat_lock_entry, pgstat_request_entry_refs_gc, pgstat_unlock_entry } from '../../backend/utils/activity/pgstat_shmem.ts';
import { cstring_to_text, text_to_cstring } from '../../backend/utils/adt/varlena.ts';
import { errcode, errcode_for_file_access, errdetail, errmsg, errmsg_internal } from '../../backend/utils/error/elog.ts';
import { pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { end_MultiFuncCall, get_call_result_type, init_MultiFuncCall, per_MultiFuncCall } from '../../backend/utils/fmgr/funcapi.ts';
import { dsa_allocate_extended, dsa_get_address } from '../../backend/utils/mmgr/dsa.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { TYPEFUNC_COMPOSITE } from '../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../include/nodes/execnodes.ts';
import { NAMEDATALEN } from '../../include/pg_config_manual.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { ENOENT, SEEK_SET } from '../../include/system.ts';
import { InvalidDsaPointer } from '../../include/utils/dsa.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { PgStatShared_Common, PgStat_HashKey, PgStat_KindInfo, STATS_DISCARD, STATS_READ, STATS_WRITE } from '../../include/utils/pgstat_internal.ts';
import { $, Arr, Datum, Mem, Ptr, View, allocator, asView, bare, charArray, copyAs, globalRef, memset, newArray, reserve, reserved, scalarBox, sizeof, struct, typed } from '../../runtime/c.ts';
import { DatumGetPointer, Int64GetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { unlink } from '../../runtime/io.ts';
import { errno, strlen } from '../../runtime/libc.ts';
import { palloc, pfree } from '../../runtime/memory.ts';
import { ferror, fread, fseeko, fwrite } from '../../runtime/stdio.ts';
import { hash_bytes_extended } from '../../runtime/sums.ts';
import type { dsa_area } from '../../backend/utils/mmgr/dsa.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { FuncCallContext } from '../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { PgStat_Counter } from '../../include/pgstat.ts';
import type { dsa_pointer } from '../../include/utils/dsa.ts';
import type { PgStat_EntryRef, PgStat_StatsFileOp } from '../../include/utils/pgstat_internal.ts';
import type { FILE } from '../../runtime/stdio.ts';

export const PGSTAT_KIND_TEST_CUSTOM_VAR_STATS = 25;
export const TEST_CUSTOM_VAR_MAGIC_NUMBER = 3203383023;

/** Backend-local pending statistics before flush to shared memory */
export class PgStat_StatCustomVarEntry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** times statistic was incremented */
  get numcalls(): PgStat_Counter { return this.$m.getN64(this.$o); }
  set numcalls(v: PgStat_Counter) { this.$m.setN64(this.$o, v); }
  static of(p: any): PgStat_StatCustomVarEntry { return p === null || p.constructor === PgStat_StatCustomVarEntry ? p : p.$m !== undefined ? new PgStat_StatCustomVarEntry(p.$m, p.$o) : asView(PgStat_StatCustomVarEntry, p); }
  static at(p: Ptr, i: number): PgStat_StatCustomVarEntry { return new PgStat_StatCustomVarEntry(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): PgStat_StatCustomVarEntry { return new PgStat_StatCustomVarEntry(p.$m, p.$o + n); }
  static alloc(n: number = 8): PgStat_StatCustomVarEntry { const o = reserve(n); return new PgStat_StatCustomVarEntry(reserved, o); }
  static palloc(n: number = 8): PgStat_StatCustomVarEntry { const o = allocator.take(allocator.current(), n); return new PgStat_StatCustomVarEntry(reserved, o); }
  static $size = 8;
}

/** Shared memory statistics entry visible to all backends */
export class PgStatShared_CustomVarEntry extends bare(PgStatShared_Common) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** custom statistics data */
  get stats(): PgStat_StatCustomVarEntry { return new PgStat_StatCustomVarEntry(this.$m, this.$o + 24); }
  set stats(v: PgStat_StatCustomVarEntry) { this.stats.$set(v); }
  /** pointer to description string in DSA */
  get description(): dsa_pointer { return this.$m.getU32(this.$o + 32); }
  set description(v: dsa_pointer) { this.$m.setU32(this.$o + 32, v); }
  static of(p: any): PgStatShared_CustomVarEntry { return p === null || p.constructor === PgStatShared_CustomVarEntry ? p : p.$m !== undefined ? new PgStatShared_CustomVarEntry(p.$m, p.$o) : asView(PgStatShared_CustomVarEntry, p); }
  static at(p: Ptr, i: number): PgStatShared_CustomVarEntry { return new PgStatShared_CustomVarEntry(p.$m, p.$o + i * 40); }
  static from(p: Ptr, n: number): PgStatShared_CustomVarEntry { return new PgStatShared_CustomVarEntry(p.$m, p.$o + n); }
  static alloc(n: number = 40): PgStatShared_CustomVarEntry { const o = reserve(n); return new PgStatShared_CustomVarEntry(reserved, o); }
  static palloc(n: number = 40): PgStatShared_CustomVarEntry { const o = allocator.take(allocator.current(), n); return new PgStatShared_CustomVarEntry(reserved, o); }
  static $size = 40;
}

/** For error reports. */
const $c = 'test_custom_var_stats.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("test_custom_var_stats"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

// Local helpers for stats file I/O
// Macros and constants
// Kind ID for test_custom_var_stats statistics.
// File paths for auxiliary data serialization
// Hash statistic name to generate entry index for pgstat lookup.
// Type definitions
// Backend-local pending statistics before flush to shared memory
// times statistic was incremented
// Shared memory statistics entry visible to all backends
// standard pgstat entry header
// custom statistics data
// pointer to description string in DSA
// Global Variables
// File handle for auxiliary data serialization
export let fd_description: FILE = null;
export function set_fd_description(v: FILE): FILE { return (fd_description = v); }

// Current write offset in fd_description file
export let fd_description_offset: number = 0;
export function set_fd_description_offset(v: number): number { return (fd_description_offset = v); }

// DSA area for storing variable-length description strings
export let custom_stats_description_dsa: dsa_area = null;
export function set_custom_stats_description_dsa(v: dsa_area): dsa_area { return (custom_stats_description_dsa = v); }

// Function prototypes
// Flush callback: merge pending stats into shared memory
// Serialization callback: write auxiliary entry data
// Deserialization callback: read auxiliary entry data
// Finish callback: end of statistics file operations
// Custom kind configuration
export const custom_stats: PgStat_KindInfo = struct(PgStat_KindInfo, { fixed_amount: false, accessed_across_databases: true, write_to_file: true, track_entry_count: true, shared_size: sizeof(PgStatShared_CustomVarEntry), shared_data_off: 24 /* stats */, shared_data_len: PgStat_StatCustomVarEntry.$size, pending_size: PgStat_StatCustomVarEntry.$size, flush_pending_cb: test_custom_stats_var_flush_pending_cb, to_serialized_data: test_custom_stats_var_to_serialized_data, from_serialized_data: test_custom_stats_var_from_serialized_data, finish: test_custom_stats_var_finish, name: $("test_custom_var_stats") });

// variable number of entries

// persist across restarts

// count active entries

// global statistics

/** Module initialization */
export function _PG_init(): void {
  // Register custom statistics kind
  pgstat_register_kind(PGSTAT_KIND_TEST_CUSTOM_VAR_STATS, custom_stats);
}

// Statistics callback functions

/**
 * test_custom_stats_var_flush_pending_cb
 *   Merge pending backend statistics into shared memory
 *
 * Called by pgstat collector to flush accumulated local statistics
 * to shared memory where other backends can read them.
 *
 * Returns false only if nowait=true and lock acquisition fails.
 */
export function test_custom_stats_var_flush_pending_cb(entry_ref: PgStat_EntryRef, nowait: boolean): boolean {
  let pending_entry: PgStat_StatCustomVarEntry = null;
  let shared_entry: PgStatShared_CustomVarEntry = null;
  pending_entry = PgStat_StatCustomVarEntry.of(entry_ref.pending);
  shared_entry = PgStatShared_CustomVarEntry.of(entry_ref.shared_stats);
  if (!pgstat_lock_entry(entry_ref, nowait)) {
    return false;
  }
  // Add pending counts to shared totals
  shared_entry.$m.setN64(shared_entry.$o + 24 /* stats.numcalls */, shared_entry.$m.getN64(shared_entry.$o + 24 /* stats.numcalls */) + pending_entry.numcalls);
  pgstat_unlock_entry(entry_ref);
  return true;
}

/**
 * test_custom_stats_var_to_serialized_data() -
 *
 * Serialize auxiliary data (descriptions) for custom statistics entries
 * to a secondary statistics file. This is called while writing the statistics
 * to disk.
 *
 * This callback writes a mix of data within the main pgstats file and a
 * secondary statistics file.  The following data is written to the main file for
 * each entry:
 * - An arbitrary magic number.
 * - An offset.  This is used to know the location we need to look at
 * to retrieve the information from the second file.
 *
 * The following data is written to the secondary statistics file:
 * - The entry key, cross-checked with the data from the main file
 * when reloaded.
 * - The length of the description.
 * - The description data itself.
 */
export function test_custom_stats_var_to_serialized_data(key: PgStat_HashKey, header: PgStatShared_Common, statfile: FILE): boolean {
  let description: Ptr = null;
  const len = [0];
  const entry: PgStatShared_CustomVarEntry = PgStatShared_CustomVarEntry.of(header);
  const found = [false];
  const magic_number = scalarBox("u32", TEST_CUSTOM_VAR_MAGIC_NUMBER);
  // First mark the main file with a magic number, keeping a trace that some
  // auxiliary data will exist in the secondary statistics file.
  if (!(fwrite(typed(magic_number, "u32"), 4, 1, statfile) === 1)) {
    return false;
  }
  // Open statistics file for writing.
  if (fd_description === null) {
    fd_description = AllocateFile($("pg_stat/test_custom_var_stats_desc.stats"), $("w"));
    if (fd_description === null) {
      ereport(15, $c, 220, 'test_custom_stats_var_to_serialized_data')?.(errcode_for_file_access(), errmsg("could not open statistics file \"%s\" for writing: %m", "pg_stat/test_custom_var_stats_desc.stats"));
      return false;
    }
    // Initialize offset for secondary statistics file.
    fd_description_offset = 0;
  }
  // Write offset to the main data file
  if (!(fwrite(globalRef(() => fd_description_offset, (v) => { fd_description_offset = v; }, "n64"), 8, 1, statfile) === 1)) {
    return false;
  }
  // First write the entry key to the secondary statistics file.  This will
  // be cross-checked with the key read from main stats file at loading
  // time.
  if (!(fwrite(key, PgStat_HashKey.$size, 1, fd_description) === 1)) {
    return false;
  }
  fd_description_offset += 16;
  if (custom_stats_description_dsa === null) {
    custom_stats_description_dsa = GetNamedDSA($("test_custom_stat_dsa"), found);
  }
  // Handle entries without descriptions
  if (entry.description === 0 || custom_stats_description_dsa === null) {
    // length to description file
    len[0] = 0;
    if (!(fwrite(typed(len, "un64"), 8, 1, fd_description) === 1)) {
      return false;
    }
    fd_description_offset += 8;
    return true;
  }
  // Retrieve description from DSA, then write the length followed by the
  // description.
  description = dsa_get_address(custom_stats_description_dsa, entry.description);
  len[0] = strlen(description) + 1;
  if (!(fwrite(typed(len, "un64"), 8, 1, fd_description) === 1)) {
    return false;
  }
  if (!(fwrite(description, len[0], 1, fd_description) === 1)) {
    return false;
  }
  // Update offset for next entry, counting for the length (size_t) of the
  // description and the description contents.
  fd_description_offset += len[0] + 8;
  return true;
}

/**
 * test_custom_stats_var_from_serialized_data() -
 *
 * Read auxiliary data (descriptions) for custom statistics entries from
 * the secondary statistics file.  This is called while loading the statistics
 * at startup.
 *
 * See the top of test_custom_stats_var_to_serialized_data() for a
 * detailed description of the data layout read here.
 */
export function test_custom_stats_var_from_serialized_data(key: PgStat_HashKey, header: PgStatShared_Common, statfile: FILE): boolean {
  let entry: PgStatShared_CustomVarEntry = null;
  let dp: dsa_pointer = 0;
  const len = [0];
  const offset = [0];
  let buffer: Ptr = null;
  const found = [false];
  const magic_number = scalarBox("u32", 0);
  // Check the magic number first, in the main file.
  if (!(fread(typed(magic_number, "u32"), 1, 4, statfile) === 4)) {
    elog(19, $c, 305, 'test_custom_stats_var_from_serialized_data')?.("failed to read magic number from statistics file");
    return false;
  }
  if (magic_number[0] !== TEST_CUSTOM_VAR_MAGIC_NUMBER) {
    elog(19, $c, 311, 'test_custom_stats_var_from_serialized_data')?.("found magic number %u from statistics file, should be %u", magic_number[0], 0xbeefbeef);
    return false;
  }
  // Read the offset from the main stats file, to be able to read the
  // auxiliary data from the secondary statistics file.
  if (!(fread(typed(offset, "n64"), 1, 8, statfile) === 8)) {
    elog(19, $c, 322, 'test_custom_stats_var_from_serialized_data')?.("failed to read metadata offset from statistics file");
    return false;
  }
  // Open statistics file for reading if not already open
  if (fd_description === null) {
    fd_description = AllocateFile($("pg_stat/test_custom_var_stats_desc.stats"), $("r"));
    if (fd_description === null) {
      if (errno !== ENOENT) {
        ereport(15, $c, 333, 'test_custom_stats_var_from_serialized_data')?.(errcode_for_file_access(), errmsg("could not open statistics file \"%s\" for reading: %m", "pg_stat/test_custom_var_stats_desc.stats"));
      }
      pgstat_reset_of_kind(PGSTAT_KIND_TEST_CUSTOM_VAR_STATS);
      return false;
    }
  }
  // Read data from the secondary statistics file, at the specified offset
  if (fseeko(fd_description, offset[0], SEEK_SET) !== 0) {
    elog(19, $c, 345, 'test_custom_stats_var_from_serialized_data')?.("could not seek in file \"%s\": %m", "pg_stat/test_custom_var_stats_desc.stats");
    return false;
  }
  const file_key = PgStat_HashKey.alloc();
  // Read the hash key from the secondary statistics file
  if (!(fread(file_key, 1, PgStat_HashKey.$size, fd_description) === PgStat_HashKey.$size)) {
    elog(19, $c, 353, 'test_custom_stats_var_from_serialized_data')?.("failed to read hash key from file");
    return false;
  }
  // Check key consistency
  if (file_key.kind !== key.kind || file_key.dboid !== key.dboid || file_key.objid !== key.objid) {
    elog(19, $c, 362, 'test_custom_stats_var_from_serialized_data')?.("found entry key %u/%u/%lu not matching with %u/%u/%lu", file_key.kind, file_key.dboid, file_key.objid, key.kind, key.dboid, key.objid);
    return false;
  }
  entry = PgStatShared_CustomVarEntry.of(header);
  // Read the description length and its data
  if (!(fread(typed(len, "un64"), 1, 8, fd_description) === 8)) {
    elog(19, $c, 373, 'test_custom_stats_var_from_serialized_data')?.("failed to read metadata length from statistics file");
    return false;
  }
  // Handle empty descriptions
  if (len[0] === 0) {
    entry.description = InvalidDsaPointer;
    return true;
  }
  // Initialize DSA if needed
  if (custom_stats_description_dsa === null) {
    custom_stats_description_dsa = GetNamedDSA($("test_custom_stat_dsa"), found);
  }
  if (custom_stats_description_dsa === null) {
    elog(19, $c, 390, 'test_custom_stats_var_from_serialized_data')?.("could not access DSA for custom statistics descriptions");
    return false;
  }
  buffer = palloc(len[0]);
  if (!(fread(buffer, 1, len[0], fd_description) === len[0])) {
    pfree(buffer);
    elog(19, $c, 398, 'test_custom_stats_var_from_serialized_data')?.("failed to read description from file");
    return false;
  }
  // Allocate space in DSA and copy the description
  dp = dsa_allocate_extended(custom_stats_description_dsa, len[0], 0);
  copyAs(dsa_get_address(custom_stats_description_dsa, dp), "any", buffer, "mem", len[0]);
  entry.description = dp;
  pfree(buffer);
  return true;
}

/**
 * test_custom_stats_var_finish() -
 *
 * Cleanup function called at the end of statistics file operations.
 * Handles closing files and cleanup based on the operation type.
 */
export function test_custom_stats_var_finish(status: PgStat_StatsFileOp): void {
  switch (status) {
    case STATS_WRITE:
      if (fd_description === null) {
        return;
      }
      fd_description_offset = 0;
      // Check for write errors and cleanup if necessary
      if (ferror(fd_description)) {
        ereport(15, $c, 431, 'test_custom_stats_var_finish')?.(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", "pg_stat/test_custom_var_stats_desc.stats"));
        FreeFile(fd_description);
        unlink($("pg_stat/test_custom_var_stats_desc.stats"));
      } else if (FreeFile(fd_description) < 0) {
        ereport(15, $c, 440, 'test_custom_stats_var_finish')?.(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", "pg_stat/test_custom_var_stats_desc.stats"));
        unlink($("pg_stat/test_custom_var_stats_desc.stats"));
      }
      break;
    case STATS_READ:
      if (fd_description) {
        FreeFile(fd_description);
      }
      // Remove the file after reading
      elog(13, $c, 453, 'test_custom_stats_var_finish')?.("removing file \"%s\"", "pg_stat/test_custom_var_stats_desc.stats");
      unlink($("pg_stat/test_custom_var_stats_desc.stats"));
      break;
    case STATS_DISCARD:
      {
        let ret: number = 0;
        // Attempt to remove the file
        ret = unlink($("pg_stat/test_custom_var_stats_desc.stats"));
        if (ret !== 0) {
          if (errno === ENOENT) {
            elog(15, $c, 466, 'test_custom_stats_var_finish')?.("didn't need to unlink file \"%s\" - didn't exist", "pg_stat/test_custom_var_stats_desc.stats");
          } else {
            ereport(15, $c, 470, 'test_custom_stats_var_finish')?.(errcode_for_file_access(), errmsg("could not unlink file \"%s\": %m", "pg_stat/test_custom_var_stats_desc.stats"));
          }
        } else {
          ereport(15, $c, 477, 'test_custom_stats_var_finish')?.(errmsg_internal("unlinked file \"%s\"", "pg_stat/test_custom_var_stats_desc.stats"));
        }
      }
      break;
  }
  fd_description = null;
}

// Helper functions

/**
 * test_custom_stats_var_fetch_entry
 *   Look up custom statistic by name
 *
 * Returns statistics entry from shared memory, or NULL if not found.
 */
export function test_custom_stats_var_fetch_entry(stat_name: Ptr): PgStat_StatCustomVarEntry {
  // Fetch entry by hashed name
  return PgStat_StatCustomVarEntry.of(pgstat_fetch_entry(PGSTAT_KIND_TEST_CUSTOM_VAR_STATS, InvalidOid, hash_bytes_extended(stat_name, strlen(stat_name) | 0, 0n), null));
}

// SQL-callable functions

/**
 * test_custom_stats_var_create
 *   Create new custom statistic entry
 *
 * Initializes a statistics entry with the given name and description.
 */
let pg_finfo_test_custom_stats_var_create$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_custom_stats_var_create(): Pg_finfo_record {
  return pg_finfo_test_custom_stats_var_create$my_finfo;
}

export function test_custom_stats_var_create(fcinfo: FunctionCallInfoBaseData): Datum {
  let entry_ref: PgStat_EntryRef = null;
  let shared_entry: PgStatShared_CustomVarEntry = null;
  const stat_name: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const description: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value)));
  let dp: dsa_pointer = InvalidDsaPointer;
  const found = [false];
  // Validate name length first
  if (strlen(stat_name) >= NAMEDATALEN) {
    throw ereport(21, $c, 534, 'test_custom_stats_var_create')(errcode(34103428), errmsg("custom statistic name \"%s\" is too long", stat_name), errdetail("Name must be less than %d characters.", 64));
  }
  // Initialize DSA and description provided
  if (custom_stats_description_dsa === null) {
    custom_stats_description_dsa = GetNamedDSA($("test_custom_stat_dsa"), found);
  }
  if (custom_stats_description_dsa === null) {
    throw ereport(21, $c, 544, 'test_custom_stats_var_create')(errmsg("could not access DSA for custom statistics descriptions"));
  }
  // Allocate space in DSA and copy description
  dp = dsa_allocate_extended(custom_stats_description_dsa, strlen(description) + 1, 0);
  copyAs(dsa_get_address(custom_stats_description_dsa, dp), "any", description, "mem", strlen(description) + 1);
  // Create or get existing entry
  entry_ref = pgstat_get_entry_ref_locked(PGSTAT_KIND_TEST_CUSTOM_VAR_STATS, InvalidOid, hash_bytes_extended(stat_name, strlen(stat_name) | 0, 0n), true);
  if (entry_ref === null) {
    return 0;
  }
  shared_entry = PgStatShared_CustomVarEntry.of(entry_ref.shared_stats);
  // Zero-initialize statistics
  memset(shared_entry.stats, 0, PgStat_StatCustomVarEntry.$size);
  // Store description pointer
  shared_entry.description = dp;
  pgstat_unlock_entry(entry_ref);
  return 0;
}

/**
 * test_custom_stats_var_update
 *   Increment custom statistic counter
 *
 * Increments call count in backend-local memory.  Changes are flushed
 * to shared memory by the statistics collector.
 */
let pg_finfo_test_custom_stats_var_update$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_custom_stats_var_update(): Pg_finfo_record {
  return pg_finfo_test_custom_stats_var_update$my_finfo;
}

export function test_custom_stats_var_update(fcinfo: FunctionCallInfoBaseData): Datum {
  const stat_name: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  let entry_ref: PgStat_EntryRef = null;
  let pending_entry: PgStat_StatCustomVarEntry = null;
  // Get pending entry in local memory
  entry_ref = pgstat_prep_pending_entry(PGSTAT_KIND_TEST_CUSTOM_VAR_STATS, InvalidOid, hash_bytes_extended(stat_name, strlen(stat_name) | 0, 0n), null);
  pending_entry = PgStat_StatCustomVarEntry.of(entry_ref.pending);
  pending_entry.numcalls++;
  return 0;
}

/**
 * test_custom_stats_var_drop
 *   Remove custom statistic entry
 *
 * Drops the named statistic from shared memory.
 */
let pg_finfo_test_custom_stats_var_drop$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_custom_stats_var_drop(): Pg_finfo_record {
  return pg_finfo_test_custom_stats_var_drop$my_finfo;
}

export function test_custom_stats_var_drop(fcinfo: FunctionCallInfoBaseData): Datum {
  const stat_name: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  // Drop entry and request GC if the entry could not be freed
  if (!pgstat_drop_entry(PGSTAT_KIND_TEST_CUSTOM_VAR_STATS, InvalidOid, hash_bytes_extended(stat_name, strlen(stat_name) | 0, 0n), false)) {
    pgstat_request_entry_refs_gc();
  }
  return 0;
}

/**
 * test_custom_stats_var_report
 *   Retrieve custom statistic values
 *
 * Returns single row with statistic name, call count, and description if the
 * statistic exists, otherwise returns no rows.
 */
let pg_finfo_test_custom_stats_var_report$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_custom_stats_var_report(): Pg_finfo_record {
  return pg_finfo_test_custom_stats_var_report$my_finfo;
}

export function test_custom_stats_var_report(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let stat_name: Ptr = null;
  let stat_entry: PgStat_StatCustomVarEntry = null;
  if (fcinfo.flinfo.fn_extra === null) {
    const tupdesc = [null] as Arr<TupleDescData>;
    let oldcontext: MemoryContextData = null;
    // Initialize SRF context
    funcctx = init_MultiFuncCall(fcinfo);
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    // Get composite return type
    if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
      throw elog(21, $c, 644, 'test_custom_stats_var_report')("test_custom_stats_var_report: return type is not composite");
    }
    funcctx.tuple_desc = BlessTupleDesc(tupdesc[0]);
    funcctx.max_calls = 1n; // single row result
    MemoryContextSwitchTo(oldcontext);
  }
  funcctx = per_MultiFuncCall(fcinfo);
  if (funcctx.call_cntr < funcctx.max_calls) {
    let tuple: HeapTupleData = null;
    let entry_ref: PgStat_EntryRef = null;
    let shared_entry: PgStatShared_CustomVarEntry = null;
    let description: Ptr = null;
    const found = [false];
    stat_name = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
    stat_entry = test_custom_stats_var_fetch_entry(stat_name);
    // Return row only if entry exists
    if (stat_entry) {
      // Get entry ref to access shared entry
      entry_ref = pgstat_get_entry_ref(PGSTAT_KIND_TEST_CUSTOM_VAR_STATS, InvalidOid, hash_bytes_extended(stat_name, strlen(stat_name) | 0, 0n), false, null);
      if (entry_ref) {
        shared_entry = PgStatShared_CustomVarEntry.of(entry_ref.shared_stats);
        // Get description from DSA if available
        if (shared_entry.description !== 0) {
          if (custom_stats_description_dsa === null) {
            custom_stats_description_dsa = GetNamedDSA($("test_custom_stat_dsa"), found);
          }
          if (custom_stats_description_dsa) {
            description = dsa_get_address(custom_stats_description_dsa, shared_entry.description);
          }
        }
      }
      const values = newArray<Datum>(3, 0);
      values[0] = cstring_to_text(stat_name) ?? 0;
      values[1] = Int64GetDatum(BigInt(stat_entry.numcalls));
      const nulls = [false, false, false];
      if (description) {
        values[2] = cstring_to_text(description) ?? 0;
      } else {
        nulls[2] = true;
      }
      tuple = heap_form_tuple(funcctx.tuple_desc, values, nulls);
      {
        let rsi: ReturnSetInfo = null;
        funcctx.call_cntr++;
        rsi = fcinfo.resultinfo as any as ReturnSetInfo;
        rsi.isDone = ExprMultipleResult;
        return HeapTupleGetDatum(tuple);
      }
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funcctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

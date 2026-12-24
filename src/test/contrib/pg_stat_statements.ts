// pg_stat_statements.c
//   Track statement planning and execution times as well as resource
//   usage across a whole database cluster.
//
// Execution costs are totaled for each distinct source query, and kept in
// a shared hashtable.  (We track only as many distinct queries as will fit
// in the designated amount of shared memory.)
//
// Starting in Postgres 9.2, this module normalized query entries.  As of
// Postgres 14, the normalization is done by the core if compute_query_id is
// enabled, or optionally by third-party modules.
//
// To facilitate presenting entries to users, we create "representative" query
// strings in which constants are replaced with parameter symbols ($n), to
// make it clearer what a normalized entry can represent.  To save on shared
// memory, and to avoid having to truncate oversized query strings, we store
// these strings in a temporary external query-texts file.  Offsets into this
// file are kept in shared memory.
//
// Note about locking issues: to create or delete an entry in the shared
// hashtable, one must hold pgss->lock exclusively.  Modifying any field
// in an entry except the counters requires the same.  To look up an entry,
// one must hold the lock shared.  To read or update the counters within
// an entry, one must hold the lock shared or exclusive (so the entry doesn't
// disappear!) and also take the entry's mutex spinlock.
// The shared state variable pgss->extent (the next free spot in the external
// query-text file) should be accessed only while holding either the
// pgss->mutex spinlock, or exclusive lock on pgss->lock.  We use the mutex to
// allow reserving file space while holding only shared lock on pgss->lock.
// Rewriting the entire external query-text file, eg for garbage collection,
// requires holding pgss->lock exclusively; this allows individual entries
// in the file to be read or written while holding only shared lock.
//
//
// Copyright (c) 2008-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   contrib/pg_stat_statements/pg_stat_statements.c
import { heap_form_tuple } from '../../backend/access/common/heaptuple.ts';
import { ParallelWorkerNumber } from '../../backend/access/transam/parallel.ts';
import { ExecutorEnd_hook, ExecutorFinish_hook, ExecutorRun_hook, ExecutorStart_hook, set_ExecutorEnd_hook, set_ExecutorFinish_hook, set_ExecutorRun_hook, set_ExecutorStart_hook, standard_ExecutorEnd, standard_ExecutorFinish, standard_ExecutorRun, standard_ExecutorStart } from '../../backend/executor/execMain.ts';
import { BufferUsageAccumDiff, WalUsageAccumDiff, pgBufferUsage, pgWalUsage } from '../../backend/executor/instrument.ts';
import { CleanQuerytext, ComputeConstantLengths, EnableQueryId } from '../../backend/nodes/queryjumblefuncs.ts';
import { planner_hook, set_planner_hook, standard_planner } from '../../backend/optimizer/plan/planner.ts';
import { post_parse_analyze_hook, set_post_parse_analyze_hook } from '../../backend/parser/analyze.ts';
import { AllocateFile, CloseTransientFile, FreeFile, OpenTransientFile, durable_rename } from '../../backend/storage/file/fd.ts';
import { on_shmem_exit } from '../../backend/storage/ipc/ipc.ts';
import { RegisterShmemCallbacks, ShmemRequestStructWithOpts } from '../../backend/storage/ipc/shmem.ts';
import { ShmemRequestHashWithOpts } from '../../backend/storage/ipc/shmem_hash.ts';
import { LWLockAcquire, LWLockInitialize, LWLockNewTrancheId, LWLockRelease } from '../../backend/storage/lmgr/lwlock.ts';
import { ProcessUtility_hook, set_ProcessUtility_hook, standard_ProcessUtility } from '../../backend/tcop/utility.ts';
import { has_privs_of_role } from '../../backend/utils/adt/acl.ts';
import { numeric_in } from '../../backend/utils/adt/numeric.ts';
import { GetCurrentTimestamp } from '../../backend/utils/adt/timestamp.ts';
import { cstring_to_text } from '../../backend/utils/adt/varlena.ts';
import { errcode, errcode_for_file_access, errdetail, errmsg } from '../../backend/utils/error/elog.ts';
import { DirectFunctionCall3Coll } from '../../backend/utils/fmgr/fmgr.ts';
import { InitMaterializedSRF, get_call_result_type } from '../../backend/utils/fmgr/funcapi.ts';
import { MyDatabaseId } from '../../backend/utils/init/globals.ts';
import { GetUserId, process_shared_preload_libraries_in_progress } from '../../backend/utils/init/miscinit.ts';
import { GetDatabaseEncoding, pg_any_to_server } from '../../backend/utils/mb/mbutils.ts';
import { DefineCustomBoolVariable, DefineCustomEnumVariable, DefineCustomIntVariable, MarkGUCPrefixReserved } from '../../backend/utils/misc/guc.ts';
import { tuplestore_putvalues } from '../../backend/utils/sort/tuplestore.ts';
import { appendBinaryStringInfo, appendStringInfo, initStringInfoExt } from '../../common/stringinfo.ts';
import { PG_BINARY } from '../../include/c.ts';
import { ROLE_PG_READ_ALL_STATS } from '../../include/catalog/pg_authid_d.ts';
import { BufferUsage, INSTRUMENT_ALL, WalUsage } from '../../include/executor/instrument.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { TYPEFUNC_COMPOSITE } from '../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { PG_KOI8U, PG_UNUSED_1 } from '../../include/mb/pg_wchar.ts';
import { T_ExecuteStmt, T_PrepareStmt } from '../../include/nodes/nodes.ts';
import { PLAN_STMT_CACHE_CUSTOM, PLAN_STMT_CACHE_GENERIC, PLAN_STMT_UNKNOWN } from '../../include/nodes/plannodes.ts';
import { LocationLen } from '../../include/nodes/queryjumble.ts';
import { PG_VERSION_NUM } from '../../include/pg_config.ts';
import { instr_time } from '../../include/portability/instr_time.ts';
import { LWLockPadded, LW_EXCLUSIVE, LW_SHARED } from '../../include/storage/lwlock.ts';
import { ShmemCallbacks, ShmemHashOpts, ShmemStructOpts } from '../../include/storage/shmem.ts';
import { EFBIG, ENOENT, INT_MAX, O_CREAT, O_RDONLY, O_RDWR, stat_ } from '../../include/system.ts';
import { CMDTAG_COPY, CMDTAG_FETCH, CMDTAG_REFRESH_MATERIALIZED_VIEW, CMDTAG_SELECT } from '../../include/tcop/cmdtag.ts';
import { LOG } from '../../include/utils/elog.ts';
import { PGC_POSTMASTER, PGC_SIGHUP, PGC_SUSET, config_enum_entry } from '../../include/utils/guc.ts';
import { HASH_ENTER, HASH_FIND, HASH_REMOVE, HASH_SEQ_STATUS } from '../../include/utils/hsearch.ts';
import { MaxAllocHugeSize } from '../../include/utils/memutils.ts';
import { MCXT_ALLOC_HUGE, MCXT_ALLOC_NO_OOM } from '../../include/utils/palloc.ts';
import { TimestampTzGetDatum } from '../../include/utils/timestamp.inline.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, allocator, arrIn, asView, bare, charArray, elemAt, fillAs, firstOf, globalRef, memset, newArray, newBytes, padArray, refAt, reserve, reserved, samePtr, scalarBox, setArr, setPlain, signed64, sizeof, struct, structArray, typed, viewRef } from '../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetInt64, DatumGetObjectId, Float8GetDatum, Int32GetDatum, Int64GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport, finallyError, tryStart } from '../../runtime/error.ts';
import { hash_get_num_entries, hash_search, hash_seq_init, hash_seq_search, hash_seq_term } from '../../runtime/hash.ts';
import { fstat, ftruncate, pwrite, read, unlink } from '../../runtime/io.ts';
import { errno, set_errno, sqrt } from '../../runtime/libc.ts';
import { palloc, palloc_extended, pfree, repalloc } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { SpinLockInit, spinOff, spinOn } from '../../runtime/process.ts';
import { pg_qsort } from '../../runtime/sort.ts';
import { fileno, fread, fwrite } from '../../runtime/stdio.ts';
import { pg_get_ticks, pg_ticks_to_ns } from '../../runtime/sys.ts';
import type { QueryEnvironment } from '../../backend/utils/misc/queryenvironment.ts';
import type { ScanDirection } from '../../include/access/sdir.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { ExplainState } from '../../include/commands/explain_state.ts';
import type { TimestampTz } from '../../include/datatype/timestamp.ts';
import type { QueryDesc } from '../../include/executor/execdesc.ts';
import type { ExecutorEnd_hook_type, ExecutorFinish_hook_type, ExecutorRun_hook_type, ExecutorStart_hook_type } from '../../include/executor/executor.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { JitInstrumentation } from '../../include/jit/jit.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ParamListInfoData } from '../../include/nodes/params.ts';
import type { Query } from '../../include/nodes/parsenodes.ts';
import type { PlannedStmt, PlannedStmtOrigin } from '../../include/nodes/plannodes.ts';
import type { JumbleState } from '../../include/nodes/queryjumble.ts';
import type { planner_hook_type } from '../../include/optimizer/planner.ts';
import type { post_parse_analyze_hook_type } from '../../include/parser/analyze.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { slock_t } from '../../include/storage/s_lock.ts';
import type { QueryCompletion } from '../../include/tcop/cmdtag.ts';
import type { DestReceiver } from '../../include/tcop/dest.ts';
import type { ProcessUtilityContext, ProcessUtility_hook_type } from '../../include/tcop/utility.ts';
import type { HTAB } from '../../runtime/hash.ts';
import type { FILE } from '../../runtime/stdio.ts';

export const ASSUMED_MEDIAN_INIT = 10;
export const ASSUMED_LENGTH_INIT = 1024;
export const USAGE_INIT = 1;
export const PG_STAT_STATEMENTS_COLS_V1_0 = 14;
export const PG_STAT_STATEMENTS_COLS_V1_1 = 18;
export const PG_STAT_STATEMENTS_COLS_V1_2 = 19;
export const PG_STAT_STATEMENTS_COLS_V1_3 = 23;
export const PG_STAT_STATEMENTS_COLS_V1_8 = 32;
export const PG_STAT_STATEMENTS_COLS_V1_9 = 33;
export const PG_STAT_STATEMENTS_COLS_V1_10 = 43;
export const PG_STAT_STATEMENTS_COLS_V1_11 = 49;
export const PG_STAT_STATEMENTS_COLS_V1_12 = 52;
export const PG_STAT_STATEMENTS_COLS_V1_13 = 54;
export const PGSS_NUMKIND = 2;
export const STICKY_DECREASE_FACTOR = 0.5;
export const USAGE_DECREASE_FACTOR = 0.99;

/** Extension version number, for supporting older extension versions' objects */

export const PGSS_V1_0: number = 0;
export const PGSS_V1_1: number = 1;
export const PGSS_V1_2: number = 2;
export const PGSS_V1_3: number = 3;
export const PGSS_V1_8: number = 4;
export const PGSS_V1_9: number = 5;
export const PGSS_V1_10: number = 6;
export const PGSS_V1_11: number = 7;
export const PGSS_V1_12: number = 8;
export const PGSS_V1_13: number = 9;
export const PGSS_INVALID: number = -1;
export const PGSS_PLAN: number = 0;
export const PGSS_EXEC: number = 1;
export const PGSS_TRACK_NONE: number = 0;
export const PGSS_TRACK_TOP: number = 1;
export const PGSS_TRACK_ALL: number = 2;

export type pgssVersion = number;

export type pgssStoreKind = number;

export type PGSSTrackLevel = number;

/**
 * Hashtable key that defines the identity of a hashtable entry.  We separate
 * queries by user and by database even if they are otherwise identical.
 *
 * If you add a new key to this struct, make sure to teach pgss_store() to
 * zero the padding bytes.  Otherwise, things will break, because pgss_hash is
 * created using HASH_BLOBS, and thus tag_hash is used to hash this.
 */
export class pgssHashKey extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** user OID */
  get userid(): Oid { return this.$m.getU32(this.$o); }
  set userid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** database OID */
  get dbid(): Oid { return this.$m.getU32(this.$o + 4); }
  set dbid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** query identifier */
  get queryid(): bigint { return this.$m.getI64(this.$o + 8); }
  set queryid(v: bigint) { this.$m.setI64(this.$o + 8, v); }
  /** query executed at top level */
  get toplevel(): boolean { return this.$m.getBool(this.$o + 16); }
  set toplevel(v: boolean) { this.$m.setBool(this.$o + 16, v); }
  static of(p: any): pgssHashKey { return p === null || p.constructor === pgssHashKey ? p : p.$m !== undefined ? new pgssHashKey(p.$m, p.$o) : asView(pgssHashKey, p); }
  static at(p: Ptr, i: number): pgssHashKey { return new pgssHashKey(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): pgssHashKey { return new pgssHashKey(p.$m, p.$o + n); }
  static alloc(n: number = 24): pgssHashKey { const o = reserve(n); return new pgssHashKey(reserved, o); }
  static palloc(n: number = 24): pgssHashKey { const o = allocator.take(allocator.current(), n); return new pgssHashKey(reserved, o); }
  static $size = 24;
}

/** The actual stats counters kept within pgssEntry. */
export class Counters extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** # of times planned/executed */
  calls$at(i: number): bigint { return this.$m.getI64(this.$o + i * 8); }
  calls$put(i: number, v: bigint): bigint { this.$m.setI64(this.$o + i * 8, v); return v; }
  get calls(): Arr<bigint> { return arrIn(this.$m, this.$o, "i64", 2) as any; }
  set calls(v: Arr<bigint>) { setArr(this.calls, v, 2); }
  total_time$at(i: number): number { return this.$m.getF64(this.$o + 16 + i * 8); }
  total_time$put(i: number, v: number): number { this.$m.setF64(this.$o + 16 + i * 8, v); return v; }
  get total_time(): Arr<number> { return arrIn(this.$m, this.$o + 16, "f64", 2) as any; }
  set total_time(v: Arr<number>) { setArr(this.total_time, v, 2); }
  min_time$at(i: number): number { return this.$m.getF64(this.$o + 32 + i * 8); }
  min_time$put(i: number, v: number): number { this.$m.setF64(this.$o + 32 + i * 8, v); return v; }
  get min_time(): Arr<number> { return arrIn(this.$m, this.$o + 32, "f64", 2) as any; }
  set min_time(v: Arr<number>) { setArr(this.min_time, v, 2); }
  max_time$at(i: number): number { return this.$m.getF64(this.$o + 48 + i * 8); }
  max_time$put(i: number, v: number): number { this.$m.setF64(this.$o + 48 + i * 8, v); return v; }
  get max_time(): Arr<number> { return arrIn(this.$m, this.$o + 48, "f64", 2) as any; }
  set max_time(v: Arr<number>) { setArr(this.max_time, v, 2); }
  mean_time$at(i: number): number { return this.$m.getF64(this.$o + 64 + i * 8); }
  mean_time$put(i: number, v: number): number { this.$m.setF64(this.$o + 64 + i * 8, v); return v; }
  get mean_time(): Arr<number> { return arrIn(this.$m, this.$o + 64, "f64", 2) as any; }
  set mean_time(v: Arr<number>) { setArr(this.mean_time, v, 2); }
  sum_var_time$at(i: number): number { return this.$m.getF64(this.$o + 80 + i * 8); }
  sum_var_time$put(i: number, v: number): number { this.$m.setF64(this.$o + 80 + i * 8, v); return v; }
  get sum_var_time(): Arr<number> { return arrIn(this.$m, this.$o + 80, "f64", 2) as any; }
  set sum_var_time(v: Arr<number>) { setArr(this.sum_var_time, v, 2); }
  /** total # of retrieved or affected rows */
  get rows(): bigint { return this.$m.getI64(this.$o + 96); }
  set rows(v: bigint) { this.$m.setI64(this.$o + 96, v); }
  /** # of shared buffer hits */
  get shared_blks_hit(): bigint { return this.$m.getI64(this.$o + 104); }
  set shared_blks_hit(v: bigint) { this.$m.setI64(this.$o + 104, v); }
  /** # of shared disk blocks read */
  get shared_blks_read(): bigint { return this.$m.getI64(this.$o + 112); }
  set shared_blks_read(v: bigint) { this.$m.setI64(this.$o + 112, v); }
  /** # of shared disk blocks dirtied */
  get shared_blks_dirtied(): bigint { return this.$m.getI64(this.$o + 120); }
  set shared_blks_dirtied(v: bigint) { this.$m.setI64(this.$o + 120, v); }
  /** # of shared disk blocks written */
  get shared_blks_written(): bigint { return this.$m.getI64(this.$o + 128); }
  set shared_blks_written(v: bigint) { this.$m.setI64(this.$o + 128, v); }
  /** # of local buffer hits */
  get local_blks_hit(): bigint { return this.$m.getI64(this.$o + 136); }
  set local_blks_hit(v: bigint) { this.$m.setI64(this.$o + 136, v); }
  /** # of local disk blocks read */
  get local_blks_read(): bigint { return this.$m.getI64(this.$o + 144); }
  set local_blks_read(v: bigint) { this.$m.setI64(this.$o + 144, v); }
  /** # of local disk blocks dirtied */
  get local_blks_dirtied(): bigint { return this.$m.getI64(this.$o + 152); }
  set local_blks_dirtied(v: bigint) { this.$m.setI64(this.$o + 152, v); }
  /** # of local disk blocks written */
  get local_blks_written(): bigint { return this.$m.getI64(this.$o + 160); }
  set local_blks_written(v: bigint) { this.$m.setI64(this.$o + 160, v); }
  /** # of temp blocks read */
  get temp_blks_read(): bigint { return this.$m.getI64(this.$o + 168); }
  set temp_blks_read(v: bigint) { this.$m.setI64(this.$o + 168, v); }
  /** # of temp blocks written */
  get temp_blks_written(): bigint { return this.$m.getI64(this.$o + 176); }
  set temp_blks_written(v: bigint) { this.$m.setI64(this.$o + 176, v); }
  get shared_blk_read_time(): number { return this.$m.getF64(this.$o + 184); }
  set shared_blk_read_time(v: number) { this.$m.setF64(this.$o + 184, v); }
  get shared_blk_write_time(): number { return this.$m.getF64(this.$o + 192); }
  set shared_blk_write_time(v: number) { this.$m.setF64(this.$o + 192, v); }
  get local_blk_read_time(): number { return this.$m.getF64(this.$o + 200); }
  set local_blk_read_time(v: number) { this.$m.setF64(this.$o + 200, v); }
  get local_blk_write_time(): number { return this.$m.getF64(this.$o + 208); }
  set local_blk_write_time(v: number) { this.$m.setF64(this.$o + 208, v); }
  /** time spent reading temp blocks, in msec */
  get temp_blk_read_time(): number { return this.$m.getF64(this.$o + 216); }
  set temp_blk_read_time(v: number) { this.$m.setF64(this.$o + 216, v); }
  get temp_blk_write_time(): number { return this.$m.getF64(this.$o + 224); }
  set temp_blk_write_time(v: number) { this.$m.setF64(this.$o + 224, v); }
  /** usage factor */
  get usage(): number { return this.$m.getF64(this.$o + 232); }
  set usage(v: number) { this.$m.setF64(this.$o + 232, v); }
  /** # of WAL records generated */
  get wal_records(): bigint { return this.$m.getI64(this.$o + 240); }
  set wal_records(v: bigint) { this.$m.setI64(this.$o + 240, v); }
  /** # of WAL full page images generated */
  get wal_fpi(): bigint { return this.$m.getI64(this.$o + 248); }
  set wal_fpi(v: bigint) { this.$m.setI64(this.$o + 248, v); }
  /** total amount of WAL generated in bytes */
  get wal_bytes(): bigint { return this.$m.getU64(this.$o + 256); }
  set wal_bytes(v: bigint) { this.$m.setU64(this.$o + 256, v); }
  /** # of times the WAL buffers became full */
  get wal_buffers_full(): bigint { return this.$m.getI64(this.$o + 264); }
  set wal_buffers_full(v: bigint) { this.$m.setI64(this.$o + 264, v); }
  /** total number of JIT functions emitted */
  get jit_functions(): bigint { return this.$m.getI64(this.$o + 272); }
  set jit_functions(v: bigint) { this.$m.setI64(this.$o + 272, v); }
  /** total time to generate jit code */
  get jit_generation_time(): number { return this.$m.getF64(this.$o + 280); }
  set jit_generation_time(v: number) { this.$m.setF64(this.$o + 280, v); }
  get jit_inlining_count(): bigint { return this.$m.getI64(this.$o + 288); }
  set jit_inlining_count(v: bigint) { this.$m.setI64(this.$o + 288, v); }
  /** total time to deform tuples in jit code */
  get jit_deform_time(): number { return this.$m.getF64(this.$o + 296); }
  set jit_deform_time(v: number) { this.$m.setF64(this.$o + 296, v); }
  get jit_deform_count(): bigint { return this.$m.getI64(this.$o + 304); }
  set jit_deform_count(v: bigint) { this.$m.setI64(this.$o + 304, v); }
  /** total time to inline jit code */
  get jit_inlining_time(): number { return this.$m.getF64(this.$o + 312); }
  set jit_inlining_time(v: number) { this.$m.setF64(this.$o + 312, v); }
  get jit_optimization_count(): bigint { return this.$m.getI64(this.$o + 320); }
  set jit_optimization_count(v: bigint) { this.$m.setI64(this.$o + 320, v); }
  /** total time to optimize jit code */
  get jit_optimization_time(): number { return this.$m.getF64(this.$o + 328); }
  set jit_optimization_time(v: number) { this.$m.setF64(this.$o + 328, v); }
  get jit_emission_count(): bigint { return this.$m.getI64(this.$o + 336); }
  set jit_emission_count(v: bigint) { this.$m.setI64(this.$o + 336, v); }
  /** total time to emit jit code */
  get jit_emission_time(): number { return this.$m.getF64(this.$o + 344); }
  set jit_emission_time(v: number) { this.$m.setF64(this.$o + 344, v); }
  get parallel_workers_to_launch(): bigint { return this.$m.getI64(this.$o + 352); }
  set parallel_workers_to_launch(v: bigint) { this.$m.setI64(this.$o + 352, v); }
  get parallel_workers_launched(): bigint { return this.$m.getI64(this.$o + 360); }
  set parallel_workers_launched(v: bigint) { this.$m.setI64(this.$o + 360, v); }
  /** number of calls using a generic plan */
  get generic_plan_calls(): bigint { return this.$m.getI64(this.$o + 368); }
  set generic_plan_calls(v: bigint) { this.$m.setI64(this.$o + 368, v); }
  /** number of calls using a custom plan */
  get custom_plan_calls(): bigint { return this.$m.getI64(this.$o + 376); }
  set custom_plan_calls(v: bigint) { this.$m.setI64(this.$o + 376, v); }
  static of(p: any): Counters { return p === null || p.constructor === Counters ? p : p.$m !== undefined ? new Counters(p.$m, p.$o) : asView(Counters, p); }
  static at(p: Ptr, i: number): Counters { return new Counters(p.$m, p.$o + i * 384); }
  static from(p: Ptr, n: number): Counters { return new Counters(p.$m, p.$o + n); }
  static alloc(n: number = 384): Counters { const o = reserve(n); return new Counters(reserved, o); }
  static palloc(n: number = 384): Counters { const o = allocator.take(allocator.current(), n); return new Counters(reserved, o); }
  static $size = 384;
}

/** Global statistics for pg_stat_statements */
export class pgssGlobalStats extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** # of times entries were deallocated */
  get dealloc(): bigint { return this.$m.getI64(this.$o); }
  set dealloc(v: bigint) { this.$m.setI64(this.$o, v); }
  /** timestamp with all stats reset */
  get stats_reset(): TimestampTz { return this.$m.getI64(this.$o + 8); }
  set stats_reset(v: TimestampTz) { this.$m.setI64(this.$o + 8, v); }
  static of(p: any): pgssGlobalStats { return p === null || p.constructor === pgssGlobalStats ? p : p.$m !== undefined ? new pgssGlobalStats(p.$m, p.$o) : asView(pgssGlobalStats, p); }
  static at(p: Ptr, i: number): pgssGlobalStats { return new pgssGlobalStats(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): pgssGlobalStats { return new pgssGlobalStats(p.$m, p.$o + n); }
  static alloc(n: number = 16): pgssGlobalStats { const o = reserve(n); return new pgssGlobalStats(reserved, o); }
  static palloc(n: number = 16): pgssGlobalStats { const o = allocator.take(allocator.current(), n); return new pgssGlobalStats(reserved, o); }
  static $size = 16;
}

/**
 * Statistics per statement
 *
 * Note: in event of a failure in garbage collection of the query text file,
 * we reset query_offset to zero and query_len to -1.  This will be seen as
 * an invalid state by qtext_fetch().
 */
export class pgssEntry extends bare(pgssHashKey) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** the statistics for this query */
  get counters(): Counters { return new Counters(this.$m, this.$o + 24); }
  set counters(v: Counters) { this.counters.$set(v); }
  /** query text offset in external file */
  get query_offset(): number { return this.$m.getUn64(this.$o + 408); }
  set query_offset(v: number) { this.$m.setUn64(this.$o + 408, v); }
  /** # of valid bytes in query string, or -1 */
  get query_len(): number { return this.$m.getI32(this.$o + 416); }
  set query_len(v: number) { this.$m.setI32(this.$o + 416, v); }
  /** query text encoding */
  get encoding(): number { return this.$m.getI32(this.$o + 420); }
  set encoding(v: number) { this.$m.setI32(this.$o + 420, v); }
  /** timestamp of entry allocation */
  get stats_since(): TimestampTz { return this.$m.getI64(this.$o + 424); }
  set stats_since(v: TimestampTz) { this.$m.setI64(this.$o + 424, v); }
  /** timestamp of last min/max values reset */
  get minmax_stats_since(): TimestampTz { return this.$m.getI64(this.$o + 432); }
  set minmax_stats_since(v: TimestampTz) { this.$m.setI64(this.$o + 432, v); }
  /** protects the counters only */
  get mutex(): slock_t { return this.$m.getI32(this.$o + 440); }
  set mutex(v: slock_t) { this.$m.setI32(this.$o + 440, v); }
  static of(p: any): pgssEntry { return p === null || p.constructor === pgssEntry ? p : p.$m !== undefined ? new pgssEntry(p.$m, p.$o) : asView(pgssEntry, p); }
  static at(p: Ptr, i: number): pgssEntry { return new pgssEntry(p.$m, p.$o + i * 448); }
  static from(p: Ptr, n: number): pgssEntry { return new pgssEntry(p.$m, p.$o + n); }
  static alloc(n: number = 448): pgssEntry { const o = reserve(n); return new pgssEntry(reserved, o); }
  static palloc(n: number = 448): pgssEntry { const o = allocator.take(allocator.current(), n); return new pgssEntry(reserved, o); }
  static $size = 448;
}

/** Global shared state */
export class pgssSharedState extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** protects hashtable search/modification */
  get lock(): LWLockPadded { return new LWLockPadded(this.$m, this.$o); }
  set lock(v: LWLockPadded) { this.lock.$set(v); }
  /** current median usage in hashtable */
  get cur_median_usage(): number { return this.$m.getF64(this.$o + 128); }
  set cur_median_usage(v: number) { this.$m.setF64(this.$o + 128, v); }
  /** current mean entry text length */
  get mean_query_len(): number { return this.$m.getUn64(this.$o + 136); }
  set mean_query_len(v: number) { this.$m.setUn64(this.$o + 136, v); }
  /** protects following fields only: */
  get mutex(): slock_t { return this.$m.getI32(this.$o + 144); }
  set mutex(v: slock_t) { this.$m.setI32(this.$o + 144, v); }
  /** current extent of query file */
  get extent(): number { return this.$m.getUn64(this.$o + 152); }
  set extent(v: number) { this.$m.setUn64(this.$o + 152, v); }
  /** number of active writers to query file */
  get n_writers(): number { return this.$m.getI32(this.$o + 160); }
  set n_writers(v: number) { this.$m.setI32(this.$o + 160, v); }
  /** query file garbage collection cycle count */
  get gc_count(): number { return this.$m.getI32(this.$o + 164); }
  set gc_count(v: number) { this.$m.setI32(this.$o + 164, v); }
  /** global statistics for pgss */
  get stats(): pgssGlobalStats { return new pgssGlobalStats(this.$m, this.$o + 168); }
  set stats(v: pgssGlobalStats) { this.stats.$set(v); }
  static of(p: any): pgssSharedState { return p === null || p.constructor === pgssSharedState ? p : p.$m !== undefined ? new pgssSharedState(p.$m, p.$o) : asView(pgssSharedState, p); }
  static at(p: Ptr, i: number): pgssSharedState { return new pgssSharedState(p.$m, p.$o + i * 184); }
  static from(p: Ptr, n: number): pgssSharedState { return new pgssSharedState(p.$m, p.$o + n); }
  static alloc(n: number = 184): pgssSharedState { const o = reserve(n); return new pgssSharedState(reserved, o); }
  static palloc(n: number = 184): pgssSharedState { const o = allocator.take(allocator.current(), n); return new pgssSharedState(reserved, o); }
  static $size = 184;
}

/** For error reports. */
const $c = 'pg_stat_statements.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("pg_stat_statements"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

// Location of permanent stats file (valid when database is shut down)
// Location of external query text file.
// Magic number identifying the stats file format
export let PGSS_FILE_HEADER: number = 0x20250731;
export function set_PGSS_FILE_HEADER(v: number): number { return (PGSS_FILE_HEADER = v); }

// PostgreSQL major version number, changes in which invalidate all entries
export let PGSS_PG_MAJOR_VERSION: number = Math.trunc(PG_VERSION_NUM / 100);
export function set_PGSS_PG_MAJOR_VERSION(v: number): number { return (PGSS_PG_MAJOR_VERSION = v); }

// XXX: Should USAGE_EXEC reflect execution time and/or buffer usage?
// including initial planning
// initial assumed median usage
// initial assumed mean query length
// decreased every entry_dealloc
// factor for sticky entries
// free this % of entries at once
// Extension version number, for supporting older extension versions' objects
// PGSS_PLAN and PGSS_EXEC must be respectively 0 and 1 as they're used to
// reference the underlying values in the arrays in the Counters struct,
// and this order is required in pg_stat_statements_internal().
// Hashtable key that defines the identity of a hashtable entry.  We separate
// queries by user and by database even if they are otherwise identical.
//
// If you add a new key to this struct, make sure to teach pgss_store() to
// zero the padding bytes.  Otherwise, things will break, because pgss_hash is
// created using HASH_BLOBS, and thus tag_hash is used to hash this.
// user OID
// database OID
// query identifier
// query executed at top level
// The actual stats counters kept within pgssEntry.
// # of times planned/executed
// total planning/execution time,
// in msec
// minimum planning/execution time in
// msec since min/max reset
// maximum planning/execution time in
// msec since min/max reset
// mean planning/execution time in
// msec
// sum of variances in
// planning/execution time in msec
// total # of retrieved or affected rows
// # of shared buffer hits
// # of shared disk blocks read
// # of shared disk blocks dirtied
// # of shared disk blocks written
// # of local buffer hits
// # of local disk blocks read
// # of local disk blocks dirtied
// # of local disk blocks written
// # of temp blocks read
// # of temp blocks written
// time spent reading shared blocks,
// in msec
// time spent writing shared blocks,
// in msec
// time spent reading local blocks, in
// msec
// time spent writing local blocks, in
// msec
// time spent reading temp blocks, in msec
// time spent writing temp blocks, in
// msec
// usage factor
// # of WAL records generated
// # of WAL full page images generated
// total amount of WAL generated in bytes
// # of times the WAL buffers became full
// total number of JIT functions emitted
// total time to generate jit code
// number of times inlining time has been
// > 0
// total time to deform tuples in jit code
// number of times deform time has been >
// 0
// total time to inline jit code
// number of times optimization time
// has been > 0
// total time to optimize jit code
// number of times emission time has been
// > 0
// total time to emit jit code
// # of parallel workers planned
// to be launched
// # of parallel workers actually
// launched
// number of calls using a generic plan
// number of calls using a custom plan
// Global statistics for pg_stat_statements
// # of times entries were deallocated
// timestamp with all stats reset
// Statistics per statement
//
// Note: in event of a failure in garbage collection of the query text file,
// we reset query_offset to zero and query_len to -1.  This will be seen as
// an invalid state by qtext_fetch().
// hash key of entry - MUST BE FIRST
// the statistics for this query
// query text offset in external file
// # of valid bytes in query string, or -1
// query text encoding
// timestamp of entry allocation
// timestamp of last min/max values reset
// protects the counters only
// Global shared state
// protects hashtable search/modification
// current median usage in hashtable
// current mean entry text length
// protects following fields only:
// current extent of query file
// number of active writers to query file
// query file garbage collection cycle count
// global statistics for pgss
// Links to shared memory state
export let pgss: pgssSharedState = null;
export function set_pgss(v: pgssSharedState): pgssSharedState { return (pgss = v); }

export let pgss_hash: HTAB = null;
export function set_pgss_hash(v: HTAB): HTAB { return (pgss_hash = v); }

export const pgss_shmem_callbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: pgss_shmem_request, init_fn: pgss_shmem_init });

// ---- Local variables ----
// Current nesting depth of planner/ExecutorRun/ProcessUtility calls
export let nesting_level: number = 0;
export function set_nesting_level(v: number): number { return (nesting_level = v); }

// Saved hook values
export let prev_post_parse_analyze_hook: post_parse_analyze_hook_type = null;
export function set_prev_post_parse_analyze_hook(v: post_parse_analyze_hook_type): post_parse_analyze_hook_type { return (prev_post_parse_analyze_hook = v); }

export let prev_planner_hook: planner_hook_type = null;
export function set_prev_planner_hook(v: planner_hook_type): planner_hook_type { return (prev_planner_hook = v); }

export let prev_ExecutorStart: ExecutorStart_hook_type = null;
export function set_prev_ExecutorStart(v: ExecutorStart_hook_type): ExecutorStart_hook_type { return (prev_ExecutorStart = v); }

export let prev_ExecutorRun: ExecutorRun_hook_type = null;
export function set_prev_ExecutorRun(v: ExecutorRun_hook_type): ExecutorRun_hook_type { return (prev_ExecutorRun = v); }

export let prev_ExecutorFinish: ExecutorFinish_hook_type = null;
export function set_prev_ExecutorFinish(v: ExecutorFinish_hook_type): ExecutorFinish_hook_type { return (prev_ExecutorFinish = v); }

export let prev_ExecutorEnd: ExecutorEnd_hook_type = null;
export function set_prev_ExecutorEnd(v: ExecutorEnd_hook_type): ExecutorEnd_hook_type { return (prev_ExecutorEnd = v); }

export let prev_ProcessUtility: ProcessUtility_hook_type = null;
export function set_prev_ProcessUtility(v: ProcessUtility_hook_type): ProcessUtility_hook_type { return (prev_ProcessUtility = v); }

// ---- GUC variables ----
// track no statements
// only top level statements
// all statements, including nested ones
export const track_options: config_enum_entry[] = structArray(config_enum_entry, 4, [{ name: $("none"), val: PGSS_TRACK_NONE, hidden: false }, { name: $("top"), val: PGSS_TRACK_TOP, hidden: false }, { name: $("all"), val: PGSS_TRACK_ALL, hidden: false }, { name: null, val: 0, hidden: false }]);

export let pgss_max: number = 5000; // max # statements to track
export function set_pgss_max(v: number): number { return (pgss_max = v); }

export let pgss_track: number = PGSS_TRACK_TOP; // tracking level
export function set_pgss_track(v: number): number { return (pgss_track = v); }

export let pgss_track_utility: boolean = true; // whether to track utility commands
export function set_pgss_track_utility(v: boolean): boolean { return (pgss_track_utility = v); }

export let pgss_track_planning: boolean = false;
export function set_pgss_track_planning(v: boolean): boolean { return (pgss_track_planning = v); }

// whether to track planning
// duration
export let pgss_save: boolean = true; // whether to save stats across shutdown
export function set_pgss_save(v: boolean): boolean { return (pgss_save = v); }

/** ---- Function declarations ---- */
let pg_finfo_pg_stat_statements_reset$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_stat_statements_reset(): Pg_finfo_record {
  return pg_finfo_pg_stat_statements_reset$my_finfo;
}

let pg_finfo_pg_stat_statements_reset_1_7$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_stat_statements_reset_1_7(): Pg_finfo_record {
  return pg_finfo_pg_stat_statements_reset_1_7$my_finfo;
}

let pg_finfo_pg_stat_statements_reset_1_11$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_stat_statements_reset_1_11(): Pg_finfo_record {
  return pg_finfo_pg_stat_statements_reset_1_11$my_finfo;
}

let pg_finfo_pg_stat_statements_1_2$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_stat_statements_1_2(): Pg_finfo_record {
  return pg_finfo_pg_stat_statements_1_2$my_finfo;
}

let pg_finfo_pg_stat_statements_1_3$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_stat_statements_1_3(): Pg_finfo_record {
  return pg_finfo_pg_stat_statements_1_3$my_finfo;
}

let pg_finfo_pg_stat_statements_1_8$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_stat_statements_1_8(): Pg_finfo_record {
  return pg_finfo_pg_stat_statements_1_8$my_finfo;
}

let pg_finfo_pg_stat_statements_1_9$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_stat_statements_1_9(): Pg_finfo_record {
  return pg_finfo_pg_stat_statements_1_9$my_finfo;
}

let pg_finfo_pg_stat_statements_1_10$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_stat_statements_1_10(): Pg_finfo_record {
  return pg_finfo_pg_stat_statements_1_10$my_finfo;
}

let pg_finfo_pg_stat_statements_1_11$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_stat_statements_1_11(): Pg_finfo_record {
  return pg_finfo_pg_stat_statements_1_11$my_finfo;
}

let pg_finfo_pg_stat_statements_1_12$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_stat_statements_1_12(): Pg_finfo_record {
  return pg_finfo_pg_stat_statements_1_12$my_finfo;
}

let pg_finfo_pg_stat_statements_1_13$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_stat_statements_1_13(): Pg_finfo_record {
  return pg_finfo_pg_stat_statements_1_13$my_finfo;
}

let pg_finfo_pg_stat_statements$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_stat_statements(): Pg_finfo_record {
  return pg_finfo_pg_stat_statements$my_finfo;
}

let pg_finfo_pg_stat_statements_info$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_stat_statements_info(): Pg_finfo_record {
  return pg_finfo_pg_stat_statements_info$my_finfo;
}

/** Module load callback */
export function _PG_init(): void {
  // In order to create our shared memory area, we have to be loaded via
  // shared_preload_libraries.  If not, fall out without hooking into any of
  // the main system.  (We don't throw error here because it seems useful to
  // allow the pg_stat_statements functions to be created even when the
  // module isn't active.  The functions must protect themselves against
  // being called then, however.)
  if (!process_shared_preload_libraries_in_progress) {
    return;
  }
  // Inform the postmaster that we want to enable query_id calculation if
  // compute_query_id is set to auto.
  EnableQueryId();
  // Define (or redefine) custom GUC variables.
  DefineCustomIntVariable($("pg_stat_statements.max"), $("Sets the maximum number of statements tracked by pg_stat_statements."), null, globalRef(() => pgss_max, (v) => { pgss_max = v; }, "i32"), 5000, 100, Math.trunc(INT_MAX / 2), PGC_POSTMASTER, 0, null, null, null);
  DefineCustomEnumVariable($("pg_stat_statements.track"), $("Selects which statements are tracked by pg_stat_statements."), null, globalRef(() => pgss_track, (v) => { pgss_track = v; }, "i32"), PGSS_TRACK_TOP, firstOf(track_options), PGC_SUSET, 0, null, null, null);
  DefineCustomBoolVariable($("pg_stat_statements.track_utility"), $("Selects whether utility commands are tracked by pg_stat_statements."), null, globalRef(() => pgss_track_utility, (v) => { pgss_track_utility = v; }, "bool"), true, PGC_SUSET, 0, null, null, null);
  DefineCustomBoolVariable($("pg_stat_statements.track_planning"), $("Selects whether planning duration is tracked by pg_stat_statements."), null, globalRef(() => pgss_track_planning, (v) => { pgss_track_planning = v; }, "bool"), false, PGC_SUSET, 0, null, null, null);
  DefineCustomBoolVariable($("pg_stat_statements.save"), $("Save pg_stat_statements statistics across server shutdowns."), null, globalRef(() => pgss_save, (v) => { pgss_save = v; }, "bool"), true, PGC_SIGHUP, 0, null, null, null);
  MarkGUCPrefixReserved($("pg_stat_statements"));
  // Register our shared memory needs.
  RegisterShmemCallbacks(pgss_shmem_callbacks);
  // Install hooks.
  prev_post_parse_analyze_hook = post_parse_analyze_hook;
  set_post_parse_analyze_hook(pgss_post_parse_analyze);
  prev_planner_hook = planner_hook;
  set_planner_hook(pgss_planner);
  prev_ExecutorStart = ExecutorStart_hook;
  set_ExecutorStart_hook(pgss_ExecutorStart);
  prev_ExecutorRun = ExecutorRun_hook;
  set_ExecutorRun_hook(pgss_ExecutorRun);
  prev_ExecutorFinish = ExecutorFinish_hook;
  set_ExecutorFinish_hook(pgss_ExecutorFinish);
  prev_ExecutorEnd = ExecutorEnd_hook;
  set_ExecutorEnd_hook(pgss_ExecutorEnd);
  prev_ProcessUtility = ProcessUtility_hook;
  set_ProcessUtility_hook(pgss_ProcessUtility);
}

/**
 * shmem request callback: Request shared memory resources.
 *
 * This is called at postmaster startup.  Note that the shared memory isn't
 * allocated here yet, this merely register our needs.
 *
 * In EXEC_BACKEND mode, this is also called in each backend, to re-attach to
 * the shared memory area that was already initialized.
 */
export function pgss_shmem_request(arg: any): void {
  ShmemRequestHashWithOpts(struct(ShmemHashOpts, { name_: $("pg_stat_statements hash"), nelems: BigInt(pgss_max), hash_info: { keysize: pgssHashKey.$size, entrysize: sizeof(pgssEntry) }, hash_flags: 40, ptr_: globalRef(() => pgss_hash, (v) => { pgss_hash = v; }, "ptr") }));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("pg_stat_statements"), size: pgssSharedState.$size, ptr: viewRef(globalRef(() => pgss, (v) => { pgss = v; }, "ptr"), pgssSharedState) }));
}

/**
 * shmem init callback: Initialize our shared memory data structures at
 * postmaster startup.
 *
 * Load any pre-existing statistics from file.  Also create and load the
 * query-texts file, which is expected to exist (even if empty) while the
 * module is enabled.
 */
export function pgss_shmem_init(arg: any): void {
  let tranche_id: number = 0;
  let file: FILE = null;
  let qfile: FILE = null;
  let header = scalarBox("u32", 0);
  let num = scalarBox("i64", 0n);
  let pgver = scalarBox("i32", 0);
  let buffer_size: number = 0;
  let buffer: Ptr = null;
  let $pc = 0;
  jump: for (;;) {
    switch ($pc) {
      case 0:
        file = null;
        qfile = null;
        buffer = null;
        // We already checked that we're loaded from shared_preload_libraries in
        // _PG_init(), so we should not get here after postmaster startup.
        // Initialize the shmem area with no statistics.
        tranche_id = LWLockNewTrancheId($("pg_stat_statements"));
        LWLockInitialize(pgss.lock.lock, tranche_id);
        pgss.cur_median_usage = ASSUMED_MEDIAN_INIT;
        pgss.mean_query_len = ASSUMED_LENGTH_INIT;
        SpinLockInit(refAt(pgss, 144, "i32"));
        pgss.extent = 0;
        pgss.n_writers = 0;
        pgss.gc_count = 0;
        pgss.$m.setI64(pgss.$o + 168 /* stats.dealloc */, 0n);
        pgss.$m.setI64(pgss.$o + 176 /* stats.stats_reset */, GetCurrentTimestamp());
        // The hash table must've also been initialized by now
        // Set up a shmem exit hook to dump the statistics to disk on postmaster
        // (or standalone backend) exit.
        on_shmem_exit(pgss_shmem_shutdown, 0);
        // Load any pre-existing statistics from file.
        //
        // Note: we don't bother with locks here, because there should be no other
        // processes running when this code is reached.
        // Unlink query text file possibly left over from crash
        unlink($("pg_stat_tmp/pgss_query_texts.stat"));
        // Allocate new query text temp file
        qfile = AllocateFile($("pg_stat_tmp/pgss_query_texts.stat"), $("w"));
        if (qfile === null) {
          { $pc = 3; continue jump; }
        }
        // If we were told not to load old statistics, we're done.  (Note we do
        // not try to unlink any old dump file in this case.  This seems a bit
        // questionable but it's the historical behavior.)
        if (!pgss_save) {
          FreeFile(qfile);
          return;
        }
        // Attempt to load old statistics from the dump file.
        file = AllocateFile($("pg_stat/pg_stat_statements.stat"), $("r"));
        if (file === null) {
          if (errno !== ENOENT) {
            { $pc = 1; continue jump; }
          }
          // No existing persisted stats file, so we're done
          FreeFile(qfile);
          return;
        }
        buffer_size = 2048;
        buffer = palloc(buffer_size);
        if (fread(typed(header, "u32"), 4, 1, file) !== 1 || fread(typed(pgver, "i32"), 4, 1, file) !== 1 || fread(typed(num, "i64"), 8, 1, file) !== 1) {
          { $pc = 1; continue jump; }
        }
        if (header[0] !== PGSS_FILE_HEADER || pgver[0] >>> 0 !== PGSS_PG_MAJOR_VERSION) {
          { $pc = 2; continue jump; }
        }
        for (let i: bigint = 0n; i < num[0]; i++) {
          let entry: pgssEntry = null;
          let query_offset: number = 0;
          const temp = pgssEntry.alloc();
          if (fread(temp, sizeof(pgssEntry), 1, file) !== 1) {
            { $pc = 1; continue jump; }
          }
          // Encoding is the only field we can easily sanity-check
          if (!(temp.encoding >= 0 && temp.encoding <= PG_KOI8U && temp.encoding !== PG_UNUSED_1)) {
            { $pc = 2; continue jump; }
          }
          // Resize buffer as needed
          if (temp.query_len >= buffer_size) {
            buffer_size = buffer_size * 2 > temp.query_len + 1 ? buffer_size * 2 : temp.query_len + 1;
            buffer = repalloc(buffer, buffer_size);
          }
          if (fread(buffer, 1, temp.query_len + 1, file) !== temp.query_len + 1) {
            { $pc = 1; continue jump; }
          }
          // Should have a trailing null, but let's make sure
          buffer.$m.i8[buffer.$o + temp.query_len] = 0 /* \x0 */;
          // Skip loading "sticky" entries
          if (BigInt.asIntN(64, temp.counters.calls$at(PGSS_PLAN) + temp.counters.calls$at(PGSS_EXEC)) === 0n) {
            continue;
          }
          // Store the query text
          query_offset = pgss.extent;
          if (fwrite(buffer, 1, temp.query_len + 1, qfile) !== temp.query_len + 1) {
            { $pc = 3; continue jump; }
          }
          pgss.extent += temp.query_len + 1;
          // make the hashtable entry (discards old entries if too many)
          entry = entry_alloc(temp, query_offset, temp.query_len, temp.encoding, false);
          // copy in the actual stats
          setPlain(entry.counters, temp.counters, 384);
          entry.stats_since = temp.stats_since;
          entry.minmax_stats_since = temp.minmax_stats_since;
        }
        // Read global statistics for pg_stat_statements
        if (fread(pgss.stats, pgssGlobalStats.$size, 1, file) !== 1) {
          { $pc = 1; continue jump; }
        }
        pfree(buffer);
        FreeFile(file);
        FreeFile(qfile);
        // Remove the persisted stats file so it's not included in
        // backups/replication standbys, etc.  A new file will be written on next
        // shutdown.
        //
        // Note: it's okay if the PGSS_TEXT_FILE is included in a basebackup,
        // because we remove that file on startup; it acts inversely to
        // PGSS_DUMP_FILE, in that it is only supposed to be around when the
        // server is running, whereas PGSS_DUMP_FILE is only supposed to be around
        // when the server is not running.  Leaving the file creates no danger of
        // a newly restored database having a spurious record of execution costs,
        // which is what we're really concerned about here.
        unlink($("pg_stat/pg_stat_statements.stat"));
        return;
      case 1: // read_error
        ereport(15, $c, 694, 'pgss_shmem_init')?.(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", "pg_stat/pg_stat_statements.stat"));
        { $pc = 4; continue jump; }
      case 2: // data_error
        ereport(15, $c, 700, 'pgss_shmem_init')?.(errcode(50856066), errmsg("ignoring invalid data in file \"%s\"", "pg_stat/pg_stat_statements.stat"));
        { $pc = 4; continue jump; }
      case 3: // write_error
        ereport(15, $c, 706, 'pgss_shmem_init')?.(errcode_for_file_access(), errmsg("could not write file \"%s\": %m", "pg_stat_tmp/pgss_query_texts.stat"));
      case 4: // fail
        if (buffer) {
          pfree(buffer);
        }
        if (file) {
          FreeFile(file);
        }
        if (qfile) {
          FreeFile(qfile);
        }
        // If possible, throw away the bogus file; ignore any error
        unlink($("pg_stat/pg_stat_statements.stat"));
    }
    break;
  }
  // Don't unlink PGSS_TEXT_FILE here; it should always be around while the
  // server is running with pg_stat_statements enabled
}

/**
 * shmem_shutdown hook: Dump statistics into file.
 *
 * Note: we don't bother with acquiring lock, because there should be no
 * other processes running when this is called.
 */
export function pgss_shmem_shutdown(code: number, arg: Datum): void {
  let file: FILE = null;
  let qbuffer: Ptr = null;
  let qbuffer_size = [0];
  let hash_seq: HASH_SEQ_STATUS;
  let num_entries = scalarBox("i64", 0n);
  let entry: pgssEntry = null;
  error: {
    qbuffer = null;
    qbuffer_size[0] = 0;
    hash_seq = new HASH_SEQ_STATUS();
    // Don't try to dump during a crash.
    if (code) {
      return;
    }
    // Safety check ... shouldn't get here unless shmem is set up.
    if (pgss === null || pgss_hash === null) {
      return;
    }
    // Don't dump if told not to.
    if (!pgss_save) {
      return;
    }
    file = AllocateFile($("pg_stat/pg_stat_statements.stat.tmp"), $("w"));
    if (file === null) {
      break error;
    }
    if (fwrite(globalRef(() => PGSS_FILE_HEADER, (v) => { PGSS_FILE_HEADER = v; }, "u32"), 4, 1, file) !== 1) {
      break error;
    }
    if (fwrite(globalRef(() => PGSS_PG_MAJOR_VERSION, (v) => { PGSS_PG_MAJOR_VERSION = v; }, "u32"), 4, 1, file) !== 1) {
      break error;
    }
    num_entries[0] = hash_get_num_entries(pgss_hash);
    if (fwrite(typed(num_entries, "i64"), 8, 1, file) !== 1) {
      break error;
    }
    qbuffer = qtext_load_file(qbuffer_size);
    if (qbuffer === null) {
      break error;
    }
    // When serializing to disk, we store query texts immediately after their
    // entry data.  Any orphaned query texts are thereby excluded.
    hash_seq_init(hash_seq, pgss_hash);
    while ((entry = pgssEntry.of(hash_seq_search(hash_seq))) !== null) {
      const len: number = entry.query_len;
      const qstr: Ptr = qtext_fetch(entry.query_offset, len, qbuffer, qbuffer_size[0]);
      if (qstr === null) {
        continue;
      }
      // Ignore any entries with bogus texts
      if (fwrite(entry, sizeof(pgssEntry), 1, file) !== 1 || fwrite(qstr, 1, len + 1, file) !== len + 1) {
        // note: we assume hash_seq_term won't change errno
        hash_seq_term(hash_seq);
        break error;
      }
    }
    // Dump global statistics for pg_stat_statements
    if (fwrite(pgss.stats, pgssGlobalStats.$size, 1, file) !== 1) {
      break error;
    }
    pfree(qbuffer);
    qbuffer = null;
    if (FreeFile(file)) {
      file = null;
      break error;
    }
    // Rename file into place, so we atomically replace any old one.
    durable_rename($("pg_stat/pg_stat_statements.stat.tmp"), $("pg_stat/pg_stat_statements.stat"), LOG);
    // Unlink query-texts file; it's not needed while shutdown
    unlink($("pg_stat_tmp/pgss_query_texts.stat"));
    return;
  }
  ereport(15, $c, 817, 'pgss_shmem_shutdown')?.(errcode_for_file_access(), errmsg("could not write file \"%s\": %m", "pg_stat/pg_stat_statements.stat.tmp"));
  if (qbuffer) {
    pfree(qbuffer);
  }
  if (file) {
    FreeFile(file);
  }
  unlink($("pg_stat/pg_stat_statements.stat.tmp"));
  unlink($("pg_stat_tmp/pgss_query_texts.stat"));
}

/** Post-parse-analysis hook: mark query with a queryId */
export function pgss_post_parse_analyze(pstate: ParseState, query: Query, jstate: JumbleState): void {
  if (prev_post_parse_analyze_hook) {
    prev_post_parse_analyze_hook(pstate, query, jstate);
  }
  // Safety check...
  if (pgss === null || pgss_hash === null || !(!(ParallelWorkerNumber >= 0) && (pgss_track === PGSS_TRACK_ALL || pgss_track === PGSS_TRACK_TOP && nesting_level === 0))) {
    return;
  }
  // If it's EXECUTE, clear the queryId so that stats will accumulate for
  // the underlying PREPARE.  But don't do this if we're not tracking
  // utility statements, to avoid messing up another extension that might be
  // tracking them.
  if (query.utilityStmt) {
    if (pgss_track_utility && query.utilityStmt.type === T_ExecuteStmt) {
      query.queryId = 0n;
      return;
    }
  }
  // If query jumbling were able to identify any ignorable constants, we
  // immediately create a hash table entry for the query, so that we can
  // record the normalized form of the query string.  If there were no such
  // constants, the normalized string would be the same as the query text
  // anyway, so there's no need for an early entry.
  if (jstate !== null && jstate.clocations_count > 0) {
    pgss_store(pstate.p_sourcetext, query.queryId, query.stmt_location, query.stmt_len, 4294967295, 0, 0n, null, null, null, jstate, 0, 0, PLAN_STMT_UNKNOWN);
  }
}

/**
 * Planner hook: forward to regular planner, but measure planning time
 * if needed.
 */
export function pgss_planner(parse: Query, query_string: Ptr, cursorOptions: number, boundParams: ParamListInfoData, es: ExplainState): PlannedStmt {
  let result: PlannedStmt = null;
  // We can't process the query if no query_string is provided, as
  // pgss_store needs it.  We also ignore query without queryid, as it would
  // be treated as a utility statement, which may not be the case.
  if (!(ParallelWorkerNumber >= 0) && (pgss_track === PGSS_TRACK_ALL || pgss_track === PGSS_TRACK_TOP && nesting_level === 0) && pgss_track_planning && query_string !== null && parse.queryId !== 0n) {
    let bufusage_start = BufferUsage.alloc();
    // We need to track buffer usage as the planner can access them.
    bufusage_start.$set(pgBufferUsage);
    let walusage_start = WalUsage.alloc();
    // Similarly the planner could write some WAL records in some cases
    // (e.g. setting a hint bit with those being WAL-logged)
    setPlain(walusage_start, pgWalUsage, 40);
    let start = new instr_time();
    start.$set(pg_get_ticks());
    nesting_level++;
    const $ctx1 = tryStart();
    try {
      {
        if (prev_planner_hook) {
          result = prev_planner_hook(parse, query_string, cursorOptions, boundParams, es);
        } else {
          result = standard_planner(parse, query_string, cursorOptions, boundParams, es);
        }
      }
    } finally {
      finallyError($ctx1);
      {
        nesting_level--;
      }
    }
    let duration = new instr_time();
    duration.$set(pg_get_ticks());
    duration.ticks = BigInt.asIntN(64, duration.ticks - start.ticks);
    const bufusage = BufferUsage.alloc();
    // calc differences of buffer counters.
    memset(bufusage, 0, BufferUsage.$size);
    BufferUsageAccumDiff(bufusage, pgBufferUsage, bufusage_start);
    const walusage = WalUsage.alloc();
    // calc differences of WAL counters.
    memset(walusage, 0, WalUsage.$size);
    WalUsageAccumDiff(walusage, pgWalUsage, walusage_start);
    pgss_store(query_string, parse.queryId, parse.stmt_location, parse.stmt_len, PGSS_PLAN, Number(pg_ticks_to_ns(duration.ticks)) / 1000000, 0n, bufusage, walusage, null, null, 0, 0, result.planOrigin);
  } else {
    // Even though we're not tracking plan time for this statement, we
    // must still increment the nesting level, to ensure that functions
    // evaluated during planning are not seen as top-level calls.
    nesting_level++;
    const $ctx2 = tryStart();
    try {
      {
        if (prev_planner_hook) {
          result = prev_planner_hook(parse, query_string, cursorOptions, boundParams, es);
        } else {
          result = standard_planner(parse, query_string, cursorOptions, boundParams, es);
        }
      }
    } finally {
      finallyError($ctx2);
      {
        nesting_level--;
      }
    }
  }
  return result;
}

/** ExecutorStart hook: start up tracking if needed */
export function pgss_ExecutorStart(queryDesc: QueryDesc, eflags: number): void {
  // If query has queryId zero, don't track it.  This prevents double
  // counting of optimizable statements that are directly contained in
  // utility statements.
  if (!(ParallelWorkerNumber >= 0) && (pgss_track === PGSS_TRACK_ALL || pgss_track === PGSS_TRACK_TOP && nesting_level === 0) && queryDesc.plannedstmt.queryId !== 0n) {
    // Request all summary instrumentation, i.e. timing, buffers and WAL
    queryDesc.query_instr_options = queryDesc.query_instr_options | INSTRUMENT_ALL;
  }
  if (prev_ExecutorStart) {
    prev_ExecutorStart(queryDesc, eflags);
  } else {
    standard_ExecutorStart(queryDesc, eflags);
  }
}

/** ExecutorRun hook: all we need do is track nesting depth */
export function pgss_ExecutorRun(queryDesc: QueryDesc, direction: ScanDirection, count: bigint): void {
  nesting_level++;
  const $ctx1 = tryStart();
  try {
    {
      if (prev_ExecutorRun) {
        prev_ExecutorRun(queryDesc, direction, count);
      } else {
        standard_ExecutorRun(queryDesc, direction, count);
      }
    }
  } finally {
    finallyError($ctx1);
    {
      nesting_level--;
    }
  }
}

/** ExecutorFinish hook: all we need do is track nesting depth */
export function pgss_ExecutorFinish(queryDesc: QueryDesc): void {
  nesting_level++;
  const $ctx1 = tryStart();
  try {
    {
      if (prev_ExecutorFinish) {
        prev_ExecutorFinish(queryDesc);
      } else {
        standard_ExecutorFinish(queryDesc);
      }
    }
  } finally {
    finallyError($ctx1);
    {
      nesting_level--;
    }
  }
}

/** ExecutorEnd hook: store results if needed */
export function pgss_ExecutorEnd(queryDesc: QueryDesc): void {
  const queryId: bigint = queryDesc.plannedstmt.queryId;
  if (queryId !== 0n && queryDesc.query_instr !== null && (!(ParallelWorkerNumber >= 0) && (pgss_track === PGSS_TRACK_ALL || pgss_track === PGSS_TRACK_TOP && nesting_level === 0))) {
    pgss_store(queryDesc.sourceText, queryId, queryDesc.plannedstmt.stmt_location, queryDesc.plannedstmt.stmt_len, PGSS_EXEC, Number(pg_ticks_to_ns(queryDesc.query_instr.total.ticks)) / 1000000, queryDesc.estate.es_total_processed, queryDesc.query_instr.bufusage, queryDesc.query_instr.walusage, queryDesc.estate.es_jit ? queryDesc.estate.es_jit.instr : null, null, queryDesc.estate.es_parallel_workers_to_launch, queryDesc.estate.es_parallel_workers_launched, queryDesc.plannedstmt.planOrigin);
  }
  if (prev_ExecutorEnd) {
    prev_ExecutorEnd(queryDesc);
  } else {
    standard_ExecutorEnd(queryDesc);
  }
}

/** ProcessUtility hook */
export function pgss_ProcessUtility(pstmt: PlannedStmt, queryString: Ptr, readOnlyTree: boolean, context: ProcessUtilityContext, params: ParamListInfoData, queryEnv: QueryEnvironment, dest: DestReceiver, qc: QueryCompletion): void {
  const parsetree: Node = pstmt.utilityStmt;
  const saved_queryId: bigint = pstmt.queryId;
  const saved_stmt_location: number = pstmt.stmt_location;
  const saved_stmt_len: number = pstmt.stmt_len;
  const saved_planOrigin: PlannedStmtOrigin = pstmt.planOrigin;
  const enabled: boolean = pgss_track_utility && (!(ParallelWorkerNumber >= 0) && (pgss_track === PGSS_TRACK_ALL || pgss_track === PGSS_TRACK_TOP && nesting_level === 0));
  // Force utility statements to get queryId zero.  We do this even in cases
  // where the statement contains an optimizable statement for which a
  // queryId could be derived (such as EXPLAIN or DECLARE CURSOR).  For such
  // cases, runtime control will first go through ProcessUtility and then
  // the executor, and we don't want the executor hooks to do anything,
  // since we are already measuring the statement's costs at the utility
  // level.
  //
  // Note that this is only done if pg_stat_statements is enabled and
  // configured to track utility statements, in the unlikely possibility
  // that user configured another extension to handle utility statements
  // only.
  if (enabled) {
    pstmt.queryId = 0n;
  }
  // If it's an EXECUTE statement, we don't track it and don't increment the
  // nesting level.  This allows the cycles to be charged to the underlying
  // PREPARE instead (by the Executor hooks), which is much more useful.
  //
  // We also don't track execution of PREPARE.  If we did, we would get one
  // hash table entry for the PREPARE (with hash calculated from the query
  // string), and then a different one with the same query string (but hash
  // calculated from the query tree) would be used to accumulate costs of
  // ensuing EXECUTEs.  This would be confusing.  Since PREPARE doesn't
  // actually run the planner (only parse+rewrite), its costs are generally
  // pretty negligible and it seems okay to just ignore it.
  if (enabled && parsetree.type !== T_ExecuteStmt && parsetree.type !== T_PrepareStmt) {
    let rows: bigint = 0n;
    let bufusage_start = BufferUsage.alloc();
    bufusage_start.$set(pgBufferUsage);
    let walusage_start = WalUsage.alloc();
    setPlain(walusage_start, pgWalUsage, 40);
    let start = new instr_time();
    start.$set(pg_get_ticks());
    nesting_level++;
    const $ctx1 = tryStart();
    try {
      {
        if (prev_ProcessUtility) {
          prev_ProcessUtility(pstmt, queryString, readOnlyTree, context, params, queryEnv, dest, qc);
        } else {
          standard_ProcessUtility(pstmt, queryString, readOnlyTree, context, params, queryEnv, dest, qc);
        }
      }
    } finally {
      finallyError($ctx1);
      {
        nesting_level--;
      }
    }
    // CAUTION: do not access the *pstmt data structure again below here.
    // If it was a ROLLBACK or similar, that data structure may have been
    // freed.  We must copy everything we still need into local variables,
    // which we did above.
    //
    // For the same reason, we can't risk restoring pstmt->queryId to its
    // former value, which'd otherwise be a good idea.
    pstmt = null;
    let duration = new instr_time();
    duration.$set(pg_get_ticks());
    duration.ticks = BigInt.asIntN(64, duration.ticks - start.ticks);
    // Track the total number of rows retrieved or affected by the utility
    // statements of COPY, FETCH, CREATE TABLE AS, CREATE MATERIALIZED
    // VIEW, REFRESH MATERIALIZED VIEW and SELECT INTO.
    rows = qc !== null && (qc.commandTag === CMDTAG_COPY || qc.commandTag === CMDTAG_FETCH || qc.commandTag === CMDTAG_SELECT || qc.commandTag === CMDTAG_REFRESH_MATERIALIZED_VIEW) ? qc.nprocessed : 0n;
    const bufusage = BufferUsage.alloc();
    // calc differences of buffer counters.
    memset(bufusage, 0, BufferUsage.$size);
    BufferUsageAccumDiff(bufusage, pgBufferUsage, bufusage_start);
    const walusage = WalUsage.alloc();
    // calc differences of WAL counters.
    memset(walusage, 0, WalUsage.$size);
    WalUsageAccumDiff(walusage, pgWalUsage, walusage_start);
    pgss_store(queryString, saved_queryId, saved_stmt_location, saved_stmt_len, PGSS_EXEC, Number(pg_ticks_to_ns(duration.ticks)) / 1000000, rows, bufusage, walusage, null, null, 0, 0, saved_planOrigin);
  } else {
    // Even though we're not tracking execution time for this statement,
    // we must still increment the nesting level, to ensure that functions
    // evaluated within it are not seen as top-level calls.  But don't do
    // so for EXECUTE; that way, when control reaches pgss_planner or
    // pgss_ExecutorStart, we will treat the costs as top-level if
    // appropriate.  Likewise, don't bump for PREPARE, so that parse
    // analysis will treat the statement as top-level if appropriate.
    //
    // To be absolutely certain we don't mess up the nesting level,
    // evaluate the bump_level condition just once.
    const bump_level: boolean = parsetree.type !== T_ExecuteStmt && parsetree.type !== T_PrepareStmt;
    if (bump_level) {
      nesting_level++;
    }
    const $ctx2 = tryStart();
    try {
      {
        if (prev_ProcessUtility) {
          prev_ProcessUtility(pstmt, queryString, readOnlyTree, context, params, queryEnv, dest, qc);
        } else {
          standard_ProcessUtility(pstmt, queryString, readOnlyTree, context, params, queryEnv, dest, qc);
        }
      }
    } finally {
      finallyError($ctx2);
      {
        if (bump_level) {
          nesting_level--;
        }
      }
    }
  }
}

/**
 * Store some statistics for a statement.
 *
 * If jstate is not NULL then we're trying to create an entry for which
 * we have no statistics as yet; we just want to record the normalized
 * query string.  total_time, rows, bufusage and walusage are ignored in this
 * case.
 *
 * If kind is PGSS_PLAN or PGSS_EXEC, its value is used as the array position
 * for the arrays in the Counters field.
 */
export function pgss_store(query: Ptr, queryId: bigint, query_location_in: number, query_len_in: number, kind: number, total_time: number, rows: bigint, bufusage: BufferUsage, walusage: WalUsage, jitusage: JitInstrumentation, jstate: JumbleState, parallel_workers_to_launch: number, parallel_workers_launched: number, planOrigin: PlannedStmtOrigin): void {
  const query_location = [query_location_in];
  const query_len = [query_len_in];
  let key: pgssHashKey;
  let entry: pgssEntry = null;
  let norm_query: Ptr = null;
  let encoding: number = 0;
  done: {
    key = pgssHashKey.alloc();
    norm_query = null;
    encoding = GetDatabaseEncoding();
    // Safety check...
    if (pgss === null || pgss_hash === null) {
      return;
    }
    // Nothing to do if compute_query_id isn't enabled and no other module
    // computed a query identifier.
    if (queryId === 0n) {
      return;
    }
    // Confine our attention to the relevant part of the string, if the query
    // is a portion of a multi-statement source string, and update query
    // location and length if needed.
    query = CleanQuerytext(query, query_location, query_len);
    // Set up key for hashtable search
    // clear padding
    memset(key, 0, pgssHashKey.$size);
    key.userid = GetUserId();
    key.dbid = MyDatabaseId;
    key.queryid = queryId;
    key.toplevel = nesting_level === 0;
    // Lookup the hash table entry with shared lock.
    LWLockAcquire(pgss.lock.lock, LW_SHARED);
    entry = pgssEntry.of(hash_search(pgss_hash, key, HASH_FIND, null));
    // Create new entry, if not present
    if (entry === null) {
      const query_offset = [0];
      const gc_count = [0];
      let stored: boolean = false;
      let do_gc: boolean = false;
      // Create a new, normalized query string if caller asked.  We don't
      // need to hold the lock while doing this work.  (Note: in any case,
      // it's possible that someone else creates a duplicate hashtable entry
      // in the interval where we don't hold the lock below.  That case is
      // handled by entry_alloc.)
      if (jstate) {
        LWLockRelease(pgss.lock.lock);
        norm_query = generate_normalized_query(jstate, query, query_location[0], query_len);
        LWLockAcquire(pgss.lock.lock, LW_SHARED);
      }
      // Append new query text to file with only shared lock held
      stored = qtext_store(norm_query ? norm_query : query, query_len[0], query_offset, gc_count);
      // Determine whether we need to garbage collect external query texts
      // while the shared lock is still held.  This micro-optimization
      // avoids taking the time to decide this while holding exclusive lock.
      do_gc = need_gc_qtexts();
      // Need exclusive lock to make a new hashtable entry - promote
      LWLockRelease(pgss.lock.lock);
      LWLockAcquire(pgss.lock.lock, LW_EXCLUSIVE);
      // A garbage collection may have occurred while we weren't holding the
      // lock.  In the unlikely event that this happens, the query text we
      // stored above will have been garbage collected, so write it again.
      // This should be infrequent enough that doing it while holding
      // exclusive lock isn't a performance problem.
      if (!stored || pgss.gc_count !== gc_count[0]) {
        stored = qtext_store(norm_query ? norm_query : query, query_len[0], query_offset, null);
      }
      // If we failed to write to the text file, give up
      if (!stored) {
        break done;
      }
      // OK to create a new hashtable entry
      entry = entry_alloc(key, query_offset[0], query_len[0], encoding, jstate !== null);
      // If needed, perform garbage collection while exclusive lock held
      if (do_gc) {
        gc_qtexts();
      }
    }
    // Increment the counts, except when jstate is not NULL
    if (jstate === null) {
      // Grab the spinlock while updating the counters (see comment about
      // locking rules at the head of the file)
      spinOn(entry.$m, entry.$o + 440);
      // "Unstick" entry if it was previously sticky
      if (BigInt.asIntN(64, entry.counters.calls$at(PGSS_PLAN) + entry.counters.calls$at(PGSS_EXEC)) === 0n) {
        entry.$m.setF64(entry.$o + 256 /* counters.usage */, USAGE_INIT);
      }
      entry.counters.calls$put(kind, BigInt.asIntN(64, entry.counters.calls$at(kind) + 1n));
      entry.counters.total_time$put(kind, entry.counters.total_time$at(kind) + total_time);
      if (entry.counters.calls$at(kind) === 1n) {
        entry.counters.min_time$put(kind, total_time);
        entry.counters.max_time$put(kind, total_time);
        entry.counters.mean_time$put(kind, total_time);
      } else {
        // Welford's method for accurately computing variance. See
        // <http://www.johndcook.com/blog/standard_deviation/>
        const old_mean: number = entry.counters.mean_time$at(kind);
        entry.counters.mean_time$put(kind, entry.counters.mean_time$at(kind) + (total_time - old_mean) / Number(entry.counters.calls$at(kind)));
        entry.counters.sum_var_time$put(kind, entry.counters.sum_var_time$at(kind) + (total_time - old_mean) * (total_time - entry.counters.mean_time$at(kind)));
        // Calculate min and max time. min = 0 and max = 0 means that the
        // min/max statistics were reset
        if (entry.counters.min_time$at(kind) === 0 && entry.counters.max_time$at(kind) === 0) {
          entry.counters.min_time$put(kind, total_time);
          entry.counters.max_time$put(kind, total_time);
        } else {
          if (entry.counters.min_time$at(kind) > total_time) {
            entry.counters.min_time$put(kind, total_time);
          }
          if (entry.counters.max_time$at(kind) < total_time) {
            entry.counters.max_time$put(kind, total_time);
          }
        }
      }
      entry.$m.setI64(entry.$o + 120 /* counters.rows */, BigInt.asIntN(64, BigInt.asUintN(64, entry.$m.getI64(entry.$o + 120 /* counters.rows */) + rows)));
      entry.$m.setI64(entry.$o + 128 /* counters.shared_blks_hit */, BigInt.asIntN(64, entry.$m.getI64(entry.$o + 128 /* counters.shared_blks_hit */) + BigInt(bufusage.shared_blks_hit)));
      entry.$m.setI64(entry.$o + 136 /* counters.shared_blks_read */, BigInt.asIntN(64, entry.$m.getI64(entry.$o + 136 /* counters.shared_blks_read */) + BigInt(bufusage.shared_blks_read)));
      entry.$m.setI64(entry.$o + 144 /* counters.shared_blks_dirtied */, BigInt.asIntN(64, entry.$m.getI64(entry.$o + 144 /* counters.shared_blks_dirtied */) + BigInt(bufusage.shared_blks_dirtied)));
      entry.$m.setI64(entry.$o + 152 /* counters.shared_blks_written */, BigInt.asIntN(64, entry.$m.getI64(entry.$o + 152 /* counters.shared_blks_written */) + BigInt(bufusage.shared_blks_written)));
      entry.$m.setI64(entry.$o + 160 /* counters.local_blks_hit */, BigInt.asIntN(64, entry.$m.getI64(entry.$o + 160 /* counters.local_blks_hit */) + BigInt(bufusage.local_blks_hit)));
      entry.$m.setI64(entry.$o + 168 /* counters.local_blks_read */, BigInt.asIntN(64, entry.$m.getI64(entry.$o + 168 /* counters.local_blks_read */) + BigInt(bufusage.local_blks_read)));
      entry.$m.setI64(entry.$o + 176 /* counters.local_blks_dirtied */, BigInt.asIntN(64, entry.$m.getI64(entry.$o + 176 /* counters.local_blks_dirtied */) + BigInt(bufusage.local_blks_dirtied)));
      entry.$m.setI64(entry.$o + 184 /* counters.local_blks_written */, BigInt.asIntN(64, entry.$m.getI64(entry.$o + 184 /* counters.local_blks_written */) + BigInt(bufusage.local_blks_written)));
      entry.$m.setI64(entry.$o + 192 /* counters.temp_blks_read */, BigInt.asIntN(64, entry.$m.getI64(entry.$o + 192 /* counters.temp_blks_read */) + BigInt(bufusage.temp_blks_read)));
      entry.$m.setI64(entry.$o + 200 /* counters.temp_blks_written */, BigInt.asIntN(64, entry.$m.getI64(entry.$o + 200 /* counters.temp_blks_written */) + BigInt(bufusage.temp_blks_written)));
      entry.$m.setF64(entry.$o + 208 /* counters.shared_blk_read_time */, entry.$m.getF64(entry.$o + 208 /* counters.shared_blk_read_time */) + Number(pg_ticks_to_ns(bufusage.shared_blk_read_time.ticks)) / 1000000);
      entry.$m.setF64(entry.$o + 216 /* counters.shared_blk_write_time */, entry.$m.getF64(entry.$o + 216 /* counters.shared_blk_write_time */) + Number(pg_ticks_to_ns(bufusage.shared_blk_write_time.ticks)) / 1000000);
      entry.$m.setF64(entry.$o + 224 /* counters.local_blk_read_time */, entry.$m.getF64(entry.$o + 224 /* counters.local_blk_read_time */) + Number(pg_ticks_to_ns(bufusage.local_blk_read_time.ticks)) / 1000000);
      entry.$m.setF64(entry.$o + 232 /* counters.local_blk_write_time */, entry.$m.getF64(entry.$o + 232 /* counters.local_blk_write_time */) + Number(pg_ticks_to_ns(bufusage.local_blk_write_time.ticks)) / 1000000);
      entry.$m.setF64(entry.$o + 240 /* counters.temp_blk_read_time */, entry.$m.getF64(entry.$o + 240 /* counters.temp_blk_read_time */) + Number(pg_ticks_to_ns(bufusage.temp_blk_read_time.ticks)) / 1000000);
      entry.$m.setF64(entry.$o + 248 /* counters.temp_blk_write_time */, entry.$m.getF64(entry.$o + 248 /* counters.temp_blk_write_time */) + Number(pg_ticks_to_ns(bufusage.temp_blk_write_time.ticks)) / 1000000);
      entry.$m.setF64(entry.$o + 256 /* counters.usage */, entry.$m.getF64(entry.$o + 256 /* counters.usage */) + 1);
      entry.$m.setI64(entry.$o + 264 /* counters.wal_records */, BigInt.asIntN(64, entry.$m.getI64(entry.$o + 264 /* counters.wal_records */) + BigInt(walusage.wal_records)));
      entry.$m.setI64(entry.$o + 272 /* counters.wal_fpi */, BigInt.asIntN(64, entry.$m.getI64(entry.$o + 272 /* counters.wal_fpi */) + BigInt(walusage.wal_fpi)));
      entry.$m.setU64(entry.$o + 280 /* counters.wal_bytes */, BigInt.asUintN(64, entry.$m.getU64(entry.$o + 280 /* counters.wal_bytes */) + BigInt(walusage.wal_bytes)));
      entry.$m.setI64(entry.$o + 288 /* counters.wal_buffers_full */, BigInt.asIntN(64, entry.$m.getI64(entry.$o + 288 /* counters.wal_buffers_full */) + BigInt(walusage.wal_buffers_full)));
      if (jitusage) {
        entry.$m.setI64(entry.$o + 296 /* counters.jit_functions */, BigInt.asIntN(64, BigInt.asUintN(64, entry.$m.getI64(entry.$o + 296 /* counters.jit_functions */) + BigInt(jitusage.created_functions))));
        entry.$m.setF64(entry.$o + 304 /* counters.jit_generation_time */, entry.$m.getF64(entry.$o + 304 /* counters.jit_generation_time */) + Number(pg_ticks_to_ns(jitusage.generation_counter.ticks)) / 1000000);
        if (Number(pg_ticks_to_ns(jitusage.deform_counter.ticks)) / 1000000 !== 0) {
          entry.$m.setI64(entry.$o + 328 /* counters.jit_deform_count */, BigInt.asIntN(64, entry.$m.getI64(entry.$o + 328 /* counters.jit_deform_count */) + 1n));
        }
        entry.$m.setF64(entry.$o + 320 /* counters.jit_deform_time */, entry.$m.getF64(entry.$o + 320 /* counters.jit_deform_time */) + Number(pg_ticks_to_ns(jitusage.deform_counter.ticks)) / 1000000);
        if (Number(pg_ticks_to_ns(jitusage.inlining_counter.ticks)) / 1000000 !== 0) {
          entry.$m.setI64(entry.$o + 312 /* counters.jit_inlining_count */, BigInt.asIntN(64, entry.$m.getI64(entry.$o + 312 /* counters.jit_inlining_count */) + 1n));
        }
        entry.$m.setF64(entry.$o + 336 /* counters.jit_inlining_time */, entry.$m.getF64(entry.$o + 336 /* counters.jit_inlining_time */) + Number(pg_ticks_to_ns(jitusage.inlining_counter.ticks)) / 1000000);
        if (Number(pg_ticks_to_ns(jitusage.optimization_counter.ticks)) / 1000000 !== 0) {
          entry.$m.setI64(entry.$o + 344 /* counters.jit_optimization_count */, BigInt.asIntN(64, entry.$m.getI64(entry.$o + 344 /* counters.jit_optimization_count */) + 1n));
        }
        entry.$m.setF64(entry.$o + 352 /* counters.jit_optimization_time */, entry.$m.getF64(entry.$o + 352 /* counters.jit_optimization_time */) + Number(pg_ticks_to_ns(jitusage.optimization_counter.ticks)) / 1000000);
        if (Number(pg_ticks_to_ns(jitusage.emission_counter.ticks)) / 1000000 !== 0) {
          entry.$m.setI64(entry.$o + 360 /* counters.jit_emission_count */, BigInt.asIntN(64, entry.$m.getI64(entry.$o + 360 /* counters.jit_emission_count */) + 1n));
        }
        entry.$m.setF64(entry.$o + 368 /* counters.jit_emission_time */, entry.$m.getF64(entry.$o + 368 /* counters.jit_emission_time */) + Number(pg_ticks_to_ns(jitusage.emission_counter.ticks)) / 1000000);
      }
      // parallel worker counters
      entry.$m.setI64(entry.$o + 376 /* counters.parallel_workers_to_launch */, BigInt.asIntN(64, entry.$m.getI64(entry.$o + 376 /* counters.parallel_workers_to_launch */) + BigInt(parallel_workers_to_launch)));
      entry.$m.setI64(entry.$o + 384 /* counters.parallel_workers_launched */, BigInt.asIntN(64, entry.$m.getI64(entry.$o + 384 /* counters.parallel_workers_launched */) + BigInt(parallel_workers_launched)));
      // plan cache counters
      if (planOrigin === PLAN_STMT_CACHE_GENERIC) {
        entry.$m.setI64(entry.$o + 392 /* counters.generic_plan_calls */, BigInt.asIntN(64, entry.$m.getI64(entry.$o + 392 /* counters.generic_plan_calls */) + 1n));
      } else if (planOrigin === PLAN_STMT_CACHE_CUSTOM) {
        entry.$m.setI64(entry.$o + 400 /* counters.custom_plan_calls */, BigInt.asIntN(64, entry.$m.getI64(entry.$o + 400 /* counters.custom_plan_calls */) + 1n));
      }
      spinOff(entry.$m, entry.$o + 440);
    }
  }
  LWLockRelease(pgss.lock.lock);
  // We postpone this clean-up until we're out of the lock
  if (norm_query) {
    pfree(norm_query);
  }
}

/** Reset statement statistics corresponding to userid, dbid, and queryid. */
export function pg_stat_statements_reset_1_7(fcinfo: FunctionCallInfoBaseData): Datum {
  let userid: Oid = 0;
  let dbid: Oid = 0;
  let queryid: bigint = 0n;
  userid = DatumGetObjectId(fcinfo.args[0].value);
  dbid = DatumGetObjectId(fcinfo.args[1].value);
  queryid = DatumGetInt64(fcinfo.args[2].value);
  entry_reset(userid, dbid, queryid, false);
  return 0;
}

export function pg_stat_statements_reset_1_11(fcinfo: FunctionCallInfoBaseData): Datum {
  let userid: Oid = 0;
  let dbid: Oid = 0;
  let queryid: bigint = 0n;
  let minmax_only: boolean = false;
  userid = DatumGetObjectId(fcinfo.args[0].value);
  dbid = DatumGetObjectId(fcinfo.args[1].value);
  queryid = DatumGetInt64(fcinfo.args[2].value);
  minmax_only = DatumGetBool(fcinfo.args[3].value);
  return TimestampTzGetDatum(entry_reset(userid, dbid, queryid, minmax_only));
}

/** Reset statement statistics. */
export function pg_stat_statements_reset(fcinfo: FunctionCallInfoBaseData): Datum {
  entry_reset(0, 0, 0n, false);
  return 0;
}

// Number of output arguments (columns) for various API versions

// maximum of above

/**
 * Retrieve statement statistics.
 *
 * The SQL API of this function has changed multiple times, and will likely
 * do so again in future.  To support the case where a newer version of this
 * loadable module is being used with an old SQL declaration of the function,
 * we continue to support the older API versions.  For 1.2 and later, the
 * expected API version is identified by embedding it in the C name of the
 * function.  Unfortunately we weren't bright enough to do that for 1.1.
 */
export function pg_stat_statements_1_13(fcinfo: FunctionCallInfoBaseData): Datum {
  const showtext: boolean = DatumGetBool(fcinfo.args[0].value);
  pg_stat_statements_internal(fcinfo, PGSS_V1_13, showtext);
  return 0;
}

export function pg_stat_statements_1_12(fcinfo: FunctionCallInfoBaseData): Datum {
  const showtext: boolean = DatumGetBool(fcinfo.args[0].value);
  pg_stat_statements_internal(fcinfo, PGSS_V1_12, showtext);
  return 0;
}

export function pg_stat_statements_1_11(fcinfo: FunctionCallInfoBaseData): Datum {
  const showtext: boolean = DatumGetBool(fcinfo.args[0].value);
  pg_stat_statements_internal(fcinfo, PGSS_V1_11, showtext);
  return 0;
}

export function pg_stat_statements_1_10(fcinfo: FunctionCallInfoBaseData): Datum {
  const showtext: boolean = DatumGetBool(fcinfo.args[0].value);
  pg_stat_statements_internal(fcinfo, PGSS_V1_10, showtext);
  return 0;
}

export function pg_stat_statements_1_9(fcinfo: FunctionCallInfoBaseData): Datum {
  const showtext: boolean = DatumGetBool(fcinfo.args[0].value);
  pg_stat_statements_internal(fcinfo, PGSS_V1_9, showtext);
  return 0;
}

export function pg_stat_statements_1_8(fcinfo: FunctionCallInfoBaseData): Datum {
  const showtext: boolean = DatumGetBool(fcinfo.args[0].value);
  pg_stat_statements_internal(fcinfo, PGSS_V1_8, showtext);
  return 0;
}

export function pg_stat_statements_1_3(fcinfo: FunctionCallInfoBaseData): Datum {
  const showtext: boolean = DatumGetBool(fcinfo.args[0].value);
  pg_stat_statements_internal(fcinfo, PGSS_V1_3, showtext);
  return 0;
}

export function pg_stat_statements_1_2(fcinfo: FunctionCallInfoBaseData): Datum {
  const showtext: boolean = DatumGetBool(fcinfo.args[0].value);
  pg_stat_statements_internal(fcinfo, PGSS_V1_2, showtext);
  return 0;
}

/**
 * Legacy entry point for pg_stat_statements() API versions 1.0 and 1.1.
 * This can be removed someday, perhaps.
 */
export function pg_stat_statements(fcinfo: FunctionCallInfoBaseData): Datum {
  // If it's really API 1.1, we'll figure that out below
  pg_stat_statements_internal(fcinfo, PGSS_V1_0, true);
  return 0;
}

/** Common code for all versions of pg_stat_statements() */
export function pg_stat_statements_internal(fcinfo: FunctionCallInfoBaseData, api_version: number, showtext: boolean): void {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  const userid: Oid = GetUserId();
  let is_allowed_role: boolean = false;
  let qbuffer: Ptr = null;
  const qbuffer_size = [0];
  let extent: number = 0;
  let gc_count: number = 0;
  let entry: pgssEntry = null;
  // Superusers or roles with the privileges of pg_read_all_stats members
  // are allowed
  is_allowed_role = has_privs_of_role(userid, ROLE_PG_READ_ALL_STATS);
  // hash table must exist already
  if (pgss === null || pgss_hash === null) {
    throw ereport(21, $c, 1689, 'pg_stat_statements_internal')(errcode(325), errmsg("pg_stat_statements must be loaded via \"shared_preload_libraries\""));
  }
  InitMaterializedSRF(fcinfo, 0);
  // Check we have the expected number of output arguments.  Aside from
  // being a good safety check, we need a kluge here to detect API version
  // 1.1, which was wedged into the code in an ill-considered way.
  switch (rsinfo.setDesc.natts) {
    case PG_STAT_STATEMENTS_COLS_V1_0:
      if (api_version !== PGSS_V1_0) {
        throw elog(21, $c, 1704, 'pg_stat_statements_internal')("incorrect number of output arguments");
      }
      break;
    case PG_STAT_STATEMENTS_COLS_V1_1:
      // pg_stat_statements() should have told us 1.0
      if (api_version !== PGSS_V1_0) {
        throw elog(21, $c, 1709, 'pg_stat_statements_internal')("incorrect number of output arguments");
      }
      api_version = PGSS_V1_1;
      break;
    case PG_STAT_STATEMENTS_COLS_V1_2:
      if (api_version !== PGSS_V1_2) {
        throw elog(21, $c, 1714, 'pg_stat_statements_internal')("incorrect number of output arguments");
      }
      break;
    case PG_STAT_STATEMENTS_COLS_V1_3:
      if (api_version !== PGSS_V1_3) {
        throw elog(21, $c, 1718, 'pg_stat_statements_internal')("incorrect number of output arguments");
      }
      break;
    case PG_STAT_STATEMENTS_COLS_V1_8:
      if (api_version !== PGSS_V1_8) {
        throw elog(21, $c, 1722, 'pg_stat_statements_internal')("incorrect number of output arguments");
      }
      break;
    case PG_STAT_STATEMENTS_COLS_V1_9:
      if (api_version !== PGSS_V1_9) {
        throw elog(21, $c, 1726, 'pg_stat_statements_internal')("incorrect number of output arguments");
      }
      break;
    case PG_STAT_STATEMENTS_COLS_V1_10:
      if (api_version !== PGSS_V1_10) {
        throw elog(21, $c, 1730, 'pg_stat_statements_internal')("incorrect number of output arguments");
      }
      break;
    case PG_STAT_STATEMENTS_COLS_V1_11:
      if (api_version !== PGSS_V1_11) {
        throw elog(21, $c, 1734, 'pg_stat_statements_internal')("incorrect number of output arguments");
      }
      break;
    case PG_STAT_STATEMENTS_COLS_V1_12:
      if (api_version !== PGSS_V1_12) {
        throw elog(21, $c, 1738, 'pg_stat_statements_internal')("incorrect number of output arguments");
      }
      break;
    case PG_STAT_STATEMENTS_COLS_V1_13:
      if (api_version !== PGSS_V1_13) {
        throw elog(21, $c, 1742, 'pg_stat_statements_internal')("incorrect number of output arguments");
      }
      break;
    default:
      throw elog(21, $c, 1745, 'pg_stat_statements_internal')("incorrect number of output arguments");
  }
  // We'd like to load the query text file (if needed) while not holding any
  // lock on pgss->lock.  In the worst case we'll have to do this again
  // after we have the lock, but it's unlikely enough to make this a win
  // despite occasional duplicated work.  We need to reload if anybody
  // writes to the file (either a retail qtext_store(), or a garbage
  // collection) between this point and where we've gotten shared lock.  If
  // a qtext_store is actually in progress when we look, we might as well
  // skip the speculative load entirely.
  if (showtext) {
    let n_writers: number = 0;
    // Take the mutex so we can examine variables
    spinOn(pgss.$m, pgss.$o + 144);
    extent = pgss.extent;
    n_writers = pgss.n_writers;
    gc_count = pgss.gc_count;
    spinOff(pgss.$m, pgss.$o + 144);
    // No point in loading file now if there are active writers
    if (n_writers === 0) {
      qbuffer = qtext_load_file(qbuffer_size);
    }
  }
  // Get shared lock, load or reload the query text file if we must, and
  // iterate over the hashtable entries.
  //
  // With a large hash table, we might be holding the lock rather longer
  // than one could wish.  However, this only blocks creation of new hash
  // table entries, and the larger the hash table the less likely that is to
  // be needed.  So we can hope this is okay.  Perhaps someday we'll decide
  // we need to partition the hash table to limit the time spent holding any
  // one lock.
  LWLockAcquire(pgss.lock.lock, LW_SHARED);
  if (showtext) {
    // Here it is safe to examine extent and gc_count without taking the
    // mutex.  Note that although other processes might change
    // pgss->extent just after we look at it, the strings they then write
    // into the file cannot yet be referenced in the hashtable, so we
    // don't care whether we see them or not.
    //
    // If qtext_load_file fails, we just press on; we'll return NULL for
    // every query text.
    if (qbuffer === null || pgss.extent !== extent || pgss.gc_count !== gc_count) {
      if (qbuffer) {
        pfree(qbuffer);
      }
      qbuffer = qtext_load_file(qbuffer_size);
    }
  }
  const hash_seq = new HASH_SEQ_STATUS();
  hash_seq_init(hash_seq, pgss_hash);
  while ((entry = pgssEntry.of(hash_seq_search(hash_seq))) !== null) {
    let i: number = 0;
    let stddev: number = 0;
    const queryid: bigint = entry.$m.getI64(entry.$o + 8 /* key.queryid */);
    let stats_since: TimestampTz = 0n;
    let minmax_stats_since: TimestampTz = 0n;
    const values = newArray<Datum>(54, 0);
    fillAs(values, "datum", 0, 432);
    const nulls = newArray(54, false);
    fillAs(nulls, "bool", 0, 54);
    values[i++] = ObjectIdGetDatum(entry.$m.getU32(entry.$o /* key.userid */));
    values[i++] = ObjectIdGetDatum(entry.$m.getU32(entry.$o + 4 /* key.dbid */));
    if (api_version >= PGSS_V1_9) {
      values[i++] = BoolGetDatum(entry.$m.getBool(entry.$o + 16 /* key.toplevel */));
    }
    if (is_allowed_role || entry.$m.getU32(entry.$o /* key.userid */) === userid) {
      if (api_version >= PGSS_V1_2) {
        values[i++] = Int64GetDatum(queryid);
      }
      if (showtext) {
        const qstr: Ptr = qtext_fetch(entry.query_offset, entry.query_len, qbuffer, qbuffer_size[0]);
        if (qstr) {
          let enc: Ptr = null;
          enc = pg_any_to_server(qstr, entry.query_len, entry.encoding);
          values[i++] = cstring_to_text(enc) ?? 0;
          if (!samePtr(enc, qstr)) {
            pfree(enc);
          }
        } else {
          // Just return a null if we fail to find the text
          nulls[i++] = true;
        }
      } else {
        // Query text not requested
        nulls[i++] = true;
      }
    } else {
      // Don't show queryid
      if (api_version >= PGSS_V1_2) {
        nulls[i++] = true;
      }
      // Don't show query text, but hint as to the reason for not doing
      // so if it was requested
      if (showtext) {
        values[i++] = cstring_to_text($("<insufficient privilege>")) ?? 0;
      } else {
        nulls[i++] = true;
      }
    }
    // copy counters to a local variable to keep locking time short
    spinOn(entry.$m, entry.$o + 440);
    let tmp = Counters.alloc();
    setPlain(tmp, entry.counters, 384);
    spinOff(entry.$m, entry.$o + 440);
    // The spinlock is not required when reading these two as they are
    // always updated when holding pgss->lock exclusively.
    stats_since = entry.stats_since;
    minmax_stats_since = entry.minmax_stats_since;
    // Skip entry if unexecuted (ie, it's a pending "sticky" entry)
    if (BigInt.asIntN(64, tmp.calls$at(PGSS_PLAN) + tmp.calls$at(PGSS_EXEC)) === 0n) {
      continue;
    }
    // Note that we rely on PGSS_PLAN being 0 and PGSS_EXEC being 1.
    for (let kind: number = 0; kind < PGSS_NUMKIND; kind++) {
      if (kind === PGSS_EXEC || api_version >= PGSS_V1_8) {
        values[i++] = Int64GetDatum(tmp.calls$at(kind));
        values[i++] = Float8GetDatum(tmp.total_time$at(kind));
      }
      if (kind === PGSS_EXEC && api_version >= PGSS_V1_3 || api_version >= PGSS_V1_8) {
        values[i++] = Float8GetDatum(tmp.min_time$at(kind));
        values[i++] = Float8GetDatum(tmp.max_time$at(kind));
        values[i++] = Float8GetDatum(tmp.mean_time$at(kind));
        // Note we are calculating the population variance here, not
        // the sample variance, as we have data for the whole
        // population, so Bessel's correction is not used, and we
        // don't divide by tmp.calls - 1.
        if (tmp.calls$at(kind) > 1n) {
          stddev = sqrt(tmp.sum_var_time$at(kind) / Number(tmp.calls$at(kind)));
        } else {
          stddev = 0;
        }
        values[i++] = Float8GetDatum(stddev);
      }
    }
    values[i++] = Int64GetDatum(tmp.rows);
    values[i++] = Int64GetDatum(tmp.shared_blks_hit);
    values[i++] = Int64GetDatum(tmp.shared_blks_read);
    if (api_version >= PGSS_V1_1) {
      values[i++] = Int64GetDatum(tmp.shared_blks_dirtied);
    }
    values[i++] = Int64GetDatum(tmp.shared_blks_written);
    values[i++] = Int64GetDatum(tmp.local_blks_hit);
    values[i++] = Int64GetDatum(tmp.local_blks_read);
    if (api_version >= PGSS_V1_1) {
      values[i++] = Int64GetDatum(tmp.local_blks_dirtied);
    }
    values[i++] = Int64GetDatum(tmp.local_blks_written);
    values[i++] = Int64GetDatum(tmp.temp_blks_read);
    values[i++] = Int64GetDatum(tmp.temp_blks_written);
    if (api_version >= PGSS_V1_1) {
      values[i++] = Float8GetDatum(tmp.shared_blk_read_time);
      values[i++] = Float8GetDatum(tmp.shared_blk_write_time);
    }
    if (api_version >= PGSS_V1_11) {
      values[i++] = Float8GetDatum(tmp.local_blk_read_time);
      values[i++] = Float8GetDatum(tmp.local_blk_write_time);
    }
    if (api_version >= PGSS_V1_10) {
      values[i++] = Float8GetDatum(tmp.temp_blk_read_time);
      values[i++] = Float8GetDatum(tmp.temp_blk_write_time);
    }
    if (api_version >= PGSS_V1_8) {
      let wal_bytes: Datum = 0;
      values[i++] = Int64GetDatum(tmp.wal_records);
      values[i++] = Int64GetDatum(tmp.wal_fpi);
      const buf = newBytes(256);
      pg_snprintf(buf, 256, "%lu", tmp.wal_bytes);
      // Convert to numeric.
      wal_bytes = DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum(buf), ObjectIdGetDatum(0), Int32GetDatum(-1));
      values[i++] = wal_bytes;
    }
    if (api_version >= PGSS_V1_12) {
      values[i++] = Int64GetDatum(tmp.wal_buffers_full);
    }
    if (api_version >= PGSS_V1_10) {
      values[i++] = Int64GetDatum(tmp.jit_functions);
      values[i++] = Float8GetDatum(tmp.jit_generation_time);
      values[i++] = Int64GetDatum(tmp.jit_inlining_count);
      values[i++] = Float8GetDatum(tmp.jit_inlining_time);
      values[i++] = Int64GetDatum(tmp.jit_optimization_count);
      values[i++] = Float8GetDatum(tmp.jit_optimization_time);
      values[i++] = Int64GetDatum(tmp.jit_emission_count);
      values[i++] = Float8GetDatum(tmp.jit_emission_time);
    }
    if (api_version >= PGSS_V1_11) {
      values[i++] = Int64GetDatum(tmp.jit_deform_count);
      values[i++] = Float8GetDatum(tmp.jit_deform_time);
    }
    if (api_version >= PGSS_V1_12) {
      values[i++] = Int64GetDatum(tmp.parallel_workers_to_launch);
      values[i++] = Int64GetDatum(tmp.parallel_workers_launched);
    }
    if (api_version >= PGSS_V1_13) {
      values[i++] = Int64GetDatum(tmp.generic_plan_calls);
      values[i++] = Int64GetDatum(tmp.custom_plan_calls);
    }
    if (api_version >= PGSS_V1_11) {
      values[i++] = TimestampTzGetDatum(stats_since);
      values[i++] = TimestampTzGetDatum(minmax_stats_since);
    }
    // fail if you forget to update this assert
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  LWLockRelease(pgss.lock.lock);
  if (qbuffer) {
    pfree(qbuffer);
  }
}

// Number of output arguments (columns) for pg_stat_statements_info

/** Return statistics of pg_stat_statements. */
export function pg_stat_statements_info(fcinfo: FunctionCallInfoBaseData): Datum {
  const tupdesc = [null] as Arr<TupleDescData>;
  if (pgss === null || pgss_hash === null) {
    throw ereport(21, $c, 2044, 'pg_stat_statements_info')(errcode(325), errmsg("pg_stat_statements must be loaded via \"shared_preload_libraries\""));
  }
  // Build a tuple descriptor for our result type
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 2050, 'pg_stat_statements_info')("return type must be a row type");
  }
  // Read global statistics for pg_stat_statements
  spinOn(pgss.$m, pgss.$o + 144);
  let stats = pgssGlobalStats.alloc();
  setPlain(stats, pgss.stats, 16);
  spinOff(pgss.$m, pgss.$o + 144);
  const values = padArray(newArray<Datum>(2, 0), [0]);
  values[0] = Int64GetDatum(stats.dealloc);
  values[1] = TimestampTzGetDatum(stats.stats_reset);
  const nulls = padArray(newArray(2, false), [false]);
  return HeapTupleGetDatum(heap_form_tuple(tupdesc[0], values, nulls));
}

/**
 * Allocate a new hashtable entry.
 * caller must hold an exclusive lock on pgss->lock
 *
 * "query" need not be null-terminated; we rely on query_len instead
 *
 * If "sticky" is true, make the new entry artificially sticky so that it will
 * probably still be there when the query finishes execution.  We do this by
 * giving it a median usage value rather than the normal value.  (Strictly
 * speaking, query strings are normalized on a best effort basis, though it
 * would be difficult to demonstrate this even under artificial conditions.)
 *
 * Note: despite needing exclusive lock, it's not an error for the target
 * entry to already exist.  This is because pgss_store releases and
 * reacquires lock after failing to find a match; so someone else could
 * have made the entry while we waited to get exclusive lock.
 */
export function entry_alloc(key: pgssHashKey, query_offset: number, query_len: number, encoding: number, sticky: boolean): pgssEntry {
  let entry: pgssEntry = null;
  const found = [false];
  // Make space if needed
  while (hash_get_num_entries(pgss_hash) >= BigInt(pgss_max)) {
    entry_dealloc();
  }
  // Find or create an entry with desired hash code
  entry = pgssEntry.of(hash_search(pgss_hash, key, HASH_ENTER, found));
  if (!found[0]) {
    // New entry, initialize it
    // reset the statistics
    memset(entry.counters, 0, Counters.$size);
    // set the appropriate initial usage count
    entry.$m.setF64(entry.$o + 256 /* counters.usage */, sticky ? pgss.cur_median_usage : USAGE_INIT);
    // re-initialize the mutex each time ... we assume no one using it
    SpinLockInit(refAt(entry, 440, "i32"));
    // ... and don't forget the query text metadata
    entry.query_offset = query_offset;
    entry.query_len = query_len;
    entry.encoding = encoding;
    entry.stats_since = GetCurrentTimestamp();
    entry.minmax_stats_since = entry.stats_since;
  }
  return entry;
}

/** qsort comparator for sorting into increasing usage order */
export function entry_cmp(lhs: any, rhs: any): number {
  const l_usage: number = lhs[0].counters.usage;
  const r_usage: number = rhs[0].counters.usage;
  if (l_usage < r_usage) {
    return -1;
  } else if (l_usage > r_usage) {
    return 1;
  } else {
    return 0;
  }
}

/**
 * Deallocate least-used entries.
 *
 * Caller must hold an exclusive lock on pgss->lock.
 */
export function entry_dealloc(): void {
  let entries: Arr<pgssEntry> = null;
  let entry: pgssEntry = null;
  let nvictims: number = 0;
  let i: number = 0;
  let tottextlen: number = 0;
  let nvalidtexts: number = 0;
  // Sort entries by usage and deallocate USAGE_DEALLOC_PERCENT of them.
  // While we're scanning the table, apply the decay factor to the usage
  // values, and update the mean query length.
  //
  // Note that the mean query length is almost immediately obsolete, since
  // we compute it before not after discarding the least-used entries.
  // Hopefully, that doesn't affect the mean too much; it doesn't seem worth
  // making two passes to get a more current result.  Likewise, the new
  // cur_median_usage includes the entries we're about to zap.
  entries = newArray(Number(hash_get_num_entries(pgss_hash)), null);
  i = 0;
  tottextlen = 0;
  nvalidtexts = 0;
  const hash_seq = new HASH_SEQ_STATUS();
  hash_seq_init(hash_seq, pgss_hash);
  while ((entry = pgssEntry.of(hash_seq_search(hash_seq))) !== null) {
    entries[i++] = entry;
    // "Sticky" entries get a different usage decay rate.
    if (BigInt.asIntN(64, entry.counters.calls$at(PGSS_PLAN) + entry.counters.calls$at(PGSS_EXEC)) === 0n) {
      entry.$m.setF64(entry.$o + 256 /* counters.usage */, entry.$m.getF64(entry.$o + 256 /* counters.usage */) * STICKY_DECREASE_FACTOR);
    } else {
      entry.$m.setF64(entry.$o + 256 /* counters.usage */, entry.$m.getF64(entry.$o + 256 /* counters.usage */) * USAGE_DECREASE_FACTOR);
    }
    // In the mean length computation, ignore dropped texts.
    if (entry.query_len >= 0) {
      tottextlen += entry.query_len + 1;
      nvalidtexts++;
    }
  }
  // Sort into increasing order by usage
  pg_qsort(entries, i, 8, entry_cmp);
  // Record the (approximate) median usage
  if (i > 0) {
    pgss.cur_median_usage = entries[Math.trunc(i / 2)].counters.usage;
  }
  // Record the mean query length
  if (nvalidtexts > 0) {
    pgss.mean_query_len = Math.trunc(tottextlen / nvalidtexts);
  } else {
    pgss.mean_query_len = ASSUMED_LENGTH_INIT;
  }
  // Now zap an appropriate fraction of lowest-usage entries
  nvictims = 10 > Math.trunc(i * 5 / 100) ? 10 : Math.trunc(i * 5 / 100);
  nvictims = nvictims < i ? nvictims : i;
  for (i = 0; i < nvictims; i++) {
    hash_search(pgss_hash, entries[i], HASH_REMOVE, null);
  }
  pfree(entries);
  // Increment the number of times entries are deallocated
  spinOn(pgss.$m, pgss.$o + 144);
  pgss.$m.setI64(pgss.$o + 168 /* stats.dealloc */, BigInt.asIntN(64, pgss.$m.getI64(pgss.$o + 168 /* stats.dealloc */) + 1n));
  spinOff(pgss.$m, pgss.$o + 144);
}

/**
 * Given a query string (not necessarily null-terminated), allocate a new
 * entry in the external query text file and store the string there.
 *
 * If successful, returns true, and stores the new entry's offset in the file
 * into *query_offset.  Also, if gc_count isn't NULL, *gc_count is set to the
 * number of garbage collections that have occurred so far.
 *
 * On failure, returns false.
 *
 * At least a shared lock on pgss->lock must be held by the caller, so as
 * to prevent a concurrent garbage collection.  Share-lock-holding callers
 * should pass a gc_count pointer to obtain the number of garbage collections,
 * so that they can recheck the count after obtaining exclusive lock to
 * detect whether a garbage collection occurred (and removed this entry).
 */
export function qtext_store(query: Ptr, query_len: number, query_offset: Arr<number>, gc_count: Arr<number>): boolean {
  let off: number = 0;
  let fd: number = 0;
  error: {
    // We use a spinlock to protect extent/n_writers/gc_count, so that
    // multiple processes may execute this function concurrently.
    spinOn(pgss.$m, pgss.$o + 144);
    off = pgss.extent;
    pgss.extent += query_len + 1;
    pgss.n_writers++;
    if (gc_count) {
      gc_count[0] = pgss.gc_count;
    }
    spinOff(pgss.$m, pgss.$o + 144);
    query_offset[0] = off;
    // Don't allow the file to grow larger than what qtext_load_file can
    // (theoretically) handle.  This has been seen to be reachable on 32-bit
    // platforms.
    if (BigInt(query_len) >= BigInt.asUintN(64, 9223372036854775807n - BigInt(off))) {
      set_errno(EFBIG); // not quite right, but it'll do
      fd = -1;
      break error;
    }
    // Now write the data into the successfully-reserved part of the file
    fd = OpenTransientFile($("pg_stat_tmp/pgss_query_texts.stat"), O_RDWR | O_CREAT | PG_BINARY);
    if (fd < 0) {
      break error;
    }
    if (pwrite(fd, query, query_len, signed64(off)) !== query_len) {
      break error;
    }
    if (pwrite(fd, $("\u0000"), 1, off + query_len) !== 1) {
      break error;
    }
    CloseTransientFile(fd);
    // Mark our write complete
    spinOn(pgss.$m, pgss.$o + 144);
    pgss.n_writers--;
    spinOff(pgss.$m, pgss.$o + 144);
    return true;
  }
  ereport(15, $c, 2282, 'qtext_store')?.(errcode_for_file_access(), errmsg("could not write file \"%s\": %m", "pg_stat_tmp/pgss_query_texts.stat"));
  if (fd >= 0) {
    CloseTransientFile(fd);
  }
  // Mark our write complete
  spinOn(pgss.$m, pgss.$o + 144);
  pgss.n_writers--;
  spinOff(pgss.$m, pgss.$o + 144);
  return false;
}

/**
 * Read the external query text file into a palloc'd buffer.
 *
 * Returns NULL (without throwing an error) if unable to read, eg
 * file not there or insufficient memory.
 *
 * On success, the buffer size is also returned into *buffer_size.
 *
 * This can be called without any lock on pgss->lock, but in that case
 * the caller is responsible for verifying that the result is sane.
 */
export function qtext_load_file(buffer_size: Arr<number>): Ptr {
  let buf: Ptr = null;
  let fd: number = 0;
  let nread: number = 0;
  fd = OpenTransientFile($("pg_stat_tmp/pgss_query_texts.stat"), O_RDONLY | PG_BINARY);
  if (fd < 0) {
    if (errno !== ENOENT) {
      ereport(15, $c, 2321, 'qtext_load_file')?.(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", "pg_stat_tmp/pgss_query_texts.stat"));
    }
    return null;
  }
  const stat = new stat_();
  // Get file length
  if (fstat(fd, stat)) {
    ereport(15, $c, 2331, 'qtext_load_file')?.(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", "pg_stat_tmp/pgss_query_texts.stat"));
    CloseTransientFile(fd);
    return null;
  }
  // Allocate buffer; beware that off_t might be wider than size_t
  if (stat.st_size <= 9223372036854775807) {
    buf = palloc_extended(stat.st_size, MCXT_ALLOC_HUGE | MCXT_ALLOC_NO_OOM);
  } else {
    buf = null;
  }
  if (buf === null) {
    ereport(15, $c, 2346, 'qtext_load_file')?.(errcode(8389), errmsg("out of memory"), errdetail("Could not allocate enough memory to read file \"%s\".", "pg_stat_tmp/pgss_query_texts.stat"));
    CloseTransientFile(fd);
    return null;
  }
  // OK, slurp in the file.  Windows fails if we try to read more than
  // INT_MAX bytes at once, and other platforms might not like that either,
  // so read a very large file in 1GB segments.
  nread = 0;
  while (nread < stat.st_size) {
    const toread: number = (1073741824 < stat.st_size - nread ? 1073741824 : stat.st_size - nread) | 0;
    // If we get a short read and errno doesn't get set, the reason is
    // probably that garbage collection truncated the file since we did
    // the fstat(), so we don't log a complaint --- but we don't return
    // the data, either, since it's most likely corrupt due to concurrent
    // writes from garbage collection.
    set_errno(0);
    if (read(fd, buf.$add(nread), toread) !== toread) {
      if (errno) {
        ereport(15, $c, 2376, 'qtext_load_file')?.(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", "pg_stat_tmp/pgss_query_texts.stat"));
      }
      pfree(buf);
      CloseTransientFile(fd);
      return null;
    }
    nread += toread;
  }
  if (CloseTransientFile(fd) !== 0) {
    ereport(15, $c, 2388, 'qtext_load_file')?.(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", "pg_stat_tmp/pgss_query_texts.stat"));
  }
  buffer_size[0] = nread;
  return buf;
}

/**
 * Locate a query text in the file image previously read by qtext_load_file().
 *
 * We validate the given offset/length, and return NULL if bogus.  Otherwise,
 * the result points to a null-terminated string within the buffer.
 */
export function qtext_fetch(query_offset: number, query_len: number, buffer: Ptr, buffer_size: number): Ptr {
  // File read failed?
  if (buffer === null) {
    return null;
  }
  // Bogus offset/length?
  if (query_len < 0 || query_offset + query_len >= buffer_size) {
    return null;
  }
  // As a further sanity check, make sure there's a trailing null
  if (buffer.$m.i8[buffer.$o + (query_offset + query_len)] !== 0 /* \x0 */) {
    return null;
  }
  // Looks OK
  return buffer.$add(query_offset);
}

/**
 * Do we need to garbage-collect the external query text file?
 *
 * Caller should hold at least a shared lock on pgss->lock.
 */
export function need_gc_qtexts(): boolean {
  let extent: number = 0;
  // Read shared extent pointer
  spinOn(pgss.$m, pgss.$o + 144);
  extent = pgss.extent;
  spinOff(pgss.$m, pgss.$o + 144);
  // Don't proceed if file does not exceed 512 bytes per possible entry.
  //
  // Here and in the next test, 32-bit machines have overflow hazards if
  // pgss_max and/or mean_query_len are large.  Force the multiplications
  // and comparisons to be done in uint64 arithmetic to forestall trouble.
  if (BigInt(extent) < BigInt.asUintN(64, 512n * BigInt.asUintN(64, BigInt(pgss_max)))) {
    return false;
  }
  // Don't proceed if file is less than about 50% bloat.  Nothing can or
  // should be done in the event of unusually large query texts accounting
  // for file's large size.  We go to the trouble of maintaining the mean
  // query length in order to prevent garbage collection from thrashing
  // uselessly.
  if (BigInt(extent) < BigInt.asUintN(64, BigInt.asUintN(64, BigInt(pgss.mean_query_len) * BigInt.asUintN(64, BigInt(pgss_max))) * 2n)) {
    return false;
  }
  return true;
}

/**
 * Garbage-collect orphaned query texts in external file.
 *
 * This won't be called often in the typical case, since it's likely that
 * there won't be too much churn, and besides, a similar compaction process
 * occurs when serializing to disk at shutdown or as part of resetting.
 * Despite this, it seems prudent to plan for the edge case where the file
 * becomes unreasonably large, with no other method of compaction likely to
 * occur in the foreseeable future.
 *
 * The caller must hold an exclusive lock on pgss->lock.
 *
 * At the first sign of trouble we unlink the query text file to get a clean
 * slate (although existing statistics are retained), rather than risk
 * thrashing by allowing the same problem case to recur indefinitely.
 */
export function gc_qtexts(): void {
  let qbuffer: Ptr = null;
  let qbuffer_size = [0];
  let qfile: FILE = null;
  let hash_seq: HASH_SEQ_STATUS;
  let entry: pgssEntry = null;
  let extent: number = 0;
  let nentries: number = 0;
  gc_fail: {
    qfile = null;
    hash_seq = new HASH_SEQ_STATUS();
    // When called from pgss_store, some other session might have proceeded
    // with garbage collection in the no-lock-held interim of lock strength
    // escalation.  Check once more that this is actually necessary.
    if (!need_gc_qtexts()) {
      return;
    }
    // Load the old texts file.  If we fail (out of memory, for instance),
    // invalidate query texts.  Hopefully this is rare.  It might seem better
    // to leave things alone on an OOM failure, but the problem is that the
    // file is only going to get bigger; hoping for a future non-OOM result is
    // risky and can easily lead to complete denial of service.
    qbuffer = qtext_load_file(qbuffer_size);
    if (qbuffer === null) {
      break gc_fail;
    }
    // We overwrite the query texts file in place, so as to reduce the risk of
    // an out-of-disk-space failure.  Since the file is guaranteed not to get
    // larger, this should always work on traditional filesystems; though we
    // could still lose on copy-on-write filesystems.
    qfile = AllocateFile($("pg_stat_tmp/pgss_query_texts.stat"), $("w"));
    if (qfile === null) {
      ereport(15, $c, 2513, 'gc_qtexts')?.(errcode_for_file_access(), errmsg("could not write file \"%s\": %m", "pg_stat_tmp/pgss_query_texts.stat"));
      break gc_fail;
    }
    extent = 0;
    nentries = 0;
    hash_seq_init(hash_seq, pgss_hash);
    while ((entry = pgssEntry.of(hash_seq_search(hash_seq))) !== null) {
      const query_len: number = entry.query_len;
      const qry: Ptr = qtext_fetch(entry.query_offset, query_len, qbuffer, qbuffer_size[0]);
      if (qry === null) {
        // Trouble ... drop the text
        entry.query_offset = 0;
        entry.query_len = -1;
        // entry will not be counted in mean query length computation
        continue;
      }
      if (fwrite(qry, 1, query_len + 1, qfile) !== query_len + 1) {
        ereport(15, $c, 2543, 'gc_qtexts')?.(errcode_for_file_access(), errmsg("could not write file \"%s\": %m", "pg_stat_tmp/pgss_query_texts.stat"));
        hash_seq_term(hash_seq);
        break gc_fail;
      }
      entry.query_offset = extent;
      extent += query_len + 1;
      nentries++;
    }
    // Truncate away any now-unused space.  If this fails for some odd reason,
    // we log it, but there's no need to fail.
    if (ftruncate(fileno(qfile), signed64(extent)) !== 0) {
      ereport(15, $c, 2561, 'gc_qtexts')?.(errcode_for_file_access(), errmsg("could not truncate file \"%s\": %m", "pg_stat_tmp/pgss_query_texts.stat"));
    }
    if (FreeFile(qfile)) {
      ereport(15, $c, 2568, 'gc_qtexts')?.(errcode_for_file_access(), errmsg("could not write file \"%s\": %m", "pg_stat_tmp/pgss_query_texts.stat"));
      qfile = null;
      break gc_fail;
    }
    elog(14, $c, 2576, 'gc_qtexts')?.("pgss gc of queries file shrunk size from %zu to %zu", pgss.extent, extent);
    // Reset the shared extent pointer
    pgss.extent = extent;
    // Also update the mean query length, to be sure that need_gc_qtexts()
    // won't still think we have a problem.
    if (nentries > 0) {
      pgss.mean_query_len = Math.trunc(extent / nentries);
    } else {
      pgss.mean_query_len = ASSUMED_LENGTH_INIT;
    }
    pfree(qbuffer);
    // OK, count a garbage collection cycle.  (Note: even though we have
    // exclusive lock on pgss->lock, we must take pgss->mutex for this, since
    // other processes may examine gc_count while holding only the mutex.
    // Also, we have to advance the count *after* we've rewritten the file,
    // else other processes might not realize they read a stale file.)
    spinOn(pgss.$m, pgss.$o + 144);
    pgss.gc_count++;
    spinOff(pgss.$m, pgss.$o + 144);
    return;
  }
  // clean up resources
  if (qfile) {
    FreeFile(qfile);
  }
  if (qbuffer) {
    pfree(qbuffer);
  }
  // Since the contents of the external file are now uncertain, mark all
  // hashtable entries as having invalid texts.
  hash_seq_init(hash_seq, pgss_hash);
  while ((entry = pgssEntry.of(hash_seq_search(hash_seq))) !== null) {
    entry.query_offset = 0;
    entry.query_len = -1;
  }
  // Destroy the query text file and create a new, empty one
  unlink($("pg_stat_tmp/pgss_query_texts.stat"));
  qfile = AllocateFile($("pg_stat_tmp/pgss_query_texts.stat"), $("w"));
  if (qfile === null) {
    ereport(15, $c, 2628, 'gc_qtexts')?.(errcode_for_file_access(), errmsg("could not recreate file \"%s\": %m", "pg_stat_tmp/pgss_query_texts.stat"));
  } else {
    FreeFile(qfile);
  }
  // Reset the shared extent pointer
  pgss.extent = 0;
  // Reset mean_query_len to match the new state
  pgss.mean_query_len = ASSUMED_LENGTH_INIT;
  // Bump the GC count even though we failed.
  //
  // This is needed to make concurrent readers of file without any lock on
  // pgss->lock notice existence of new version of file.  Once readers
  // subsequently observe a change in GC count with pgss->lock held, that
  // forces a safe reopen of file.  Writers also require that we bump here,
  // of course.  (As required by locking protocol, readers and writers don't
  // trust earlier file contents until gc_count is found unchanged after
  // pgss->lock acquired in shared or exclusive mode respectively.)
  spinOn(pgss.$m, pgss.$o + 144);
  pgss.gc_count++;
  spinOff(pgss.$m, pgss.$o + 144);
}

// When requested reset only min/max statistics of an entry

// Remove the key otherwise

/** Reset entries corresponding to parameters passed. */
export function entry_reset(userid: Oid, dbid: Oid, queryid: bigint, minmax_only: boolean): TimestampTz {
  let hash_seq: HASH_SEQ_STATUS;
  let entry: pgssEntry = null;
  let qfile: FILE = null;
  let num_entries: bigint = 0n;
  let num_remove: bigint = 0n;
  let key: pgssHashKey;
  let stats_reset: TimestampTz = 0n;
  release_lock: {
    done: {
      hash_seq = new HASH_SEQ_STATUS();
      num_remove = 0n;
      key = pgssHashKey.alloc();
      if (pgss === null || pgss_hash === null) {
        throw ereport(21, $c, 2689, 'entry_reset')(errcode(325), errmsg("pg_stat_statements must be loaded via \"shared_preload_libraries\""));
      }
      LWLockAcquire(pgss.lock.lock, LW_EXCLUSIVE);
      num_entries = hash_get_num_entries(pgss_hash);
      stats_reset = GetCurrentTimestamp();
      if (userid !== 0 && dbid !== 0 && queryid !== 0n) {
        // If all the parameters are available, use the fast path.
        memset(key, 0, pgssHashKey.$size);
        key.userid = userid;
        key.dbid = dbid;
        key.queryid = queryid;
        // Reset the entry if it exists, starting with the non-top-level
        // entry.
        key.toplevel = false;
        entry = pgssEntry.of(hash_search(pgss_hash, key, HASH_FIND, null));
        if (entry) {
          if (minmax_only) {
            for (let kind: number = 0; kind < PGSS_EXEC + 1; kind++) {
              entry.counters.max_time$put(kind, 0);
              entry.counters.min_time$put(kind, 0);
            }
            entry.minmax_stats_since = stats_reset;
          } else {
            hash_search(pgss_hash, entry, HASH_REMOVE, null);
            num_remove++;
          }
        }
        // Also reset the top-level entry if it exists.
        key.toplevel = true;
        entry = pgssEntry.of(hash_search(pgss_hash, key, HASH_FIND, null));
        if (entry) {
          if (minmax_only) {
            for (let kind: number = 0; kind < PGSS_EXEC + 1; kind++) {
              entry.counters.max_time$put(kind, 0);
              entry.counters.min_time$put(kind, 0);
            }
            entry.minmax_stats_since = stats_reset;
          } else {
            hash_search(pgss_hash, entry, HASH_REMOVE, null);
            num_remove++;
          }
        }
      } else if (userid !== 0 || dbid !== 0 || queryid !== 0n) {
        // Reset entries corresponding to valid parameters.
        hash_seq_init(hash_seq, pgss_hash);
        while ((entry = pgssEntry.of(hash_seq_search(hash_seq))) !== null) {
          if ((userid === 0 || entry.$m.getU32(entry.$o /* key.userid */) === userid) && (dbid === 0 || entry.$m.getU32(entry.$o + 4 /* key.dbid */) === dbid) && (!queryid || entry.$m.getI64(entry.$o + 8 /* key.queryid */) === queryid)) {
            if (entry) {
              if (minmax_only) {
                for (let kind: number = 0; kind < PGSS_EXEC + 1; kind++) {
                  entry.counters.max_time$put(kind, 0);
                  entry.counters.min_time$put(kind, 0);
                }
                entry.minmax_stats_since = stats_reset;
              } else {
                hash_search(pgss_hash, entry, HASH_REMOVE, null);
                num_remove++;
              }
            }
          }
        }
      } else {
        // Reset all entries.
        hash_seq_init(hash_seq, pgss_hash);
        while ((entry = pgssEntry.of(hash_seq_search(hash_seq))) !== null) {
          if (entry) {
            if (minmax_only) {
              for (let kind: number = 0; kind < PGSS_EXEC + 1; kind++) {
                entry.counters.max_time$put(kind, 0);
                entry.counters.min_time$put(kind, 0);
              }
              entry.minmax_stats_since = stats_reset;
            } else {
              hash_search(pgss_hash, entry, HASH_REMOVE, null);
              num_remove++;
            }
          }
        }
      }
      // All entries are removed?
      if (num_entries !== num_remove) {
        break release_lock;
      }
      // Reset global statistics for pg_stat_statements since all entries are
      // removed.
      spinOn(pgss.$m, pgss.$o + 144);
      pgss.$m.setI64(pgss.$o + 168 /* stats.dealloc */, 0n);
      pgss.$m.setI64(pgss.$o + 176 /* stats.stats_reset */, stats_reset);
      spinOff(pgss.$m, pgss.$o + 144);
      // Write new empty query file, perhaps even creating a new one to recover
      // if the file was missing.
      qfile = AllocateFile($("pg_stat_tmp/pgss_query_texts.stat"), $("w"));
      if (qfile === null) {
        ereport(15, $c, 2765, 'entry_reset')?.(errcode_for_file_access(), errmsg("could not create file \"%s\": %m", "pg_stat_tmp/pgss_query_texts.stat"));
        break done;
      }
      // If ftruncate fails, log it, but it's not a fatal problem
      if (ftruncate(fileno(qfile), 0) !== 0) {
        ereport(15, $c, 2774, 'entry_reset')?.(errcode_for_file_access(), errmsg("could not truncate file \"%s\": %m", "pg_stat_tmp/pgss_query_texts.stat"));
      }
      FreeFile(qfile);
    }
    pgss.extent = 0;
    // This counts as a query text garbage collection for our purposes
    spinOn(pgss.$m, pgss.$o + 144);
    pgss.gc_count++;
    spinOff(pgss.$m, pgss.$o + 144);
  }
  LWLockRelease(pgss.lock.lock);
  return stats_reset;
}

/**
 * Generate a normalized version of the query string that will be used to
 * represent all similar queries.
 *
 * Note that the normalized representation may well vary depending on
 * just which "equivalent" query is used to create the hashtable entry.
 * We assume this is OK.
 *
 * If query_loc > 0, then "query" has been advanced by that much compared to
 * the original string start, so we need to translate the provided locations
 * to compensate.  (This lets us avoid re-scanning statements before the one
 * of interest, so it's worth doing.)
 *
 * *query_len_p contains the input string length, and is updated with
 * the result string length on exit.  The resulting string might be longer
 * or shorter depending on what happens with replacement of constants.
 *
 * Returns a palloc'd string.
 */
export function generate_normalized_query(jstate: JumbleState, query: Ptr, query_loc: number, query_len_p: Arr<number>): Ptr {
  const query_len: number = query_len_p[0];
  let len_to_wrt: number = 0;
  let quer_loc: number = 0;
  let last_off: number = 0;
  let last_tok_len: number = 0;
  // Length (in bytes) to write
  // Source query byte location
  // Offset from start for previous tok
  // Length (in bytes) of that tok
  let num_constants_replaced: number = 0;
  let locs: LocationLen = null;
  // Our output buffer is an expansible StringInfo, but avoid enlarging it
  // in most cases by reserving extra space for each constant location.
  const norm_query = new StringInfoData();
  initStringInfoExt(norm_query, query_len + jstate.clocations_count * 10);
  // Determine constants' lengths (core system only gives us locations), and
  // return a sorted copy of jstate's LocationLen data with lengths filled
  // in.
  locs = ComputeConstantLengths(jstate, query, query_loc);
  for (let i: number = 0; i < jstate.clocations_count; i++) {
    let off: number = 0;
    let tok_len: number = 0;
    // Offset from start for cur tok
    // Length (in bytes) of that tok
    // If we have an external param at this location, but no lists are
    // being squashed across the query, then we skip here; this will make
    // us print the characters found in the original query that represent
    // the parameter in the next iteration (or after the loop is done),
    // which is a bit odd but seems to work okay in most cases.
    if (LocationLen.at(locs, i).extern_param && !jstate.has_squashed_lists) {
      continue;
    }
    off = LocationLen.at(locs, i).location;
    // Adjust recorded location if we're dealing with partial string
    off -= query_loc;
    tok_len = LocationLen.at(locs, i).length;
    if (tok_len < 0) {
      continue;
    }
    // ignore any duplicates
    // Copy next chunk (what precedes the next constant)
    len_to_wrt = off - last_off;
    len_to_wrt -= last_tok_len;
    appendBinaryStringInfo(norm_query, query.$add(quer_loc), len_to_wrt);
    // And insert a param symbol in place of the constant token; and, if
    // we have a squashable list, insert a placeholder comment starting
    // from the list's second value.
    appendStringInfo(norm_query, "$%d%s", num_constants_replaced + 1 + jstate.highest_extern_param_id, LocationLen.at(locs, i).squashed ? $(" /*, ... */") : $(""));
    num_constants_replaced++;
    // move forward
    quer_loc = off + tok_len;
    last_off = off;
    last_tok_len = tok_len;
  }
  // Clean up, if needed
  if (locs) {
    pfree(locs);
  }
  // We've copied up until the last ignorable constant.  Copy over the
  // remaining bytes of the original query string.
  len_to_wrt = query_len - quer_loc;
  appendBinaryStringInfo(norm_query, query.$add(quer_loc), len_to_wrt);
  query_len_p[0] = norm_query.len;
  return norm_query.data;
}

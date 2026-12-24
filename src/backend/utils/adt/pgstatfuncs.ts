// pgstatfuncs.c
//   Functions for accessing various forms of statistics data
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/pgstatfuncs.c
import { heap_form_tuple } from '../../access/common/heaptuple.ts';
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitEntry } from '../../access/common/tupdesc.ts';
import { DataChecksumsEnabled } from '../../access/transam/xlog.ts';
import { XLogPrefetchResetStats } from '../../access/transam/xlogprefetcher.ts';
import { IsSharedRelation } from '../../catalog/catalog.ts';
import { BlessTupleDesc } from '../../executor/execTuples.ts';
import { GetBackgroundWorkerTypeByPid } from '../../postmaster/bgworker.ts';
import { GetLeaderApplyWorkerPid } from '../../replication/logical/launcher.ts';
import { BackendPidGetProc } from '../../storage/ipc/procarray.ts';
import { AuxiliaryPidGetProc, ProcGlobal } from '../../storage/lmgr/proc.ts';
import { pgstat_clip_activity, pgstat_fetch_stat_numbackends, pgstat_get_beentry_by_proc_number, pgstat_get_local_beentry_by_index, pgstat_get_local_beentry_by_proc_number } from '../activity/backend_status.ts';
import { pgstat_clear_snapshot, pgstat_force_next_flush, pgstat_get_kind_from_str, pgstat_get_stat_snapshot_timestamp, pgstat_have_entry, pgstat_reset, pgstat_reset_counters, pgstat_reset_of_kind } from '../activity/pgstat.ts';
import { pgstat_fetch_stat_archiver } from '../activity/pgstat_archiver.ts';
import { pgstat_fetch_stat_backend_by_pid, pgstat_tracks_backend_bktype } from '../activity/pgstat_backend.ts';
import { pgstat_fetch_stat_bgwriter } from '../activity/pgstat_bgwriter.ts';
import { pgstat_fetch_stat_checkpointer } from '../activity/pgstat_checkpointer.ts';
import { pgstat_fetch_stat_dbentry } from '../activity/pgstat_database.ts';
import { find_funcstat_entry, pgstat_fetch_stat_funcentry } from '../activity/pgstat_function.ts';
import { pgstat_fetch_stat_io, pgstat_get_io_context_name, pgstat_get_io_object_name, pgstat_tracks_io_bktype, pgstat_tracks_io_object, pgstat_tracks_io_op } from '../activity/pgstat_io.ts';
import { pgstat_fetch_stat_lock } from '../activity/pgstat_lock.ts';
import { find_tabstat_entry, pgstat_fetch_stat_tabentry } from '../activity/pgstat_relation.ts';
import { pgstat_fetch_replslot, pgstat_reset_replslot } from '../activity/pgstat_replslot.ts';
import { pgstat_fetch_slru, pgstat_get_slru_name, pgstat_reset_slru } from '../activity/pgstat_slru.ts';
import { pgstat_fetch_stat_subscription } from '../activity/pgstat_subscription.ts';
import { pgstat_fetch_stat_wal } from '../activity/pgstat_wal.ts';
import { pgstat_get_wait_event, pgstat_get_wait_event_type } from '../activity/wait_event.ts';
import { has_privs_of_role } from './acl.ts';
import { int4in } from './int.ts';
import { LockTagTypeNames } from './lockfuncs.ts';
import { namestrcpy } from './name.ts';
import { clean_ipv6_addr, inet_in } from './network.ts';
import { numeric_in } from './numeric.ts';
import { cstring_to_text, text_to_cstring } from './varlena.ts';
import { errcode, errhint, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll, DirectFunctionCall3Coll, pg_detoast_datum, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { InitMaterializedSRF, end_MultiFuncCall, init_MultiFuncCall, per_MultiFuncCall } from '../fmgr/funcapi.ts';
import { MyDatabaseId, MyProcPid } from '../init/globals.ts';
import { GetBackendTypeDesc, GetUserId } from '../init/miscinit.ts';
import { tuplestore_putvalues } from '../sort/tuplestore.ts';
import { pg_getnameinfo_all } from '../../../common/ip.ts';
import { NameData } from '../../../include/c.ts';
import { BOOLOID, INT4OID, INT8OID, NUMERICOID, OIDOID, TEXTOID, TIMESTAMPTZOID } from '../../../include/catalog/pg_type_d.ts';
import { HeapTupleGetDatum } from '../../../include/funcapi.inline.ts';
import { SockAddr } from '../../../include/libpq/pqcomm.ts';
import { BACKEND_NUM_TYPES, B_BACKEND, B_BG_WORKER, B_WAL_SENDER, InvalidPid } from '../../../include/miscadmin.ts';
import { ExprEndResult, ExprMultipleResult } from '../../../include/nodes/execnodes.ts';
import { IOCONTEXT_NUM_TYPES, IOOBJECT_NUM_TYPES, IOOP_EVICT, IOOP_EXTEND, IOOP_FSYNC, IOOP_HIT, IOOP_NUM_TYPES, IOOP_READ, IOOP_REUSE, IOOP_WRITE, IOOP_WRITEBACK, PgStat_BktypeIO, PgStat_LockEntry, PgStat_SLRUStats, PgStat_StatReplSlotEntry, PgStat_StatSubEntry, PgStat_WalCounters } from '../../../include/pgstat.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { CONFLICT_NUM_TYPES } from '../../../include/replication/conflict.ts';
import { LOCKTAG_LAST_TYPE } from '../../../include/storage/locktag.ts';
import { AF_INET, AF_INET6, AF_UNIX, NI_NUMERICHOST, NI_NUMERICSERV } from '../../../include/system.ts';
import { PGSTAT_NUM_PROGRESS_PARAM, PROGRESS_COMMAND_ANALYZE, PROGRESS_COMMAND_BASEBACKUP, PROGRESS_COMMAND_COPY, PROGRESS_COMMAND_CREATE_INDEX, PROGRESS_COMMAND_REPACK, PROGRESS_COMMAND_VACUUM } from '../../../include/utils/backend_progress.ts';
import { STATE_DISABLED, STATE_FASTPATH, STATE_IDLE, STATE_IDLEINTRANSACTION, STATE_IDLEINTRANSACTION_ABORTED, STATE_RUNNING, STATE_STARTING, STATE_UNDEFINED } from '../../../include/utils/backend_status.ts';
import { pg_memory_is_all_zeros } from '../../../include/utils/memutils.inline.ts';
import { PGSTAT_KIND_ARCHIVER, PGSTAT_KIND_BACKEND, PGSTAT_KIND_BGWRITER, PGSTAT_KIND_CHECKPOINTER, PGSTAT_KIND_FUNCTION, PGSTAT_KIND_IO, PGSTAT_KIND_LOCK, PGSTAT_KIND_RELATION, PGSTAT_KIND_REPLSLOT, PGSTAT_KIND_SLRU, PGSTAT_KIND_SUBSCRIPTION, PGSTAT_KIND_WAL } from '../../../include/utils/pgstat_kind.ts';
import { TimestampTzGetDatum } from '../../../include/utils/timestamp.inline.ts';
import { pg_strcasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Ptr, asArr, memset, newArray, newBytes, numbers, padArray, refAt, setPlain, sizeof, typed } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetInt32, DatumGetInt64, DatumGetObjectId, DatumGetPointer, Float8GetDatum, Int32GetDatum, Int64GetDatum, ObjectIdGetDatum, TransactionIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { atoi, strcmp } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { abort } from '../../../runtime/process.ts';
import { pg_ticks_to_ns } from '../../../runtime/sys.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { FuncCallContext } from '../../../include/funcapi.ts';
import type { BackendType } from '../../../include/miscadmin.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { IOOp, PgStat_ArchiverStats, PgStat_Backend, PgStat_Counter, PgStat_FunctionCounts, PgStat_IO, PgStat_Lock, PgStat_StatDBEntry, PgStat_StatFuncEntry, PgStat_StatTabEntry, PgStat_TableStatus, PgStat_WalStats } from '../../../include/pgstat.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { PGPROC } from '../../../include/storage/proc.ts';
import type { ProcNumber } from '../../../include/storage/procnumber.ts';
import type { ProgressCommandType } from '../../../include/utils/backend_progress.ts';
import type { LocalPgBackendStatus, PgBackendStatus } from '../../../include/utils/backend_status.ts';

export const PG_STAT_GET_SUBXACT_COLS = 2;
export const PG_STAT_WAL_COLS = 6;
export const PG_STAT_GET_REPLICATION_SLOT_COLS = 13;
export const PG_STAT_GET_SUBSCRIPTION_STATS_COLS = 13;

/**
 * When adding a new column to the pg_stat_io view and the
 * pg_stat_get_backend_io() function, add a new enum value here above
 * IO_NUM_COLUMNS.
 */

export const IO_COL_INVALID: number = -1;
export const IO_COL_BACKEND_TYPE: number = 0;
export const IO_COL_OBJECT: number = 1;
export const IO_COL_CONTEXT: number = 2;
export const IO_COL_READS: number = 3;
export const IO_COL_READ_BYTES: number = 4;
export const IO_COL_READ_TIME: number = 5;
export const IO_COL_WRITES: number = 6;
export const IO_COL_WRITE_BYTES: number = 7;
export const IO_COL_WRITE_TIME: number = 8;
export const IO_COL_WRITEBACKS: number = 9;
export const IO_COL_WRITEBACK_TIME: number = 10;
export const IO_COL_EXTENDS: number = 11;
export const IO_COL_EXTEND_BYTES: number = 12;
export const IO_COL_EXTEND_TIME: number = 13;
export const IO_COL_HITS: number = 14;
export const IO_COL_EVICTIONS: number = 15;
export const IO_COL_REUSES: number = 16;
export const IO_COL_FSYNCS: number = 17;
export const IO_COL_FSYNC_TIME: number = 18;
export const IO_COL_RESET_TIME: number = 19;
export const IO_NUM_COLUMNS: number = 20;

export type io_stat_col = number;

/** For error reports. */
const $c = 'pgstatfuncs.c';

/** pg_stat_get_analyze_count */
export function pg_stat_get_analyze_count(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.analyze_count);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_autoanalyze_count */
export function pg_stat_get_autoanalyze_count(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.autoanalyze_count);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_autovacuum_count */
export function pg_stat_get_autovacuum_count(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.autovacuum_count);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_blocks_fetched */
export function pg_stat_get_blocks_fetched(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.blocks_fetched);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_blocks_hit */
export function pg_stat_get_blocks_hit(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.blocks_hit);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_dead_tuples */
export function pg_stat_get_dead_tuples(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.dead_tuples);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_ins_since_vacuum */
export function pg_stat_get_ins_since_vacuum(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.ins_since_vacuum);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_live_tuples */
export function pg_stat_get_live_tuples(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.live_tuples);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_mod_since_analyze */
export function pg_stat_get_mod_since_analyze(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.mod_since_analyze);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_numscans */
export function pg_stat_get_numscans(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.numscans);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_tuples_deleted */
export function pg_stat_get_tuples_deleted(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.tuples_deleted);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_tuples_fetched */
export function pg_stat_get_tuples_fetched(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.tuples_fetched);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_tuples_hot_updated */
export function pg_stat_get_tuples_hot_updated(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.tuples_hot_updated);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_tuples_newpage_updated */
export function pg_stat_get_tuples_newpage_updated(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.tuples_newpage_updated);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_tuples_inserted */
export function pg_stat_get_tuples_inserted(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.tuples_inserted);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_tuples_returned */
export function pg_stat_get_tuples_returned(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.tuples_returned);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_tuples_updated */
export function pg_stat_get_tuples_updated(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.tuples_updated);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_vacuum_count */
export function pg_stat_get_vacuum_count(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.vacuum_count);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_total_vacuum_time */
export function pg_stat_get_total_vacuum_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: number = 0;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0;
  } else {
    result = tabentry.total_vacuum_time;
  }
  return Float8GetDatum(result);
}

/** pg_stat_get_total_autovacuum_time */
export function pg_stat_get_total_autovacuum_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: number = 0;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0;
  } else {
    result = tabentry.total_autovacuum_time;
  }
  return Float8GetDatum(result);
}

/** pg_stat_get_total_analyze_time */
export function pg_stat_get_total_analyze_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: number = 0;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0;
  } else {
    result = tabentry.total_analyze_time;
  }
  return Float8GetDatum(result);
}

/** pg_stat_get_total_autoanalyze_time */
export function pg_stat_get_total_autoanalyze_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: number = 0;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0;
  } else {
    result = tabentry.total_autoanalyze_time;
  }
  return Float8GetDatum(result);
}

/** pg_stat_get_last_analyze_time */
export function pg_stat_get_last_analyze_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: TimestampTz = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = tabentry.last_analyze_time;
  }
  if (result === 0n) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return TimestampTzGetDatum(result);
  }
}

/** pg_stat_get_last_autoanalyze_time */
export function pg_stat_get_last_autoanalyze_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: TimestampTz = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = tabentry.last_autoanalyze_time;
  }
  if (result === 0n) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return TimestampTzGetDatum(result);
  }
}

/** pg_stat_get_last_autovacuum_time */
export function pg_stat_get_last_autovacuum_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: TimestampTz = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = tabentry.last_autovacuum_time;
  }
  if (result === 0n) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return TimestampTzGetDatum(result);
  }
}

/** pg_stat_get_last_vacuum_time */
export function pg_stat_get_last_vacuum_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: TimestampTz = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = tabentry.last_vacuum_time;
  }
  if (result === 0n) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return TimestampTzGetDatum(result);
  }
}

/** pg_stat_get_lastscan */
export function pg_stat_get_lastscan(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: TimestampTz = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = tabentry.lastscan;
  }
  if (result === 0n) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return TimestampTzGetDatum(result);
  }
}

/** pg_stat_get_stat_reset_time */
export function pg_stat_get_stat_reset_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: TimestampTz = 0n;
  let tabentry: PgStat_StatTabEntry = null;
  if ((tabentry = pgstat_fetch_stat_tabentry(relid)) === null) {
    result = 0n;
  } else {
    result = tabentry.stat_reset_time;
  }
  if (result === 0n) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return TimestampTzGetDatum(result);
  }
}

export function pg_stat_get_function_calls(fcinfo: FunctionCallInfoBaseData): Datum {
  const funcid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let funcentry: PgStat_StatFuncEntry = null;
  if ((funcentry = pgstat_fetch_stat_funcentry(funcid)) === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return Int64GetDatum(BigInt(funcentry.numcalls));
}

// convert counter from microsec to millisec for display

/** pg_stat_get_function_total_time */
export function pg_stat_get_function_total_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const funcid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: number = 0;
  let funcentry: PgStat_StatFuncEntry = null;
  if ((funcentry = pgstat_fetch_stat_funcentry(funcid)) === null) {
    fcinfo.isnull = true;
    return 0;
  }
  result = funcentry.total_time / 1000;
  return Float8GetDatum(result);
}

/** pg_stat_get_function_self_time */
export function pg_stat_get_function_self_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const funcid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: number = 0;
  let funcentry: PgStat_StatFuncEntry = null;
  if ((funcentry = pgstat_fetch_stat_funcentry(funcid)) === null) {
    fcinfo.isnull = true;
    return 0;
  }
  result = funcentry.self_time / 1000;
  return Float8GetDatum(result);
}

export function pg_stat_get_function_stat_reset_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const funcid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: TimestampTz = 0n;
  let funcentry: PgStat_StatFuncEntry = null;
  if ((funcentry = pgstat_fetch_stat_funcentry(funcid)) === null) {
    result = 0n;
  } else {
    result = funcentry.stat_reset_timestamp;
  }
  if (result === 0n) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return TimestampTzGetDatum(result);
  }
}

export function pg_stat_get_backend_idset(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let fctx: Arr<number> = null;
  // stuff done only on the first call of the function
  if (fcinfo.flinfo.fn_extra === null) {
    // create a function context for cross-call persistence
    funcctx = init_MultiFuncCall(fcinfo);
    fctx = numbers(Int32Array, 1);
    funcctx.user_fctx = typed(fctx, "i32");
    fctx[0] = 0;
  }
  // stuff done on every call of the function
  funcctx = per_MultiFuncCall(fcinfo);
  fctx = asArr(funcctx.user_fctx, "i32");
  fctx[0] += 1;
  // We recheck pgstat_fetch_stat_numbackends() each time through, just in
  // case the local status data has been refreshed since we started.  It's
  // plenty cheap enough if not.  If a refresh does happen, we'll likely
  // miss or duplicate some backend IDs, but we're content not to crash.
  // (Refreshing midway through such a query would be problematic usage
  // anyway, since the backend IDs we've already returned might no longer
  // refer to extant sessions.)
  if (fctx[0] <= pgstat_fetch_stat_numbackends()) {
    // do when there is more left to send
    const local_beentry: LocalPgBackendStatus = pgstat_get_local_beentry_by_index(fctx[0]);
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return Int32GetDatum(local_beentry.proc_number);
    }
  } else {
    // do when there is no more left
    {
      let rsi: ReturnSetInfo = null;
      end_MultiFuncCall(fcinfo, funcctx);
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprEndResult;
      fcinfo.isnull = true;
      return 0;
    }
  }
}

/** Returns command progress information for the named command. */
export function pg_stat_get_progress_info(fcinfo: FunctionCallInfoBaseData): Datum {
  const num_backends: number = pgstat_fetch_stat_numbackends();
  let curr_backend: number = 0;
  const cmd: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  let cmdtype: ProgressCommandType = 0;
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  // Translate command name into command type code.
  if (pg_strcasecmp(cmd, $("VACUUM")) === 0) {
    cmdtype = PROGRESS_COMMAND_VACUUM;
  } else if (pg_strcasecmp(cmd, $("ANALYZE")) === 0) {
    cmdtype = PROGRESS_COMMAND_ANALYZE;
  } else if (pg_strcasecmp(cmd, $("REPACK")) === 0) {
    cmdtype = PROGRESS_COMMAND_REPACK;
  } else if (pg_strcasecmp(cmd, $("CREATE INDEX")) === 0) {
    cmdtype = PROGRESS_COMMAND_CREATE_INDEX;
  } else if (pg_strcasecmp(cmd, $("BASEBACKUP")) === 0) {
    cmdtype = PROGRESS_COMMAND_BASEBACKUP;
  } else if (pg_strcasecmp(cmd, $("COPY")) === 0) {
    cmdtype = PROGRESS_COMMAND_COPY;
  } else {
    throw ereport(21, $c, 301, 'pg_stat_get_progress_info')(errcode(50856066), errmsg("invalid command name: \"%s\"", cmd));
  }
  InitMaterializedSRF(fcinfo, 0);
  // 1-based index
  for (curr_backend = 1; curr_backend <= num_backends; curr_backend++) {
    let local_beentry: LocalPgBackendStatus = null;
    let beentry: PgBackendStatus = null;
    let i: number = 0;
    local_beentry = pgstat_get_local_beentry_by_index(curr_backend);
    beentry = local_beentry.backendStatus;
    // Report values for only those backends which are running the given
    // command.
    if (beentry.st_progress_command !== cmdtype) {
      continue;
    }
    const values = padArray(newArray<Datum>(23, 0), [0]);
    // Value available to all callers
    values[0] = Int32GetDatum(beentry.st_procpid);
    values[1] = ObjectIdGetDatum(beentry.st_databaseid);
    const nulls = padArray(newArray(23, false), [false]);
    // show rest of the values including relid only to role members
    if (has_privs_of_role(GetUserId(), 3375) || has_privs_of_role(GetUserId(), beentry.st_userid)) {
      values[2] = ObjectIdGetDatum(beentry.st_progress_command_target);
      for (i = 0; i < PGSTAT_NUM_PROGRESS_PARAM; i++) {
        values[i + 3] = Int64GetDatum(beentry.st_progress_param$at(i));
      }
    } else {
      nulls[2] = true;
      for (i = 0; i < PGSTAT_NUM_PROGRESS_PARAM; i++) {
        nulls[i + 3] = true;
      }
    }
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  return 0;
}

/** Returns activity of PG backends. */
export function pg_stat_get_activity(fcinfo: FunctionCallInfoBaseData): Datum {
  const num_backends: number = pgstat_fetch_stat_numbackends();
  let curr_backend: number = 0;
  const pid: number = fcinfo.args[0].isnull ? -1 : DatumGetInt32(fcinfo.args[0].value);
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  InitMaterializedSRF(fcinfo, 0);
  // 1-based index
  for (curr_backend = 1; curr_backend <= num_backends; curr_backend++) {
    // for each row
    let local_beentry: LocalPgBackendStatus = null;
    let beentry: PgBackendStatus = null;
    let proc: PGPROC = null;
    let wait_event_type: Ptr = null;
    let wait_event: Ptr = null;
    // Get the next one in the list
    local_beentry = pgstat_get_local_beentry_by_index(curr_backend);
    beentry = local_beentry.backendStatus;
    // If looking for specific PID, ignore all the others
    if (pid !== -1 && beentry.st_procpid !== pid) {
      continue;
    }
    const nulls = padArray(newArray(31, false), [false]);
    const values = padArray(newArray<Datum>(31, 0), [0]);
    // Values available to all callers
    if (beentry.st_databaseid !== InvalidOid) {
      values[0] = ObjectIdGetDatum(beentry.st_databaseid);
    } else {
      nulls[0] = true;
    }
    values[1] = Int32GetDatum(beentry.st_procpid);
    if (beentry.st_userid !== InvalidOid) {
      values[2] = ObjectIdGetDatum(beentry.st_userid);
    } else {
      nulls[2] = true;
    }
    if (beentry.st_appname) {
      values[3] = cstring_to_text(beentry.st_appname) ?? 0;
    } else {
      nulls[3] = true;
    }
    if (local_beentry.backend_xid !== 0) {
      values[15] = TransactionIdGetDatum(local_beentry.backend_xid);
    } else {
      nulls[15] = true;
    }
    if (local_beentry.backend_xmin !== 0) {
      values[16] = TransactionIdGetDatum(local_beentry.backend_xmin);
    } else {
      nulls[16] = true;
    }
    // Values only available to role member or pg_read_all_stats
    if (has_privs_of_role(GetUserId(), 3375) || has_privs_of_role(GetUserId(), beentry.st_userid)) {
      let clipped_activity: Ptr = null;
      switch (beentry.st_state) {
        case STATE_STARTING:
          values[4] = cstring_to_text($("starting")) ?? 0;
          break;
        case STATE_IDLE:
          values[4] = cstring_to_text($("idle")) ?? 0;
          break;
        case STATE_RUNNING:
          values[4] = cstring_to_text($("active")) ?? 0;
          break;
        case STATE_IDLEINTRANSACTION:
          values[4] = cstring_to_text($("idle in transaction")) ?? 0;
          break;
        case STATE_FASTPATH:
          values[4] = cstring_to_text($("fastpath function call")) ?? 0;
          break;
        case STATE_IDLEINTRANSACTION_ABORTED:
          values[4] = cstring_to_text($("idle in transaction (aborted)")) ?? 0;
          break;
        case STATE_DISABLED:
          values[4] = cstring_to_text($("disabled")) ?? 0;
          break;
        case STATE_UNDEFINED:
          nulls[4] = true;
          break;
      }
      clipped_activity = pgstat_clip_activity(beentry.st_activity_raw);
      values[5] = cstring_to_text(clipped_activity) ?? 0;
      pfree(clipped_activity);
      // leader_pid
      nulls[29] = true;
      proc = BackendPidGetProc(beentry.st_procpid);
      if (proc === null && beentry.st_backendType !== B_BACKEND) {
        // For an auxiliary process, retrieve process info from
        // AuxiliaryProcs stored in shared-memory.
        proc = AuxiliaryPidGetProc(beentry.st_procpid);
      }
      // If a PGPROC entry was retrieved, display wait events and lock
      // group leader or apply leader information if any.  To avoid
      // extra overhead, no extra lock is being held, so there is no
      // guarantee of consistency across multiple rows.
      if (proc !== null) {
        let raw_wait_event: number = 0;
        let leader: PGPROC = null;
        raw_wait_event = refAt(proc, 856, "u32")[0];
        wait_event_type = pgstat_get_wait_event_type(raw_wait_event);
        wait_event = pgstat_get_wait_event(raw_wait_event);
        leader = proc.lockGroupLeader;
        // Show the leader only for active parallel workers.  This
        // leaves the field as NULL for the leader of a parallel group
        // or the leader of parallel apply workers.
        if (leader !== null && leader.pid !== beentry.st_procpid) {
          values[29] = Int32GetDatum(leader.pid);
          nulls[29] = false;
        } else if (beentry.st_backendType === B_BG_WORKER) {
          const leader_pid: number = GetLeaderApplyWorkerPid(beentry.st_procpid);
          if (leader_pid !== InvalidPid) {
            values[29] = Int32GetDatum(leader_pid);
            nulls[29] = false;
          }
        }
      }
      if (wait_event_type) {
        values[6] = cstring_to_text(wait_event_type) ?? 0;
      } else {
        nulls[6] = true;
      }
      if (wait_event) {
        values[7] = cstring_to_text(wait_event) ?? 0;
      } else {
        nulls[7] = true;
      }
      // Don't expose transaction time for walsenders; it confuses
      // monitoring, particularly because we don't keep the time up-to-
      // date.
      if (beentry.st_xact_start_timestamp !== 0n && beentry.st_backendType !== B_WAL_SENDER) {
        values[8] = TimestampTzGetDatum(beentry.st_xact_start_timestamp);
      } else {
        nulls[8] = true;
      }
      if (beentry.st_activity_start_timestamp !== 0n) {
        values[9] = TimestampTzGetDatum(beentry.st_activity_start_timestamp);
      } else {
        nulls[9] = true;
      }
      if (beentry.st_proc_start_timestamp !== 0n) {
        values[10] = TimestampTzGetDatum(beentry.st_proc_start_timestamp);
      } else {
        nulls[10] = true;
      }
      if (beentry.st_state_start_timestamp !== 0n) {
        values[11] = TimestampTzGetDatum(beentry.st_state_start_timestamp);
      } else {
        nulls[11] = true;
      }
      // A zeroed client addr means we don't know
      if (pg_memory_is_all_zeros(beentry.st_clientaddr, sizeof(SockAddr))) {
        nulls[12] = true;
        nulls[13] = true;
        nulls[14] = true;
      } else {
        if (beentry.$m.getU16(beentry.$o + 56 /* st_clientaddr.addr.ss_family */) === AF_INET || beentry.$m.getU16(beentry.$o + 56 /* st_clientaddr.addr.ss_family */) === AF_INET6) {
          let ret: number = 0;
          const remote_host = newBytes(1025);
          remote_host.$m.i8[remote_host.$o] = 0 /* \x0 */;
          const remote_port = newBytes(32);
          remote_port.$m.i8[remote_port.$o] = 0 /* \x0 */;
          ret = pg_getnameinfo_all(beentry.st_clientaddr, beentry.$m.getU32(beentry.$o + 184 /* st_clientaddr.salen */) | 0, remote_host, 1025, remote_port, 32, NI_NUMERICHOST | NI_NUMERICSERV);
          if (ret === 0) {
            clean_ipv6_addr(beentry.$m.getU16(beentry.$o + 56 /* st_clientaddr.addr.ss_family */), remote_host);
            values[12] = DirectFunctionCall1Coll(inet_in, 0, CStringGetDatum(remote_host));
            if (beentry.st_clienthostname !== null && beentry.st_clienthostname.$i8(0) !== 0) {
              values[13] = cstring_to_text(beentry.st_clienthostname) ?? 0;
            } else {
              nulls[13] = true;
            }
            values[14] = Int32GetDatum(atoi(remote_port));
          } else {
            nulls[12] = true;
            nulls[13] = true;
            nulls[14] = true;
          }
        } else if (beentry.$m.getU16(beentry.$o + 56 /* st_clientaddr.addr.ss_family */) === AF_UNIX) {
          // Unix sockets always reports NULL for host and -1 for
          // port, so it's possible to tell the difference to
          // connections we have no permissions to view, or with
          // errors.
          nulls[12] = true;
          nulls[13] = true;
          values[14] = Int32GetDatum(-1);
        } else {
          // Unknown address type, should never happen
          nulls[12] = true;
          nulls[13] = true;
          nulls[14] = true;
        }
      }
      // Add backend type
      if (beentry.st_backendType === B_BG_WORKER) {
        let bgw_type: Ptr = null;
        bgw_type = GetBackgroundWorkerTypeByPid(beentry.st_procpid);
        if (bgw_type) {
          values[17] = cstring_to_text(bgw_type) ?? 0;
        } else {
          nulls[17] = true;
        }
      } else {
        values[17] = cstring_to_text(GetBackendTypeDesc(beentry.st_backendType)) ?? 0;
      }
      // SSL information
      if (beentry.st_ssl) {
        values[18] = BoolGetDatum(true); // ssl
        values[19] = cstring_to_text(beentry.st_sslstatus.ssl_version) ?? 0;
        values[20] = cstring_to_text(beentry.st_sslstatus.ssl_cipher) ?? 0;
        values[21] = Int32GetDatum(beentry.st_sslstatus.ssl_bits);
        if (beentry.st_sslstatus.ssl_client_dn$at(0)) {
          values[22] = cstring_to_text(beentry.st_sslstatus.ssl_client_dn) ?? 0;
        } else {
          nulls[22] = true;
        }
        if (beentry.st_sslstatus.ssl_client_serial$at(0)) {
          values[23] = DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum(beentry.st_sslstatus.ssl_client_serial), ObjectIdGetDatum(0), Int32GetDatum(-1));
        } else {
          nulls[23] = true;
        }
        if (beentry.st_sslstatus.ssl_issuer_dn$at(0)) {
          values[24] = cstring_to_text(beentry.st_sslstatus.ssl_issuer_dn) ?? 0;
        } else {
          nulls[24] = true;
        }
      } else {
        values[18] = BoolGetDatum(false); // ssl
        nulls[19] = nulls[20] = nulls[21] = nulls[22] = nulls[23] = nulls[24] = true;
      }
      // GSSAPI information
      if (beentry.st_gss) {
        values[25] = BoolGetDatum(beentry.st_gssstatus.gss_auth); // gss_auth
        values[26] = cstring_to_text(beentry.st_gssstatus.gss_princ) ?? 0;
        values[27] = BoolGetDatum(beentry.st_gssstatus.gss_enc); // GSS Encryption in use
        values[28] = BoolGetDatum(beentry.st_gssstatus.gss_delegation);
        // GSS credentials
        // delegated
      } else {
        values[25] = BoolGetDatum(false); // gss_auth
        nulls[26] = true; // No GSS principal
        values[27] = BoolGetDatum(false);
        // GSS Encryption not in
        // use
        values[28] = BoolGetDatum(false);
        // GSS credentials not
        // delegated
      }
      if (beentry.st_query_id === 0n) {
        nulls[30] = true;
      } else {
        values[30] = Int64GetDatum(beentry.st_query_id);
      }
    } else {
      // No permissions to view data about this session
      values[5] = cstring_to_text($("<insufficient privilege>")) ?? 0;
      nulls[4] = true;
      nulls[6] = true;
      nulls[7] = true;
      nulls[8] = true;
      nulls[9] = true;
      nulls[10] = true;
      nulls[11] = true;
      nulls[12] = true;
      nulls[13] = true;
      nulls[14] = true;
      nulls[17] = true;
      nulls[18] = true;
      nulls[19] = true;
      nulls[20] = true;
      nulls[21] = true;
      nulls[22] = true;
      nulls[23] = true;
      nulls[24] = true;
      nulls[25] = true;
      nulls[26] = true;
      nulls[27] = true;
      nulls[28] = true;
      nulls[29] = true;
      nulls[30] = true;
    }
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
    // If only a single backend was requested, and we found it, break.
    if (pid !== -1) {
      break;
    }
  }
  return 0;
}

export function pg_backend_pid(fcinfo: FunctionCallInfoBaseData): Datum {
  return Int32GetDatum(MyProcPid);
}

export function pg_stat_get_backend_pid(fcinfo: FunctionCallInfoBaseData): Datum {
  const procNumber: number = DatumGetInt32(fcinfo.args[0].value);
  let beentry: PgBackendStatus = null;
  if ((beentry = pgstat_get_beentry_by_proc_number(procNumber)) === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return Int32GetDatum(beentry.st_procpid);
}

export function pg_stat_get_backend_dbid(fcinfo: FunctionCallInfoBaseData): Datum {
  const procNumber: number = DatumGetInt32(fcinfo.args[0].value);
  let beentry: PgBackendStatus = null;
  if ((beentry = pgstat_get_beentry_by_proc_number(procNumber)) === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return ObjectIdGetDatum(beentry.st_databaseid);
}

export function pg_stat_get_backend_userid(fcinfo: FunctionCallInfoBaseData): Datum {
  const procNumber: number = DatumGetInt32(fcinfo.args[0].value);
  let beentry: PgBackendStatus = null;
  if ((beentry = pgstat_get_beentry_by_proc_number(procNumber)) === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return ObjectIdGetDatum(beentry.st_userid);
}

export function pg_stat_get_backend_subxact(fcinfo: FunctionCallInfoBaseData): Datum {
  let tupdesc: TupleDescData = null;
  const procNumber: number = DatumGetInt32(fcinfo.args[0].value);
  let local_beentry: LocalPgBackendStatus = null;
  // Initialise attributes information in the tuple descriptor
  tupdesc = CreateTemplateTupleDesc(PG_STAT_GET_SUBXACT_COLS);
  TupleDescInitEntry(tupdesc, 1, $("subxact_count"), INT4OID, -1, 0);
  TupleDescInitEntry(tupdesc, 2, $("subxact_overflow"), BOOLOID, -1, 0);
  TupleDescFinalize(tupdesc);
  BlessTupleDesc(tupdesc);
  const nulls = padArray(newArray(2, false), [false]);
  const values = padArray(newArray<Datum>(2, 0), [0]);
  if ((local_beentry = pgstat_get_local_beentry_by_proc_number(procNumber)) !== null) {
    // Fill values and NULLs
    values[0] = Int32GetDatum(local_beentry.backend_subxact_count);
    values[1] = BoolGetDatum(local_beentry.backend_subxact_overflowed);
  } else {
    nulls[0] = true;
    nulls[1] = true;
  }
  // Returns the record as Datum
  return HeapTupleGetDatum(heap_form_tuple(tupdesc, values, nulls));
}

export function pg_stat_get_backend_activity(fcinfo: FunctionCallInfoBaseData): Datum {
  const procNumber: number = DatumGetInt32(fcinfo.args[0].value);
  let beentry: PgBackendStatus = null;
  let activity: Ptr = null;
  let clipped_activity: Ptr = null;
  let ret: Ptr = null;
  if ((beentry = pgstat_get_beentry_by_proc_number(procNumber)) === null) {
    activity = $("<backend information not available>");
  } else if (!(has_privs_of_role(GetUserId(), 3375) || has_privs_of_role(GetUserId(), beentry.st_userid))) {
    activity = $("<insufficient privilege>");
  } else if (beentry.st_activity_raw.$i8(0) === 0 /* \x0 */) {
    activity = $("<command string not enabled>");
  } else {
    activity = beentry.st_activity_raw;
  }
  clipped_activity = pgstat_clip_activity(activity);
  ret = cstring_to_text(clipped_activity);
  pfree(clipped_activity);
  return ret ?? 0;
}

export function pg_stat_get_backend_wait_event_type(fcinfo: FunctionCallInfoBaseData): Datum {
  const procNumber: number = DatumGetInt32(fcinfo.args[0].value);
  let beentry: PgBackendStatus = null;
  let proc: PGPROC = null;
  let wait_event_type: Ptr = null;
  if ((beentry = pgstat_get_beentry_by_proc_number(procNumber)) === null) {
    wait_event_type = $("<backend information not available>");
  } else if (!(has_privs_of_role(GetUserId(), 3375) || has_privs_of_role(GetUserId(), beentry.st_userid))) {
    wait_event_type = $("<insufficient privilege>");
  } else {
    proc = BackendPidGetProc(beentry.st_procpid);
    if (proc === null) {
      proc = AuxiliaryPidGetProc(beentry.st_procpid);
    }
    if (proc) {
      wait_event_type = pgstat_get_wait_event_type(proc.wait_event_info);
    }
  }
  if (wait_event_type === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return cstring_to_text(wait_event_type) ?? 0;
}

export function pg_stat_get_backend_wait_event(fcinfo: FunctionCallInfoBaseData): Datum {
  const procNumber: number = DatumGetInt32(fcinfo.args[0].value);
  let beentry: PgBackendStatus = null;
  let proc: PGPROC = null;
  let wait_event: Ptr = null;
  if ((beentry = pgstat_get_beentry_by_proc_number(procNumber)) === null) {
    wait_event = $("<backend information not available>");
  } else if (!(has_privs_of_role(GetUserId(), 3375) || has_privs_of_role(GetUserId(), beentry.st_userid))) {
    wait_event = $("<insufficient privilege>");
  } else {
    proc = BackendPidGetProc(beentry.st_procpid);
    if (proc === null) {
      proc = AuxiliaryPidGetProc(beentry.st_procpid);
    }
    if (proc) {
      wait_event = pgstat_get_wait_event(proc.wait_event_info);
    }
  }
  if (wait_event === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return cstring_to_text(wait_event) ?? 0;
}

export function pg_stat_get_backend_activity_start(fcinfo: FunctionCallInfoBaseData): Datum {
  const procNumber: number = DatumGetInt32(fcinfo.args[0].value);
  let result: TimestampTz = 0n;
  let beentry: PgBackendStatus = null;
  if ((beentry = pgstat_get_beentry_by_proc_number(procNumber)) === null) {
    fcinfo.isnull = true;
    return 0;
  } else if (!(has_privs_of_role(GetUserId(), 3375) || has_privs_of_role(GetUserId(), beentry.st_userid))) {
    fcinfo.isnull = true;
    return 0;
  }
  result = beentry.st_activity_start_timestamp;
  // No time recorded for start of current query -- this is the case if the
  // user hasn't enabled query-level stats collection.
  if (result === 0n) {
    fcinfo.isnull = true;
    return 0;
  }
  return TimestampTzGetDatum(result);
}

export function pg_stat_get_backend_xact_start(fcinfo: FunctionCallInfoBaseData): Datum {
  const procNumber: number = DatumGetInt32(fcinfo.args[0].value);
  let result: TimestampTz = 0n;
  let beentry: PgBackendStatus = null;
  if ((beentry = pgstat_get_beentry_by_proc_number(procNumber)) === null) {
    fcinfo.isnull = true;
    return 0;
  } else if (!(has_privs_of_role(GetUserId(), 3375) || has_privs_of_role(GetUserId(), beentry.st_userid))) {
    fcinfo.isnull = true;
    return 0;
  }
  result = beentry.st_xact_start_timestamp;
  if (result === 0n) {
    // not in a transaction
    fcinfo.isnull = true;
    return 0;
  }
  return TimestampTzGetDatum(result);
}

export function pg_stat_get_backend_start(fcinfo: FunctionCallInfoBaseData): Datum {
  const procNumber: number = DatumGetInt32(fcinfo.args[0].value);
  let result: TimestampTz = 0n;
  let beentry: PgBackendStatus = null;
  if ((beentry = pgstat_get_beentry_by_proc_number(procNumber)) === null) {
    fcinfo.isnull = true;
    return 0;
  } else if (!(has_privs_of_role(GetUserId(), 3375) || has_privs_of_role(GetUserId(), beentry.st_userid))) {
    fcinfo.isnull = true;
    return 0;
  }
  result = beentry.st_proc_start_timestamp;
  if (result === 0n) {
    // probably can't happen?
    fcinfo.isnull = true;
    return 0;
  }
  return TimestampTzGetDatum(result);
}

export function pg_stat_get_backend_client_addr(fcinfo: FunctionCallInfoBaseData): Datum {
  const procNumber: number = DatumGetInt32(fcinfo.args[0].value);
  let beentry: PgBackendStatus = null;
  let ret: number = 0;
  if ((beentry = pgstat_get_beentry_by_proc_number(procNumber)) === null) {
    fcinfo.isnull = true;
    return 0;
  } else if (!(has_privs_of_role(GetUserId(), 3375) || has_privs_of_role(GetUserId(), beentry.st_userid))) {
    fcinfo.isnull = true;
    return 0;
  }
  // A zeroed client addr means we don't know
  if (pg_memory_is_all_zeros(beentry.st_clientaddr, sizeof(SockAddr))) {
    fcinfo.isnull = true;
    return 0;
  }
  switch (beentry.$m.getU16(beentry.$o + 56 /* st_clientaddr.addr.ss_family */)) {
    case AF_INET:
    case AF_INET6:
      break;
    default:
      fcinfo.isnull = true;
      return 0;
  }
  const remote_host = newBytes(1025);
  remote_host.$m.i8[remote_host.$o] = 0 /* \x0 */;
  ret = pg_getnameinfo_all(beentry.st_clientaddr, beentry.$m.getU32(beentry.$o + 184 /* st_clientaddr.salen */) | 0, remote_host, 1025, null, 0, NI_NUMERICHOST | NI_NUMERICSERV);
  if (ret !== 0) {
    fcinfo.isnull = true;
    return 0;
  }
  clean_ipv6_addr(beentry.$m.getU16(beentry.$o + 56 /* st_clientaddr.addr.ss_family */), remote_host);
  return DirectFunctionCall1Coll(inet_in, 0, CStringGetDatum(remote_host));
}

export function pg_stat_get_backend_client_port(fcinfo: FunctionCallInfoBaseData): Datum {
  const procNumber: number = DatumGetInt32(fcinfo.args[0].value);
  let beentry: PgBackendStatus = null;
  let ret: number = 0;
  if ((beentry = pgstat_get_beentry_by_proc_number(procNumber)) === null) {
    fcinfo.isnull = true;
    return 0;
  } else if (!(has_privs_of_role(GetUserId(), 3375) || has_privs_of_role(GetUserId(), beentry.st_userid))) {
    fcinfo.isnull = true;
    return 0;
  }
  // A zeroed client addr means we don't know
  if (pg_memory_is_all_zeros(beentry.st_clientaddr, sizeof(SockAddr))) {
    fcinfo.isnull = true;
    return 0;
  }
  switch (beentry.$m.getU16(beentry.$o + 56 /* st_clientaddr.addr.ss_family */)) {
    case AF_INET:
    case AF_INET6:
      break;
    case AF_UNIX:
      return Int32GetDatum(-1);
    default:
      fcinfo.isnull = true;
      return 0;
  }
  const remote_port = newBytes(32);
  remote_port.$m.i8[remote_port.$o] = 0 /* \x0 */;
  ret = pg_getnameinfo_all(beentry.st_clientaddr, beentry.$m.getU32(beentry.$o + 184 /* st_clientaddr.salen */) | 0, null, 0, remote_port, 32, NI_NUMERICHOST | NI_NUMERICSERV);
  if (ret !== 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return DirectFunctionCall1Coll(int4in, 0, CStringGetDatum(remote_port));
}

export function pg_stat_get_db_numbackends(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: number = 0;
  const tot_backends: number = pgstat_fetch_stat_numbackends();
  let idx: number = 0;
  result = 0;
  for (idx = 1; idx <= tot_backends; idx++) {
    const local_beentry: LocalPgBackendStatus = pgstat_get_local_beentry_by_index(idx);
    if (local_beentry.backendStatus.st_databaseid === dbid) {
      result++;
    }
  }
  return Int32GetDatum(result);
}

/** pg_stat_get_db_blocks_fetched */
export function pg_stat_get_db_blocks_fetched(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.blocks_fetched);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_blocks_hit */
export function pg_stat_get_db_blocks_hit(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.blocks_hit);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_conflict_bufferpin */
export function pg_stat_get_db_conflict_bufferpin(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.conflict_bufferpin);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_conflict_lock */
export function pg_stat_get_db_conflict_lock(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.conflict_lock);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_conflict_snapshot */
export function pg_stat_get_db_conflict_snapshot(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.conflict_snapshot);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_conflict_startup_deadlock */
export function pg_stat_get_db_conflict_startup_deadlock(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.conflict_startup_deadlock);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_conflict_tablespace */
export function pg_stat_get_db_conflict_tablespace(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.conflict_tablespace);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_deadlocks */
export function pg_stat_get_db_deadlocks(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.deadlocks);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_sessions */
export function pg_stat_get_db_sessions(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.sessions);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_sessions_abandoned */
export function pg_stat_get_db_sessions_abandoned(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.sessions_abandoned);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_sessions_fatal */
export function pg_stat_get_db_sessions_fatal(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.sessions_fatal);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_sessions_killed */
export function pg_stat_get_db_sessions_killed(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.sessions_killed);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_parallel_workers_to_launch */
export function pg_stat_get_db_parallel_workers_to_launch(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.parallel_workers_to_launch);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_parallel_workers_launched */
export function pg_stat_get_db_parallel_workers_launched(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.parallel_workers_launched);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_temp_bytes */
export function pg_stat_get_db_temp_bytes(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.temp_bytes);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_temp_files */
export function pg_stat_get_db_temp_files(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.temp_files);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_tuples_deleted */
export function pg_stat_get_db_tuples_deleted(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.tuples_deleted);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_tuples_fetched */
export function pg_stat_get_db_tuples_fetched(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.tuples_fetched);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_tuples_inserted */
export function pg_stat_get_db_tuples_inserted(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.tuples_inserted);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_tuples_returned */
export function pg_stat_get_db_tuples_returned(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.tuples_returned);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_tuples_updated */
export function pg_stat_get_db_tuples_updated(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.tuples_updated);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_xact_commit */
export function pg_stat_get_db_xact_commit(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.xact_commit);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_xact_rollback */
export function pg_stat_get_db_xact_rollback(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.xact_rollback);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_db_conflict_logicalslot */
export function pg_stat_get_db_conflict_logicalslot(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.conflict_logicalslot);
  }
  return Int64GetDatum(result);
}

export function pg_stat_get_db_stat_reset_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: TimestampTz = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = dbentry.stat_reset_timestamp;
  }
  if (result === 0n) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return TimestampTzGetDatum(result);
  }
}

export function pg_stat_get_db_conflict_all(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.conflict_tablespace + dbentry.conflict_lock + dbentry.conflict_snapshot + dbentry.conflict_logicalslot + dbentry.conflict_bufferpin + dbentry.conflict_startup_deadlock);
  }
  return Int64GetDatum(result);
}

export function pg_stat_get_db_checksum_failures(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if (!DataChecksumsEnabled()) {
    fcinfo.isnull = true;
    return 0;
  }
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = BigInt(dbentry.checksum_failures);
  }
  return Int64GetDatum(result);
}

export function pg_stat_get_db_checksum_last_failure(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: TimestampTz = 0n;
  let dbentry: PgStat_StatDBEntry = null;
  if (!DataChecksumsEnabled()) {
    fcinfo.isnull = true;
    return 0;
  }
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0n;
  } else {
    result = dbentry.last_checksum_failure;
  }
  if (result === 0n) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return TimestampTzGetDatum(result);
  }
}

// convert counter from microsec to millisec for display

/** pg_stat_get_db_active_time */
export function pg_stat_get_db_active_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: number = 0;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0;
  } else {
    result = dbentry.active_time / 1000;
  }
  return Float8GetDatum(result);
}

/** pg_stat_get_db_blk_read_time */
export function pg_stat_get_db_blk_read_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: number = 0;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0;
  } else {
    result = dbentry.blk_read_time / 1000;
  }
  return Float8GetDatum(result);
}

/** pg_stat_get_db_blk_write_time */
export function pg_stat_get_db_blk_write_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: number = 0;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0;
  } else {
    result = dbentry.blk_write_time / 1000;
  }
  return Float8GetDatum(result);
}

/** pg_stat_get_db_idle_in_transaction_time */
export function pg_stat_get_db_idle_in_transaction_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: number = 0;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0;
  } else {
    result = dbentry.idle_in_transaction_time / 1000;
  }
  return Float8GetDatum(result);
}

/** pg_stat_get_db_session_time */
export function pg_stat_get_db_session_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: number = 0;
  let dbentry: PgStat_StatDBEntry = null;
  if ((dbentry = pgstat_fetch_stat_dbentry(dbid)) === null) {
    result = 0;
  } else {
    result = dbentry.session_time / 1000;
  }
  return Float8GetDatum(result);
}

export function pg_stat_get_checkpointer_num_timed(fcinfo: FunctionCallInfoBaseData): Datum {
  return Int64GetDatum(BigInt(pgstat_fetch_stat_checkpointer().num_timed));
}

export function pg_stat_get_checkpointer_num_requested(fcinfo: FunctionCallInfoBaseData): Datum {
  return Int64GetDatum(BigInt(pgstat_fetch_stat_checkpointer().num_requested));
}

export function pg_stat_get_checkpointer_num_performed(fcinfo: FunctionCallInfoBaseData): Datum {
  return Int64GetDatum(BigInt(pgstat_fetch_stat_checkpointer().num_performed));
}

export function pg_stat_get_checkpointer_restartpoints_timed(fcinfo: FunctionCallInfoBaseData): Datum {
  return Int64GetDatum(BigInt(pgstat_fetch_stat_checkpointer().restartpoints_timed));
}

export function pg_stat_get_checkpointer_restartpoints_requested(fcinfo: FunctionCallInfoBaseData): Datum {
  return Int64GetDatum(BigInt(pgstat_fetch_stat_checkpointer().restartpoints_requested));
}

export function pg_stat_get_checkpointer_restartpoints_performed(fcinfo: FunctionCallInfoBaseData): Datum {
  return Int64GetDatum(BigInt(pgstat_fetch_stat_checkpointer().restartpoints_performed));
}

export function pg_stat_get_checkpointer_buffers_written(fcinfo: FunctionCallInfoBaseData): Datum {
  return Int64GetDatum(BigInt(pgstat_fetch_stat_checkpointer().buffers_written));
}

export function pg_stat_get_checkpointer_slru_written(fcinfo: FunctionCallInfoBaseData): Datum {
  return Int64GetDatum(BigInt(pgstat_fetch_stat_checkpointer().slru_written));
}

export function pg_stat_get_bgwriter_buf_written_clean(fcinfo: FunctionCallInfoBaseData): Datum {
  return Int64GetDatum(BigInt(pgstat_fetch_stat_bgwriter().buf_written_clean));
}

export function pg_stat_get_bgwriter_maxwritten_clean(fcinfo: FunctionCallInfoBaseData): Datum {
  return Int64GetDatum(BigInt(pgstat_fetch_stat_bgwriter().maxwritten_clean));
}

export function pg_stat_get_checkpointer_write_time(fcinfo: FunctionCallInfoBaseData): Datum {
  // time is already in msec, just convert to double for presentation
  return Float8GetDatum(pgstat_fetch_stat_checkpointer().write_time);
}

export function pg_stat_get_checkpointer_sync_time(fcinfo: FunctionCallInfoBaseData): Datum {
  // time is already in msec, just convert to double for presentation
  return Float8GetDatum(pgstat_fetch_stat_checkpointer().sync_time);
}

export function pg_stat_get_checkpointer_stat_reset_time(fcinfo: FunctionCallInfoBaseData): Datum {
  return TimestampTzGetDatum(pgstat_fetch_stat_checkpointer().stat_reset_timestamp);
}

export function pg_stat_get_bgwriter_stat_reset_time(fcinfo: FunctionCallInfoBaseData): Datum {
  return TimestampTzGetDatum(pgstat_fetch_stat_bgwriter().stat_reset_timestamp);
}

export function pg_stat_get_buf_alloc(fcinfo: FunctionCallInfoBaseData): Datum {
  return Int64GetDatum(BigInt(pgstat_fetch_stat_bgwriter().buf_alloc));
}

// When adding a new column to the pg_stat_io view and the
// pg_stat_get_backend_io() function, add a new enum value here above
// IO_NUM_COLUMNS.

/**
 * When adding a new IOOp, add a new io_stat_col and add a case to this
 * function returning the corresponding io_stat_col.
 */
export function pgstat_get_io_op_index(io_op: IOOp): number {
  switch (io_op) {
    case IOOP_EVICT:
      return IO_COL_EVICTIONS;
    case IOOP_EXTEND:
      return IO_COL_EXTENDS;
    case IOOP_FSYNC:
      return IO_COL_FSYNCS;
    case IOOP_HIT:
      return IO_COL_HITS;
    case IOOP_READ:
      return IO_COL_READS;
    case IOOP_REUSE:
      return IO_COL_REUSES;
    case IOOP_WRITE:
      return IO_COL_WRITES;
    case IOOP_WRITEBACK:
      return IO_COL_WRITEBACKS;
  }
  throw elog(21, $c, 1401, 'pgstat_get_io_op_index')("unrecognized IOOp value: %d", io_op);
  abort();
}

/**
 * Get the number of the column containing IO bytes for the specified IOOp.
 * If an IOOp is not tracked in bytes, IO_COL_INVALID is returned.
 */
export function pgstat_get_io_byte_index(io_op: IOOp): number {
  switch (io_op) {
    case IOOP_EXTEND:
      return IO_COL_EXTEND_BYTES;
    case IOOP_READ:
      return IO_COL_READ_BYTES;
    case IOOP_WRITE:
      return IO_COL_WRITE_BYTES;
    case IOOP_EVICT:
    case IOOP_FSYNC:
    case IOOP_HIT:
    case IOOP_REUSE:
    case IOOP_WRITEBACK:
      return 4294967295;
  }
  throw elog(21, $c, 1428, 'pgstat_get_io_byte_index')("unrecognized IOOp value: %d", io_op);
  abort();
}

/**
 * Get the number of the column containing IO times for the specified IOOp.
 * If an op has no associated time, IO_COL_INVALID is returned.
 */
export function pgstat_get_io_time_index(io_op: IOOp): number {
  switch (io_op) {
    case IOOP_READ:
      return IO_COL_READ_TIME;
    case IOOP_WRITE:
      return IO_COL_WRITE_TIME;
    case IOOP_WRITEBACK:
      return IO_COL_WRITEBACK_TIME;
    case IOOP_EXTEND:
      return IO_COL_EXTEND_TIME;
    case IOOP_FSYNC:
      return IO_COL_FSYNC_TIME;
    case IOOP_EVICT:
    case IOOP_HIT:
    case IOOP_REUSE:
      return 4294967295;
  }
  throw elog(21, $c, 1457, 'pgstat_get_io_time_index')("unrecognized IOOp value: %d", io_op);
  abort();
}

export function pg_stat_us_to_ms(val_ms: PgStat_Counter): number {
  return val_ms * 0.001;
}

/**
 * pg_stat_io_build_tuples
 *
 * Helper routine for pg_stat_get_io() and pg_stat_get_backend_io()
 * filling a result tuplestore with one tuple for each object and each
 * context supported by the caller, based on the contents of bktype_stats.
 */
export function pg_stat_io_build_tuples(rsinfo: ReturnSetInfo, bktype_stats: PgStat_BktypeIO, bktype: BackendType, stat_reset_timestamp: TimestampTz): void {
  const bktype_desc: Datum = cstring_to_text(GetBackendTypeDesc(bktype)) ?? 0;
  for (let io_obj: number = 0; io_obj < IOOBJECT_NUM_TYPES; io_obj++) {
    const obj_name: Ptr = pgstat_get_io_object_name(io_obj >>> 0);
    for (let io_context: number = 0; io_context < IOCONTEXT_NUM_TYPES; io_context++) {
      const context_name: Ptr = pgstat_get_io_context_name(io_context >>> 0);
      // Some combinations of BackendType, IOObject, and IOContext are
      // not valid for any type of IOOp. In such cases, omit the entire
      // row from the view.
      if (!pgstat_tracks_io_object(bktype, io_obj >>> 0, io_context >>> 0)) {
        continue;
      }
      const values = padArray(newArray<Datum>(20, 0), [0]);
      values[IO_COL_BACKEND_TYPE] = bktype_desc;
      values[IO_COL_CONTEXT] = cstring_to_text(context_name) ?? 0;
      values[IO_COL_OBJECT] = cstring_to_text(obj_name) ?? 0;
      const nulls = padArray(newArray(20, false), [false]);
      if (stat_reset_timestamp !== 0n) {
        values[IO_COL_RESET_TIME] = TimestampTzGetDatum(stat_reset_timestamp);
      } else {
        nulls[IO_COL_RESET_TIME] = true;
      }
      for (let io_op: number = 0; io_op < IOOP_NUM_TYPES; io_op++) {
        const op_idx: number = pgstat_get_io_op_index(io_op >>> 0) | 0;
        const time_idx: number = pgstat_get_io_time_index(io_op >>> 0) | 0;
        const byte_idx: number = pgstat_get_io_byte_index(io_op >>> 0) | 0;
        // Some combinations of BackendType and IOOp, of IOContext and
        // IOOp, and of IOObject and IOOp are not tracked. Set these
        // cells in the view NULL.
        if (pgstat_tracks_io_op(bktype, io_obj >>> 0, io_context >>> 0, io_op >>> 0)) {
          const count: PgStat_Counter = bktype_stats.counts$at(io_obj, io_context, io_op);
          values[op_idx] = Int64GetDatum(BigInt(count));
        } else {
          nulls[op_idx] = true;
        }
        if (!nulls[op_idx]) {
          // not every operation is timed
          if (time_idx !== IO_COL_INVALID) {
            const time: PgStat_Counter = bktype_stats.times$at(io_obj, io_context, io_op);
            values[time_idx] = Float8GetDatum(pg_stat_us_to_ms(time));
          }
          // not every IO is tracked in bytes
          if (byte_idx !== IO_COL_INVALID) {
            const byte: PgStat_Counter = bktype_stats.bytes$at(io_obj, io_context, io_op);
            const buf = newBytes(256);
            // Convert to numeric
            pg_snprintf(buf, 256, "%ld", byte);
            values[byte_idx] = DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum(buf), ObjectIdGetDatum(0), Int32GetDatum(-1));
          }
        } else {
          if (time_idx !== IO_COL_INVALID) {
            nulls[time_idx] = true;
          }
          if (byte_idx !== IO_COL_INVALID) {
            nulls[byte_idx] = true;
          }
        }
      }
      tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
    }
  }
}

export function pg_stat_get_io(fcinfo: FunctionCallInfoBaseData): Datum {
  let rsinfo: ReturnSetInfo = null;
  let backends_io_stats: PgStat_IO = null;
  InitMaterializedSRF(fcinfo, 0);
  rsinfo = fcinfo.resultinfo as any as ReturnSetInfo;
  backends_io_stats = pgstat_fetch_stat_io();
  for (let bktype: number = 0; bktype < BACKEND_NUM_TYPES; bktype++) {
    const bktype_stats: PgStat_BktypeIO = PgStat_BktypeIO.at(backends_io_stats.stats, bktype);
    // In Assert builds, we can afford an extra loop through all of the
    // counters (in pg_stat_io_build_tuples()), checking that only
    // expected stats are non-zero, since it keeps the non-Assert code
    // cleaner.
    // For those BackendTypes without IO Operation stats, skip
    // representing them in the view altogether.
    if (!pgstat_tracks_io_bktype(bktype >>> 0)) {
      continue;
    }
    // save tuples with data from this PgStat_BktypeIO
    pg_stat_io_build_tuples(rsinfo, bktype_stats, bktype >>> 0, backends_io_stats.stat_reset_timestamp);
  }
  return 0;
}

/** Returns I/O statistics for a backend with given PID. */
export function pg_stat_get_backend_io(fcinfo: FunctionCallInfoBaseData): Datum {
  let rsinfo: ReturnSetInfo = null;
  const bktype = [0];
  let pid: number = 0;
  let backend_stats: PgStat_Backend = null;
  let bktype_stats: PgStat_BktypeIO = null;
  InitMaterializedSRF(fcinfo, 0);
  rsinfo = fcinfo.resultinfo as any as ReturnSetInfo;
  pid = DatumGetInt32(fcinfo.args[0].value);
  backend_stats = pgstat_fetch_stat_backend_by_pid(pid, bktype);
  if (backend_stats === null) {
    return 0;
  }
  bktype_stats = backend_stats.io_stats;
  // In Assert builds, we can afford an extra loop through all of the
  // counters (in pg_stat_io_build_tuples()), checking that only expected
  // stats are non-zero, since it keeps the non-Assert code cleaner.
  // save tuples with data from this PgStat_BktypeIO
  pg_stat_io_build_tuples(rsinfo, bktype_stats, bktype[0], backend_stats.stat_reset_timestamp);
  return 0;
}

/**
 * pg_stat_wal_build_tuple
 *
 * Helper routine for pg_stat_get_wal() and pg_stat_get_backend_wal()
 * returning one tuple based on the contents of wal_counters.
 */
export function pg_stat_wal_build_tuple(wal_counters: PgStat_WalCounters, stat_reset_timestamp: TimestampTz): Datum {
  let tupdesc: TupleDescData = null;
  // Initialise attributes information in the tuple descriptor
  tupdesc = CreateTemplateTupleDesc(PG_STAT_WAL_COLS);
  TupleDescInitEntry(tupdesc, 1, $("wal_records"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 2, $("wal_fpi"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 3, $("wal_bytes"), NUMERICOID, -1, 0);
  TupleDescInitEntry(tupdesc, 4, $("wal_fpi_bytes"), NUMERICOID, -1, 0);
  TupleDescInitEntry(tupdesc, 5, $("wal_buffers_full"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 6, $("stats_reset"), TIMESTAMPTZOID, -1, 0);
  TupleDescFinalize(tupdesc);
  BlessTupleDesc(tupdesc);
  const values = padArray(newArray<Datum>(6, 0), [0]);
  // Fill values and NULLs
  values[0] = Int64GetDatum(BigInt(wal_counters.wal_records));
  values[1] = Int64GetDatum(BigInt(wal_counters.wal_fpi));
  const buf = newBytes(256);
  // Convert to numeric.
  pg_snprintf(buf, 256, "%lu", wal_counters.wal_bytes);
  values[2] = DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum(buf), ObjectIdGetDatum(0), Int32GetDatum(-1));
  pg_snprintf(buf, 256, "%lu", wal_counters.wal_fpi_bytes);
  values[3] = DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum(buf), ObjectIdGetDatum(0), Int32GetDatum(-1));
  values[4] = Int64GetDatum(BigInt(wal_counters.wal_buffers_full));
  const nulls = padArray(newArray(6, false), [false]);
  if (stat_reset_timestamp !== 0n) {
    values[5] = TimestampTzGetDatum(stat_reset_timestamp);
  } else {
    nulls[5] = true;
  }
  // Returns the record as Datum
  return HeapTupleGetDatum(heap_form_tuple(tupdesc, values, nulls));
}

/** Returns WAL statistics for a backend with given PID. */
export function pg_stat_get_backend_wal(fcinfo: FunctionCallInfoBaseData): Datum {
  let pid: number = 0;
  let backend_stats: PgStat_Backend = null;
  pid = DatumGetInt32(fcinfo.args[0].value);
  backend_stats = pgstat_fetch_stat_backend_by_pid(pid, null);
  if (backend_stats === null) {
    fcinfo.isnull = true;
    return 0;
  }
  let bktype_stats = PgStat_WalCounters.alloc();
  setPlain(bktype_stats, backend_stats.wal_counters, 40);
  // save tuples with data from this PgStat_WalCounters
  return pg_stat_wal_build_tuple(setPlain(PgStat_WalCounters.alloc(), bktype_stats, 40), backend_stats.stat_reset_timestamp);
}

/** Returns statistics of WAL activity */
export function pg_stat_get_wal(fcinfo: FunctionCallInfoBaseData): Datum {
  let wal_stats: PgStat_WalStats = null;
  // Get statistics about WAL activity
  wal_stats = pgstat_fetch_stat_wal();
  return pg_stat_wal_build_tuple(setPlain(PgStat_WalCounters.alloc(), wal_stats, 40), wal_stats.stat_reset_timestamp);
}

export function pg_stat_get_lock(fcinfo: FunctionCallInfoBaseData): Datum {
  let rsinfo: ReturnSetInfo = null;
  let lock_stats: PgStat_Lock = null;
  InitMaterializedSRF(fcinfo, 0);
  rsinfo = fcinfo.resultinfo as any as ReturnSetInfo;
  lock_stats = pgstat_fetch_stat_lock();
  for (let lcktype: number = 0; lcktype <= LOCKTAG_LAST_TYPE; lcktype++) {
    let locktypename: Ptr = null;
    const lck_stats: PgStat_LockEntry = PgStat_LockEntry.at(lock_stats.stats, lcktype);
    let i: number = 0;
    locktypename = LockTagTypeNames[lcktype];
    const values = padArray(newArray<Datum>(5, 0), [0]);
    values[i++] = cstring_to_text(locktypename) ?? 0;
    values[i++] = Int64GetDatum(BigInt(lck_stats.waits));
    values[i++] = Float8GetDatum(pg_stat_us_to_ms(lck_stats.wait_time));
    values[i++] = Int64GetDatum(BigInt(lck_stats.fastpath_exceeded));
    values[i] = TimestampTzGetDatum(lock_stats.stat_reset_timestamp);
    const nulls = padArray(newArray(5, false), [false]);
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  return 0;
}

/** Returns statistics of SLRU caches. */
export function pg_stat_get_slru(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let i: number = 0;
  let stats: PgStat_SLRUStats = null;
  InitMaterializedSRF(fcinfo, 0);
  // request SLRU stats from the cumulative stats system
  stats = pgstat_fetch_slru();
  for (i = 0; ; i++) {
    // for each row
    let name: Ptr = null;
    name = pgstat_get_slru_name(i);
    if (name === null) {
      break;
    }
    let stat = PgStat_SLRUStats.alloc();
    setPlain(stat, PgStat_SLRUStats.at(stats, i), 64);
    const values = padArray(newArray<Datum>(9, 0), [0]);
    values[0] = cstring_to_text(name) ?? 0;
    values[1] = Int64GetDatum(BigInt(stat.blocks_zeroed));
    values[2] = Int64GetDatum(BigInt(stat.blocks_hit));
    values[3] = Int64GetDatum(BigInt(stat.blocks_read));
    values[4] = Int64GetDatum(BigInt(stat.blocks_written));
    values[5] = Int64GetDatum(BigInt(stat.blocks_exists));
    values[6] = Int64GetDatum(BigInt(stat.flush));
    values[7] = Int64GetDatum(BigInt(stat.truncate));
    values[8] = TimestampTzGetDatum(stat.stat_reset_timestamp);
    const nulls = padArray(newArray(9, false), [false]);
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  return 0;
}

/** pg_stat_get_xact_numscans */
export function pg_stat_get_xact_numscans(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_TableStatus = null;
  if ((tabentry = find_tabstat_entry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.counts.numscans);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_xact_tuples_returned */
export function pg_stat_get_xact_tuples_returned(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_TableStatus = null;
  if ((tabentry = find_tabstat_entry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.counts.tuples_returned);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_xact_tuples_fetched */
export function pg_stat_get_xact_tuples_fetched(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_TableStatus = null;
  if ((tabentry = find_tabstat_entry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.counts.tuples_fetched);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_xact_tuples_hot_updated */
export function pg_stat_get_xact_tuples_hot_updated(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_TableStatus = null;
  if ((tabentry = find_tabstat_entry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.counts.tuples_hot_updated);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_xact_tuples_newpage_updated */
export function pg_stat_get_xact_tuples_newpage_updated(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_TableStatus = null;
  if ((tabentry = find_tabstat_entry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.counts.tuples_newpage_updated);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_xact_blocks_fetched */
export function pg_stat_get_xact_blocks_fetched(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_TableStatus = null;
  if ((tabentry = find_tabstat_entry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.counts.blocks_fetched);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_xact_blocks_hit */
export function pg_stat_get_xact_blocks_hit(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_TableStatus = null;
  if ((tabentry = find_tabstat_entry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.counts.blocks_hit);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_xact_tuples_inserted */
export function pg_stat_get_xact_tuples_inserted(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_TableStatus = null;
  if ((tabentry = find_tabstat_entry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.counts.tuples_inserted);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_xact_tuples_updated */
export function pg_stat_get_xact_tuples_updated(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_TableStatus = null;
  if ((tabentry = find_tabstat_entry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.counts.tuples_updated);
  }
  return Int64GetDatum(result);
}

/** pg_stat_get_xact_tuples_deleted */
export function pg_stat_get_xact_tuples_deleted(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  let tabentry: PgStat_TableStatus = null;
  if ((tabentry = find_tabstat_entry(relid)) === null) {
    result = 0n;
  } else {
    result = BigInt(tabentry.counts.tuples_deleted);
  }
  return Int64GetDatum(result);
}

export function pg_stat_get_xact_function_calls(fcinfo: FunctionCallInfoBaseData): Datum {
  const funcid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let funcentry: PgStat_FunctionCounts = null;
  if ((funcentry = find_funcstat_entry(funcid)) === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return Int64GetDatum(BigInt(funcentry.numcalls));
}

/** pg_stat_get_xact_function_total_time */
export function pg_stat_get_xact_function_total_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const funcid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let funcentry: PgStat_FunctionCounts = null;
  if ((funcentry = find_funcstat_entry(funcid)) === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return Float8GetDatum(Number(pg_ticks_to_ns(funcentry.total_time.ticks)) / 1000000);
}

/** pg_stat_get_xact_function_self_time */
export function pg_stat_get_xact_function_self_time(fcinfo: FunctionCallInfoBaseData): Datum {
  const funcid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let funcentry: PgStat_FunctionCounts = null;
  if ((funcentry = find_funcstat_entry(funcid)) === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return Float8GetDatum(Number(pg_ticks_to_ns(funcentry.self_time.ticks)) / 1000000);
}

/** Get the timestamp of the current statistics snapshot */
export function pg_stat_get_snapshot_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  const have_snapshot = [false];
  let ts: TimestampTz = 0n;
  ts = pgstat_get_stat_snapshot_timestamp(have_snapshot);
  if (!have_snapshot[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return TimestampTzGetDatum(ts);
}

/** Discard the active statistics snapshot */
export function pg_stat_clear_snapshot(fcinfo: FunctionCallInfoBaseData): Datum {
  pgstat_clear_snapshot();
  return 0;
}

/** Force statistics to be reported at the next occasion */
export function pg_stat_force_next_flush(fcinfo: FunctionCallInfoBaseData): Datum {
  pgstat_force_next_flush();
  return 0;
}

/** Reset all counters for the current database */
export function pg_stat_reset(fcinfo: FunctionCallInfoBaseData): Datum {
  pgstat_reset_counters();
  return 0;
}

/**
 * Reset some shared cluster-wide counters
 *
 * When adding a new reset target, ideally the name should match that in
 * pgstat_kind_builtin_infos, if relevant.
 */
export function pg_stat_reset_shared(fcinfo: FunctionCallInfoBaseData): Datum {
  let target: Ptr = null;
  if (fcinfo.args[0].isnull) {
    // Reset all the statistics when nothing is specified
    pgstat_reset_of_kind(PGSTAT_KIND_ARCHIVER);
    pgstat_reset_of_kind(PGSTAT_KIND_BGWRITER);
    pgstat_reset_of_kind(PGSTAT_KIND_CHECKPOINTER);
    pgstat_reset_of_kind(PGSTAT_KIND_IO);
    pgstat_reset_of_kind(PGSTAT_KIND_LOCK);
    XLogPrefetchResetStats();
    pgstat_reset_of_kind(PGSTAT_KIND_SLRU);
    pgstat_reset_of_kind(PGSTAT_KIND_WAL);
    return 0;
  }
  target = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  if (strcmp(target, $("archiver")) === 0) {
    pgstat_reset_of_kind(PGSTAT_KIND_ARCHIVER);
  } else if (strcmp(target, $("bgwriter")) === 0) {
    pgstat_reset_of_kind(PGSTAT_KIND_BGWRITER);
  } else if (strcmp(target, $("checkpointer")) === 0) {
    pgstat_reset_of_kind(PGSTAT_KIND_CHECKPOINTER);
  } else if (strcmp(target, $("io")) === 0) {
    pgstat_reset_of_kind(PGSTAT_KIND_IO);
  } else if (strcmp(target, $("lock")) === 0) {
    pgstat_reset_of_kind(PGSTAT_KIND_LOCK);
  } else if (strcmp(target, $("recovery_prefetch")) === 0) {
    XLogPrefetchResetStats();
  } else if (strcmp(target, $("slru")) === 0) {
    pgstat_reset_of_kind(PGSTAT_KIND_SLRU);
  } else if (strcmp(target, $("wal")) === 0) {
    pgstat_reset_of_kind(PGSTAT_KIND_WAL);
  } else {
    throw ereport(21, $c, 1991, 'pg_stat_reset_shared')(errcode(50856066), errmsg("unrecognized reset target: \"%s\"", target), errhint("Target must be \"archiver\", \"bgwriter\", \"checkpointer\", \"io\", \"lock\", \"recovery_prefetch\", \"slru\", or \"wal\"."));
  }
  return 0;
}

/**
 * Reset statistics for a single object, which may be of current
 * database or shared across all databases in the cluster.
 */
export function pg_stat_reset_single_table_counters(fcinfo: FunctionCallInfoBaseData): Datum {
  const taboid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const dboid: Oid = IsSharedRelation(taboid) ? InvalidOid : MyDatabaseId;
  pgstat_reset(PGSTAT_KIND_RELATION, dboid, BigInt(taboid));
  return 0;
}

export function pg_stat_reset_single_function_counters(fcinfo: FunctionCallInfoBaseData): Datum {
  const funcoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  pgstat_reset(PGSTAT_KIND_FUNCTION, MyDatabaseId, BigInt(funcoid));
  return 0;
}

/** Reset statistics of backend with given PID. */
export function pg_stat_reset_backend_stats(fcinfo: FunctionCallInfoBaseData): Datum {
  let proc: PGPROC = null;
  let beentry: PgBackendStatus = null;
  let procNumber: ProcNumber = 0;
  const backend_pid: number = DatumGetInt32(fcinfo.args[0].value);
  proc = BackendPidGetProc(backend_pid);
  // This could be an auxiliary process
  if (proc === null) {
    proc = AuxiliaryPidGetProc(backend_pid);
  }
  if (proc === null) {
    return 0;
  }
  procNumber = (proc.$o - ProcGlobal.allProcs.$o) / 896 | 0;
  beentry = pgstat_get_beentry_by_proc_number(procNumber);
  if (beentry === null) {
    return 0;
  }
  // Check if the backend type tracks statistics
  if (!pgstat_tracks_backend_bktype(beentry.st_backendType)) {
    return 0;
  }
  pgstat_reset(PGSTAT_KIND_BACKEND, InvalidOid, BigInt.asUintN(64, BigInt(procNumber)));
  return 0;
}

/** Reset SLRU counters (a specific one or all of them). */
export function pg_stat_reset_slru(fcinfo: FunctionCallInfoBaseData): Datum {
  let target: Ptr = null;
  if (fcinfo.args[0].isnull) {
    pgstat_reset_of_kind(PGSTAT_KIND_SLRU);
  } else {
    target = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
    pgstat_reset_slru(target);
  }
  return 0;
}

/** Reset replication slots stats (a specific one or all of them). */
export function pg_stat_reset_replication_slot(fcinfo: FunctionCallInfoBaseData): Datum {
  let target: Ptr = null;
  if (fcinfo.args[0].isnull) {
    pgstat_reset_of_kind(PGSTAT_KIND_REPLSLOT);
  } else {
    target = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
    pgstat_reset_replslot(target);
  }
  return 0;
}

/** Reset subscription stats (a specific one or all of them) */
export function pg_stat_reset_subscription_stats(fcinfo: FunctionCallInfoBaseData): Datum {
  let subid: Oid = 0;
  if (fcinfo.args[0].isnull) {
    // Clear all subscription stats
    pgstat_reset_of_kind(PGSTAT_KIND_SUBSCRIPTION);
  } else {
    subid = DatumGetObjectId(fcinfo.args[0].value);
    if (subid === 0) {
      throw ereport(21, $c, 2109, 'pg_stat_reset_subscription_stats')(errcode(50856066), errmsg("invalid subscription OID %u", subid));
    }
    pgstat_reset(PGSTAT_KIND_SUBSCRIPTION, InvalidOid, BigInt(subid));
  }
  return 0;
}

export function pg_stat_get_archiver(fcinfo: FunctionCallInfoBaseData): Datum {
  let tupdesc: TupleDescData = null;
  let archiver_stats: PgStat_ArchiverStats = null;
  // Initialise attributes information in the tuple descriptor
  tupdesc = CreateTemplateTupleDesc(7);
  TupleDescInitEntry(tupdesc, 1, $("archived_count"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 2, $("last_archived_wal"), TEXTOID, -1, 0);
  TupleDescInitEntry(tupdesc, 3, $("last_archived_time"), TIMESTAMPTZOID, -1, 0);
  TupleDescInitEntry(tupdesc, 4, $("failed_count"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 5, $("last_failed_wal"), TEXTOID, -1, 0);
  TupleDescInitEntry(tupdesc, 6, $("last_failed_time"), TIMESTAMPTZOID, -1, 0);
  TupleDescInitEntry(tupdesc, 7, $("stats_reset"), TIMESTAMPTZOID, -1, 0);
  TupleDescFinalize(tupdesc);
  BlessTupleDesc(tupdesc);
  // Get statistics about the archiver process
  archiver_stats = pgstat_fetch_stat_archiver();
  const values = padArray(newArray<Datum>(7, 0), [0]);
  // Fill values and NULLs
  values[0] = Int64GetDatum(BigInt(archiver_stats.archived_count));
  const nulls = padArray(newArray(7, false), [false]);
  if (archiver_stats.last_archived_wal.$i8(0) === 0 /* \x0 */) {
    nulls[1] = true;
  } else {
    values[1] = cstring_to_text(archiver_stats.last_archived_wal) ?? 0;
  }
  if (archiver_stats.last_archived_timestamp === 0n) {
    nulls[2] = true;
  } else {
    values[2] = TimestampTzGetDatum(archiver_stats.last_archived_timestamp);
  }
  values[3] = Int64GetDatum(BigInt(archiver_stats.failed_count));
  if (archiver_stats.last_failed_wal.$i8(0) === 0 /* \x0 */) {
    nulls[4] = true;
  } else {
    values[4] = cstring_to_text(archiver_stats.last_failed_wal) ?? 0;
  }
  if (archiver_stats.last_failed_timestamp === 0n) {
    nulls[5] = true;
  } else {
    values[5] = TimestampTzGetDatum(archiver_stats.last_failed_timestamp);
  }
  if (archiver_stats.stat_reset_timestamp === 0n) {
    nulls[6] = true;
  } else {
    values[6] = TimestampTzGetDatum(archiver_stats.stat_reset_timestamp);
  }
  // Returns the record as Datum
  return HeapTupleGetDatum(heap_form_tuple(tupdesc, values, nulls));
}

/**
 * Get the statistics for the replication slot. If the slot statistics is not
 * available, return all-zeroes stats.
 */
export function pg_stat_get_replication_slot(fcinfo: FunctionCallInfoBaseData): Datum {
  const slotname_text: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value));
  let tupdesc: TupleDescData = null;
  let slotent: PgStat_StatReplSlotEntry = null;
  // Initialise attributes information in the tuple descriptor
  tupdesc = CreateTemplateTupleDesc(PG_STAT_GET_REPLICATION_SLOT_COLS);
  TupleDescInitEntry(tupdesc, 1, $("slot_name"), TEXTOID, -1, 0);
  TupleDescInitEntry(tupdesc, 2, $("spill_txns"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 3, $("spill_count"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 4, $("spill_bytes"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 5, $("stream_txns"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 6, $("stream_count"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 7, $("stream_bytes"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 8, $("mem_exceeded_count"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 9, $("total_txns"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 10, $("total_bytes"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 11, $("slotsync_skip_count"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 12, $("slotsync_last_skip"), TIMESTAMPTZOID, -1, 0);
  TupleDescInitEntry(tupdesc, 13, $("stats_reset"), TIMESTAMPTZOID, -1, 0);
  TupleDescFinalize(tupdesc);
  BlessTupleDesc(tupdesc);
  const slotname = NameData.alloc();
  namestrcpy(slotname, text_to_cstring(slotname_text));
  slotent = pgstat_fetch_replslot(setPlain(NameData.alloc(), slotname, 64));
  if (slotent === null) {
    const allzero = PgStat_StatReplSlotEntry.alloc();
    // If the slot is not found, initialise its stats. This is possible if
    // the create slot message is lost.
    memset(allzero, 0, PgStat_StatReplSlotEntry.$size);
    slotent = allzero;
  }
  const values = padArray(newArray<Datum>(13, 0), [0]);
  values[0] = cstring_to_text(slotname.data) ?? 0;
  values[1] = Int64GetDatum(BigInt(slotent.spill_txns));
  values[2] = Int64GetDatum(BigInt(slotent.spill_count));
  values[3] = Int64GetDatum(BigInt(slotent.spill_bytes));
  values[4] = Int64GetDatum(BigInt(slotent.stream_txns));
  values[5] = Int64GetDatum(BigInt(slotent.stream_count));
  values[6] = Int64GetDatum(BigInt(slotent.stream_bytes));
  values[7] = Int64GetDatum(BigInt(slotent.mem_exceeded_count));
  values[8] = Int64GetDatum(BigInt(slotent.total_txns));
  values[9] = Int64GetDatum(BigInt(slotent.total_bytes));
  values[10] = Int64GetDatum(BigInt(slotent.slotsync_skip_count));
  const nulls = padArray(newArray(13, false), [false]);
  if (slotent.slotsync_last_skip === 0n) {
    nulls[11] = true;
  } else {
    values[11] = TimestampTzGetDatum(slotent.slotsync_last_skip);
  }
  if (slotent.stat_reset_timestamp === 0n) {
    nulls[12] = true;
  } else {
    values[12] = TimestampTzGetDatum(slotent.stat_reset_timestamp);
  }
  // Returns the record as Datum
  return HeapTupleGetDatum(heap_form_tuple(tupdesc, values, nulls));
}

/**
 * Get the subscription statistics for the given subscription. If the
 * subscription statistics is not available, return all-zeros stats.
 */
export function pg_stat_get_subscription_stats(fcinfo: FunctionCallInfoBaseData): Datum {
  const subid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let tupdesc: TupleDescData = null;
  let subentry: PgStat_StatSubEntry = null;
  let i: number = 0;
  // Get subscription stats
  subentry = pgstat_fetch_stat_subscription(subid);
  // Initialise attributes information in the tuple descriptor
  tupdesc = CreateTemplateTupleDesc(PG_STAT_GET_SUBSCRIPTION_STATS_COLS);
  TupleDescInitEntry(tupdesc, 1, $("subid"), OIDOID, -1, 0);
  TupleDescInitEntry(tupdesc, 2, $("apply_error_count"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 3, $("sync_seq_error_count"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 4, $("sync_table_error_count"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 5, $("confl_insert_exists"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 6, $("confl_update_origin_differs"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 7, $("confl_update_exists"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 8, $("confl_update_deleted"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 9, $("confl_update_missing"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 10, $("confl_delete_origin_differs"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 11, $("confl_delete_missing"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 12, $("confl_multiple_unique_conflicts"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 13, $("stats_reset"), TIMESTAMPTZOID, -1, 0);
  TupleDescFinalize(tupdesc);
  BlessTupleDesc(tupdesc);
  if (subentry === null) {
    const allzero = PgStat_StatSubEntry.alloc();
    // If the subscription is not found, initialise its stats
    memset(allzero, 0, PgStat_StatSubEntry.$size);
    subentry = allzero;
  }
  const values = padArray(newArray<Datum>(13, 0), [0]);
  // subid
  values[i++] = ObjectIdGetDatum(subid);
  // apply_error_count
  values[i++] = Int64GetDatum(BigInt(subentry.apply_error_count));
  // sync_seq_error_count
  values[i++] = Int64GetDatum(BigInt(subentry.sync_seq_error_count));
  // sync_table_error_count
  values[i++] = Int64GetDatum(BigInt(subentry.sync_table_error_count));
  // conflict count
  for (let nconflict: number = 0; nconflict < CONFLICT_NUM_TYPES; nconflict++) {
    values[i++] = Int64GetDatum(BigInt(subentry.conflict_count$at(nconflict)));
  }
  const nulls = padArray(newArray(13, false), [false]);
  // stats_reset
  if (subentry.stat_reset_timestamp === 0n) {
    nulls[i] = true;
  } else {
    values[i] = TimestampTzGetDatum(subentry.stat_reset_timestamp);
  }
  // Returns the record as Datum
  return HeapTupleGetDatum(heap_form_tuple(tupdesc, values, nulls));
}

/**
 * Checks for presence of stats for object with provided kind, database oid,
 * object oid.
 *
 * This is useful for tests, but not really anything else. Therefore not
 * documented.
 */
export function pg_stat_have_stats(fcinfo: FunctionCallInfoBaseData): Datum {
  const stats_type: Ptr = text_to_cstring(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  const dboid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const objid: bigint = BigInt.asUintN(64, DatumGetInt64(fcinfo.args[2].value));
  const kind: number = pgstat_get_kind_from_str(stats_type);
  return BoolGetDatum(pgstat_have_entry(kind, dboid, objid));
}

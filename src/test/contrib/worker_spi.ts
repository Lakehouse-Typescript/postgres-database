// worker_spi.c
//   Sample background worker code that demonstrates various coding
//   patterns: establishing a database connection; starting and committing
//   transactions; using GUC variables, and heeding SIGHUP to reread
//   the configuration file; reporting to pg_stat_activity; using the
//   process latch to sleep and exit in case of postmaster death.
//
// This code connects to a database, creates a schema and table, and summarizes
// the numbers contained therein.  To see it working, insert an initial value
// with "total" type and some initial value; then insert some other rows with
// "delta" type.  Delta rows will be deleted by this worker and their values
// aggregated into the total.
//
// Copyright (c) 2013-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/worker_spi/worker_spi.c
import { CommitTransactionCommand, SetCurrentStatementStartTimestamp, StartTransactionCommand } from '../../backend/access/transam/xact.ts';
import { get_database_oid } from '../../backend/commands/dbcommands.ts';
import { SPI_connect, SPI_execute, SPI_finish, SPI_getbinval, SPI_processed, SPI_tuptable } from '../../backend/executor/spi.ts';
import { BackgroundWorkerInitializeConnection, BackgroundWorkerInitializeConnectionByOid, BackgroundWorkerUnblockSignals, RegisterBackgroundWorker, RegisterDynamicBackgroundWorker, WaitForBackgroundWorkerStartup } from '../../backend/postmaster/bgworker.ts';
import { ConfigReloadPending, SignalHandlerForConfigReload, set_ConfigReloadPending } from '../../backend/postmaster/interrupt.ts';
import { MyBgworkerEntry } from '../../backend/postmaster/postmaster.ts';
import { ResetLatch, WaitLatch } from '../../backend/storage/ipc/latch.ts';
import { die, set_debug_query_string } from '../../backend/tcop/postgres.ts';
import { pgstat_report_activity } from '../../backend/utils/activity/backend_status.ts';
import { pgstat_report_stat } from '../../backend/utils/activity/pgstat.ts';
import { WaitEventExtensionNew } from '../../backend/utils/activity/wait_event.ts';
import { get_role_oid } from '../../backend/utils/adt/acl.ts';
import { array_contains_nulls, deconstruct_array_builtin } from '../../backend/utils/adt/arrayfuncs.ts';
import { quote_identifier } from '../../backend/utils/adt/ruleutils.ts';
import { text_to_cstring } from '../../backend/utils/adt/varlena.ts';
import { errcode, errhint, errmsg } from '../../backend/utils/error/elog.ts';
import { pg_detoast_datum } from '../../backend/utils/fmgr/fmgr.ts';
import { MyLatch, MyProcPid } from '../../backend/utils/init/globals.ts';
import { process_shared_preload_libraries_in_progress } from '../../backend/utils/init/miscinit.ts';
import { DefineCustomIntVariable, DefineCustomStringVariable, MarkGUCPrefixReserved } from '../../backend/utils/misc/guc.ts';
import { ProcessConfigFile } from '../../backend/utils/misc/guc-file.ts';
import { pstrdup } from '../../backend/utils/mmgr/mcxt.ts';
import { GetTransactionSnapshot, PopActiveSnapshot, PushActiveSnapshot } from '../../backend/utils/time/snapmgr.ts';
import { appendStringInfo, initStringInfo, resetStringInfo } from '../../common/stringinfo.ts';
import { TEXTOID } from '../../include/catalog/pg_type_d.ts';
import { SPI_OK_SELECT, SPI_OK_UPDATE_RETURNING, SPI_OK_UTILITY } from '../../include/executor/spi.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { BGWH_POSTMASTER_DIED, BGWH_STOPPED, BGWORKER_BACKEND_DATABASE_CONNECTION, BGWORKER_BYPASS_ALLOWCONN, BGWORKER_BYPASS_ROLELOGINCHECK, BGWORKER_INTERRUPTIBLE, BGWORKER_SHMEM_ACCESS, BGW_MAXLEN, BGW_NEVER_RESTART, BackgroundWorker, BgWorkerStart_RecoveryFinished } from '../../include/postmaster/bgworker.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET, WL_TIMEOUT } from '../../include/storage/waiteventset.ts';
import { INT_MAX, SIGHUP, SIGTERM } from '../../include/system.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { STATE_IDLE, STATE_RUNNING } from '../../include/utils/backend_status.ts';
import { PGC_POSTMASTER, PGC_SIGHUP } from '../../include/utils/guc.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, charArray, elemAt, globalRef, memOf, memset, newBytes, offOf, peek, poke, ptrTo, scalarBox, struct } from '../../runtime/c.ts';
import { DatumGetBool, DatumGetInt32, DatumGetInt64, DatumGetObjectId, DatumGetPointer, Int32GetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { pg_snprintf, pg_sprintf } from '../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, pqsignal_be } from '../../runtime/process.ts';
import type { BackgroundWorkerHandle } from '../../backend/postmaster/bgworker.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { BgwHandleStatus } from '../../include/postmaster/bgworker.ts';

export class worktable extends Struct {
  schema: Ptr = null;
  name: Ptr = null;
  $copy(s: any): void { this.schema = s.schema; this.name = s.name; }
  $clear(): void { this.schema = null; this.name = null; }
  static at(p: worktable, i: number): worktable { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["schema", 0, "ptr", 0], ["name", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'worker_spi.c';

// These are always necessary for a bgworker

/** these headers are used by this particular worker's code */
let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_worker_spi_launch$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_worker_spi_launch(): Pg_finfo_record {
  return pg_finfo_worker_spi_launch$my_finfo;
}

// GUC variables
export let worker_spi_naptime: number = 10;
export function set_worker_spi_naptime(v: number): number { return (worker_spi_naptime = v); }

export let worker_spi_total_workers: number = 2;
export function set_worker_spi_total_workers(v: number): number { return (worker_spi_total_workers = v); }

export let worker_spi_database: Ptr = null;
export function set_worker_spi_database(v: Ptr): Ptr { return (worker_spi_database = v); }

export let worker_spi_role: Ptr = null;
export function set_worker_spi_role(v: Ptr): Ptr { return (worker_spi_role = v); }

// value cached, fetched from shared memory
export let worker_spi_wait_event_main: number = 0;
export function set_worker_spi_wait_event_main(v: number): number { return (worker_spi_wait_event_main = v); }

/**
 * Initialize workspace for a worker process: create the schema if it doesn't
 * already exist.
 */
export function initialize_worker_spi(table: worktable): void {
  let ret: number = 0;
  let ntup: number = 0;
  const isnull = [false];
  SetCurrentStatementStartTimestamp();
  StartTransactionCommand();
  SPI_connect();
  PushActiveSnapshot(GetTransactionSnapshot());
  pgstat_report_activity(STATE_RUNNING, $("initializing worker_spi schema"));
  const buf = new StringInfoData();
  // XXX could we use CREATE SCHEMA IF NOT EXISTS?
  initStringInfo(buf);
  appendStringInfo(buf, "select count(*) from pg_namespace where nspname = '%s'", table.schema);
  set_debug_query_string(buf.data);
  ret = SPI_execute(buf.data, true, 0);
  if (ret !== SPI_OK_SELECT) {
    throw elog(22, $c, 91, 'initialize_worker_spi')("SPI_execute failed: error code %d", ret);
  }
  if (SPI_processed !== 1n) {
    throw elog(22, $c, 94, 'initialize_worker_spi')("not a singleton result");
  }
  ntup = Number(BigInt.asIntN(32, DatumGetInt64(SPI_getbinval(SPI_tuptable.vals[0], SPI_tuptable.tupdesc, 1, isnull))));
  if (isnull[0]) {
    throw elog(22, $c, 100, 'initialize_worker_spi')("null result");
  }
  if (ntup === 0) {
    set_debug_query_string(null);
    resetStringInfo(buf);
    appendStringInfo(buf, "CREATE SCHEMA \"%s\" CREATE TABLE \"%s\" (\t\ttype text CHECK (type IN ('total', 'delta')), \t\tvalue\tinteger)CREATE UNIQUE INDEX \"%s_unique_total\" ON \"%s\" (type) WHERE type = 'total'", table.schema, table.name, table.name, table.name);
    // set statement start time
    SetCurrentStatementStartTimestamp();
    set_debug_query_string(buf.data);
    ret = SPI_execute(buf.data, false, 0);
    if (ret !== SPI_OK_UTILITY) {
      throw elog(22, $c, 122, 'initialize_worker_spi')("failed to create my schema");
    }
    set_debug_query_string(null); // rest is not statement-specific
  }
  SPI_finish();
  PopActiveSnapshot();
  CommitTransactionCommand();
  set_debug_query_string(null);
  pgstat_report_activity(STATE_IDLE, null);
}

export function worker_spi_main(main_arg: Datum): never {
  let $tmp: Ptr;
  const index: number = DatumGetInt32(main_arg);
  let table: worktable = null;
  const dboid = scalarBox("u32", 0);
  const roleoid = scalarBox("u32", 0);
  let p$: Mem = null, p = 0;
  const flags = scalarBox("u32", 0);
  table = new worktable();
  const name = newBytes(20);
  pg_sprintf(name, "schema%d", index);
  table.schema = pstrdup(name);
  table.name = pstrdup($("counted"));
  // fetch database and role OIDs, these are set for a dynamic worker
  p$ = memOf($tmp = MyBgworkerEntry.bgw_extra), p = offOf($tmp);
  dboid[0] = peek(ptrTo(p$, p), "u32");
  p += 4;
  roleoid[0] = peek(ptrTo(p$, p), "u32");
  p += 4;
  flags[0] = peek(ptrTo(p$, p), "u32");
  // Establish signal handlers before unblocking signals.
  pqsignal_be(SIGHUP, SignalHandlerForConfigReload);
  pqsignal_be(SIGTERM, die);
  // We're now ready to receive signals
  BackgroundWorkerUnblockSignals();
  // Connect to our database
  if (dboid[0] !== 0) {
    BackgroundWorkerInitializeConnectionByOid(dboid[0], roleoid[0], flags[0]);
  } else {
    BackgroundWorkerInitializeConnection(worker_spi_database, worker_spi_role, flags[0]);
  }
  elog(15, $c, 173, 'worker_spi_main')?.("%s initialized with %s.%s", MyBgworkerEntry.bgw_name, table.schema, table.name);
  initialize_worker_spi(table);
  // Quote identifiers passed to us.  Note that this must be done after
  // initialize_worker_spi, because that routine assumes the names are not
  // quoted.
  //
  // Note some memory might be leaked here.
  table.schema = quote_identifier(table.schema);
  table.name = quote_identifier(table.name);
  const buf = new StringInfoData();
  initStringInfo(buf);
  appendStringInfo(buf, "WITH deleted AS (DELETE FROM %s.%s WHERE type = 'delta' RETURNING value), total AS (SELECT coalesce(sum(value), 0) as sum FROM deleted) UPDATE %s.%s SET value = %s.value + total.sum FROM total WHERE type = 'total' RETURNING %s.value", table.schema, table.name, table.schema, table.name, table.name, table.name);
  // Main loop: do this until SIGTERM is received and processed by
  // ProcessInterrupts.
  for (;;) {
    let ret: number = 0;
    // First time, allocate or get the custom wait event
    if (worker_spi_wait_event_main === 0) {
      worker_spi_wait_event_main = WaitEventExtensionNew($("WorkerSpiMain"));
    }
    // Background workers mustn't call usleep() or any direct equivalent:
    // instead, they may wait on their process latch, which sleeps as
    // necessary, but is awakened if postmaster dies.  That way the
    // background process goes away immediately in an emergency.
    WaitLatch(MyLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, worker_spi_naptime * 1000, worker_spi_wait_event_main);
    ResetLatch(MyLatch);
    CHECK_FOR_INTERRUPTS();
    // In case of a SIGHUP, just reload the configuration.
    if (ConfigReloadPending) {
      set_ConfigReloadPending(0);
      ProcessConfigFile(PGC_SIGHUP);
    }
    // Start a transaction on which we can run queries.  Note that each
    // StartTransactionCommand() call should be preceded by a
    // SetCurrentStatementStartTimestamp() call, which sets both the time
    // for the statement we're about the run, and also the transaction
    // start time.  Also, each other query sent to SPI should probably be
    // preceded by SetCurrentStatementStartTimestamp(), so that statement
    // start time is always up to date.
    //
    // The SPI_connect() call lets us run queries through the SPI manager,
    // and the PushActiveSnapshot() call creates an "active" snapshot
    // which is necessary for queries to have MVCC data to work on.
    //
    // The pgstat_report_activity() call makes our activity visible
    // through the pgstat views.
    SetCurrentStatementStartTimestamp();
    StartTransactionCommand();
    SPI_connect();
    PushActiveSnapshot(GetTransactionSnapshot());
    set_debug_query_string(buf.data);
    pgstat_report_activity(STATE_RUNNING, buf.data);
    // We can now execute queries via SPI
    ret = SPI_execute(buf.data, false, 0);
    if (ret !== SPI_OK_UPDATE_RETURNING) {
      throw elog(22, $c, 265, 'worker_spi_main')("cannot select from table %s.%s: error code %d", table.schema, table.name, ret);
    }
    if (SPI_processed > 0n) {
      const isnull = [false];
      let val: number = 0;
      val = DatumGetInt32(SPI_getbinval(SPI_tuptable.vals[0], SPI_tuptable.tupdesc, 1, isnull));
      if (!isnull[0]) {
        elog(15, $c, 277, 'worker_spi_main')?.("%s: count in %s.%s is now %d", MyBgworkerEntry.bgw_name, table.schema, table.name, val);
      }
    }
    // And finish our transaction.
    SPI_finish();
    PopActiveSnapshot();
    CommitTransactionCommand();
    set_debug_query_string(null);
    pgstat_report_stat(true);
    pgstat_report_activity(STATE_IDLE, null);
  }
  // Not reachable
}

/**
 * Entrypoint of this module.
 *
 * We register more than one worker process here, to demonstrate how that can
 * be done.
 */
export function _PG_init(): void {
  // get the configuration
  // These GUCs are defined even if this library is not loaded with
  // shared_preload_libraries, for worker_spi_launch().
  DefineCustomIntVariable($("worker_spi.naptime"), $("Duration between each check (in seconds)."), null, globalRef(() => worker_spi_naptime, (v) => { worker_spi_naptime = v; }, "i32"), 10, 1, INT_MAX, PGC_SIGHUP, 0, null, null, null);
  DefineCustomStringVariable($("worker_spi.database"), $("Database to connect to."), null, globalRef(() => worker_spi_database, (v) => { worker_spi_database = v; }, "ptr"), $("postgres"), PGC_SIGHUP, 0, null, null, null);
  DefineCustomStringVariable($("worker_spi.role"), $("Role to connect with."), null, globalRef(() => worker_spi_role, (v) => { worker_spi_role = v; }, "ptr"), null, PGC_SIGHUP, 0, null, null, null);
  if (!process_shared_preload_libraries_in_progress) {
    return;
  }
  DefineCustomIntVariable($("worker_spi.total_workers"), $("Number of workers."), null, globalRef(() => worker_spi_total_workers, (v) => { worker_spi_total_workers = v; }, "i32"), 2, 1, 100, PGC_POSTMASTER, 0, null, null, null);
  MarkGUCPrefixReserved($("worker_spi"));
  const worker = BackgroundWorker.alloc();
  // set up common data for all our workers
  memset(worker, 0, BackgroundWorker.$size);
  worker.bgw_flags = BGWORKER_SHMEM_ACCESS | BGWORKER_BACKEND_DATABASE_CONNECTION;
  worker.bgw_start_time = BgWorkerStart_RecoveryFinished;
  worker.bgw_restart_time = BGW_NEVER_RESTART;
  pg_sprintf(worker.bgw_library_name, "worker_spi");
  pg_sprintf(worker.bgw_function_name, "worker_spi_main");
  worker.bgw_notify_pid = 0;
  // Now fill in worker-specific data, and do the actual registrations.
  //
  // bgw_extra can optionally include a database OID, a role OID and a set
  // of flags.  This is left empty here to fallback to the related GUCs at
  // startup (0 for the bgworker flags).
  for (let i: number = 1; i <= worker_spi_total_workers; i++) {
    pg_snprintf(worker.bgw_name, BGW_MAXLEN, "worker_spi worker %d", i);
    pg_snprintf(worker.bgw_type, BGW_MAXLEN, "worker_spi");
    worker.bgw_main_arg = Int32GetDatum(i);
    RegisterBackgroundWorker(worker);
  }
}

/** Dynamically launch an SPI worker. */
export function worker_spi_launch(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  let i: number = DatumGetInt32(fcinfo.args[0].value);
  const dboid = scalarBox("u32", DatumGetObjectId(fcinfo.args[1].value));
  const roleoid = scalarBox("u32", DatumGetObjectId(fcinfo.args[2].value));
  const handle = [null] as Arr<BackgroundWorkerHandle>;
  let status: BgwHandleStatus = 0;
  const pid = [0];
  let p$: Mem = null, p = 0;
  const flags = scalarBox("u32", 0);
  const arr: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[3].value)));
  let ndim: number = 0;
  const nelems = [0];
  const datum_flags = [null] as Arr<Arr<Datum>>;
  const interruptible: boolean = DatumGetBool(fcinfo.args[4].value);
  const restart_time: number = DatumGetInt32(fcinfo.args[5].value);
  const worker = BackgroundWorker.alloc();
  memset(worker, 0, BackgroundWorker.$size);
  worker.bgw_flags = BGWORKER_SHMEM_ACCESS | BGWORKER_BACKEND_DATABASE_CONNECTION;
  if (interruptible) {
    worker.bgw_flags |= BGWORKER_INTERRUPTIBLE;
  }
  worker.bgw_start_time = BgWorkerStart_RecoveryFinished;
  worker.bgw_restart_time = restart_time >= 0 ? restart_time : BGW_NEVER_RESTART;
  pg_sprintf(worker.bgw_library_name, "worker_spi");
  pg_sprintf(worker.bgw_function_name, "worker_spi_main");
  pg_snprintf(worker.bgw_name, BGW_MAXLEN, "worker_spi dynamic worker %d", i);
  pg_snprintf(worker.bgw_type, BGW_MAXLEN, "worker_spi dynamic");
  worker.bgw_main_arg = Int32GetDatum(i);
  // set bgw_notify_pid so that we can use WaitForBackgroundWorkerStartup
  worker.bgw_notify_pid = MyProcPid;
  // extract flags, if any
  ndim = arr.ndim;
  if (ndim > 1) {
    throw ereport(21, $c, 432, 'worker_spi_launch')(errcode(1088), errmsg("flags array must be one-dimensional"));
  }
  if (array_contains_nulls(arr)) {
    throw ereport(21, $c, 437, 'worker_spi_launch')(errcode(1088), errmsg("flags array must not contain nulls"));
  }
  deconstruct_array_builtin(arr, TEXTOID, datum_flags, null, nelems);
  for (i = 0; i < nelems[0]; i++) {
    const optname: Ptr = text_to_cstring(DatumGetPointer(datum_flags[0][i]));
    if (strcmp(optname, $("ALLOWCONN")) === 0) {
      flags[0] = (flags[0] | BGWORKER_BYPASS_ALLOWCONN) >>> 0;
    } else if (strcmp(optname, $("ROLELOGINCHECK")) === 0) {
      flags[0] = (flags[0] | BGWORKER_BYPASS_ROLELOGINCHECK) >>> 0;
    } else {
      throw ereport(21, $c, 453, 'worker_spi_launch')(errcode(1088), errmsg("incorrect flag value found in array"));
    }
  }
  // Register database and role to use for the worker started in bgw_extra.
  // If none have been provided, this will fall back to the GUCs at startup.
  if (dboid[0] === 0) {
    dboid[0] = get_database_oid(worker_spi_database, false);
  }
  // worker_spi_role is NULL by default, so this gives to worker_spi_main()
  // an invalid OID in this case.
  if (roleoid[0] === 0 && worker_spi_role !== null) {
    roleoid[0] = get_role_oid(worker_spi_role, false);
  }
  p$ = memOf($tmp = worker.bgw_extra), p = offOf($tmp);
  poke(ptrTo(p$, p), "u32", dboid[0]);
  p += 4;
  poke(ptrTo(p$, p), "u32", roleoid[0]);
  p += 4;
  poke(ptrTo(p$, p), "u32", flags[0]);
  if (!RegisterDynamicBackgroundWorker(worker, handle)) {
    fcinfo.isnull = true;
    return 0;
  }
  status = WaitForBackgroundWorkerStartup(handle[0], pid);
  if (status === BGWH_STOPPED) {
    throw ereport(21, $c, 485, 'worker_spi_launch')(errcode(197), errmsg("could not start background process"), errhint("More details may be available in the server log."));
  }
  if (status === BGWH_POSTMASTER_DIED) {
    throw ereport(21, $c, 490, 'worker_spi_launch')(errcode(197), errmsg("cannot start background processes without postmaster"), errhint("Kill all remaining database processes and restart the database."));
  }
  return Int32GetDatum(pid[0]);
}

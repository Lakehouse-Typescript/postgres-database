// backend_status.c
//   Backend status reporting infrastructure.
//
// Copyright (c) 2001-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/activity/backend_status.c
import { GetCurrentStatementStartTimestamp } from '../../access/transam/xact.ts';
import { be_tls_get_cipher, be_tls_get_cipher_bits, be_tls_get_peer_issuer_name, be_tls_get_peer_serial, be_tls_get_peer_subject_name, be_tls_get_version } from '../../libpq/be-secure-openssl.ts';
import { on_shmem_exit } from '../../storage/ipc/ipc.ts';
import { ProcNumberGetTransactionIds } from '../../storage/ipc/procarray.ts';
import { ShmemRequestStructWithOpts } from '../../storage/ipc/shmem.ts';
import { MyProc } from '../../storage/lmgr/proc.ts';
import { pgstat_create_backend, pgstat_tracks_backend_bktype } from './pgstat_backend.ts';
import { pgStatActiveTime, pgStatTransactionIdleTime, set_pgStatActiveTime, set_pgStatTransactionIdleTime } from './pgstat_database.ts';
import { ascii_safe_strlcpy } from '../adt/ascii.ts';
import { GetCurrentTimestamp, TimestampDifference } from '../adt/timestamp.ts';
import { CritSectionCount, MaxBackends, MyDatabaseId, MyProcNumber, MyProcPid, MyProcPort, MyStartTimestamp, set_CritSectionCount } from '../init/globals.ts';
import { GetSessionUserId, GetUserId, MyBackendType } from '../init/miscinit.ts';
import { pg_mbcliplen } from '../mb/mbutils.ts';
import { application_name } from '../misc/guc_tables.ts';
import { superuser } from '../misc/superuser.ts';
import { MemoryContextDelete, TopMemoryContext, mul_size, pnstrdup } from '../mmgr/mcxt.ts';
import { SockAddr } from '../../../include/libpq/pqcomm.ts';
import { B_BACKEND, B_BG_WORKER, B_WAL_SENDER } from '../../../include/miscadmin.ts';
import { NAMEDATALEN } from '../../../include/pg_config_manual.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { PROGRESS_COMMAND_INVALID } from '../../../include/utils/backend_progress.ts';
import { LocalPgBackendStatus, PgBackendSSLStatus, PgBackendStatus, STATE_DISABLED, STATE_FASTPATH, STATE_IDLEINTRANSACTION, STATE_IDLEINTRANSACTION_ABORTED, STATE_RUNNING, STATE_STARTING, STATE_UNDEFINED } from '../../../include/utils/backend_status.ts';
import { $, Datum, Layout, Mem, Ptr, Struct, allocObjs, elemAt, globalRef, memOf, memcpy, memset, offOf, ptrTo, signed64, sizeof, struct, viewRef } from '../../../runtime/c.ts';
import { bsearch, strcpy, strlcpy, strlen } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, MemoryContextAlloc, MemoryContextAllocHuge } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS, pg_read_barrier, pg_write_barrier } from '../../../runtime/process.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { PGPROC } from '../../../include/storage/proc.ts';
import type { ProcNumber } from '../../../include/storage/procnumber.ts';
import type { BackendState } from '../../../include/utils/backend_status.ts';

// for MyProc
// for application_name
// Total number of backends including auxiliary
//
// We reserve a slot for each possible PGPROC entry, including aux processes.
// (But not including PGPROC entries reserved for prepared xacts; they are not
// real processes.)
// GUC parameters
export let pgstat_track_activities: boolean = false;
export function set_pgstat_track_activities(v: boolean): boolean { return (pgstat_track_activities = v); }

export let pgstat_track_activity_query_size: number = 1024;
export function set_pgstat_track_activity_query_size(v: number): number { return (pgstat_track_activity_query_size = v); }

// exposed so that backend_progress.c can access it
export let MyBEEntry: PgBackendStatus = null;
export function set_MyBEEntry(v: PgBackendStatus): PgBackendStatus { return (MyBEEntry = v); }

export let BackendStatusArray: PgBackendStatus = null;
export function set_BackendStatusArray(v: PgBackendStatus): PgBackendStatus { return (BackendStatusArray = v); }

export let BackendAppnameBuffer: Ptr = null;
export function set_BackendAppnameBuffer(v: Ptr): Ptr { return (BackendAppnameBuffer = v); }

export let BackendClientHostnameBuffer: Ptr = null;
export function set_BackendClientHostnameBuffer(v: Ptr): Ptr { return (BackendClientHostnameBuffer = v); }

export let BackendActivityBuffer: Ptr = null;
export function set_BackendActivityBuffer(v: Ptr): Ptr { return (BackendActivityBuffer = v); }

export let BackendActivityBufferSize: number = 0;
export function set_BackendActivityBufferSize(v: number): number { return (BackendActivityBufferSize = v); }

export let BackendSslStatusBuffer: PgBackendSSLStatus = null;
export function set_BackendSslStatusBuffer(v: PgBackendSSLStatus): PgBackendSSLStatus { return (BackendSslStatusBuffer = v); }

// Status for backends including auxiliary
export let localBackendStatusTable: LocalPgBackendStatus = null;
export function set_localBackendStatusTable(v: LocalPgBackendStatus): LocalPgBackendStatus { return (localBackendStatusTable = v); }

// Total number of backends including auxiliary
export let localNumBackends: number = 0;
export function set_localNumBackends(v: number): number { return (localNumBackends = v); }

export let backendStatusSnapContext: MemoryContextData = null;
export function set_backendStatusSnapContext(v: MemoryContextData): MemoryContextData { return (backendStatusSnapContext = v); }

export const BackendStatusShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: BackendStatusShmemRequest, init_fn: BackendStatusShmemInit, attach_fn: BackendStatusShmemAttach });

/** Register shared memory needs for backend status reporting. */
export function BackendStatusShmemRequest(arg: any): void {
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Backend Status Array"), size: mul_size(PgBackendStatus.$size, MaxBackends + 38), ptr: viewRef(globalRef(() => BackendStatusArray, (v) => { BackendStatusArray = v; }, "ptr"), PgBackendStatus) }));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Backend Application Name Buffer"), size: mul_size(64, MaxBackends + 38), ptr: globalRef(() => BackendAppnameBuffer, (v) => { BackendAppnameBuffer = v; }, "ptr") }));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Backend Client Host Name Buffer"), size: mul_size(64, MaxBackends + 38), ptr: globalRef(() => BackendClientHostnameBuffer, (v) => { BackendClientHostnameBuffer = v; }, "ptr") }));
  BackendActivityBufferSize = mul_size(pgstat_track_activity_query_size, MaxBackends + 38);
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Backend Activity Buffer"), size: signed64(BackendActivityBufferSize), ptr: globalRef(() => BackendActivityBuffer, (v) => { BackendActivityBuffer = v; }, "ptr") }));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Backend SSL Status Buffer"), size: mul_size(PgBackendSSLStatus.$size, MaxBackends + 38), ptr: viewRef(globalRef(() => BackendSslStatusBuffer, (v) => { BackendSslStatusBuffer = v; }, "ptr"), PgBackendSSLStatus) }));
}

/**
 * Initialize the shared status array and several string buffers
 * during postmaster startup.
 */
export function BackendStatusShmemInit(arg: any): void {
  let i: number = 0;
  let buffer$: Mem = null, buffer = 0;
  // Initialize st_appname pointers.
  buffer$ = memOf(BackendAppnameBuffer), buffer = offOf(BackendAppnameBuffer);
  for (i = 0; i < MaxBackends + 38; i++) {
    PgBackendStatus.at(BackendStatusArray, i).st_appname = ptrTo(buffer$, buffer);
    buffer += NAMEDATALEN;
  }
  // Initialize st_clienthostname pointers.
  buffer$ = memOf(BackendClientHostnameBuffer), buffer = offOf(BackendClientHostnameBuffer);
  for (i = 0; i < MaxBackends + 38; i++) {
    PgBackendStatus.at(BackendStatusArray, i).st_clienthostname = ptrTo(buffer$, buffer);
    buffer += NAMEDATALEN;
  }
  // Initialize st_activity pointers.
  buffer$ = memOf(BackendActivityBuffer), buffer = offOf(BackendActivityBuffer);
  for (i = 0; i < MaxBackends + 38; i++) {
    PgBackendStatus.at(BackendStatusArray, i).st_activity_raw = ptrTo(buffer$, buffer);
    buffer += pgstat_track_activity_query_size;
  }
  {
    let ptr: PgBackendSSLStatus = null;
    // Initialize st_sslstatus pointers.
    ptr = BackendSslStatusBuffer;
    for (i = 0; i < MaxBackends + 38; i++) {
      PgBackendStatus.at(BackendStatusArray, i).st_sslstatus = ptr;
      ptr = PgBackendSSLStatus.at(ptr, 1);
    }
  }
}

export function BackendStatusShmemAttach(arg: any): void {
  BackendActivityBufferSize = mul_size(pgstat_track_activity_query_size, MaxBackends + 38);
}

/**
 * Initialize pgstats backend activity state, and set up our on-proc-exit
 * hook.  Called from InitPostgres and AuxiliaryProcessMain.  MyProcNumber must
 * be set, but we must not have started any transaction yet (since the exit
 * hook must run after the last transaction exit).
 *
 * NOTE: MyDatabaseId isn't set yet; so the shutdown hook has to be careful.
 */
export function pgstat_beinit(): void {
  // Initialize MyBEEntry
  MyBEEntry = PgBackendStatus.at(BackendStatusArray, MyProcNumber);
  // Set up a process-exit hook to clean up
  on_shmem_exit(pgstat_beshutdown_hook, 0);
}

/**
 * pgstat_bestart_initial() -
 *
 * Initialize this backend's entry in the PgBackendStatus array.  Called
 * from InitPostgres and AuxiliaryProcessMain.
 *
 * Clears out a new pgstat entry, initializing it to suitable defaults and
 * reporting STATE_STARTING.  Backends should continue filling in any
 * transport security details as needed with pgstat_bestart_security(), and
 * must finally exit STATE_STARTING by calling pgstat_bestart_final().
 */
export function pgstat_bestart_initial(): void {
  const vbeentry: PgBackendStatus = MyBEEntry;
  // pgstats state must be initialized from pgstat_beinit()
  const lbeentry = PgBackendStatus.alloc();
  // To minimize the time spent modifying the PgBackendStatus entry, and
  // avoid risk of errors inside the critical section, we first copy the
  // shared-memory struct to a local variable, then modify the data in the
  // local variable, then copy the local variable back to shared memory.
  // Only the last step has to be inside the critical section.
  //
  // Most of the data we copy from shared memory is just going to be
  // overwritten, but the struct's not so large that it's worth the
  // maintenance hassle to copy only the needful fields.
  memcpy(lbeentry, vbeentry, PgBackendStatus.$size);
  // Now fill in all the fields of lbeentry, except for strings that are
  // out-of-line data.  Those have to be handled separately, below.
  lbeentry.st_procpid = MyProcPid;
  lbeentry.st_backendType = MyBackendType;
  lbeentry.st_proc_start_timestamp = MyStartTimestamp;
  lbeentry.st_activity_start_timestamp = 0n;
  lbeentry.st_state_start_timestamp = 0n;
  lbeentry.st_xact_start_timestamp = 0n;
  lbeentry.st_databaseid = InvalidOid;
  lbeentry.st_userid = InvalidOid;
  // We may not have a MyProcPort (eg, if this is the autovacuum process).
  // If so, use all-zeroes client address, which is dealt with specially in
  // pg_stat_get_backend_client_addr and pg_stat_get_backend_client_port.
  if (MyProcPort) {
    memcpy(lbeentry.st_clientaddr, MyProcPort.raddr, sizeof(SockAddr));
  } else {
    memset(lbeentry.st_clientaddr, 0, sizeof(SockAddr));
  }
  lbeentry.st_ssl = false;
  lbeentry.st_gss = false;
  lbeentry.st_state = STATE_STARTING;
  lbeentry.st_progress_command = PROGRESS_COMMAND_INVALID;
  lbeentry.st_progress_command_target = InvalidOid;
  lbeentry.st_query_id = 0n;
  lbeentry.st_plan_id = 0n;
  // we don't zero st_progress_param here to save cycles; nobody should
  // examine it until st_progress_command has been set to something other
  // than PROGRESS_COMMAND_INVALID
  // We're ready to enter the critical section that fills the shared-memory
  // status entry.  We follow the protocol of bumping st_changecount before
  // and after; and make sure it's even afterwards.  We use a volatile
  // pointer here to ensure the compiler doesn't try to get cute.
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  vbeentry.st_changecount++;
  pg_write_barrier();
  // make sure we'll memcpy the same st_changecount back
  lbeentry.st_changecount = vbeentry.st_changecount;
  memcpy(vbeentry, lbeentry, PgBackendStatus.$size);
  // We can write the out-of-line strings and structs using the pointers
  // that are in lbeentry; this saves some de-volatilizing messiness.
  lbeentry.st_appname.$put(0, 0 /* \x0 */);
  if (MyProcPort !== null && MyProcPort.remote_hostname !== null) {
    strlcpy(lbeentry.st_clienthostname, MyProcPort.remote_hostname, NAMEDATALEN);
  } else {
    lbeentry.st_clienthostname.$put(0, 0 /* \x0 */);
  }
  lbeentry.st_activity_raw.$put(0, 0 /* \x0 */);
  // Also make sure the last byte in each string area is always 0
  lbeentry.st_appname.$put(NAMEDATALEN - 1, 0 /* \x0 */);
  lbeentry.st_clienthostname.$put(NAMEDATALEN - 1, 0 /* \x0 */);
  lbeentry.st_activity_raw.$put(pgstat_track_activity_query_size - 1, 0 /* \x0 */);
  // These structs can just start from zeroes each time
  memset(lbeentry.st_sslstatus, 0, PgBackendSSLStatus.$size);
  pg_write_barrier();
  vbeentry.st_changecount++;
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}

/**
 * pgstat_bestart_security() -
 *
 * Fill in SSL and GSS information for the pgstat entry.  This is the second
 * optional step taken when filling a backend's entry, not required for
 * auxiliary processes.
 *
 * This should only be called from backends with a MyProcPort.
 */
export function pgstat_bestart_security(): void {
  const beentry: PgBackendStatus = MyBEEntry;
  let ssl: boolean = false;
  const gss: boolean = false;
  let st_sslstatus: PgBackendSSLStatus = null;
  // pgstats state must be initialized from pgstat_beinit() // otherwise there's no point
  st_sslstatus = beentry.st_sslstatus;
  const lsslstatus = PgBackendSSLStatus.alloc();
  memset(lsslstatus, 0, PgBackendSSLStatus.$size);
  if (MyProcPort.ssl_in_use) {
    ssl = true;
    lsslstatus.ssl_bits = be_tls_get_cipher_bits(MyProcPort);
    strlcpy(lsslstatus.ssl_version, be_tls_get_version(MyProcPort), NAMEDATALEN);
    strlcpy(lsslstatus.ssl_cipher, be_tls_get_cipher(MyProcPort), NAMEDATALEN);
    be_tls_get_peer_subject_name(MyProcPort, lsslstatus.ssl_client_dn, NAMEDATALEN);
    be_tls_get_peer_serial(MyProcPort, lsslstatus.ssl_client_serial, NAMEDATALEN);
    be_tls_get_peer_issuer_name(MyProcPort, lsslstatus.ssl_issuer_dn, NAMEDATALEN);
  }
  // Update my status entry, following the protocol of bumping
  // st_changecount before and after.  We use a volatile pointer here to
  // ensure the compiler doesn't try to get cute.
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  beentry.st_changecount++;
  pg_write_barrier();
  beentry.st_ssl = ssl;
  beentry.st_gss = gss;
  memcpy(st_sslstatus, lsslstatus, PgBackendSSLStatus.$size);
  pg_write_barrier();
  beentry.st_changecount++;
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}

/**
 * pgstat_bestart_final() -
 *
 * Finalizes the state of this backend's entry by filling in the user and
 * database IDs, clearing STATE_STARTING, and reporting the application_name.
 *
 * We must be inside a transaction if this is not an auxiliary process, as
 * we may need to do encoding conversion.
 */
export function pgstat_bestart_final(): void {
  const beentry: PgBackendStatus = MyBEEntry;
  let userid: Oid = 0;
  // pgstats state must be initialized from pgstat_beinit()
  // We have userid for client-backends, wal-sender and bgworker processes
  if (MyBackendType === B_BACKEND || MyBackendType === B_WAL_SENDER || MyBackendType === B_BG_WORKER) {
    userid = GetSessionUserId();
  } else {
    userid = InvalidOid;
  }
  // Update my status entry, following the protocol of bumping
  // st_changecount before and after.  We use a volatile pointer here to
  // ensure the compiler doesn't try to get cute.
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  beentry.st_changecount++;
  pg_write_barrier();
  beentry.st_databaseid = MyDatabaseId;
  beentry.st_userid = userid;
  beentry.st_state = STATE_UNDEFINED;
  pg_write_barrier();
  beentry.st_changecount++;
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // Create the backend statistics entry
  if (pgstat_tracks_backend_bktype(MyBackendType)) {
    pgstat_create_backend(MyProcNumber);
  }
  // Update app name to current GUC setting
  if (application_name) {
    pgstat_report_appname(application_name);
  }
}

/** Clear out our entry in the PgBackendStatus array. */
export function pgstat_beshutdown_hook(code: number, arg: Datum): void {
  const beentry: PgBackendStatus = MyBEEntry;
  // Clear my status entry, following the protocol of bumping st_changecount
  // before and after.  We use a volatile pointer here to ensure the
  // compiler doesn't try to get cute.
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  beentry.st_changecount++;
  pg_write_barrier();
  beentry.st_procpid = 0; // mark invalid
  pg_write_barrier();
  beentry.st_changecount++;
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // so that functions can check if backend_status.c is up via MyBEEntry
  MyBEEntry = null;
}

/**
 * Discard any data collected in the current transaction.  Any subsequent
 * request will cause new snapshots to be read.
 *
 * This is also invoked during transaction commit or abort to discard the
 * no-longer-wanted snapshot.
 */
export function pgstat_clear_backend_activity_snapshot(): void {
  // Release memory, if any was allocated
  if (backendStatusSnapContext) {
    MemoryContextDelete(backendStatusSnapContext);
    backendStatusSnapContext = null;
  }
  // Reset variables
  localBackendStatusTable = null;
  localNumBackends = 0;
}

export function pgstat_setup_backend_status_context(): void {
  if (backendStatusSnapContext === null) {
    backendStatusSnapContext = AllocSetContextCreateInternal(TopMemoryContext, $("Backend Status Snapshot"), 0, 1024, 8192);
  }
}

/**
 * pgstat_report_activity() -
 *
 * Called from tcop/postgres.c to report what the backend is actually doing
 * (but note cmd_str can be NULL for certain cases).
 *
 * All updates of the status entry follow the protocol of bumping
 * st_changecount before and after.  We use a volatile pointer here to
 * ensure the compiler doesn't try to get cute.
 */
export function pgstat_report_activity(state_: BackendState, cmd_str: Ptr): void {
  const beentry: PgBackendStatus = MyBEEntry;
  let start_timestamp: TimestampTz = 0n;
  let current_timestamp: TimestampTz = 0n;
  let len: number = 0;
  if (beentry === null) {
    return;
  }
  if (!pgstat_track_activities) {
    if (beentry.st_state !== STATE_DISABLED) {
      const proc: PGPROC = MyProc;
      // track_activities is disabled, but we last reported a
      // non-disabled state.  As our final update, change the state and
      // clear fields we will not be updating anymore.
      set_CritSectionCount((CritSectionCount + 1) >>> 0);
      beentry.st_changecount++;
      pg_write_barrier();
      beentry.st_state = STATE_DISABLED;
      beentry.st_state_start_timestamp = 0n;
      beentry.st_activity_raw.$put(0, 0 /* \x0 */);
      beentry.st_activity_start_timestamp = 0n;
      // st_xact_start_timestamp and wait_event_info are also disabled
      beentry.st_xact_start_timestamp = 0n;
      beentry.st_query_id = 0n;
      beentry.st_plan_id = 0n;
      proc.wait_event_info = 0;
      pg_write_barrier();
      beentry.st_changecount++;
      set_CritSectionCount((CritSectionCount - 1) >>> 0);
    }
    return;
  }
  // To minimize the time spent modifying the entry, and avoid risk of
  // errors inside the critical section, fetch all the needed data first.
  start_timestamp = GetCurrentStatementStartTimestamp();
  if (cmd_str !== null) {
    // Compute length of to-be-stored string unaware of multi-byte
    // characters. For speed reasons that'll get corrected on read, rather
    // than computed every write.
    len = (strlen(cmd_str) < pgstat_track_activity_query_size - 1 ? strlen(cmd_str) : pgstat_track_activity_query_size - 1) | 0;
  }
  current_timestamp = GetCurrentTimestamp();
  // If the state has changed from "active" or "idle in transaction",
  // calculate the duration.
  if ((beentry.st_state === STATE_RUNNING || beentry.st_state === STATE_FASTPATH || beentry.st_state === STATE_IDLEINTRANSACTION || beentry.st_state === STATE_IDLEINTRANSACTION_ABORTED) && state_ !== beentry.st_state) {
    const secs = [0];
    const usecs = [0];
    TimestampDifference(beentry.st_state_start_timestamp, current_timestamp, secs, usecs);
    if (beentry.st_state === STATE_RUNNING || beentry.st_state === STATE_FASTPATH) {
      set_pgStatActiveTime(pgStatActiveTime + (secs[0] * 1000000 + usecs[0]));
    } else {
      set_pgStatTransactionIdleTime(pgStatTransactionIdleTime + (secs[0] * 1000000 + usecs[0]));
    }
  }
  // Now update the status entry
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  beentry.st_changecount++;
  pg_write_barrier();
  beentry.st_state = state_;
  beentry.st_state_start_timestamp = current_timestamp;
  // If a new query is started, we reset the query identifier as it'll only
  // be known after parse analysis, to avoid reporting last query's
  // identifier.
  if (state_ === STATE_RUNNING) {
    beentry.st_query_id = 0n;
    beentry.st_plan_id = 0n;
  }
  if (cmd_str !== null) {
    memcpy(beentry.st_activity_raw, cmd_str, len);
    beentry.st_activity_raw.$put(len, 0 /* \x0 */);
    beentry.st_activity_start_timestamp = start_timestamp;
  }
  pg_write_barrier();
  beentry.st_changecount++;
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}

/**
 * pgstat_report_query_id() -
 *
 * Called to update top-level query identifier.
 */
export function pgstat_report_query_id(query_id: bigint, force: boolean): void {
  const beentry: PgBackendStatus = MyBEEntry;
  // if track_activities is disabled, st_query_id should already have been
  // reset
  if (beentry === null || !pgstat_track_activities) {
    return;
  }
  // We only report the top-level query identifiers.  The stored query_id is
  // reset when a backend calls pgstat_report_activity(STATE_RUNNING), or
  // with an explicit call to this function using the force flag.  If the
  // saved query identifier is not zero it means that it's not a top-level
  // command, so ignore the one provided unless it's an explicit call to
  // reset the identifier.
  if (beentry.st_query_id !== 0n && !force) {
    return;
  }
  // Update my status entry, following the protocol of bumping
  // st_changecount before and after.  We use a volatile pointer here to
  // ensure the compiler doesn't try to get cute.
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  beentry.st_changecount++;
  pg_write_barrier();
  beentry.st_query_id = query_id;
  pg_write_barrier();
  beentry.st_changecount++;
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}

/**
 * pgstat_report_plan_id() -
 *
 * Called to update top-level plan identifier.
 */
export function pgstat_report_plan_id(plan_id: bigint, force: boolean): void {
  const beentry: PgBackendStatus = MyBEEntry;
  // if track_activities is disabled, st_plan_id should already have been
  // reset
  if (beentry === null || !pgstat_track_activities) {
    return;
  }
  // We only report the top-level plan identifiers.  The stored plan_id is
  // reset when a backend calls pgstat_report_activity(STATE_RUNNING), or
  // with an explicit call to this function using the force flag.  If the
  // saved plan identifier is not zero it means that it's not a top-level
  // command, so ignore the one provided unless it's an explicit call to
  // reset the identifier.
  if (beentry.st_plan_id !== 0n && !force) {
    return;
  }
  // Update my status entry, following the protocol of bumping
  // st_changecount before and after.  We use a volatile pointer here to
  // ensure the compiler doesn't try to get cute.
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  beentry.st_changecount++;
  pg_write_barrier();
  beentry.st_plan_id = plan_id;
  pg_write_barrier();
  beentry.st_changecount++;
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}

/**
 * pgstat_report_appname() -
 *
 * Called to update our application name.
 */
export function pgstat_report_appname(appname: Ptr): void {
  const beentry: PgBackendStatus = MyBEEntry;
  let len: number = 0;
  if (beentry === null) {
    return;
  }
  // This should be unnecessary if GUC did its job, but be safe
  len = pg_mbcliplen(appname, strlen(appname) | 0, NAMEDATALEN - 1);
  // Update my status entry, following the protocol of bumping
  // st_changecount before and after.  We use a volatile pointer here to
  // ensure the compiler doesn't try to get cute.
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  beentry.st_changecount++;
  pg_write_barrier();
  memcpy(beentry.st_appname, appname, len);
  beentry.st_appname.$put(len, 0 /* \x0 */);
  pg_write_barrier();
  beentry.st_changecount++;
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}

/**
 * Report current transaction start timestamp as the specified value.
 * Zero means there is no active transaction.
 */
export function pgstat_report_xact_timestamp(tstamp: TimestampTz): void {
  const beentry: PgBackendStatus = MyBEEntry;
  if (!pgstat_track_activities || beentry === null) {
    return;
  }
  // Update my status entry, following the protocol of bumping
  // st_changecount before and after.  We use a volatile pointer here to
  // ensure the compiler doesn't try to get cute.
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  beentry.st_changecount++;
  pg_write_barrier();
  beentry.st_xact_start_timestamp = tstamp;
  pg_write_barrier();
  beentry.st_changecount++;
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}

/**
 * pgstat_read_current_status() -
 *
 * Copy the current contents of the PgBackendStatus array to local memory,
 * if not already done in this transaction.
 */
export function pgstat_read_current_status(): void {
  let $tmp: Ptr;
  let beentry: PgBackendStatus = null;
  let localtable: LocalPgBackendStatus = null;
  let localentry: LocalPgBackendStatus = null;
  let localappname$: Mem = null, localappname = 0;
  let localclienthostname$: Mem = null, localclienthostname = 0;
  let localactivity$: Mem = null, localactivity = 0;
  let localsslstatus: PgBackendSSLStatus = null;
  let procNumber: ProcNumber = 0;
  if (localBackendStatusTable) {
    return; // already done
  }
  pgstat_setup_backend_status_context();
  // Allocate storage for local copy of state data.  We can presume that
  // none of these requests overflow size_t, because we already calculated
  // the same values using mul_size during shmem setup.  However, with
  // probably-silly values of pgstat_track_activity_query_size and
  // max_connections, the localactivity buffer could exceed 1GB, so use
  // "huge" allocation for that one.
  localtable = allocObjs(LocalPgBackendStatus, MaxBackends + 38);
  localappname$ = memOf($tmp = MemoryContextAlloc(backendStatusSnapContext, NAMEDATALEN * (MaxBackends + 38))), localappname = offOf($tmp);
  localclienthostname$ = memOf($tmp = MemoryContextAlloc(backendStatusSnapContext, NAMEDATALEN * (MaxBackends + 38))), localclienthostname = offOf($tmp);
  localactivity$ = memOf($tmp = MemoryContextAllocHuge(backendStatusSnapContext, pgstat_track_activity_query_size * (MaxBackends + 38))), localactivity = offOf($tmp);
  localsslstatus = PgBackendSSLStatus.allocIn(backendStatusSnapContext, PgBackendSSLStatus.$size * (MaxBackends + 38));
  localNumBackends = 0;
  beentry = BackendStatusArray;
  localentry = localtable;
  for (procNumber = 0; procNumber < MaxBackends + 38; procNumber++) {
    // Follow the protocol of retrying if st_changecount changes while we
    // copy the entry, or if it's odd.  (The check for odd is needed to
    // cover the case where we are able to completely copy the entry while
    // the source backend is between increment steps.)  We use a volatile
    // pointer here to ensure the compiler doesn't try to get cute.
    for (;;) {
      let before_changecount: number = 0;
      let after_changecount: number = 0;
      before_changecount = beentry.st_changecount;
      pg_read_barrier();
      localentry.backendStatus.st_procpid = beentry.st_procpid;
      // Skip all the data-copying work if entry is not in use
      if (localentry.backendStatus.st_procpid > 0) {
        memcpy(localentry.backendStatus, beentry, PgBackendStatus.$size);
        // For each PgBackendStatus field that is a pointer, copy the
        // pointed-to data, then adjust the local copy of the pointer
        // field to point at the local copy of the data.
        //
        // strcpy is safe even if the string is modified concurrently,
        // because there's always a \0 at the end of the buffer.
        strcpy(ptrTo(localappname$, localappname), beentry.st_appname);
        localentry.backendStatus.st_appname = ptrTo(localappname$, localappname);
        strcpy(ptrTo(localclienthostname$, localclienthostname), beentry.st_clienthostname);
        localentry.backendStatus.st_clienthostname = ptrTo(localclienthostname$, localclienthostname);
        strcpy(ptrTo(localactivity$, localactivity), beentry.st_activity_raw);
        localentry.backendStatus.st_activity_raw = ptrTo(localactivity$, localactivity);
        if (beentry.st_ssl) {
          memcpy(localsslstatus, beentry.st_sslstatus, PgBackendSSLStatus.$size);
          localentry.backendStatus.st_sslstatus = localsslstatus;
        }
      }
      pg_read_barrier();
      after_changecount = beentry.st_changecount;
      if (before_changecount === after_changecount && (before_changecount & 1) === 0) {
        break;
      }
      // Make sure we can break out of loop if stuck...
      CHECK_FOR_INTERRUPTS();
    }
    // Only valid entries get included into the local array
    if (localentry.backendStatus.st_procpid > 0) {
      // The BackendStatusArray index is exactly the ProcNumber of the
      // source backend.  Note that this means localBackendStatusTable
      // is in order by proc_number. pgstat_get_beentry_by_proc_number()
      // depends on that.
      localentry.proc_number = procNumber;
      ProcNumberGetTransactionIds(procNumber, localentry.backend_xid$, localentry.backend_xmin$, localentry.backend_subxact_count$, localentry.backend_subxact_overflowed$);
      localentry = LocalPgBackendStatus.at(localentry, 1);
      localappname += NAMEDATALEN;
      localclienthostname += NAMEDATALEN;
      localactivity += pgstat_track_activity_query_size;
      localsslstatus = PgBackendSSLStatus.at(localsslstatus, 1);
      localNumBackends++;
    }
    beentry = PgBackendStatus.at(beentry, 1);
  }
  // Set the pointer only after completion of a valid table
  localBackendStatusTable = localtable;
}

/**
 * pgstat_get_backend_current_activity() -
 *
 * Return a string representing the current activity of the backend with
 * the specified PID.  This looks directly at the BackendStatusArray,
 * and so will provide current information regardless of the age of our
 * transaction's snapshot of the status array.
 *
 * It is the caller's responsibility to invoke this only for backends whose
 * state is expected to remain stable while the result is in use.  The
 * only current use is in deadlock reporting, where we can expect that
 * the target backend is blocked on a lock.  (There are corner cases
 * where the target's wait could get aborted while we are looking at it,
 * but the very worst consequence is to return a pointer to a string
 * that's been changed, so we won't worry too much.)
 *
 * Note: return strings for special cases match pg_stat_get_backend_activity.
 */
export function pgstat_get_backend_current_activity(pid: number, checkUser: boolean): Ptr {
  let beentry: PgBackendStatus = null;
  let i: number = 0;
  beentry = BackendStatusArray;
  for (i = 1; i <= MaxBackends; i++) {
    // Although we expect the target backend's entry to be stable, that
    // doesn't imply that anyone else's is.  To avoid identifying the
    // wrong backend, while we check for a match to the desired PID we
    // must follow the protocol of retrying if st_changecount changes
    // while we examine the entry, or if it's odd.  (This might be
    // unnecessary, since fetching or storing an int is almost certainly
    // atomic, but let's play it safe.)  We use a volatile pointer here to
    // ensure the compiler doesn't try to get cute.
    const vbeentry: PgBackendStatus = beentry;
    let found: boolean = false;
    for (;;) {
      let before_changecount: number = 0;
      let after_changecount: number = 0;
      before_changecount = vbeentry.st_changecount;
      pg_read_barrier();
      found = vbeentry.st_procpid === pid;
      pg_read_barrier();
      after_changecount = vbeentry.st_changecount;
      if (before_changecount === after_changecount && (before_changecount & 1) === 0) {
        break;
      }
      // Make sure we can break out of loop if stuck...
      CHECK_FOR_INTERRUPTS();
    }
    if (found) {
      // Now it is safe to use the non-volatile pointer
      if (checkUser && !superuser() && beentry.st_userid !== GetUserId()) {
        return $("<insufficient privilege>");
      } else if (beentry.st_activity_raw.$i8(0) === 0 /* \x0 */) {
        return $("<command string not enabled>");
      } else {
        // this'll leak a bit of memory, but that seems acceptable
        return pgstat_clip_activity(beentry.st_activity_raw);
      }
    }
    beentry = PgBackendStatus.at(beentry, 1);
  }
  // If we get here, caller is in error ...
  return $("<backend information not available>");
}

/**
 * pgstat_get_crashed_backend_activity() -
 *
 * Return a string representing the current activity of the backend with
 * the specified PID.  Like the function above, but reads shared memory with
 * the expectation that it may be corrupt.  On success, copy the string
 * into the "buffer" argument and return that pointer.  On failure,
 * return NULL.
 *
 * This function is only intended to be used by the postmaster to report the
 * query that crashed a backend.  In particular, no attempt is made to
 * follow the correct concurrency protocol when accessing the
 * BackendStatusArray.  But that's OK, in the worst case we'll return a
 * corrupted message.  We also must take care not to trip on ereport(ERROR).
 */
export function pgstat_get_crashed_backend_activity(pid: number, buffer: Ptr, buflen: number): Ptr {
  let beentry: PgBackendStatus = null;
  let i: number = 0;
  beentry = BackendStatusArray;
  // We probably shouldn't get here before shared memory has been set up,
  // but be safe.
  if (beentry === null || BackendActivityBuffer === null) {
    return null;
  }
  for (i = 1; i <= MaxBackends; i++) {
    if (beentry.st_procpid === pid) {
      // Read pointer just once, so it can't change after validation
      const activity: Ptr = beentry.st_activity_raw;
      let activity_last: Ptr = null;
      // We mustn't access activity string before we verify that it
      // falls within the BackendActivityBuffer. To make sure that the
      // entire string including its ending is contained within the
      // buffer, subtract one activity length from the buffer size.
      activity_last = BackendActivityBuffer.$add(BackendActivityBufferSize + -pgstat_track_activity_query_size);
      if (activity.$o < BackendActivityBuffer.$o || activity.$o > activity_last.$o) {
        return null;
      }
      // If no string available, no point in a report
      if (activity.$m.i8[activity.$o] === 0 /* \x0 */) {
        return null;
      }
      // Copy only ASCII-safe characters so we don't run into encoding
      // problems when reporting the message; and be sure not to run off
      // the end of memory.  As only ASCII characters are reported, it
      // doesn't seem necessary to perform multibyte aware clipping.
      ascii_safe_strlcpy(buffer, activity, buflen < pgstat_track_activity_query_size ? buflen : pgstat_track_activity_query_size);
      return buffer;
    }
    beentry = PgBackendStatus.at(beentry, 1);
  }
  // PID not found
  return null;
}

/**
 * pgstat_get_my_query_id() -
 *
 * Return current backend's query identifier.
 */
export function pgstat_get_my_query_id(): bigint {
  if (MyBEEntry === null) {
    return 0n;
  }
  // There's no need for a lock around pgstat_begin_read_activity /
  // pgstat_end_read_activity here as it's only called from
  // pg_stat_get_activity which is already protected, or from the same
  // backend which means that there won't be concurrent writes.
  return MyBEEntry.st_query_id;
}

/**
 * pgstat_get_my_plan_id() -
 *
 * Return current backend's plan identifier.
 */
export function pgstat_get_my_plan_id(): bigint {
  if (MyBEEntry === null) {
    return 0n;
  }
  // No need for a lock, for roughly the same reasons as above.
  return MyBEEntry.st_plan_id;
}

/**
 * cmp_lbestatus
 *
 * Comparison function for bsearch() on an array of LocalPgBackendStatus.
 * The proc_number field is used to compare the arguments.
 */
export function cmp_lbestatus(a: any, b: any): number {
  const lbestatus1: LocalPgBackendStatus = a;
  const lbestatus2: LocalPgBackendStatus = b;
  return lbestatus1.proc_number - lbestatus2.proc_number;
}

/**
 * pgstat_get_beentry_by_proc_number() -
 *
 * Support function for the SQL-callable pgstat* functions. Returns
 * our local copy of the current-activity entry for one backend,
 * or NULL if the given beid doesn't identify any known session.
 *
 * The argument is the ProcNumber of the desired session
 * (note that this is unlike pgstat_get_local_beentry_by_index()).
 *
 * NB: caller is responsible for a check if the user is permitted to see
 * this info (especially the querystring).
 */
export function pgstat_get_beentry_by_proc_number(procNumber: ProcNumber): PgBackendStatus {
  const ret: LocalPgBackendStatus = pgstat_get_local_beentry_by_proc_number(procNumber);
  if (ret) {
    return ret.backendStatus;
  }
  return null;
}

/**
 * pgstat_get_local_beentry_by_proc_number() -
 *
 * Like pgstat_get_beentry_by_proc_number() but with locally computed additions
 * (like xid and xmin values of the backend)
 *
 * The argument is the ProcNumber of the desired session
 * (note that this is unlike pgstat_get_local_beentry_by_index()).
 *
 * NB: caller is responsible for checking if the user is permitted to see this
 * info (especially the querystring).
 */
export function pgstat_get_local_beentry_by_proc_number(procNumber: ProcNumber): LocalPgBackendStatus {
  pgstat_read_current_status();
  const key = new LocalPgBackendStatus();
  // Since the localBackendStatusTable is in order by proc_number, we can
  // use bsearch() to search it efficiently.
  key.proc_number = procNumber;
  return bsearch(key, localBackendStatusTable, localNumBackends, LocalPgBackendStatus.$size, cmp_lbestatus);
}

/**
 * pgstat_get_local_beentry_by_index() -
 *
 * Like pgstat_get_beentry_by_proc_number() but with locally computed
 * additions (like xid and xmin values of the backend)
 *
 * The idx argument is a 1-based index in the localBackendStatusTable
 * (note that this is unlike pgstat_get_beentry_by_proc_number()).
 * Returns NULL if the argument is out of range (no current caller does that).
 *
 * NB: caller is responsible for a check if the user is permitted to see
 * this info (especially the querystring).
 */
export function pgstat_get_local_beentry_by_index(idx: number): LocalPgBackendStatus {
  pgstat_read_current_status();
  if (idx < 1 || idx > localNumBackends) {
    return null;
  }
  return LocalPgBackendStatus.at(localBackendStatusTable, idx - 1);
}

/**
 * pgstat_fetch_stat_numbackends() -
 *
 * Support function for the SQL-callable pgstat* functions. Returns
 * the number of sessions known in the localBackendStatusTable, i.e.
 * the maximum 1-based index to pass to pgstat_get_local_beentry_by_index().
 */
export function pgstat_fetch_stat_numbackends(): number {
  pgstat_read_current_status();
  return localNumBackends;
}

/**
 * Convert a potentially unsafely truncated activity string (see
 * PgBackendStatus.st_activity_raw's documentation) into a correctly truncated
 * one.
 *
 * The returned string is allocated in the caller's memory context and may be
 * freed.
 */
export function pgstat_clip_activity(raw_activity: Ptr): Ptr {
  let activity: Ptr = null;
  let rawlen: number = 0;
  let cliplen: number = 0;
  // Some callers, like pgstat_get_backend_current_activity(), do not
  // guarantee that the buffer isn't concurrently modified. We try to take
  // care that the buffer is always terminated by a NUL byte regardless, but
  // let's still be paranoid about the string's length. In those cases the
  // underlying buffer is guaranteed to be pgstat_track_activity_query_size
  // large.
  activity = pnstrdup(raw_activity, pgstat_track_activity_query_size - 1);
  // now double-guaranteed to be NUL terminated
  rawlen = strlen(activity) | 0;
  // All supported server-encodings make it possible to determine the length
  // of a multi-byte character from its first byte (this is not the case for
  // client encodings, see GB18030). As st_activity is always stored using
  // server encoding, this allows us to perform multi-byte aware truncation,
  // even if the string earlier was truncated in the middle of a multi-byte
  // character.
  cliplen = pg_mbcliplen(activity, rawlen, pgstat_track_activity_query_size - 1);
  activity.$m.i8[activity.$o + cliplen] = 0 /* \x0 */;
  return activity;
}

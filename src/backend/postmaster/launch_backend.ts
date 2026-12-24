// launch_backend.c
//   Functions for launching backends and other postmaster child
//   processes.
//
// On Unix systems, a new child process is launched with fork().  It inherits
// all the global variables and data structures that had been initialized in
// the postmaster.  After forking, the child process closes the file
// descriptors that are not needed in the child process, and sets up the
// mechanism to detect death of the parent postmaster process, etc.  After
// that, it calls the right Main function depending on the kind of child
// process.
//
// In EXEC_BACKEND mode, which is used on Windows but can be enabled on other
// platforms for testing, the child process is launched by fork() + exec() (or
// CreateProcess() on Windows).  It does not inherit the state from the
// postmaster, so it needs to re-attach to the shared memory, re-initialize
// global variables, reload the config file etc. to get the process to the
// same state as after fork() on a Unix system.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/postmaster/launch_backend.c
import { LocalProcessControlFile } from '../access/transam/xlog.ts';
import { query_id_enabled, set_query_id_enabled } from '../nodes/queryjumblefuncs.ts';
import { AutoVacLauncherMain, AutoVacWorkerMain } from './autovacuum.ts';
import { BackgroundWorkerMain } from './bgworker.ts';
import { BackgroundWriterMain } from './bgwriter.ts';
import { CheckpointerMain } from './checkpointer.ts';
import { PgArchiverMain } from './pgarch.ts';
import { num_pmchild_slots, set_num_pmchild_slots } from './pmchild.ts';
import { ClosePostmasterPorts, postmaster_alive_fds, redirection_done, set_redirection_done } from './postmaster.ts';
import { StartupProcessMain } from './startup.ts';
import { SysLoggerMain, first_syslogger_file_time, set_first_syslogger_file_time, syslogPipe } from './syslogger.ts';
import { WalSummarizerMain } from './walsummarizer.ts';
import { WalWriterMain } from './walwriter.ts';
import { ReplSlotSyncWorkerMain } from '../replication/logical/slotsync.ts';
import { WalReceiverMain } from '../replication/walreceiver.ts';
import { IoWorkerMain } from '../storage/aio/method_worker.ts';
import { ReserveExternalFD, max_safe_fds, set_max_safe_fds_var } from '../storage/file/fd.ts';
import { RegisterBuiltinShmemCallbacks } from '../storage/ipc/ipci.ts';
import { PMSignalState, set_PMSignalState } from '../storage/ipc/pmsignal.ts';
import { ProcSignal, set_ProcSignal } from '../storage/ipc/procsignal.ts';
import { InitShmemAllocator, ShmemCallRequestCallbacks } from '../storage/ipc/shmem.ts';
import { AuxiliaryProcs, PreparedXactProcs, ProcGlobal, set_AuxiliaryProcs, set_PreparedXactProcs, set_ProcGlobal } from '../storage/lmgr/proc.ts';
import { BackendMain, conn_timing } from '../tcop/backend_startup.ts';
import { set_whereToSendOutput } from '../tcop/postgres.ts';
import { GetCurrentTimestamp, PgReloadTime, PgStartTime, set_PgReloadTime, set_PgStartTime } from '../utils/adt/timestamp.ts';
import { DataDir, IsBinaryUpgrade, MaxBackends, MyClientSocket, PostmasterPid, my_exec_path, pkglib_path, set_IsBinaryUpgrade, set_IsPostmasterEnvironment, set_MaxBackends, set_MyClientSocket, set_MyPMChildSlot, set_PostmasterPid } from '../utils/init/globals.ts';
import { InitPostmasterChild, SetDataDir, checkDataDir, process_shared_preload_libraries, set_MyBackendType } from '../utils/init/miscinit.ts';
import { InitializeGUCOptions, read_nondefault_variables } from '../utils/misc/guc.ts';
import { ActiveInjectionPoints, set_ActiveInjectionPoints } from '../utils/misc/injection_point.ts';
import { TopMemoryContext } from '../utils/mmgr/mcxt.ts';
import { ClientSocket } from '../../include/libpq/libpq-be.ts';
import { BACKEND_NUM_TYPES, B_BACKEND, B_INVALID, B_LOGGER, B_WAL_SENDER } from '../../include/miscadmin.ts';
import { MAXPGPATH } from '../../include/pg_config_manual.ts';
import { PGINVALID_SOCKET } from '../../include/port.ts';
import { PGShmemHeader } from '../../include/storage/pg_shmem.ts';
import { DestNone } from '../../include/tcop/dest.ts';
import { $, Arr, Layout, Ptr, Struct, copyAs, copyNumbers, elemAt, fieldBox, newBytes, setArr, structArray, zeroArr } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { internal_forkexec, read_backend_variables } from '../../runtime/launch.ts';
import { atoi, strlcpy, strncmp } from '../../runtime/libc.ts';
import { abort } from '../../runtime/process.ts';
import { PGSharedMemoryNoReAttach, PGSharedMemoryReAttach, UsedShmemSegAddr, UsedShmemSegID, set_UsedShmemSegAddr, set_UsedShmemSegID } from '../../runtime/shmem.ts';
import { pg_initialize_timing, pg_set_timing_clock_source, set_timing_tsc_frequency_khz, timing_clock_source, timing_tsc_frequency_khz } from '../../runtime/sys.ts';
import type { PMSignalData } from '../storage/ipc/pmsignal.ts';
import type { ProcSignalHeader } from '../storage/ipc/procsignal.ts';
import type { InjectionPointsCtl } from '../utils/misc/injection_point.ts';
import type { TimestampTz } from '../../include/datatype/timestamp.ts';
import type { BackendType } from '../../include/miscadmin.ts';
import type { pg_time_t } from '../../include/pgtime.ts';
import type { PGPROC, PROC_HDR } from '../../include/storage/proc.ts';

export type InheritableSocket = number;

/** Structure contains all variables passed to exec:ed backends */
export class BackendParameters extends Struct {
  DataDir: Ptr = newBytes(1024);
  UsedShmemSegID: number = 0;
  UsedShmemSegAddr: any = null;
  ActiveInjectionPoints: InjectionPointsCtl = null;
  ProcGlobal: PROC_HDR = null;
  AuxiliaryProcs: PGPROC = null;
  PreparedXactProcs: PGPROC = null;
  PMSignalState: PMSignalData = null;
  ProcSignal: ProcSignalHeader = null;
  PostmasterPid: number = 0;
  PgStartTime: TimestampTz = 0n;
  PgReloadTime: TimestampTz = 0n;
  first_syslogger_file_time: pg_time_t = 0;
  redirection_done: boolean = false;
  IsBinaryUpgrade: boolean = false;
  query_id_enabled: boolean = false;
  max_safe_fds: number = 0;
  MaxBackends: number = 0;
  num_pmchild_slots: number = 0;
  postmaster_alive_fds: Arr<number> = new Int32Array(2);
  syslogPipe: Arr<number> = new Int32Array(2);
  my_exec_path: Ptr = newBytes(1024);
  pkglib_path: Ptr = newBytes(1024);
  MyPMChildSlot: number = 0;
  timing_tsc_frequency_khz: number = 0;
  client_sock: ClientSocket = new ClientSocket();
  inh_sock$v: number = 0;
  inh_sock$p: Arr<number> = null;
  get inh_sock(): number { const p = this.inh_sock$p; return p === null ? this.inh_sock$v : p[0]; }
  set inh_sock(v: number) { const p = this.inh_sock$p; if (p === null) this.inh_sock$v = v; else p[0] = v; }
  get inh_sock$(): Arr<number> { return (this.inh_sock$p ??= fieldBox(this.inh_sock$v, "i32")); }
  startup_data_len: number = 0;
  startup_data: Ptr = null;
  $copy(s: any): void { setArr(this.DataDir, s.DataDir, 1024); this.UsedShmemSegID = s.UsedShmemSegID; this.UsedShmemSegAddr = s.UsedShmemSegAddr; this.ActiveInjectionPoints = s.ActiveInjectionPoints; this.ProcGlobal = s.ProcGlobal; this.AuxiliaryProcs = s.AuxiliaryProcs; this.PreparedXactProcs = s.PreparedXactProcs; this.PMSignalState = s.PMSignalState; this.ProcSignal = s.ProcSignal; this.PostmasterPid = s.PostmasterPid; this.PgStartTime = s.PgStartTime; this.PgReloadTime = s.PgReloadTime; this.first_syslogger_file_time = s.first_syslogger_file_time; this.redirection_done = s.redirection_done; this.IsBinaryUpgrade = s.IsBinaryUpgrade; this.query_id_enabled = s.query_id_enabled; this.max_safe_fds = s.max_safe_fds; this.MaxBackends = s.MaxBackends; this.num_pmchild_slots = s.num_pmchild_slots; setArr(this.postmaster_alive_fds, s.postmaster_alive_fds, 2); setArr(this.syslogPipe, s.syslogPipe, 2); setArr(this.my_exec_path, s.my_exec_path, 1024); setArr(this.pkglib_path, s.pkglib_path, 1024); this.MyPMChildSlot = s.MyPMChildSlot; this.timing_tsc_frequency_khz = s.timing_tsc_frequency_khz; this.client_sock.$set(s.client_sock); this.inh_sock = s.inh_sock; this.startup_data_len = s.startup_data_len; }
  $clear(): void { zeroArr(this.DataDir, "mem", 1024, null); this.UsedShmemSegID = 0; this.UsedShmemSegAddr = null; this.ActiveInjectionPoints = null; this.ProcGlobal = null; this.AuxiliaryProcs = null; this.PreparedXactProcs = null; this.PMSignalState = null; this.ProcSignal = null; this.PostmasterPid = 0; this.PgStartTime = 0n; this.PgReloadTime = 0n; this.first_syslogger_file_time = 0; this.redirection_done = false; this.IsBinaryUpgrade = false; this.query_id_enabled = false; this.max_safe_fds = 0; this.MaxBackends = 0; this.num_pmchild_slots = 0; zeroArr(this.postmaster_alive_fds, "i32", 2, null); zeroArr(this.syslogPipe, "i32", 2, null); zeroArr(this.my_exec_path, "mem", 1024, null); zeroArr(this.pkglib_path, "mem", 1024, null); this.MyPMChildSlot = 0; this.timing_tsc_frequency_khz = 0; this.client_sock.$zero(); this.inh_sock = 0; this.startup_data_len = 0; }
  static at(p: BackendParameters, i: number): BackendParameters { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 3368;
  static $layout: Layout = [["DataDir", 0, "mem[]", 1024], ["UsedShmemSegID", 1024, "un64", 0], ["UsedShmemSegAddr", 1032, "ptr", 0], ["ActiveInjectionPoints", 1040, "ptr", 0], ["ProcGlobal", 1048, "ptr", 0], ["AuxiliaryProcs", 1056, "ptr", 0], ["PreparedXactProcs", 1064, "ptr", 0], ["PMSignalState", 1072, "ptr", 0], ["ProcSignal", 1080, "ptr", 0], ["PostmasterPid", 1088, "i32", 0], ["PgStartTime", 1096, "i64", 0], ["PgReloadTime", 1104, "i64", 0], ["first_syslogger_file_time", 1112, "n64", 0], ["redirection_done", 1120, "bool", 0], ["IsBinaryUpgrade", 1121, "bool", 0], ["query_id_enabled", 1122, "bool", 0], ["max_safe_fds", 1124, "i32", 0], ["MaxBackends", 1128, "i32", 0], ["num_pmchild_slots", 1132, "i32", 0], ["postmaster_alive_fds", 1136, "i32[]", 2], ["syslogPipe", 1144, "i32[]", 2], ["my_exec_path", 1152, "mem[]", 1024], ["pkglib_path", 2176, "mem[]", 1024], ["MyPMChildSlot", 3200, "i32", 0], ["timing_tsc_frequency_khz", 3204, "i32", 0], ["client_sock", 3208, "obj", 0, () => ClientSocket], ["inh_sock", 3352, "i32", 0], ["startup_data_len", 3360, "un64", 0], ["startup_data", 3368, "mem[]", -1]];
}

/** Information needed to launch different kinds of child processes. */
export class child_process_kind extends Struct {
  name: Ptr = null;
  main_fn: (a0: any, a1: number) => void = null;
  shmem_attach: boolean = false;
  $copy(s: any): void { this.name = s.name; this.main_fn = s.main_fn; this.shmem_attach = s.shmem_attach; }
  $clear(): void { this.name = null; this.main_fn = null; this.shmem_attach = false; }
  static at(p: child_process_kind, i: number): child_process_kind { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["name", 0, "ptr", 0], ["main_fn", 8, "ptr", 0], ["shmem_attach", 16, "bool", 0]];
}

/** For error reports. */
const $c = 'launch_backend.c';

// Type for a socket that can be inherited to a client process
// Structure contains all variables passed to exec:ed backends
// These are only used by backend processes, but are here because passing
// a socket needs some special handling on Windows. 'client_sock' is an
// explicit argument to postmaster_child_launch, but is stored in
// MyClientSocket in the child process.
// Extra startup data, content depends on the child process.
// EXEC_BACKEND
// Information needed to launch different kinds of child processes.
export const child_process_kinds: child_process_kind[] = structArray(child_process_kind, 18, [{ name: $("unrecognized"), main_fn: null, shmem_attach: false }, { name: $("client backend"), main_fn: BackendMain, shmem_attach: true }, { name: $("dead-end client backend"), main_fn: BackendMain, shmem_attach: true }, { name: $("autovacuum launcher"), main_fn: AutoVacLauncherMain, shmem_attach: true }, { name: $("autovacuum worker"), main_fn: AutoVacWorkerMain, shmem_attach: true }, { name: $("background worker"), main_fn: BackgroundWorkerMain, shmem_attach: true }, { name: $("walsender"), main_fn: null, shmem_attach: true }, { name: $("slotsync worker"), main_fn: ReplSlotSyncWorkerMain, shmem_attach: true }, { name: $("standalone backend"), main_fn: null, shmem_attach: false }, { name: $("archiver"), main_fn: PgArchiverMain, shmem_attach: true }, { name: $("background writer"), main_fn: BackgroundWriterMain, shmem_attach: true }, { name: $("checkpointer"), main_fn: CheckpointerMain, shmem_attach: true }, { name: $("io worker"), main_fn: IoWorkerMain, shmem_attach: true }, { name: $("startup"), main_fn: StartupProcessMain, shmem_attach: true }, { name: $("walreceiver"), main_fn: WalReceiverMain, shmem_attach: true }, { name: $("walsummarizer"), main_fn: WalSummarizerMain, shmem_attach: true }, { name: $("walwriter"), main_fn: WalWriterMain, shmem_attach: true }, { name: $("syslogger"), main_fn: SysLoggerMain, shmem_attach: false }]);

export function PostmasterChildName(child_type: BackendType): Ptr {
  return child_process_kinds[child_type].name;
}

/**
 * Start a new postmaster child process.
 *
 * The child process will be restored to roughly the same state whether
 * EXEC_BACKEND is used or not: it will be attached to shared memory if
 * appropriate, and fds and other resources that we've inherited from
 * postmaster that are not needed in a child process have been closed.
 *
 * 'child_slot' is the PMChildFlags array index reserved for the child
 * process.  'startup_data' is an optional contiguous chunk of data that is
 * passed to the child process.
 */
export function postmaster_child_launch(child_type: BackendType, child_slot: number, startup_data: any, startup_data_len: number, client_sock: ClientSocket): number {
  let pid: number = 0;
  // Capture time Postmaster initiates process creation for logging
  if (child_type === B_BACKEND || child_type === B_WAL_SENDER) {
    startup_data.fork_started = GetCurrentTimestamp();
  }
  pid = internal_forkexec(child_type, child_slot, startup_data, startup_data_len, client_sock);
  // the child process will arrive in SubPostmasterMain
  // !EXEC_BACKEND
  // EXEC_BACKEND
  return pid;
}

// internal_forkexec non-win32 implementation
//
// - writes out backend variables to the parameter file
// - fork():s, and then exec():s the child process

// Use palloc0 to make sure padding bytes are initialized, to prevent
// Valgrind from complaining about writing uninitialized bytes to the
// file.  This isn't performance critical, and the win32 implementation
// initializes the padding bytes to zeros, so do it even when not using
// Valgrind.

// log made by save_backend_variables

// Calculate name for temp file

// Open file

// As in OpenTemporaryFileInTablespace, try to make the temp-file
// directory, ignoring errors.

// Release file

// set up argv properly

// Insert temp file name after --forkchild argument

// Fire off execv in child

// We're already in the child process here, can't return

// Parent returns pid, or -1 on fork failure

// WIN32

// WIN32

/**
 * SubPostmasterMain -- Get the fork/exec'd process into a state equivalent
 *     to what it would be if we'd simply forked on Unix, and then
 *     dispatch to the appropriate place.
 *
 * The first two command line arguments are expected to be "--forkchild=<kind>",
 * where <kind> indicates which process type we are to become, and
 * the name of a variables file that we can read to load data that would
 * have been inherited by fork() on Unix.
 */
export function SubPostmasterMain(argc: number, argv: Arr<Ptr>): never {
  const startup_data = [null] as Arr<any>;
  const startup_data_len = [0];
  let child_kind: Ptr = null;
  let child_type: BackendType = 0;
  let fork_end: TimestampTz = 0n;
  // In EXEC_BACKEND case we will not have inherited these settings
  set_IsPostmasterEnvironment(true);
  set_whereToSendOutput(DestNone);
  // Capture the end of process creation for logging. We don't include the
  // time spent copying data from shared memory and setting up the backend.
  fork_end = GetCurrentTimestamp();
  // Setup essential subsystems (to ensure elog() behaves sanely)
  InitializeGUCOptions();
  // Check we got appropriate args
  if (argc !== 3) {
    throw elog(22, $c, 599, 'SubPostmasterMain')("invalid subpostmaster invocation");
  }
  // Parse the --forkchild argument to find our process type.  We rely with
  // malice aforethought on atoi returning 0 (B_INVALID) on error.
  if (strncmp(argv[1], $("--forkchild="), 12) !== 0) {
    throw elog(22, $c, 606, 'SubPostmasterMain')("invalid subpostmaster invocation (--forkchild argument missing)");
  }
  child_kind = argv[1].$add(12);
  child_type = atoi(child_kind) >>> 0;
  if (child_type <= B_INVALID || child_type > BACKEND_NUM_TYPES - 1) {
    throw elog(21, $c, 610, 'SubPostmasterMain')("unknown child kind %s", child_kind);
  }
  set_MyBackendType(child_type);
  // Read in the variables file
  read_backend_variables(argv[2], startup_data, startup_data_len);
  // Close the postmaster's sockets (as soon as we know them)
  ClosePostmasterPorts(child_type === B_LOGGER);
  // Setup as postmaster child
  InitPostmasterChild();
  // If appropriate, physically re-attach to shared memory segment. We want
  // to do this before going any further to ensure that we can attach at the
  // same address the postmaster used.  On the other hand, if we choose not
  // to re-attach, we may have other cleanup to do.
  //
  // If testing EXEC_BACKEND on Linux, you should run this as root before
  // starting the postmaster:
  //
  // sysctl -w kernel.randomize_va_space=0
  //
  // This prevents using randomized stack and code addresses that cause the
  // child process's memory map to be different from the parent's, making it
  // sometimes impossible to attach to shared memory at the desired address.
  // Return the setting to its old value (usually '1' or '2') when finished.
  if (child_process_kinds[child_type].shmem_attach) {
    PGSharedMemoryReAttach();
  } else {
    PGSharedMemoryNoReAttach();
  }
  // Read in remaining GUC variables
  read_nondefault_variables();
  // Capture and transfer timings that may be needed for log_connections
  if (child_type === B_BACKEND || child_type === B_WAL_SENDER) {
    conn_timing.socket_create = startup_data[0].socket_created;
    conn_timing.fork_start = startup_data[0].fork_started;
    conn_timing.fork_end = fork_end;
  }
  // Check that the data directory looks valid, which will also check the
  // privileges on the data directory and update our umask and file/group
  // variables for creating files later.  Note: this should really be done
  // before we create any files or directories.
  checkDataDir();
  // (re-)read control file, as it contains config. The postmaster will
  // already have read this, but this process doesn't know about that.
  LocalProcessControlFile(false);
  RegisterBuiltinShmemCallbacks();
  // Reload any libraries that were preloaded by the postmaster.  Since we
  // exec'd this process, those libraries didn't come along with us; but we
  // should load them into all child processes to be consistent with the
  // non-EXEC_BACKEND behavior.
  process_shared_preload_libraries();
  // Restore basic shared memory pointers
  if (UsedShmemSegAddr !== null) {
    InitShmemAllocator(PGShmemHeader.of(UsedShmemSegAddr));
    ShmemCallRequestCallbacks();
  }
  // Run the appropriate Main function
  child_process_kinds[child_type].main_fn(startup_data[0], startup_data_len[0]);
  abort(); // main_fn never returns
  throw new Error('unreachable');
}

/** Save critical backend variables into the BackendParameters struct */
export function save_backend_variables(param: BackendParameters, child_slot: number, client_sock: ClientSocket, startup_data: any, startup_data_len: number): boolean {
  if (client_sock) {
    param.client_sock.$set(client_sock);
  } else {
    param.client_sock.$zero();
  }
  if ((param.inh_sock$[0] = client_sock ? client_sock.sock : -1, 1) === 0) {
    return false;
  }
  strlcpy(param.DataDir, DataDir, MAXPGPATH);
  param.MyPMChildSlot = child_slot;
  param.UsedShmemSegID = UsedShmemSegID;
  param.UsedShmemSegAddr = UsedShmemSegAddr;
  param.ActiveInjectionPoints = ActiveInjectionPoints;
  param.ProcGlobal = ProcGlobal;
  param.AuxiliaryProcs = AuxiliaryProcs;
  param.PreparedXactProcs = PreparedXactProcs;
  param.PMSignalState = PMSignalState;
  param.ProcSignal = ProcSignal;
  param.PostmasterPid = PostmasterPid;
  param.PgStartTime = PgStartTime;
  param.PgReloadTime = PgReloadTime;
  param.first_syslogger_file_time = first_syslogger_file_time;
  param.redirection_done = redirection_done;
  param.IsBinaryUpgrade = IsBinaryUpgrade;
  param.query_id_enabled = query_id_enabled;
  param.max_safe_fds = max_safe_fds;
  param.MaxBackends = MaxBackends;
  param.num_pmchild_slots = num_pmchild_slots;
  param.timing_tsc_frequency_khz = timing_tsc_frequency_khz;
  copyNumbers(param.postmaster_alive_fds, 0, postmaster_alive_fds, 0, "i32", 8);
  copyNumbers(param.syslogPipe, 0, syslogPipe, 0, "i32", 8);
  strlcpy(param.my_exec_path, my_exec_path, MAXPGPATH);
  strlcpy(param.pkglib_path, pkglib_path, MAXPGPATH);
  param.startup_data_len = startup_data_len;
  if (startup_data_len > 0) {
    copyAs(param.startup_data, "mem", startup_data, "any", startup_data_len);
  }
  return true;
}

// Non-win32 implementation reads from file

// Open file

// read startup data

// Release file

/** Restore critical backend variables from the BackendParameters struct */
export function restore_backend_variables(param: BackendParameters): void {
  if (param.client_sock.sock !== PGINVALID_SOCKET) {
    set_MyClientSocket(new ClientSocket());
    MyClientSocket.$set(param.client_sock);
    MyClientSocket.sock$[0] = param.inh_sock$[0];
  }
  SetDataDir(param.DataDir);
  set_MyPMChildSlot(param.MyPMChildSlot);
  set_UsedShmemSegID(param.UsedShmemSegID);
  set_UsedShmemSegAddr(param.UsedShmemSegAddr);
  set_ActiveInjectionPoints(param.ActiveInjectionPoints);
  set_ProcGlobal(param.ProcGlobal);
  set_AuxiliaryProcs(param.AuxiliaryProcs);
  set_PreparedXactProcs(param.PreparedXactProcs);
  set_PMSignalState(param.PMSignalState);
  set_ProcSignal(param.ProcSignal);
  set_PostmasterPid(param.PostmasterPid);
  set_PgStartTime(param.PgStartTime);
  set_PgReloadTime(param.PgReloadTime);
  set_first_syslogger_file_time(param.first_syslogger_file_time);
  set_redirection_done(param.redirection_done);
  set_IsBinaryUpgrade(param.IsBinaryUpgrade);
  set_query_id_enabled(param.query_id_enabled);
  set_max_safe_fds_var(param.max_safe_fds);
  set_MaxBackends(param.MaxBackends);
  set_num_pmchild_slots(param.num_pmchild_slots);
  set_timing_tsc_frequency_khz(param.timing_tsc_frequency_khz);
  // Re-run logic usually done by assign_timing_clock_source
  pg_initialize_timing();
  pg_set_timing_clock_source(timing_clock_source >>> 0);
  copyNumbers(postmaster_alive_fds, 0, param.postmaster_alive_fds, 0, "i32", 8);
  copyNumbers(syslogPipe, 0, param.syslogPipe, 0, "i32", 8);
  strlcpy(my_exec_path, param.my_exec_path, MAXPGPATH);
  strlcpy(pkglib_path, param.pkglib_path, MAXPGPATH);
  // We need to restore fd.c's counts of externally-opened FDs; to avoid
  // confusion, be sure to do this after restoring max_safe_fds.  (Note:
  // BackendInitialize will handle this for (*client_sock)->sock.)
  if (postmaster_alive_fds[0] >= 0) {
    ReserveExternalFD();
  }
  if (postmaster_alive_fds[1] >= 0) {
    ReserveExternalFD();
  }
}

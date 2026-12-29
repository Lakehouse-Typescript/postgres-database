// postmaster.c
//   This program acts as a clearing house for requests to the
//   POSTGRES system.  Frontend programs connect to the Postmaster,
//   and postmaster forks a new backend process to handle the
//   connection.
//
//   The postmaster also manages system-wide operations such as
//   startup and shutdown. The postmaster itself doesn't do those
//   operations, mind you --- it just forks off a subprocess to do them
//   at the right times.  It also takes care of resetting the system
//   if a backend crashes.
//
//   The postmaster process creates the shared memory and semaphore
//   pools during startup, but as a rule does not touch them itself.
//   In particular, it is not a member of the PGPROC array of backends
//   and so it cannot participate in lock-manager operations.  Keeping
//   the postmaster away from shared memory operations makes it simpler
//   and more reliable.  The postmaster is almost always able to recover
//   from crashes of individual backends by resetting shared memory;
//   if it did much with shared memory then it would be prone to crashing
//   along with the backends.
//
//   When a request message is received, we now fork() immediately.
//   The child process performs authentication of the request, and
//   then becomes a backend if successful.  This allows the auth code
//   to be written in a simple single-threaded style (as opposed to the
//   crufty "poor man's multitasking" code that used to be needed).
//   More importantly, it ensures that blockages in non-multithreaded
//   libraries like SSL or PAM cannot cause denial of service to other
//   clients.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/postmaster/postmaster.c
//
// NOTES
//
// Initialization:
//   The Postmaster sets up shared memory data structures
//   for the backends.
//
// Synchronization:
//   The Postmaster shares memory with the backends but should avoid
//   touching shared memory, so as not to become stuck if a crashing
//   backend screws up locks or shared memory.  Likewise, the Postmaster
//   should never block on messages from frontend clients.
//
// Garbage Collection:
//   The Postmaster cleans up after backends if they have an emergency
//   exit and/or core dump.
//
// Error Reporting:
//   Use write_stderr() only for reporting "interactive" errors
//   (essentially, bogus arguments on the command line).  Once the
//   postmaster is launched, use ereport().
import { EnableHotStandby, InitializeWalConsistencyChecking, LocalProcessControlFile, XLogArchiveMode, wal_level } from '../access/transam/xlog.ts';
import { CheckPromoteSignal, RemovePromoteSignalFiles, set_reachedConsistency } from '../access/transam/xlogrecovery.ts';
import { secure_destroy, secure_initialize } from '../libpq/be-secure.ts';
import { load_hba, load_ident } from '../libpq/hba.ts';
import { AcceptConnection, ListenServerPort, RemoveSocketFiles, TouchSocketFiles } from '../libpq/pqcomm.ts';
import { BlockSig, UnBlockSig, pqinitmask } from '../libpq/pqsignal.ts';
import { parse_dispatch_option, progname } from '../main/main.ts';
import { list_free, list_free_deep } from '../nodes/list.ts';
import { AutoVacWorkerFailed, AutoVacuumingActive, autovac_init } from './autovacuum.ts';
import { BackgroundWorkerList, BackgroundWorkerStateChange, BackgroundWorkerStopNotifications, ForgetBackgroundWorker, ForgetUnstartedBackgroundWorkers, ReportBackgroundWorkerExit, ReportBackgroundWorkerPID, ResetBackgroundWorkerCrashTimes } from './bgworker.ts';
import { PostmasterChildName, postmaster_child_launch } from './launch_backend.ts';
import { PgArchCanRestart } from './pgarch.ts';
import { ActiveChildList, AllocDeadEndChild, AssignPostmasterChildSlot, FindPostmasterChildByPid, InitPostmasterChildSlots, ReleasePostmasterChildSlot } from './pmchild.ts';
import { CheckLogrotateSignal, Logging_collector, RemoveLogrotateSignalFiles, SysLogger_Start, syslogPipe } from './syslogger.ts';
import { summarize_wal } from './walsummarizer.ts';
import { ApplyLauncherRegister } from '../replication/logical/launcher.ts';
import { SlotSyncWorkerCanRestart, ValidateSlotSyncParams, sync_replication_slots } from '../replication/logical/slotsync.ts';
import { max_wal_senders } from '../replication/walsender.ts';
import { io_max_workers, io_min_workers, io_worker_launch_interval, pgaio_worker_pm_clear_grow_signal_sent, pgaio_worker_pm_test_grow, pgaio_worker_pm_test_grow_signal_sent, pgaio_workers_enabled } from '../storage/aio/method_worker.ts';
import { AllocateDir, AllocateFile, FreeDir, FreeFile, ReleaseExternalFD, RemovePgTempFiles, RemovePgTempFilesInDir, ReserveExternalFD, set_max_safe_fds } from '../storage/file/fd.ts';
import { on_proc_exit, proc_exit, shmem_exit } from '../storage/ipc/ipc.ts';
import { CreateSharedMemoryAndSemaphores, InitializeShmemGUCs, RegisterBuiltinShmemCallbacks } from '../storage/ipc/ipci.ts';
import { ResetLatch, SetLatch } from '../storage/ipc/latch.ts';
import { CheckPostmasterSignal, IsPostmasterChildWalSender, SetQuitSignalReason } from '../storage/ipc/pmsignal.ts';
import { ResetShmemAllocator, ShmemCallRequestCallbacks } from '../storage/ipc/shmem.ts';
import { AddWaitEventToSet, CreateWaitEventSet, FreeWaitEventSet, FreeWaitEventSetAfterFork, InitializeWaitEventSupport, WaitEventSetWait } from '../storage/ipc/waiteventset.ts';
import { get_stats_option_name, set_debug_options, set_plan_disabling_options, set_whereToSendOutput } from '../tcop/postgres.ts';
import { pgstat_get_crashed_backend_activity } from '../utils/activity/backend_status.ts';
import { CheckDateTokenTables } from '../utils/adt/datetime.ts';
import { GetCurrentTimestamp, TimestampDifferenceExceeds, TimestampDifferenceMilliseconds, set_PgStartTime, timestamptz_to_time_t } from '../utils/adt/timestamp.ts';
import { SplitDirectoriesString, SplitGUCList } from '../utils/adt/varlena.ts';
import { Log_destination, Log_destination_string, errcode, errcode_for_file_access, errcode_for_socket_access, errdetail, errhint, errmsg, errmsg_internal, message_level_is_interesting, write_stderr } from '../utils/error/elog.ts';
import { DataDir, IsBinaryUpgrade, MaxConnections, MyLatch, MyProcPid, MyStartTimestamp, my_exec_path, pkglib_path, postgres_exec_path, set_IsBinaryUpgrade, set_IsPostmasterEnvironment, set_MyStartTime, set_MyStartTimestamp, set_PostmasterPid } from '../utils/init/globals.ts';
import { AddToDataDirLockFile, ChangeToDataDir, CreateDataDirLockFile, GetBackendTypeDesc, InitProcessLocalLatch, RecheckDataDirLockFile, TouchSocketLockFiles, checkDataDir, process_shared_preload_libraries, process_shmem_requests } from '../utils/init/miscinit.ts';
import { InitializeFastPathLocks, InitializeMaxBackends } from '../utils/init/postinit.ts';
import { GetConfigOption, GetConfigOptionFlags, InitializeGUCOptions, ParseLongOption, SelectConfigFiles, SetConfigOption, write_nondefault_variables } from '../utils/misc/guc.ts';
import { ProcessConfigFile } from '../utils/misc/guc-file.ts';
import { HbaFileName, IdentFileName, external_pid_file } from '../utils/misc/guc_tables.ts';
import { PostmasterContext, TopMemoryContext, pstrdup, set_PostmasterContext } from '../utils/mmgr/mcxt.ts';
import { pg_global_prng_state, pg_prng_seed, pg_prng_seed_check, pg_prng_uint32 } from '../../common/pg_prng.ts';
import { appendStringInfo, appendStringInfoString, initStringInfo } from '../../common/stringinfo.ts';
import { ARCHIVE_MODE_ALWAYS, ARCHIVE_MODE_OFF, WAL_LEVEL_MINIMAL } from '../../include/access/xlog.ts';
import { STATUS_ERROR, STATUS_OK } from '../../include/c.ts';
import { PG_MODE_MASK_OWNER } from '../../include/common/file_perm.ts';
import { pg_prng_state } from '../../include/common/pg_prng.ts';
import { SECS_PER_MINUTE, TIMESTAMP_MINUS_INFINITY } from '../../include/datatype/timestamp.ts';
import { dlist_iter, dlist_mutable_iter } from '../../include/lib/ilist.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { ClientSocket } from '../../include/libpq/libpq-be.ts';
import { BACKEND_NUM_TYPES, B_ARCHIVER, B_AUTOVAC_LAUNCHER, B_AUTOVAC_WORKER, B_BACKEND, B_BG_WORKER, B_BG_WRITER, B_CHECKPOINTER, B_DEAD_END_BACKEND, B_IO_WORKER, B_LOGGER, B_SLOTSYNC_WORKER, B_STARTUP, B_WAL_RECEIVER, B_WAL_SENDER, B_WAL_SUMMARIZER, B_WAL_WRITER } from '../../include/miscadmin.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { DEF_PGPORT } from '../../include/pg_config.ts';
import { MAXPGPATH } from '../../include/pg_config_manual.ts';
import { PGINVALID_SOCKET } from '../../include/port.ts';
import { pg_getopt_ctx } from '../../include/port/pg_getopt_ctx.ts';
import { BGW_NEVER_RESTART, BackgroundWorker, BgWorkerStart_ConsistentState, BgWorkerStart_PostmasterStart, BgWorkerStart_RecoveryFinished } from '../../include/postmaster/bgworker.ts';
import { RegisteredBgWorker } from '../../include/postmaster/bgworker_internals.ts';
import { DISPATCH_POSTMASTER, PMChild, POSTMASTER_FD_OWN, POSTMASTER_FD_WATCH } from '../../include/postmaster/postmaster.ts';
import { PMQUIT_FOR_CRASH, PMQUIT_FOR_STOP, PMSIGNAL_ADVANCE_STATE_MACHINE, PMSIGNAL_BACKGROUND_WORKER_CHANGE, PMSIGNAL_BEGIN_HOT_STANDBY, PMSIGNAL_IO_WORKER_GROW, PMSIGNAL_RECOVERY_CONSISTENT, PMSIGNAL_RECOVERY_STARTED, PMSIGNAL_ROTATE_LOGFILE, PMSIGNAL_START_AUTOVAC_LAUNCHER, PMSIGNAL_START_AUTOVAC_WORKER, PMSIGNAL_START_WALRECEIVER, PMSIGNAL_XLOG_IS_SHUTDOWN } from '../../include/storage/pmsignal.ts';
import { MAX_IO_WORKERS } from '../../include/storage/proc.ts';
import { WL_LATCH_SET, WL_SOCKET_ACCEPT, WaitEvent } from '../../include/storage/waiteventset.ts';
import { AF_UNIX, AF_UNSPEC, EINTR, ENOENT, F_SETFL, O_NONBLOCK, SIGABRT, SIGALRM, SIGCHLD, SIGHUP, SIGINT, SIGKILL, SIGPIPE, SIGQUIT, SIGTERM, SIGTTIN, SIGTTOU, SIGUSR1, SIGUSR2, SIGXFSZ, SIG_SETMASK, S_IRGRP, S_IROTH, S_IRUSR, S_IWUSR, WNOHANG } from '../../include/system.ts';
import { BackendStartupData, CAC_NOTHOTSTANDBY, CAC_OK, CAC_RECOVERY, CAC_SHUTDOWN, CAC_STARTUP, CAC_TOOMANY } from '../../include/tcop/backend_startup.ts';
import { DestNone } from '../../include/tcop/dest.ts';
import { DEBUG1, DEBUG2, DEBUG3, LOG, LOG_DESTINATION_STDERR } from '../../include/utils/elog.ts';
import { GUC_RUNTIME_COMPUTED, PGC_POSTMASTER, PGC_SIGHUP, PGC_SUSET, PGC_S_ARGV, PGC_S_OVERRIDE } from '../../include/utils/guc.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { LOCK_FILE_LINE_LISTEN_ADDR, LOCK_FILE_LINE_PM_STATUS, LOCK_FILE_LINE_SOCKET_DIR } from '../../include/utils/pidfile.ts';
import { get_pkglib_path } from '../../port/path.ts';
import { pg_getopt_next, pg_getopt_start } from '../../port/pg_getopt_ctx.ts';
import { pg_strsignal } from '../../port/pgstrsignal.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocArray, containerOf, elemAt, firstOf, globalRef, intPtr, newArray, newBytes, numbers, samePtr, struct, subArr, toInt8 } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { chmod, close, fcntl, pg_set_noblock, pipe, send, umask, unlink } from '../../runtime/io.ts';
import { atoi, errno, set_errno, strcmp, strdup, strlen } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../runtime/memory.ts';
import { pg_snprintf, pg_strerror } from '../../runtime/printf.ts';
import { abort, kill, pqsignal_be, sigprocmask, waitpid } from '../../runtime/process.ts';
import { fclose, fopen, fputs, pg_fprintf, puts } from '../../runtime/stdio.ts';
import { environ, find_my_exec, find_other_exec, pg_initialize_timing, pg_strong_random, srandom, time } from '../../runtime/sys.ts';
import type { WaitEventSet } from '../storage/ipc/waiteventset.ts';
import type { pg_signal_info } from '../../include/c.ts';
import type { TimestampTz } from '../../include/datatype/timestamp.ts';
import type { BackendType } from '../../include/miscadmin.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { pgsocket } from '../../include/port.ts';
import type { BgWorkerStartTime } from '../../include/postmaster/bgworker.ts';
import type { QuitSignalReason } from '../../include/storage/pmsignal.ts';
import type { DIR } from '../../include/system.ts';
import type { CAC_state } from '../../include/tcop/backend_startup.ts';
import type { FILE } from '../../runtime/stdio.ts';

export const NoShutdown = 0;
export const MAXLISTEN = 64;
export const ImmediateShutdown = 3;
export const SIGKILL_CHILDREN_AFTER_SECS = 5;
export const SmartShutdown = 1;
export const FastShutdown = 2;
export const MAX_BGWORKERS_TO_LAUNCH = 100;

/** Startup process's status */

export const STARTUP_NOT_RUNNING: number = 0;
export const STARTUP_RUNNING: number = 1;
export const STARTUP_SIGNALED: number = 2;
export const STARTUP_CRASHED: number = 3;

/**
 * We use a simple state machine to control startup, shutdown, and
 * crash recovery (which is rather like shutdown followed by startup).
 *
 * After doing all the postmaster initialization work, we enter PM_STARTUP
 * state and the startup process is launched. The startup process begins by
 * reading the control file and other preliminary initialization steps.
 * In a normal startup, or after crash recovery, the startup process exits
 * with exit code 0 and we switch to PM_RUN state.  However, archive recovery
 * is handled specially since it takes much longer and we would like to support
 * hot standby during archive recovery.
 *
 * When the startup process is ready to start archive recovery, it signals the
 * postmaster, and we switch to PM_RECOVERY state. The background writer and
 * checkpointer are already running (as these are launched during PM_STARTUP),
 * and the startup process continues applying WAL.  If Hot Standby is enabled,
 * then, after reaching a consistent point in WAL redo, startup process
 * signals us again, and we switch to PM_HOT_STANDBY state and begin accepting
 * connections to perform read-only queries.  When archive recovery is
 * finished, the startup process exits with exit code 0 and we switch to
 * PM_RUN state.
 *
 * Normal child backends can only be launched when we are in PM_RUN or
 * PM_HOT_STANDBY state.  (connsAllowed can also restrict launching.)
 * In other states we handle connection requests by launching "dead-end"
 * child processes, which will simply send the client an error message and
 * quit.  (We track these in the ActiveChildList so that we can know when they
 * are all gone; this is important because they're still connected to shared
 * memory, and would interfere with an attempt to destroy the shmem segment,
 * possibly leading to SHMALL failure when we try to make a new one.)
 * In PM_WAIT_DEAD_END state we are waiting for all the dead-end children
 * to drain out of the system, and therefore stop accepting connection
 * requests at all until the last existing child has quit (which hopefully
 * will not be very long).
 *
 * Notice that this state variable does not distinguish *why* we entered
 * states later than PM_RUN --- Shutdown and FatalError must be consulted
 * to find that out.  FatalError is never true in PM_RECOVERY, PM_HOT_STANDBY,
 * or PM_RUN states, nor in PM_WAIT_XLOG_SHUTDOWN states (because we don't
 * enter those states when trying to recover from a crash).  It can be true in
 * PM_STARTUP state, because we don't clear it until we've successfully
 * started WAL redo.
 */

export const PM_INIT: number = 0;
export const PM_STARTUP: number = 1;
export const PM_RECOVERY: number = 2;
export const PM_HOT_STANDBY: number = 3;
export const PM_RUN: number = 4;
export const PM_STOP_BACKENDS: number = 5;
export const PM_WAIT_BACKENDS: number = 6;
export const PM_WAIT_XLOG_SHUTDOWN: number = 7;
export const PM_WAIT_XLOG_ARCHIVAL: number = 8;
export const PM_WAIT_IO_WORKERS: number = 9;
export const PM_WAIT_CHECKPOINTER: number = 10;
export const PM_WAIT_DEAD_END: number = 11;
export const PM_NO_CHILDREN: number = 12;

export type StartupStatusEnum = number;

export type PMState = number;

/**
 * CountChildren and SignalChildren take a bitmask argument to represent
 * BackendTypes to count or signal.  Define a separate type and functions to
 * work with the bitmasks, to avoid accidentally passing a plain BackendType
 * in place of a bitmask or vice versa.
 */
export class BackendTypeMask extends Struct {
  mask: number = 0;
  $copy(s: any): void { this.mask = s.mask; }
  $clear(): void { this.mask = 0; }
  static at(p: BackendTypeMask, i: number): BackendTypeMask { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["mask", 0, "u32", 0]];
}

/** For error reports. */
const $c = 'postmaster.c';

// CountChildren and SignalChildren take a bitmask argument to represent
// BackendTypes to count or signal.  Define a separate type and functions to
// work with the bitmasks, to avoid accidentally passing a plain BackendType
// in place of a bitmask or vice versa.
export const BTYPE_MASK_ALL: BackendTypeMask = struct(BackendTypeMask, { mask: 262143 });
export const BTYPE_MASK_NONE: BackendTypeMask = struct(BackendTypeMask, { mask: 0 });

export function btmask(t: BackendType): BackendTypeMask {
  const mask = new BackendTypeMask();
  mask.mask = 1 << t >>> 0;
  return mask;
}

export function btmask_add_n(mask: BackendTypeMask, nargs: number, t: Arr<BackendType>): BackendTypeMask {
  for (let i: number = 0; i < nargs; i++) {
    mask.mask = (mask.mask | 1 << t[i] >>> 0) >>> 0;
  }
  return mask.$clone();
}

export function btmask_del(mask: BackendTypeMask, t: BackendType): BackendTypeMask {
  mask.mask = (mask.mask & ~(1 << t) >>> 0) >>> 0;
  return mask.$clone();
}

export function btmask_all_except_n(nargs: number, t: Arr<BackendType>): BackendTypeMask {
  let mask = BTYPE_MASK_ALL.$clone();
  for (let i: number = 0; i < nargs; i++) {
    mask.$set(btmask_del(mask.$clone(), t[i]));
  }
  return mask;
}

export function btmask_contains(mask: BackendTypeMask, t: BackendType): boolean {
  return (mask.mask & 1 << t >>> 0) >>> 0 !== 0;
}

export let MyBgworkerEntry: BackgroundWorker = null;
export function set_MyBgworkerEntry(v: BackgroundWorker): BackgroundWorker { return (MyBgworkerEntry = v); }

// The socket number we are listening for connections on
export let PostPortNumber: number = DEF_PGPORT;
export function set_PostPortNumber(v: number): number { return (PostPortNumber = v); }

// The directory names for Unix socket(s)
export let Unix_socket_directories: Ptr = null;
export function set_Unix_socket_directories(v: Ptr): Ptr { return (Unix_socket_directories = v); }

// The TCP listen address(es)
export let ListenAddresses: Ptr = null;
export function set_ListenAddresses(v: Ptr): Ptr { return (ListenAddresses = v); }

// SuperuserReservedConnections is the number of backends reserved for
// superuser use, and ReservedConnections is the number of backends reserved
// for use by roles with privileges of the pg_use_reserved_connections
// predefined role.  These are taken out of the pool of MaxConnections backend
// slots, so the number of backend slots available for roles that are neither
// superuser nor have privileges of pg_use_reserved_connections is
// (MaxConnections - SuperuserReservedConnections - ReservedConnections).
//
// If the number of remaining slots is less than or equal to
// SuperuserReservedConnections, only superusers can make new connections.  If
// the number of remaining slots is greater than SuperuserReservedConnections
// but less than or equal to
// (SuperuserReservedConnections + ReservedConnections), only superusers and
// roles with privileges of pg_use_reserved_connections can make new
// connections.  Note that pre-existing superuser and
// pg_use_reserved_connections connections don't count against the limits.
export let SuperuserReservedConnections: number = 0;
export function set_SuperuserReservedConnections(v: number): number { return (SuperuserReservedConnections = v); }

export let ReservedConnections: number = 0;
export function set_ReservedConnections(v: number): number { return (ReservedConnections = v); }

// The socket(s) we're listening to.
export let NumListenSockets: number = 0;
export function set_NumListenSockets(v: number): number { return (NumListenSockets = v); }

export let ListenSockets: Arr<pgsocket> = null;
export function set_ListenSockets(v: Arr<pgsocket>): Arr<pgsocket> { return (ListenSockets = v); }

// still more option variables
export let EnableSSL: boolean = false;
export function set_EnableSSL(v: boolean): boolean { return (EnableSSL = v); }

export let PreAuthDelay: number = 0;
export function set_PreAuthDelay(v: number): number { return (PreAuthDelay = v); }

export let AuthenticationTimeout: number = 60;
export function set_AuthenticationTimeout(v: number): number { return (AuthenticationTimeout = v); }

export let log_hostname: boolean = false; // for ps display and logging
export function set_log_hostname(v: boolean): boolean { return (log_hostname = v); }

export let enable_bonjour: boolean = false;
export function set_enable_bonjour(v: boolean): boolean { return (enable_bonjour = v); }

export let bonjour_name: Ptr = null;
export function set_bonjour_name(v: Ptr): Ptr { return (bonjour_name = v); }

export let restart_after_crash: boolean = true;
export function set_restart_after_crash(v: boolean): boolean { return (restart_after_crash = v); }

export let remove_temp_files_after_crash: boolean = true;
export function set_remove_temp_files_after_crash(v: boolean): boolean { return (remove_temp_files_after_crash = v); }

// When terminating child processes after fatal errors, like a crash of a
// child process, we normally send SIGQUIT -- and most other comments in this
// file are written on the assumption that we do -- but developers might
// prefer to use SIGABRT to collect per-child core dumps.
export let send_abort_for_crash: boolean = false;
export function set_send_abort_for_crash(v: boolean): boolean { return (send_abort_for_crash = v); }

export let send_abort_for_kill: boolean = false;
export function set_send_abort_for_kill(v: boolean): boolean { return (send_abort_for_kill = v); }

// special child processes; NULL when not running
export let StartupPMChild: PMChild = null;
export function set_StartupPMChild(v: PMChild): PMChild { return (StartupPMChild = v); }

export let BgWriterPMChild: PMChild = null;
export function set_BgWriterPMChild(v: PMChild): PMChild { return (BgWriterPMChild = v); }

export let CheckpointerPMChild: PMChild = null;
export function set_CheckpointerPMChild(v: PMChild): PMChild { return (CheckpointerPMChild = v); }

export let WalWriterPMChild: PMChild = null;
export function set_WalWriterPMChild(v: PMChild): PMChild { return (WalWriterPMChild = v); }

export let WalReceiverPMChild: PMChild = null;
export function set_WalReceiverPMChild(v: PMChild): PMChild { return (WalReceiverPMChild = v); }

export let WalSummarizerPMChild: PMChild = null;
export function set_WalSummarizerPMChild(v: PMChild): PMChild { return (WalSummarizerPMChild = v); }

export let AutoVacLauncherPMChild: PMChild = null;
export function set_AutoVacLauncherPMChild(v: PMChild): PMChild { return (AutoVacLauncherPMChild = v); }

export let PgArchPMChild: PMChild = null;
export function set_PgArchPMChild(v: PMChild): PMChild { return (PgArchPMChild = v); }

export let SysLoggerPMChild: PMChild = null;
export function set_SysLoggerPMChild(v: PMChild): PMChild { return (SysLoggerPMChild = v); }

export let SlotSyncWorkerPMChild: PMChild = null;
export function set_SlotSyncWorkerPMChild(v: PMChild): PMChild { return (SlotSyncWorkerPMChild = v); }

// Startup process's status
// we sent it a SIGQUIT or SIGKILL
export let StartupStatus: number = STARTUP_NOT_RUNNING;
export function set_StartupStatus(v: number): number { return (StartupStatus = v); }

// Startup/shutdown state
export let Shutdown: number = NoShutdown;
export function set_Shutdown(v: number): number { return (Shutdown = v); }

export let FatalError: boolean = false; // T if recovering from backend crash
export function set_FatalError(v: boolean): boolean { return (FatalError = v); }

// We use a simple state machine to control startup, shutdown, and
// crash recovery (which is rather like shutdown followed by startup).
//
// After doing all the postmaster initialization work, we enter PM_STARTUP
// state and the startup process is launched. The startup process begins by
// reading the control file and other preliminary initialization steps.
// In a normal startup, or after crash recovery, the startup process exits
// with exit code 0 and we switch to PM_RUN state.  However, archive recovery
// is handled specially since it takes much longer and we would like to support
// hot standby during archive recovery.
//
// When the startup process is ready to start archive recovery, it signals the
// postmaster, and we switch to PM_RECOVERY state. The background writer and
// checkpointer are already running (as these are launched during PM_STARTUP),
// and the startup process continues applying WAL.  If Hot Standby is enabled,
// then, after reaching a consistent point in WAL redo, startup process
// signals us again, and we switch to PM_HOT_STANDBY state and begin accepting
// connections to perform read-only queries.  When archive recovery is
// finished, the startup process exits with exit code 0 and we switch to
// PM_RUN state.
//
// Normal child backends can only be launched when we are in PM_RUN or
// PM_HOT_STANDBY state.  (connsAllowed can also restrict launching.)
// In other states we handle connection requests by launching "dead-end"
// child processes, which will simply send the client an error message and
// quit.  (We track these in the ActiveChildList so that we can know when they
// are all gone; this is important because they're still connected to shared
// memory, and would interfere with an attempt to destroy the shmem segment,
// possibly leading to SHMALL failure when we try to make a new one.)
// In PM_WAIT_DEAD_END state we are waiting for all the dead-end children
// to drain out of the system, and therefore stop accepting connection
// requests at all until the last existing child has quit (which hopefully
// will not be very long).
//
// Notice that this state variable does not distinguish *why* we entered
// states later than PM_RUN --- Shutdown and FatalError must be consulted
// to find that out.  FatalError is never true in PM_RECOVERY, PM_HOT_STANDBY,
// or PM_RUN states, nor in PM_WAIT_XLOG_SHUTDOWN states (because we don't
// enter those states when trying to recover from a crash).  It can be true in
// PM_STARTUP state, because we don't clear it until we've successfully
// started WAL redo.
// postmaster starting
// waiting for startup subprocess
// in archive recovery mode
// in hot standby mode
// normal "database is alive" state
// need to stop remaining backends
// waiting for live backends to exit
// waiting for checkpointer to do shutdown
// ckpt
// waiting for archiver and walsenders to
// finish
// waiting for io workers to exit
// waiting for checkpointer to shut down
// waiting for dead-end children to exit
// all important children have exited
export let pmState: number = PM_INIT;
export function set_pmState(v: number): number { return (pmState = v); }

// While performing a "smart shutdown", we restrict new connections but stay
// in PM_RUN or PM_HOT_STANDBY state until all the client backends are gone.
// connsAllowed is a sub-state indicator showing the active restriction.
// It is of no interest unless pmState is PM_RUN or PM_HOT_STANDBY.
export let connsAllowed: boolean = true;
export function set_connsAllowed(v: boolean): boolean { return (connsAllowed = v); }

// Start time of SIGKILL timeout during immediate shutdown or child crash
// Zero means timeout is not running
export let AbortStartTime: number = 0;
export function set_AbortStartTime(v: number): number { return (AbortStartTime = v); }

// Length of said timeout
export let ClientAuthInProgress: boolean = false;
export function set_ClientAuthInProgress(v: boolean): boolean { return (ClientAuthInProgress = v); }

// T during new-client
// authentication
export let redirection_done: boolean = false; // stderr redirected for syslogger?
export function set_redirection_done(v: boolean): boolean { return (redirection_done = v); }

// received START_AUTOVAC_LAUNCHER signal
export let start_autovac_launcher: boolean = false;
export function set_start_autovac_launcher(v: boolean): boolean { return (start_autovac_launcher = v); }

// the launcher needs to be signaled to communicate some condition
export let avlauncher_needs_signal: boolean = false;
export function set_avlauncher_needs_signal(v: boolean): boolean { return (avlauncher_needs_signal = v); }

// received START_WALRECEIVER signal
export let WalReceiverRequested: boolean = false;
export function set_WalReceiverRequested(v: boolean): boolean { return (WalReceiverRequested = v); }

// set when there's a worker that needs to be started up
export let StartWorkerNeeded: boolean = true;
export function set_StartWorkerNeeded(v: boolean): boolean { return (StartWorkerNeeded = v); }

export let HaveCrashedWorker: boolean = false;
export function set_HaveCrashedWorker(v: boolean): boolean { return (HaveCrashedWorker = v); }

// set when signals arrive
export let pending_pm_pmsignal: number = 0;
export function set_pending_pm_pmsignal(v: number): number { return (pending_pm_pmsignal = v); }

export let pending_pm_child_exit: number = 0;
export function set_pending_pm_child_exit(v: number): number { return (pending_pm_child_exit = v); }

export let pending_pm_reload_request: number = 0;
export function set_pending_pm_reload_request(v: number): number { return (pending_pm_reload_request = v); }

export let pending_pm_shutdown_request: number = 0;
export function set_pending_pm_shutdown_request(v: number): number { return (pending_pm_shutdown_request = v); }

export let pending_pm_fast_shutdown_request: number = 0;
export function set_pending_pm_fast_shutdown_request(v: number): number { return (pending_pm_fast_shutdown_request = v); }

export let pending_pm_immediate_shutdown_request: number = 0;
export function set_pending_pm_immediate_shutdown_request(v: number): number { return (pending_pm_immediate_shutdown_request = v); }

// event multiplexing object
export let pm_wait_set: WaitEventSet = null;
export function set_pm_wait_set(v: WaitEventSet): WaitEventSet { return (pm_wait_set = v); }

// Set when and if SSL has been initialized properly
export let LoadedSSL: boolean = false;
export function set_LoadedSSL(v: boolean): boolean { return (LoadedSSL = v); }

// State for IO worker management.
export let io_worker_launch_next_time: TimestampTz = 0n;
export function set_io_worker_launch_next_time(v: TimestampTz): TimestampTz { return (io_worker_launch_next_time = v); }

export let io_worker_count: number = 0;
export function set_io_worker_count(v: number): number { return (io_worker_count = v); }

export const io_worker_children: Arr<PMChild> = newArray(32, null);

// postmaster.c - function prototypes
// WIN32
// Macros to check exit status of a child process
// File descriptors for pipe used to monitor if postmaster is alive.
// First is POSTMASTER_FD_WATCH, second is POSTMASTER_FD_OWN.
export const postmaster_alive_fds: Arr<number> = new Int32Array([-1, -1]);

/** Postmaster main entry point */
export function PostmasterMain(argc: number, argv: Arr<Ptr>): never {
  let opt: number = 0;
  let status: number = 0;
  let userDoption: Ptr = null;
  let listen_addr_saved: boolean = false;
  let output_config_variable: Ptr = null;
  InitProcessGlobals();
  set_PostmasterPid(MyProcPid);
  set_IsPostmasterEnvironment(true);
  // Start our win32 signal implementation
  // We should not be creating any files or directories before we check the
  // data directory (see checkDataDir()), but just in case set the umask to
  // the most restrictive (owner-only) permissions.
  //
  // checkDataDir() will reset the umask based on the data directory
  // permissions.
  umask(PG_MODE_MASK_OWNER);
  // By default, palloc() requests in the postmaster will be allocated in
  // the PostmasterContext, which is space that can be recycled by backends.
  // Allocated data that needs to be available to backends should be
  // allocated in TopMemoryContext.
  set_PostmasterContext(AllocSetContextCreateInternal(TopMemoryContext, $("Postmaster"), 0, 8192, 8388608));
  MemoryContextSwitchTo(PostmasterContext);
  // Initialize paths to installation files
  getInstallationPaths(argv[0]);
  // Set up signal handlers for the postmaster process.
  //
  // CAUTION: when changing this list, check for side-effects on the signal
  // handling setup of child processes.  See tcop/postgres.c,
  // bootstrap/bootstrap.c, postmaster/bgwriter.c, postmaster/walwriter.c,
  // postmaster/autovacuum.c, postmaster/pgarch.c, postmaster/syslogger.c,
  // postmaster/bgworker.c and postmaster/checkpointer.c.
  pqinitmask();
  sigprocmask(SIG_SETMASK, BlockSig, null);
  pqsignal_be(SIGHUP, handle_pm_reload_request_signal);
  pqsignal_be(SIGINT, handle_pm_shutdown_request_signal);
  pqsignal_be(SIGQUIT, handle_pm_shutdown_request_signal);
  pqsignal_be(SIGTERM, handle_pm_shutdown_request_signal);
  pqsignal_be(SIGALRM, intPtr(1) as any as any); // ignored
  pqsignal_be(SIGPIPE, intPtr(1) as any as any); // ignored
  pqsignal_be(SIGUSR1, handle_pm_pmsignal_signal);
  pqsignal_be(SIGUSR2, dummy_handler); // unused, reserve for children
  pqsignal_be(SIGCHLD, handle_pm_child_exit_signal);
  // This may configure SIGURG, depending on platform.
  InitializeWaitEventSupport();
  InitProcessLocalLatch();
  // No other place in Postgres should touch SIGTTIN/SIGTTOU handling.  We
  // ignore those signals in a postmaster environment, so that there is no
  // risk of a child process freezing up due to writing to stderr.  But for
  // a standalone backend, their default handling is reasonable.  Hence, all
  // child processes should just allow the inherited settings to stand.
  pqsignal_be(SIGTTIN, intPtr(1) as any as any); // ignored
  pqsignal_be(SIGTTOU, intPtr(1) as any as any); // ignored
  // ignore SIGXFSZ, so that ulimit violations work like disk full
  pqsignal_be(SIGXFSZ, intPtr(1) as any as any); // ignored
  // Begin accepting signals.
  sigprocmask(SIG_SETMASK, UnBlockSig, null);
  // Options setup
  InitializeGUCOptions();
  const optctx = new pg_getopt_ctx();
  // Parse command-line options.  CAUTION: keep this in sync with
  // tcop/postgres.c (the option sets should not conflict) and with the
  // common help() function in main/main.c.
  pg_getopt_start(optctx, argc, argv, $("B:bC:c:D:d:EeFf:h:ijk:lN:OPp:r:S:sTt:W:-:"));
  optctx.opterr = 1;
  while ((opt = pg_getopt_next(optctx)) !== -1) {
    switch (opt) {
      case 66 /* 'B' */:
        SetConfigOption($("shared_buffers"), optctx.optarg, PGC_POSTMASTER, PGC_S_ARGV);
        break;
      case 98 /* 'b' */:
        // Undocumented flag used for binary upgrades
        set_IsBinaryUpgrade(true);
        break;
      case 67 /* 'C' */:
        output_config_variable = strdup(optctx.optarg);
        break;
      case 45 /* '-' */:
        // Error if the user misplaced a special must-be-first option
        // for dispatching to a subprogram.  parse_dispatch_option()
        // returns DISPATCH_POSTMASTER if it doesn't find a match, so
        // error for anything else.
        if (parse_dispatch_option(optctx.optarg) !== DISPATCH_POSTMASTER) {
          throw ereport(21, $c, 628, 'PostmasterMain')(errcode(16801924), errmsg("--%s must be first argument", optctx.optarg));
        }
      case 99 /* 'c' */:
        {
          const name = [null] as Arr<Ptr>;
          const value = [null] as Arr<Ptr>;
          ParseLongOption(optctx.optarg, name, value);
          if (value[0] === null) {
            if (opt === 45 /* '-' */) {
              throw ereport(21, $c, 642, 'PostmasterMain')(errcode(16801924), errmsg("--%s requires a value", optctx.optarg), errhint("Use --NAME=VALUE for server settings. Try \"postgres --help\" for more information."));
            } else {
              throw ereport(21, $c, 647, 'PostmasterMain')(errcode(16801924), errmsg("-c %s requires a value", optctx.optarg));
            }
          }
          SetConfigOption(name[0], value[0], PGC_POSTMASTER, PGC_S_ARGV);
          pfree(name[0]);
          pfree(value[0]);
          break;
        }
      case 68 /* 'D' */:
        userDoption = strdup(optctx.optarg);
        break;
      case 100 /* 'd' */:
        set_debug_options(atoi(optctx.optarg), PGC_POSTMASTER, PGC_S_ARGV);
        break;
      case 69 /* 'E' */:
        SetConfigOption($("log_statement"), $("all"), PGC_POSTMASTER, PGC_S_ARGV);
        break;
      case 101 /* 'e' */:
        SetConfigOption($("datestyle"), $("euro"), PGC_POSTMASTER, PGC_S_ARGV);
        break;
      case 70 /* 'F' */:
        SetConfigOption($("fsync"), $("false"), PGC_POSTMASTER, PGC_S_ARGV);
        break;
      case 102 /* 'f' */:
        if (!set_plan_disabling_options(optctx.optarg, PGC_POSTMASTER, PGC_S_ARGV)) {
          write_stderr("%s: invalid argument for option -f: \"%s\"\n", progname, optctx.optarg);
          ExitPostmaster(1);
        }
        break;
      case 104 /* 'h' */:
        SetConfigOption($("listen_addresses"), optctx.optarg, PGC_POSTMASTER, PGC_S_ARGV);
        break;
      case 105 /* 'i' */:
        SetConfigOption($("listen_addresses"), $("*"), PGC_POSTMASTER, PGC_S_ARGV);
        break;
      case 106 /* 'j' */:
        // only used by interactive backend
        break;
      case 107 /* 'k' */:
        SetConfigOption($("unix_socket_directories"), optctx.optarg, PGC_POSTMASTER, PGC_S_ARGV);
        break;
      case 108 /* 'l' */:
        SetConfigOption($("ssl"), $("true"), PGC_POSTMASTER, PGC_S_ARGV);
        break;
      case 78 /* 'N' */:
        SetConfigOption($("max_connections"), optctx.optarg, PGC_POSTMASTER, PGC_S_ARGV);
        break;
      case 79 /* 'O' */:
        SetConfigOption($("allow_system_table_mods"), $("true"), PGC_POSTMASTER, PGC_S_ARGV);
        break;
      case 80 /* 'P' */:
        SetConfigOption($("ignore_system_indexes"), $("true"), PGC_POSTMASTER, PGC_S_ARGV);
        break;
      case 112 /* 'p' */:
        SetConfigOption($("port"), optctx.optarg, PGC_POSTMASTER, PGC_S_ARGV);
        break;
      case 114 /* 'r' */:
        // only used by single-user backend
        break;
      case 83 /* 'S' */:
        SetConfigOption($("work_mem"), optctx.optarg, PGC_POSTMASTER, PGC_S_ARGV);
        break;
      case 115 /* 's' */:
        SetConfigOption($("log_statement_stats"), $("true"), PGC_POSTMASTER, PGC_S_ARGV);
        break;
      case 84 /* 'T' */:
        // This option used to be defined as sending SIGSTOP after a
        // backend crash, but sending SIGABRT seems more useful.
        SetConfigOption($("send_abort_for_crash"), $("true"), PGC_POSTMASTER, PGC_S_ARGV);
        break;
      case 116 /* 't' */:
        {
          const tmp: Ptr = get_stats_option_name(optctx.optarg);
          if (tmp) {
            SetConfigOption(tmp, $("true"), PGC_POSTMASTER, PGC_S_ARGV);
          } else {
            write_stderr("%s: invalid argument for option -t: \"%s\"\n", progname, optctx.optarg);
            ExitPostmaster(1);
          }
          break;
        }
      case 87 /* 'W' */:
        SetConfigOption($("post_auth_delay"), optctx.optarg, PGC_POSTMASTER, PGC_S_ARGV);
        break;
      default:
        write_stderr("Try \"%s --help\" for more information.\n", progname);
        ExitPostmaster(1);
    }
  }
  // Postmaster accepts no non-option switch arguments.
  if (optctx.optind < argc) {
    write_stderr("%s: invalid argument: \"%s\"\n", progname, argv[optctx.optind]);
    write_stderr("Try \"%s --help\" for more information.\n", progname);
    ExitPostmaster(1);
  }
  // Locate the proper configuration files and data directory, and read
  // postgresql.conf for the first time.
  if (!SelectConfigFiles(userDoption, progname)) {
    ExitPostmaster(2);
  }
  if (output_config_variable !== null) {
    // If this is a runtime-computed GUC, it hasn't yet been initialized,
    // and the present value is not useful.  However, this is a convenient
    // place to print the value for most GUCs because it is safe to run
    // postmaster startup to this point even if the server is already
    // running.  For the handful of runtime-computed GUCs that we cannot
    // provide meaningful values for yet, we wait until later in
    // postmaster startup to print the value.  We won't be able to use -C
    // on running servers for those GUCs, but using this option now would
    // lead to incorrect results for them.
    const flags: number = GetConfigOptionFlags(output_config_variable, true);
    if ((flags & GUC_RUNTIME_COMPUTED) === 0) {
      // "-C guc" was specified, so print GUC's value and exit.  No
      // extra permission check is needed because the user is reading
      // inside the data dir.
      const config_val: Ptr = GetConfigOption(output_config_variable, false, false);
      puts(config_val ? config_val : $(""));
      ExitPostmaster(0);
    }
    // A runtime-computed GUC will be printed later on.  As we initialize
    // a server startup sequence, silence any log messages that may show
    // up in the output generated.  FATAL and more severe messages are
    // useful to show, even if one would only expect at least PANIC.  LOG
    // entries are hidden.
    SetConfigOption($("log_min_messages"), $("FATAL"), PGC_SUSET, PGC_S_OVERRIDE);
  }
  // Verify that DataDir looks reasonable
  checkDataDir();
  // Check that pg_control exists
  checkControlFile();
  // And switch working directory into it
  ChangeToDataDir();
  // Check for invalid combinations of GUC settings.
  if (SuperuserReservedConnections + ReservedConnections >= MaxConnections) {
    write_stderr("%s: \"superuser_reserved_connections\" (%d) plus \"reserved_connections\" (%d) must be less than \"max_connections\" (%d)\n", progname, SuperuserReservedConnections, ReservedConnections, MaxConnections);
    ExitPostmaster(1);
  }
  if (XLogArchiveMode > ARCHIVE_MODE_OFF && wal_level === WAL_LEVEL_MINIMAL) {
    throw ereport(21, $c, 853, 'PostmasterMain')(errmsg("WAL archival cannot be enabled when \"wal_level\" is \"minimal\""));
  }
  if (max_wal_senders > 0 && wal_level === WAL_LEVEL_MINIMAL) {
    throw ereport(21, $c, 856, 'PostmasterMain')(errmsg("WAL streaming (\"max_wal_senders\" > 0) requires \"wal_level\" to be \"replica\" or \"logical\""));
  }
  if (summarize_wal && wal_level === WAL_LEVEL_MINIMAL) {
    throw ereport(21, $c, 859, 'PostmasterMain')(errmsg("WAL cannot be summarized when \"wal_level\" is \"minimal\""));
  }
  if (sync_replication_slots && wal_level === WAL_LEVEL_MINIMAL) {
    throw ereport(21, $c, 862, 'PostmasterMain')(errmsg("replication slot synchronization (\"sync_replication_slots\" = on) requires \"wal_level\" to be \"replica\" or \"logical\""));
  }
  // Other one-time internal sanity checks can go here, if they are fast.
  // (Put any slow processing further down, after postmaster.pid creation.)
  if (!CheckDateTokenTables()) {
    write_stderr("%s: invalid datetoken tables, please fix\n", progname);
    ExitPostmaster(1);
  }
  // For debugging: display postmaster environment
  if (message_level_is_interesting(DEBUG3)) {
    let p$: Arr<Ptr> = null, p = 0;
    const si = new StringInfoData();
    initStringInfo(si);
    appendStringInfoString(si, $("initial environment dump:"));
    for (p$ = environ, p = 0; p$[p]; subArr(p$, ++p)) {
      appendStringInfo(si, "\n%s", p$[p]);
    }
    ereport(12, $c, 890, 'PostmasterMain')?.(errmsg_internal("%s", si.data));
    pfree(si.data);
  }
  // Create lockfile for data directory.
  //
  // We want to do this before we try to grab the input sockets, because the
  // data directory interlock is more reliable than the socket-file
  // interlock (thanks to whoever decided to put socket files in /tmp :-().
  // For the same reason, it's best to grab the TCP socket(s) before the
  // Unix socket(s).
  //
  // Also note that this internally sets up the on_proc_exit function that
  // is responsible for removing both data directory and socket lockfiles;
  // so it must happen before opening sockets so that at exit, the socket
  // lockfiles go away after CloseServerPorts runs.
  CreateDataDirLockFile(true);
  // Read the control file (for error checking and config info).
  //
  // Since we verify the control file's CRC, this has a useful side effect
  // on machines where we need a run-time test for CRC support instructions.
  // The postmaster will do the test once at startup, and then its child
  // processes will inherit the correct function pointer and not need to
  // repeat the test.
  LocalProcessControlFile(false);
  // Register the apply launcher.  It's probably a good idea to call this
  // before any modules had a chance to take the background worker slots.
  ApplyLauncherRegister();
  // Register the shared memory needs of all core subsystems.
  RegisterBuiltinShmemCallbacks();
  // process any libraries that should be preloaded at postmaster start
  process_shared_preload_libraries();
  // Initialize SSL library, if specified.
  if (EnableSSL) {
    secure_initialize(true);
    LoadedSSL = true;
  }
  // Now that loadable modules have had their chance to alter any GUCs,
  // calculate MaxBackends and initialize the machinery to track child
  // processes.
  InitializeMaxBackends();
  InitPostmasterChildSlots();
  // Calculate the size of the PGPROC fast-path lock arrays.
  InitializeFastPathLocks();
  // Also call any legacy shmem request hooks that might've been installed
  // by preloaded libraries.
  //
  // Note: this must be done before ShmemCallRequestCallbacks(), because the
  // hooks may request LWLocks with RequestNamedLWLockTranche(), which in
  // turn affects the size of the LWLock array calculated in lwlock.c.
  process_shmem_requests();
  // Ask all subsystems, including preloaded libraries, to register their
  // shared memory needs.
  ShmemCallRequestCallbacks();
  // Now that loadable modules have had their chance to request additional
  // shared memory, determine the value of any runtime-computed GUCs that
  // depend on the amount of shared memory required.
  InitializeShmemGUCs();
  // Now that modules have been loaded, we can process any custom resource
  // managers specified in the wal_consistency_checking GUC.
  InitializeWalConsistencyChecking();
  // If -C was specified with a runtime-computed GUC, we held off printing
  // the value earlier, as the GUC was not yet initialized.  We handle -C
  // for most GUCs before we lock the data directory so that the option may
  // be used on a running server.  However, a handful of GUCs are runtime-
  // computed and do not have meaningful values until after locking the data
  // directory, and we cannot safely calculate their values earlier on a
  // running server.  At this point, such GUCs should be properly
  // initialized, and we haven't yet set up shared memory, so this is a good
  // time to handle the -C option for these special GUCs.
  if (output_config_variable !== null) {
    const config_val: Ptr = GetConfigOption(output_config_variable, false, false);
    puts(config_val ? config_val : $(""));
    ExitPostmaster(0);
  }
  // Set up shared memory and semaphores.
  //
  // Note: if using SysV shmem and/or semas, each postmaster startup will
  // normally choose the same IPC keys.  This helps ensure that we will
  // clean up dead IPC objects if the postmaster crashes and is restarted.
  CreateSharedMemoryAndSemaphores();
  // Estimate number of openable files.  This must happen after setting up
  // semaphores, because on some platforms semaphores count as open files.
  set_max_safe_fds();
  // Initialize pipe (or process handle on Windows) that allows children to
  // wake up from sleep on postmaster death.
  InitPostmasterDeathWatchHandle();
  // Write out nondefault GUC settings for child processes to use
  write_nondefault_variables(PGC_POSTMASTER);
  // Clean out the temp directory used to transmit parameters to child
  // processes (see internal_forkexec).  We must do this before launching
  // any child processes, else we have a race condition: we could remove a
  // parameter file before the child can read it.  It should be safe to do
  // so now, because we verified earlier that there are no conflicting
  // Postgres processes in this data directory.
  RemovePgTempFilesInDir($("pgsql_tmp"), true, false);
  // Forcibly remove the files signaling a standby promotion request.
  // Otherwise, the existence of those files triggers a promotion too early,
  // whether a user wants that or not.
  //
  // This removal of files is usually unnecessary because they can exist
  // only during a few moments during a standby promotion. However there is
  // a race condition: if pg_ctl promote is executed and creates the files
  // during a promotion, the files can stay around even after the server is
  // brought up to be the primary.  Then, if a new standby starts by using
  // the backup taken from the new primary, the files can exist at server
  // startup and must be removed in order to avoid an unexpected promotion.
  //
  // Note that promotion signal files need to be removed before the startup
  // process is invoked. Because, after that, they can be used by
  // postmaster's SIGUSR1 signal handler.
  RemovePromoteSignalFiles();
  // Do the same for logrotate signal file
  RemoveLogrotateSignalFiles();
  // Remove any outdated file holding the current log filenames.
  if (unlink($("current_logfiles")) < 0 && errno !== ENOENT) {
    ereport(15, $c, 1081, 'PostmasterMain')?.(errcode_for_file_access(), errmsg("could not remove file \"%s\": %m", "current_logfiles"));
  }
  // If enabled, start up syslogger collection subprocess
  if (Logging_collector) {
    StartSysLogger();
  }
  // Reset whereToSendOutput from DestDebug (its starting state) to
  // DestNone. This stops ereport from sending log messages to stderr unless
  // Log_destination permits.  We don't do this until the postmaster is
  // fully launched, since startup failures may as well be reported to
  // stderr.
  //
  // If we are in fact disabling logging to stderr, first emit a log message
  // saying so, to provide a breadcrumb trail for users who may not remember
  // that their logging is configured to go somewhere else.
  if ((Log_destination & LOG_DESTINATION_STDERR) === 0) {
    ereport(15, $c, 1104, 'PostmasterMain')?.(errmsg("ending log output to stderr"), errhint("Future log output will go to log destination \"%s\".", Log_destination_string));
  }
  set_whereToSendOutput(DestNone);
  // Report server startup in log.  While we could emit this much earlier,
  // it seems best to do so after starting the log collector, if we intend
  // to use one.
  ereport(15, $c, 1116, 'PostmasterMain')?.(errmsg("starting %s", "PostgreSQL 19.0 on JavaScript, compiled by postgres-database, 64-bit"));
  // Establish input sockets.
  //
  // First set up an on_proc_exit function that's charged with closing the
  // sockets again at postmaster shutdown.
  ListenSockets = numbers(Int32Array, MAXLISTEN);
  on_proc_exit(CloseServerPorts, 0);
  if (ListenAddresses) {
    let rawstring: Ptr = null;
    const elemlist = [null] as Arr<List>;
    let l: ListCell = null;
    let success: number = 0;
    // Need a modifiable copy of ListenAddresses
    rawstring = pstrdup(ListenAddresses);
    // Parse string into list of hostnames
    if (!SplitGUCList(rawstring, 44 /* ',' */, elemlist)) {
      // syntax error in list
      throw ereport(22, $c, 1142, 'PostmasterMain')(errcode(50856066), errmsg("invalid list syntax in parameter \"%s\"", "listen_addresses"));
    }
    for (let l__state = { l: elemlist[0], i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const curhost: Ptr = l.ptr_value;
      if (strcmp(curhost, $("*")) === 0) {
        status = ListenServerPort(AF_UNSPEC, null, PostPortNumber & 0xffff, null, ListenSockets, globalRef(() => NumListenSockets, (v) => { NumListenSockets = v; }, "i32"), MAXLISTEN);
      } else {
        status = ListenServerPort(AF_UNSPEC, curhost, PostPortNumber & 0xffff, null, ListenSockets, globalRef(() => NumListenSockets, (v) => { NumListenSockets = v; }, "i32"), MAXLISTEN);
      }
      if (status === STATUS_OK) {
        success++;
        // record the first successful host addr in lockfile
        if (!listen_addr_saved) {
          AddToDataDirLockFile(LOCK_FILE_LINE_LISTEN_ADDR, curhost);
          listen_addr_saved = true;
        }
      } else {
        ereport(19, $c, 1178, 'PostmasterMain')?.(errmsg("could not create listen socket for \"%s\"", curhost));
      }
    }
    if (success === 0 && elemlist[0] !== null) {
      throw ereport(22, $c, 1184, 'PostmasterMain')(errmsg("could not create any TCP/IP sockets"));
    }
    list_free(elemlist[0]);
    pfree(rawstring);
  }
  if (Unix_socket_directories) {
    let rawstring: Ptr = null;
    const elemlist = [null] as Arr<List>;
    let l: ListCell = null;
    let success: number = 0;
    // Need a modifiable copy of Unix_socket_directories
    rawstring = pstrdup(Unix_socket_directories);
    // Parse string into list of directories
    if (!SplitDirectoriesString(rawstring, 44 /* ',' */, elemlist)) {
      // syntax error in list
      throw ereport(22, $c, 1244, 'PostmasterMain')(errcode(50856066), errmsg("invalid list syntax in parameter \"%s\"", "unix_socket_directories"));
    }
    for (let l__state = { l: elemlist[0], i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const socketdir: Ptr = l.ptr_value;
      status = ListenServerPort(AF_UNIX, null, PostPortNumber & 0xffff, socketdir, ListenSockets, globalRef(() => NumListenSockets, (v) => { NumListenSockets = v; }, "i32"), MAXLISTEN);
      if (status === STATUS_OK) {
        success++;
        // record the first successful Unix socket in lockfile
        if (success === 1) {
          AddToDataDirLockFile(LOCK_FILE_LINE_SOCKET_DIR, socketdir);
        }
      } else {
        ereport(19, $c, 1269, 'PostmasterMain')?.(errmsg("could not create Unix-domain socket in directory \"%s\"", socketdir));
      }
    }
    if (success === 0 && elemlist[0] !== null) {
      throw ereport(22, $c, 1275, 'PostmasterMain')(errmsg("could not create any Unix-domain sockets"));
    }
    list_free_deep(elemlist[0]);
    pfree(rawstring);
  }
  // check that we have some socket to listen on
  if (NumListenSockets === 0) {
    throw ereport(22, $c, 1286, 'PostmasterMain')(errmsg("no socket created for listening"));
  }
  // If no valid TCP ports, write an empty line for listen address,
  // indicating the Unix socket must be used.  Note that this line is not
  // added to the lock file until there is a socket backing it.
  if (!listen_addr_saved) {
    AddToDataDirLockFile(LOCK_FILE_LINE_LISTEN_ADDR, $(""));
  }
  // Record postmaster options.  We delay this till now to avoid recording
  // bogus options (eg, unusable port number).
  if (!CreateOptsFile(argc, argv, my_exec_path)) {
    ExitPostmaster(1);
  }
  // Write the external PID file if requested
  if (external_pid_file) {
    const fpidfile: FILE = fopen(external_pid_file, $("w"));
    if (fpidfile) {
      pg_fprintf(fpidfile, "%d\n", MyProcPid);
      fclose(fpidfile);
      // Make PID file world readable
      if (chmod(external_pid_file, S_IRUSR | S_IWUSR | S_IRGRP | S_IROTH) !== 0) {
        write_stderr("%s: could not change permissions of external PID file \"%s\": %m\n", progname, external_pid_file);
      }
    } else {
      write_stderr("%s: could not write external PID file \"%s\": %m\n", progname, external_pid_file);
    }
    on_proc_exit(unlink_external_pid_file, 0);
  }
  // Remove old temporary files.  At this point there can be no other
  // Postgres processes running in this directory, so this should be safe.
  RemovePgTempFiles();
  // Initialize the autovacuum subsystem (again, no process start yet)
  autovac_init();
  // Load configuration files for client authentication.
  if (!load_hba()) {
    // It makes no sense to continue if we fail to load the HBA file,
    // since there is no way to connect to the database in this case.
    throw ereport(22, $c, 1348, 'PostmasterMain')(errmsg("could not load %s", HbaFileName));
    // translator: %s is a configuration file
  }
  if (!load_ident()) {
    // We can start up without the IDENT file, although it means that you
    // cannot log in using any of the authentication methods that need a
    // user name mapping. load_ident() already logged the details of error
    // to the log.
  }
  // Remember postmaster startup time
  set_PgStartTime(GetCurrentTimestamp());
  // Report postmaster status in the postmaster.pid file, to allow pg_ctl to
  // see what's happening.
  AddToDataDirLockFile(LOCK_FILE_LINE_PM_STATUS, $("starting"));
  UpdatePMState(PM_STARTUP);
  // Make sure we can perform I/O while starting up.
  maybe_start_io_workers();
  // Start bgwriter and checkpointer so they can help with recovery
  if (CheckpointerPMChild === null) {
    CheckpointerPMChild = StartChildProcess(B_CHECKPOINTER);
  }
  if (BgWriterPMChild === null) {
    BgWriterPMChild = StartChildProcess(B_BG_WRITER);
  }
  // We're ready to rock and roll...
  StartupPMChild = StartChildProcess(B_STARTUP);
  StartupStatus = STARTUP_RUNNING;
  // Some workers may be scheduled to start now
  maybe_start_bgworkers();
  status = ServerLoop();
  // ServerLoop probably shouldn't ever return, but if it does, close down.
  ExitPostmaster(+(status !== STATUS_OK));
  abort(); // not reached
  throw new Error('unreachable');
}

/** on_proc_exit callback to close server's listen sockets */
export function CloseServerPorts(status: number, arg: Datum): void {
  let i: number = 0;
  // First, explicitly close all the socket FDs.  We used to just let this
  // happen implicitly at postmaster exit, but it's better to close them
  // before we remove the postmaster.pid lockfile; otherwise there's a race
  // condition if a new postmaster wants to re-use the TCP port number.
  for (i = 0; i < NumListenSockets; i++) {
    if (close(ListenSockets[i]) !== 0) {
      elog(15, $c, 1442, 'CloseServerPorts')?.("could not close listen socket: %m");
    }
  }
  NumListenSockets = 0;
  // Next, remove any filesystem entries for Unix sockets.  To avoid race
  // conditions against incoming postmasters, this must happen after closing
  // the sockets and before removing lock files.
  RemoveSocketFiles();
  // We don't do anything about socket lock files here; those will be
  // removed in a later on_proc_exit callback.
}

/** on_proc_exit callback to delete external_pid_file */
export function unlink_external_pid_file(status: number, arg: Datum): void {
  if (external_pid_file) {
    unlink(external_pid_file);
  }
}

/**
 * Compute and check the directory paths to files that are part of the
 * installation (as deduced from the postgres executable's own location)
 */
export function getInstallationPaths(argv0: Ptr): void {
  let pdir: DIR = null;
  // Locate the postgres executable itself
  if (find_my_exec(argv0, my_exec_path) < 0) {
    throw ereport(22, $c, 1481, 'getInstallationPaths')(errmsg("%s: could not locate my own executable path", argv0));
  }
  // Locate executable backend before we change working directory
  if (find_other_exec(argv0, $("postgres"), $("postgres (PostgreSQL) 19.0\n"), postgres_exec_path) < 0) {
    throw ereport(22, $c, 1488, 'getInstallationPaths')(errmsg("%s: could not locate matching postgres executable", argv0));
  }
  // Locate the pkglib directory --- this has to be set early in case we try
  // to load any modules from it in response to postgresql.conf entries.
  get_pkglib_path(my_exec_path, pkglib_path);
  // Verify that there's a readable directory there; otherwise the Postgres
  // installation is incomplete or corrupt.  (A typical cause of this
  // failure is that the postgres executable has been moved or hardlinked to
  // some directory that's not a sibling of the installation lib/
  // directory.)
  pdir = AllocateDir(pkglib_path);
  if (pdir === null) {
    throw ereport(21, $c, 1508, 'getInstallationPaths')(errcode_for_file_access(), errmsg("could not open directory \"%s\": %m", pkglib_path), errhint("This may indicate an incomplete PostgreSQL installation, or that the file \"%s\" has been moved away from its proper location.", my_exec_path));
  }
  FreeDir(pdir);
  // It's not worth checking the share/ directory.  If the lib/ directory is
  // there, then share/ probably is too.
}

/**
 * Check that pg_control exists in the correct location in the data directory.
 *
 * No attempt is made to validate the contents of pg_control here.  This is
 * just a sanity check to see if we are looking at a real data directory.
 */
export function checkControlFile(): void {
  let fp: FILE = null;
  const path = newBytes(1024);
  pg_snprintf(path, 1024, "%s/%s", DataDir, "global/pg_control");
  fp = AllocateFile(path, $("r"));
  if (fp === null) {
    write_stderr("%s: could not find the database system\nExpected to find it in the directory \"%s\",\nbut could not open file \"%s\": %m\n", progname, DataDir, path);
    ExitPostmaster(2);
  }
  FreeFile(fp);
}

/**
 * Determine how long should we let ServerLoop sleep, in milliseconds.
 *
 * In normal conditions we wait at most one minute, to ensure that the other
 * background tasks handled by ServerLoop get done even when no requests are
 * arriving.  However, if there are background workers waiting to be started,
 * we don't actually sleep so that they are quickly serviced.  Other exception
 * cases are as shown in the code.
 */
export function DetermineSleepTime(): number {
  let next_wakeup: TimestampTz = 0n;
  // If in ImmediateShutdown with a SIGKILL timeout, ignore everything else
  // and wait for that.
  //
  // XXX Shouldn't this also test FatalError?
  if (Shutdown >= ImmediateShutdown) {
    if (AbortStartTime !== 0) {
      const curtime: number = time(null);
      let seconds: number = 0;
      // time left to abort; clamp to 0 if it already expired, or if
      // time goes backwards
      if (curtime < AbortStartTime || curtime - AbortStartTime >= SIGKILL_CHILDREN_AFTER_SECS) {
        seconds = 0;
      } else {
        seconds = SIGKILL_CHILDREN_AFTER_SECS - (curtime - AbortStartTime) | 0;
      }
      return seconds * 1000;
    }
  }
  // Time of next maybe_start_io_workers() call, or 0 for none.
  next_wakeup = maybe_start_io_workers_scheduled_at();
  // Ignore bgworkers during shutdown.
  if (StartWorkerNeeded && Shutdown === NoShutdown) {
    return 0;
  }
  if (HaveCrashedWorker && Shutdown === NoShutdown) {
    const iter = new dlist_mutable_iter();
    // When there are crashed bgworkers, we sleep just long enough that
    // they are restarted when they request to be.  Scan the list to
    // determine the minimum of all wakeup times according to most recent
    // crash time and requested restart interval.
    for (iter.end = BackgroundWorkerList, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
      let rw: RegisteredBgWorker = null;
      let this_wakeup: TimestampTz = 0n;
      rw = containerOf(iter.cur, RegisteredBgWorker, 1496);
      if (rw.rw_crashed_at === 0n) {
        continue;
      }
      if (rw.rw_worker.bgw_restart_time === BGW_NEVER_RESTART || rw.rw_terminate) {
        ForgetBackgroundWorker(rw);
        continue;
      }
      this_wakeup = BigInt.asIntN(64, rw.rw_crashed_at + BigInt.asIntN(64, BigInt(1000 * rw.rw_worker.bgw_restart_time) * 1000n));
      if (next_wakeup === 0n || this_wakeup < next_wakeup) {
        next_wakeup = this_wakeup;
      }
    }
  }
  if (next_wakeup !== 0n) {
    let ms: number = 0;
    // result of TimestampDifferenceMilliseconds is in [0, INT_MAX]
    ms = TimestampDifferenceMilliseconds(GetCurrentTimestamp(), next_wakeup) | 0;
    return 60000 < ms ? 60000 : ms;
  }
  return 60000;
}

/**
 * Activate or deactivate notifications of server socket events.  Since we
 * don't currently have a way to remove events from an existing WaitEventSet,
 * we'll just destroy and recreate the whole thing.  This is called during
 * shutdown so we can wait for backends to exit without accepting new
 * connections, and during crash reinitialization when we need to start
 * listening for new connections again.  The WaitEventSet will be freed in fork
 * children by ClosePostmasterPorts().
 */
export function ConfigurePostmasterWaitSet(accept_connections: boolean): void {
  if (pm_wait_set) {
    FreeWaitEventSet(pm_wait_set);
  }
  pm_wait_set = null;
  pm_wait_set = CreateWaitEventSet(null, accept_connections ? 1 + NumListenSockets : 1);
  AddWaitEventToSet(pm_wait_set, WL_LATCH_SET, PGINVALID_SOCKET, MyLatch, null);
  if (accept_connections) {
    for (let i: number = 0; i < NumListenSockets; i++) {
      AddWaitEventToSet(pm_wait_set, WL_SOCKET_ACCEPT, ListenSockets[i], null, null);
    }
  }
}

/** Main idle loop of postmaster */
export function ServerLoop(): number {
  let last_lockfile_recheck_time: number = 0;
  let last_touch_time: number = 0;
  let nevents: number = 0;
  ConfigurePostmasterWaitSet(true);
  last_lockfile_recheck_time = last_touch_time = time(null);
  const events = allocArray(WaitEvent, 64);
  for (;;) {
    let now: number = 0;
    nevents = WaitEventSetWait(pm_wait_set, DetermineSleepTime(), firstOf(events), 64, 0); // postmaster posts no wait_events
    // Latch set by signal handler, or new connection pending on any of
    // our sockets? If the latter, fork a child process to deal with it.
    for (let i: number = 0; i < nevents; i++) {
      if (events[i].events & WL_LATCH_SET) {
        ResetLatch(MyLatch);
      }
      // The following requests are handled unconditionally, even if we
      // didn't see WL_LATCH_SET.  This gives high priority to shutdown
      // and reload requests where the latch happens to appear later in
      // events[] or will be reported by a later call to
      // WaitEventSetWait().
      if (pending_pm_shutdown_request) {
        process_pm_shutdown_request();
      }
      if (pending_pm_reload_request) {
        process_pm_reload_request();
      }
      if (pending_pm_child_exit) {
        process_pm_child_exit();
      }
      if (pending_pm_pmsignal) {
        process_pm_pmsignal();
      }
      if (events[i].events & WL_SOCKET_ACCEPT) {
        const s = new ClientSocket();
        if (AcceptConnection(events[i].fd, s) === STATUS_OK) {
          BackendStartup(s);
        }
        // We no longer need the open socket in this process
        if (s.sock !== PGINVALID_SOCKET) {
          if (close(s.sock) !== 0) {
            elog(15, $c, 1733, 'ServerLoop')?.("could not close client socket: %m");
          }
        }
      }
    }
    // If we need to launch any background processes after changing state
    // or because some exited, do so now.
    LaunchMissingBackgroundProcesses();
    // If we need to signal the autovacuum launcher, do so now
    if (avlauncher_needs_signal) {
      avlauncher_needs_signal = false;
      if (AutoVacLauncherPMChild !== null) {
        signal_child(AutoVacLauncherPMChild, SIGUSR2);
      }
    }
    // Lastly, check to see if it's time to do some things that we don't
    // want to do every single time through the loop, because they're a
    // bit expensive.  Note that there's up to a minute of slop in when
    // these tasks will be performed, since DetermineSleepTime() will let
    // us sleep at most that long; except for SIGKILL timeout which has
    // special-case logic there.
    now = time(null);
    // If we already sent SIGQUIT to children and they are slow to shut
    // down, it's time to send them SIGKILL (or SIGABRT if requested).
    // This doesn't happen normally, but under certain conditions backends
    // can get stuck while shutting down.  This is a last measure to get
    // them unwedged.
    //
    // Note we also do this during recovery from a process crash.
    if ((Shutdown >= ImmediateShutdown || FatalError) && AbortStartTime !== 0 && now - AbortStartTime >= SIGKILL_CHILDREN_AFTER_SECS) {
      // We were gentle with them before. Not anymore
      ereport(15, $c, 1785, 'ServerLoop')?.(errmsg("issuing %s to recalcitrant children", send_abort_for_kill ? $("SIGABRT") : $("SIGKILL")));
      // translator: %s is SIGKILL or SIGABRT
      TerminateChildren(send_abort_for_kill ? SIGABRT : SIGKILL);
      // reset flag so we don't SIGKILL again
      AbortStartTime = 0;
    }
    // Once a minute, verify that postmaster.pid hasn't been removed or
    // overwritten.  If it has, we force a shutdown.  This avoids having
    // postmasters and child processes hanging around after their database
    // is gone, and maybe causing problems if a new database cluster is
    // created in the same place.  It also provides some protection
    // against a DBA foolishly removing postmaster.pid and manually
    // starting a new postmaster.  Data corruption is likely to ensue from
    // that anyway, but we can minimize the damage by aborting ASAP.
    if (now - last_lockfile_recheck_time >= 1 * SECS_PER_MINUTE) {
      if (!RecheckDataDirLockFile()) {
        ereport(15, $c, 1808, 'ServerLoop')?.(errmsg("performing immediate shutdown because data directory lock file is invalid"));
        kill(MyProcPid, SIGQUIT);
      }
      last_lockfile_recheck_time = now;
    }
    // Touch Unix socket and lock files every 58 minutes, to ensure that
    // they are not removed by overzealous /tmp-cleaning tasks.  We assume
    // no one runs cleaners with cutoff times of less than an hour ...
    if (now - last_touch_time >= 58 * SECS_PER_MINUTE) {
      TouchSocketFiles();
      TouchSocketLockFiles();
      last_touch_time = now;
    }
  }
}

/**
 * canAcceptConnections --- check to see if database state allows connections
 * of the specified type.  backend_type can be B_BACKEND or B_AUTOVAC_WORKER.
 * (Note that we don't yet know whether a normal B_BACKEND connection might
 * turn into a walsender.)
 */
export function canAcceptConnections(backend_type: BackendType): CAC_state {
  const result: CAC_state = CAC_OK;
  // Can't start backends when in startup/shutdown/inconsistent recovery
  // state.  We treat autovac workers the same as user backends for this
  // purpose.
  if (pmState !== PM_RUN && pmState !== PM_HOT_STANDBY) {
    if (Shutdown > NoShutdown) {
      return CAC_SHUTDOWN; // shutdown is pending
    } else if (!FatalError && pmState === PM_STARTUP) {
      return CAC_STARTUP; // normal startup
    } else if (!FatalError && pmState === PM_RECOVERY) {
      return CAC_NOTHOTSTANDBY; // not yet ready for hot standby
    } else {
      return CAC_RECOVERY; // else must be crash recovery
    }
  }
  // "Smart shutdown" restrictions are applied only to normal connections,
  // not to autovac workers.
  if (!connsAllowed && backend_type === B_BACKEND) {
    return CAC_SHUTDOWN; // shutdown is pending
  }
  return result;
}

/**
 * ClosePostmasterPorts -- close all the postmaster's open sockets
 *
 * This is called during child process startup to release file descriptors
 * that are not needed by that child process.  The postmaster still has
 * them open, of course.
 *
 * Note: we pass am_syslogger as a boolean because we don't want to set
 * the global variable yet when this is called.
 */
export function ClosePostmasterPorts(am_syslogger: boolean): void {
  // Release resources held by the postmaster's WaitEventSet.
  if (pm_wait_set) {
    FreeWaitEventSetAfterFork(pm_wait_set);
    pm_wait_set = null;
  }
  // Close the write end of postmaster death watch pipe. It's important to
  // do this as early as possible, so that if postmaster dies, others won't
  // think that it's still running because we're holding the pipe open.
  if (close(postmaster_alive_fds[POSTMASTER_FD_OWN]) !== 0) {
    throw ereport(22, $c, 1897, 'ClosePostmasterPorts')(errcode_for_file_access(), errmsg_internal("could not close postmaster death monitoring pipe in child process: %m"));
  }
  postmaster_alive_fds[POSTMASTER_FD_OWN] = -1;
  // Notify fd.c that we released one pipe FD.
  ReleaseExternalFD();
  // Close the postmaster's listen sockets.  These aren't tracked by fd.c,
  // so we don't call ReleaseExternalFD() here.
  //
  // The listen sockets are marked as FD_CLOEXEC, so this isn't needed in
  // EXEC_BACKEND mode.
  // If using syslogger, close the read side of the pipe.  We don't bother
  // tracking this in fd.c, either.
  if (!am_syslogger) {
    if (syslogPipe[0] >= 0) {
      close(syslogPipe[0]);
    }
    syslogPipe[0] = -1;
  }
}

/**
 * InitProcessGlobals -- set MyStartTime[stamp], random seeds
 *
 * Called early in the postmaster and every backend.
 */
export function InitProcessGlobals(): void {
  set_MyStartTimestamp(GetCurrentTimestamp());
  set_MyStartTime(timestamptz_to_time_t(MyStartTimestamp));
  // initialize timing infrastructure (required for INSTR_* calls)
  pg_initialize_timing();
  // Set a different global seed in every process.  We want something
  // unpredictable, so if possible, use high-quality random bits for the
  // seed.  Otherwise, fall back to a seed based on timestamp and PID.
  if ((pg_strong_random(pg_global_prng_state, pg_prng_state.$size) ? +pg_prng_seed_check(pg_global_prng_state) : 0) === 0) {
    let rseed: bigint = 0n;
    // Since PIDs and timestamps tend to change more frequently in their
    // least significant bits, shift the timestamp left to allow a larger
    // total number of seeds in a given time period.  Since that would
    // leave only 20 bits of the timestamp that cycle every ~1 second,
    // also mix in some higher bits.
    rseed = BigInt.asUintN(64, BigInt(MyProcPid)) ^ BigInt.asUintN(64, BigInt.asUintN(64, MyStartTimestamp) << 12n) ^ BigInt.asUintN(64, MyStartTimestamp) >> 20n;
    pg_prng_seed(pg_global_prng_state, rseed);
  }
  // Also make sure that we've set a good seed for random(3).  Use of that
  // is deprecated in core Postgres, but extensions might use it.
  srandom(pg_prng_uint32(pg_global_prng_state));
}

/**
 * Child processes use SIGUSR1 to notify us of 'pmsignals'.  pg_ctl uses
 * SIGUSR1 to ask postmaster to check for logrotate and promote files.
 */
export function handle_pm_pmsignal_signal(postgres_signal_arg: number, pg_siginfo: pg_signal_info): void {
  pending_pm_pmsignal = 1;
  SetLatch(MyLatch);
}

/** pg_ctl uses SIGHUP to request a reload of the configuration files. */
export function handle_pm_reload_request_signal(postgres_signal_arg: number, pg_siginfo: pg_signal_info): void {
  pending_pm_reload_request = 1;
  SetLatch(MyLatch);
}

/** Re-read config files, and tell children to do same. */
export function process_pm_reload_request(): void {
  pending_pm_reload_request = 0;
  ereport(13, $c, 2026, 'process_pm_reload_request')?.(errmsg_internal("postmaster received reload request signal"));
  if (Shutdown <= SmartShutdown) {
    ereport(15, $c, 2031, 'process_pm_reload_request')?.(errmsg("received SIGHUP, reloading configuration files"));
    ProcessConfigFile(PGC_SIGHUP);
    SignalChildren(SIGHUP, btmask_all_except_n(1, new Int32Array([B_DEAD_END_BACKEND])));
    // Reload authentication config files too
    if (!load_hba()) {
      ereport(15, $c, 2038, 'process_pm_reload_request')?.(errmsg("%s was not reloaded", HbaFileName));
    }
    // translator: %s is a configuration file
    if (!load_ident()) {
      ereport(15, $c, 2043, 'process_pm_reload_request')?.(errmsg("%s was not reloaded", IdentFileName));
    }
    // Reload SSL configuration as well
    if (EnableSSL) {
      if (secure_initialize(false) === 0) {
        LoadedSSL = true;
      } else {
        ereport(15, $c, 2053, 'process_pm_reload_request')?.(errmsg("SSL configuration was not reloaded"));
      }
    } else {
      secure_destroy();
      LoadedSSL = false;
    }
    // Update the starting-point file for future children
    write_nondefault_variables(PGC_SIGHUP);
  }
}

/**
 * pg_ctl uses SIGTERM, SIGINT and SIGQUIT to request different types of
 * shutdown.
 */
export function handle_pm_shutdown_request_signal(postgres_signal_arg: number, pg_siginfo: pg_signal_info): void {
  switch (postgres_signal_arg) {
    case SIGTERM:
      // smart is implied if the other two flags aren't set
      pending_pm_shutdown_request = 1;
      break;
    case SIGINT:
      pending_pm_fast_shutdown_request = 1;
      pending_pm_shutdown_request = 1;
      break;
    case SIGQUIT:
      pending_pm_immediate_shutdown_request = 1;
      pending_pm_shutdown_request = 1;
      break;
  }
  SetLatch(MyLatch);
}

/** Process shutdown request. */
export function process_pm_shutdown_request(): void {
  let mode: number = 0;
  ereport(13, $c, 2103, 'process_pm_shutdown_request')?.(errmsg_internal("postmaster received shutdown request signal"));
  pending_pm_shutdown_request = 0;
  // If more than one shutdown request signal arrived since the last server
  // loop, take the one that is the most immediate.  That matches the
  // priority that would apply if we processed them one by one in any order.
  if (pending_pm_immediate_shutdown_request) {
    pending_pm_immediate_shutdown_request = 0;
    pending_pm_fast_shutdown_request = 0;
    mode = ImmediateShutdown;
  } else if (pending_pm_fast_shutdown_request) {
    pending_pm_fast_shutdown_request = 0;
    mode = FastShutdown;
  } else {
    mode = SmartShutdown;
  }
  switch (mode) {
    case SmartShutdown:
      // Smart Shutdown:
      //
      // Wait for children to end their work, then shut down.
      if (Shutdown >= SmartShutdown) {
        break;
      }
      Shutdown = SmartShutdown;
      ereport(15, $c, 2139, 'process_pm_shutdown_request')?.(errmsg("received smart shutdown request"));
      // Report status
      AddToDataDirLockFile(LOCK_FILE_LINE_PM_STATUS, $("stopping"));
      // If we reached normal running, we go straight to waiting for
      // client backends to exit.  If already in PM_STOP_BACKENDS or a
      // later state, do not change it.
      if (pmState === PM_RUN || pmState === PM_HOT_STANDBY) {
        connsAllowed = false;
      } else if (pmState === PM_STARTUP || pmState === PM_RECOVERY) {
        // There should be no clients, so proceed to stop children
        FatalError = false;
        UpdatePMState(PM_STOP_BACKENDS);
      }
      // Now wait for online backup mode to end and backends to exit. If
      // that is already the case, PostmasterStateMachine will take the
      // next step.
      PostmasterStateMachine();
      break;
    case FastShutdown:
      // Fast Shutdown:
      //
      // Abort all children with SIGTERM (rollback active transactions
      // and exit) and shut down when they are gone.
      if (Shutdown >= FastShutdown) {
        break;
      }
      Shutdown = FastShutdown;
      ereport(15, $c, 2180, 'process_pm_shutdown_request')?.(errmsg("received fast shutdown request"));
      // Report status
      AddToDataDirLockFile(LOCK_FILE_LINE_PM_STATUS, $("stopping"));
      if (pmState === PM_STARTUP || pmState === PM_RECOVERY) {
        // Just shut down background processes silently
        FatalError = false;
        UpdatePMState(PM_STOP_BACKENDS);
      } else if (pmState === PM_RUN || pmState === PM_HOT_STANDBY) {
        // Report that we're about to zap live client sessions
        ereport(15, $c, 2198, 'process_pm_shutdown_request')?.(errmsg("aborting any active transactions"));
        UpdatePMState(PM_STOP_BACKENDS);
      }
      // PostmasterStateMachine will issue any necessary signals, or
      // take the next step if no child processes need to be killed.
      PostmasterStateMachine();
      break;
    case ImmediateShutdown:
      // Immediate Shutdown:
      //
      // abort all children with SIGQUIT, wait for them to exit,
      // terminate remaining ones with SIGKILL, then exit without
      // attempt to properly shut down the data base system.
      if (Shutdown >= ImmediateShutdown) {
        break;
      }
      Shutdown = ImmediateShutdown;
      ereport(15, $c, 2222, 'process_pm_shutdown_request')?.(errmsg("received immediate shutdown request"));
      // Report status
      AddToDataDirLockFile(LOCK_FILE_LINE_PM_STATUS, $("stopping"));
      // tell children to shut down ASAP
      // (note we don't apply send_abort_for_crash here)
      SetQuitSignalReason(PMQUIT_FOR_STOP);
      TerminateChildren(SIGQUIT);
      UpdatePMState(PM_WAIT_BACKENDS);
      // set stopwatch for them to die
      AbortStartTime = time(null);
      // Now wait for backends to exit.  If there are none,
      // PostmasterStateMachine will take the next step.
      PostmasterStateMachine();
      break;
  }
}

export function handle_pm_child_exit_signal(postgres_signal_arg: number, pg_siginfo: pg_signal_info): void {
  pending_pm_child_exit = 1;
  SetLatch(MyLatch);
}

/** Cleanup after a child process dies. */
export function process_pm_child_exit(): void {
  let pid: number = 0; // process id of dead child process
  const exitstatus = [0]; // its exit status
  pending_pm_child_exit = 0;
  ereport(11, $c, 2267, 'process_pm_child_exit')?.(errmsg_internal("reaping dead processes"));
  while ((pid = waitpid(-1, exitstatus, WNOHANG)) > 0) {
    let pmchild: PMChild = null;
    // Check if this child was a startup process.
    if (StartupPMChild !== null && pid === StartupPMChild.pid) {
      ReleasePostmasterChildSlot(StartupPMChild);
      StartupPMChild = null;
      // Startup process exited in response to a shutdown request (or it
      // completed normally regardless of the shutdown request).
      if (Shutdown > NoShutdown && (exitstatus[0] === 0 || (exitstatus[0] & 0x7f) === 0 && (exitstatus[0] & 0xff00) >> 8 === 1)) {
        StartupStatus = STARTUP_NOT_RUNNING;
        UpdatePMState(PM_WAIT_BACKENDS);
        // PostmasterStateMachine logic does the rest
        continue;
      }
      if ((exitstatus[0] & 0x7f) === 0 && (exitstatus[0] & 0xff00) >> 8 === 3) {
        ereport(15, $c, 2297, 'process_pm_child_exit')?.(errmsg("shutdown at recovery target"));
        StartupStatus = STARTUP_NOT_RUNNING;
        Shutdown = Shutdown > 1 ? Shutdown : 1;
        TerminateChildren(SIGTERM);
        UpdatePMState(PM_WAIT_BACKENDS);
        // PostmasterStateMachine logic does the rest
        continue;
      }
      // Any unexpected exit (including FATAL exit) of the startup
      // process is catastrophic, so kill other children, and set
      // StartupStatus so we don't try to reinitialize after they're
      // gone.  Exception: if StartupStatus is STARTUP_SIGNALED, then we
      // previously sent the startup process a SIGQUIT; so that's
      // probably the reason it died, and we do want to try to restart
      // in that case.
      //
      // This stanza also handles the case where we sent a SIGQUIT
      // during PM_STARTUP due to some dead-end child crashing: in that
      // situation, if the startup process dies on the SIGQUIT, we need
      // to transition to PM_WAIT_BACKENDS state which will allow
      // PostmasterStateMachine to restart the startup process.  (On the
      // other hand, the startup process might complete normally, if we
      // were too late with the SIGQUIT.  In that case we'll fall
      // through and commence normal operations.)
      if (exitstatus[0] !== 0) {
        if (StartupStatus === STARTUP_SIGNALED) {
          StartupStatus = STARTUP_NOT_RUNNING;
          if (pmState === PM_STARTUP) {
            UpdatePMState(PM_WAIT_BACKENDS);
          }
        } else {
          StartupStatus = STARTUP_CRASHED;
        }
        // If FatalError is already set, we are reinitializing after a
        // previous crash, and HandleChildCrash() would do nothing,
        // leaving the state machine stuck at PM_STARTUP.  Give up,
        // signal the remaining children and head for PM_NO_CHILDREN,
        // where STARTUP_CRASHED makes us exit.
        if (StartupStatus === STARTUP_CRASHED && FatalError && Shutdown !== ImmediateShutdown) {
          LogChildExit(LOG, $("startup process"), pid, exitstatus[0]);
          ereport(15, $c, 2347, 'process_pm_child_exit')?.(errmsg("aborting startup due to startup process failure"));
          HandleFatalError(PMQUIT_FOR_CRASH, true);
        } else {
          HandleChildCrash(pid, exitstatus[0], $("startup process"));
        }
        continue;
      }
      // Startup succeeded, commence normal operations
      StartupStatus = STARTUP_NOT_RUNNING;
      FatalError = false;
      AbortStartTime = 0;
      UpdatePMState(PM_RUN);
      connsAllowed = true;
      // At the next iteration of the postmaster's main loop, we will
      // crank up the background tasks like the autovacuum launcher and
      // background workers that were not started earlier already.
      StartWorkerNeeded = true;
      // at this point we are really open for business
      ereport(15, $c, 2374, 'process_pm_child_exit')?.(errmsg("database system is ready to accept connections"));
      // Report status
      AddToDataDirLockFile(LOCK_FILE_LINE_PM_STATUS, $("ready   "));
      continue;
    }
    // Was it the bgwriter?  Normal exit can be ignored; we'll start a new
    // one at the next iteration of the postmaster's main loop, if
    // necessary.  Any other exit condition is treated as a crash.
    if (BgWriterPMChild !== null && pid === BgWriterPMChild.pid) {
      ReleasePostmasterChildSlot(BgWriterPMChild);
      BgWriterPMChild = null;
      if (exitstatus[0] !== 0) {
        HandleChildCrash(pid, exitstatus[0], $("background writer process"));
      }
      continue;
    }
    // Was it the checkpointer?
    if (CheckpointerPMChild !== null && pid === CheckpointerPMChild.pid) {
      ReleasePostmasterChildSlot(CheckpointerPMChild);
      CheckpointerPMChild = null;
      if (exitstatus[0] === 0 && pmState === PM_WAIT_CHECKPOINTER) {
        // OK, we saw normal exit of the checkpointer after it's been
        // told to shut down.  We know checkpointer wrote a shutdown
        // checkpoint, otherwise we'd still be in
        // PM_WAIT_XLOG_SHUTDOWN state.
        //
        // At this point only dead-end children and logger should be
        // left.
        UpdatePMState(PM_WAIT_DEAD_END);
        ConfigurePostmasterWaitSet(false);
        SignalChildren(SIGTERM, btmask_all_except_n(1, new Int32Array([B_LOGGER])));
      } else {
        // Any unexpected exit of the checkpointer (including FATAL
        // exit) is treated as a crash.
        HandleChildCrash(pid, exitstatus[0], $("checkpointer process"));
      }
      continue;
    }
    // Was it the wal writer?  Normal exit can be ignored; we'll start a
    // new one at the next iteration of the postmaster's main loop, if
    // necessary.  Any other exit condition is treated as a crash.
    if (WalWriterPMChild !== null && pid === WalWriterPMChild.pid) {
      ReleasePostmasterChildSlot(WalWriterPMChild);
      WalWriterPMChild = null;
      if (exitstatus[0] !== 0) {
        HandleChildCrash(pid, exitstatus[0], $("WAL writer process"));
      }
      continue;
    }
    // Was it the wal receiver?  If exit status is zero (normal) or one
    // (FATAL exit), we assume everything is all right just like normal
    // backends.  (If we need a new wal receiver, we'll start one at the
    // next iteration of the postmaster's main loop.)
    if (WalReceiverPMChild !== null && pid === WalReceiverPMChild.pid) {
      ReleasePostmasterChildSlot(WalReceiverPMChild);
      WalReceiverPMChild = null;
      if (exitstatus[0] !== 0 && !((exitstatus[0] & 0x7f) === 0 && (exitstatus[0] & 0xff00) >> 8 === 1)) {
        HandleChildCrash(pid, exitstatus[0], $("WAL receiver process"));
      }
      continue;
    }
    // Was it the wal summarizer? Normal exit can be ignored; we'll start
    // a new one at the next iteration of the postmaster's main loop, if
    // necessary.  Any other exit condition is treated as a crash.
    if (WalSummarizerPMChild !== null && pid === WalSummarizerPMChild.pid) {
      ReleasePostmasterChildSlot(WalSummarizerPMChild);
      WalSummarizerPMChild = null;
      if (exitstatus[0] !== 0) {
        HandleChildCrash(pid, exitstatus[0], $("WAL summarizer process"));
      }
      continue;
    }
    // Was it the autovacuum launcher?  Normal exit can be ignored; we'll
    // start a new one at the next iteration of the postmaster's main
    // loop, if necessary.  Any other exit condition is treated as a
    // crash.
    if (AutoVacLauncherPMChild !== null && pid === AutoVacLauncherPMChild.pid) {
      ReleasePostmasterChildSlot(AutoVacLauncherPMChild);
      AutoVacLauncherPMChild = null;
      if (exitstatus[0] !== 0) {
        HandleChildCrash(pid, exitstatus[0], $("autovacuum launcher process"));
      }
      continue;
    }
    // Was it the archiver?  If exit status is zero (normal) or one (FATAL
    // exit), we assume everything is all right just like normal backends
    // and just try to start a new one on the next cycle of the
    // postmaster's main loop, to retry archiving remaining files.
    if (PgArchPMChild !== null && pid === PgArchPMChild.pid) {
      ReleasePostmasterChildSlot(PgArchPMChild);
      PgArchPMChild = null;
      if (exitstatus[0] !== 0 && !((exitstatus[0] & 0x7f) === 0 && (exitstatus[0] & 0xff00) >> 8 === 1)) {
        HandleChildCrash(pid, exitstatus[0], $("archiver process"));
      }
      continue;
    }
    // Was it the system logger?  If so, try to start a new one
    if (SysLoggerPMChild !== null && pid === SysLoggerPMChild.pid) {
      ReleasePostmasterChildSlot(SysLoggerPMChild);
      SysLoggerPMChild = null;
      // for safety's sake, launch new logger *first*
      if (Logging_collector) {
        StartSysLogger();
      }
      if (exitstatus[0] !== 0) {
        LogChildExit(LOG, $("system logger process"), pid, exitstatus[0]);
      }
      continue;
    }
    // Was it the slot sync worker? Normal exit or FATAL exit can be
    // ignored (FATAL can be caused by libpqwalreceiver on receiving
    // shutdown request by the startup process during promotion); we'll
    // start a new one at the next iteration of the postmaster's main
    // loop, if necessary. Any other exit condition is treated as a crash.
    if (SlotSyncWorkerPMChild !== null && pid === SlotSyncWorkerPMChild.pid) {
      ReleasePostmasterChildSlot(SlotSyncWorkerPMChild);
      SlotSyncWorkerPMChild = null;
      if (exitstatus[0] !== 0 && !((exitstatus[0] & 0x7f) === 0 && (exitstatus[0] & 0xff00) >> 8 === 1)) {
        HandleChildCrash(pid, exitstatus[0], $("slot sync worker process"));
      }
      continue;
    }
    // Was it an IO worker?
    if (maybe_reap_io_worker(pid)) {
      if (exitstatus[0] !== 0 && !((exitstatus[0] & 0x7f) === 0 && (exitstatus[0] & 0xff00) >> 8 === 1)) {
        HandleChildCrash(pid, exitstatus[0], $("io worker"));
      }
      // A worker that exited with an error might have brought the pool
      // size below io_min_workers, or allowed the queue to grow to the
      // point where another worker called for growth.
      //
      // In the common case that a worker timed out due to idleness, no
      // replacement needs to be started.  maybe_start_io_workers() will
      // figure that out.
      maybe_start_io_workers();
      continue;
    }
    // Was it a backend or a background worker?
    pmchild = FindPostmasterChildByPid(pid);
    if (pmchild) {
      CleanupBackend(pmchild, exitstatus[0]);
    } else {
      // We don't know anything about this child process.  That's highly
      // unexpected, as we do track all the child processes that we fork.
      if (exitstatus[0] !== 0 && !((exitstatus[0] & 0x7f) === 0 && (exitstatus[0] & 0xff00) >> 8 === 1)) {
        HandleChildCrash(pid, exitstatus[0], $("untracked child process"));
      } else {
        LogChildExit(LOG, $("untracked child process"), pid, exitstatus[0]);
      }
    }
  }
  // loop over pending child-death reports
  // After cleaning out the SIGCHLD queue, see if we have any state changes
  // or actions to make.
  PostmasterStateMachine();
}

/**
 * CleanupBackend -- cleanup after terminated backend or background worker.
 *
 * Remove all local state associated with the child process and release its
 * PMChild slot.
 */
export function CleanupBackend(bp: PMChild, exitstatus: number): void {
  let procname: Ptr = null;
  let crashed: boolean = false;
  let logged: boolean = false;
  let bp_pid: number = 0;
  let bp_bgworker_notify: boolean = false;
  let bp_bkend_type: BackendType = 0;
  let rw: RegisteredBgWorker = null;
  // Construct a process name for the log message
  if (bp.bkend_type === B_BG_WORKER) {
    const namebuf = newBytes(1024);
    pg_snprintf(namebuf, MAXPGPATH, "background worker \"%s\"", bp.rw.rw_worker.bgw_type);
    procname = namebuf;
  } else {
    procname = GetBackendTypeDesc(bp.bkend_type);
  }
  // If a backend dies in an ugly way then we must signal all other backends
  // to quickdie.  If exit status is zero (normal) or one (FATAL exit), we
  // assume everything is all right and proceed to remove the backend from
  // the active child list.
  if (exitstatus !== 0 && !((exitstatus & 0x7f) === 0 && (exitstatus & 0xff00) >> 8 === 1)) {
    crashed = true;
  }
  // Release the PMChild entry.
  //
  // If the process attached to shared memory, this also checks that it
  // detached cleanly.
  bp_pid = bp.pid;
  bp_bgworker_notify = bp.bgworker_notify;
  bp_bkend_type = bp.bkend_type;
  rw = bp.rw;
  if (!ReleasePostmasterChildSlot(bp)) {
    // Uh-oh, the child failed to clean itself up.  Treat as a crash after
    // all.
    crashed = true;
  }
  bp = null;
  // In a crash case, exit immediately without resetting background worker
  // state. However, if restart_after_crash is enabled, the background
  // worker state (e.g., rw_pid) still needs be reset so the worker can
  // restart after crash recovery. This reset is handled in
  // ResetBackgroundWorkerCrashTimes(), not here.
  if (crashed) {
    HandleChildCrash(bp_pid, exitstatus, procname);
    return;
  }
  // This backend may have been slated to receive SIGUSR1 when some
  // background worker started or stopped.  Cancel those notifications, as
  // we don't want to signal PIDs that are not PostgreSQL backends.  This
  // gets skipped in the (probably very common) case where the backend has
  // never requested any such notifications.
  if (bp_bgworker_notify) {
    BackgroundWorkerStopNotifications(bp_pid);
  }
  // If it was an autovacuum worker, wake up the launcher so that it can
  // immediately launch a new worker or rebalance to cost limit setting of
  // the remaining workers.
  if (bp_bkend_type === B_AUTOVAC_WORKER && AutoVacLauncherPMChild !== null) {
    signal_child(AutoVacLauncherPMChild, SIGUSR2);
  }
  // If it was a background worker, also update its RegisteredBgWorker
  // entry.
  if (bp_bkend_type === B_BG_WORKER) {
    if (exitstatus !== 0) {
      // Record timestamp, so we know when to restart the worker.
      rw.rw_crashed_at = GetCurrentTimestamp();
    } else {
      // Zero exit status means terminate
      rw.rw_crashed_at = 0n;
      rw.rw_terminate = true;
    }
    rw.rw_pid = 0;
    ReportBackgroundWorkerExit(rw); // report child death
    if (!logged) {
      LogChildExit(exitstatus === 0 ? DEBUG1 : LOG, procname, bp_pid, exitstatus);
      logged = true;
    }
    // have it be restarted
    HaveCrashedWorker = true;
  }
  if (!logged) {
    LogChildExit(DEBUG2, procname, bp_pid, exitstatus);
  }
}

/**
 * Transition into FatalError state, in response to something bad having
 * happened. Commonly the caller will have logged the reason for entering
 * FatalError state.
 *
 * This should only be called when not already in ImmediateShutdown state.
 */
export function HandleFatalError(reason: QuitSignalReason, consider_sigabrt: boolean): void {
  let sigtosend: number = 0;
  SetQuitSignalReason(reason);
  if (consider_sigabrt && send_abort_for_crash) {
    sigtosend = SIGABRT;
  } else {
    sigtosend = SIGQUIT;
  }
  // Signal all other child processes to exit.
  //
  // We could exclude dead-end children here, but at least when sending
  // SIGABRT it seems better to include them.
  TerminateChildren(sigtosend);
  FatalError = true;
  // Choose the appropriate new state to react to the fatal error. Unless we
  // were already in the process of shutting down, we go through
  // PM_WAIT_BACKENDS. For errors during the shutdown sequence, we directly
  // switch to PM_WAIT_DEAD_END.
  switch (pmState) {
    case PM_INIT:
      // shouldn't have any children
      break;
    // wait for children to die
    case PM_STARTUP:
    case PM_RECOVERY:
    case PM_HOT_STANDBY:
    case PM_RUN:
    case PM_STOP_BACKENDS:
      UpdatePMState(PM_WAIT_BACKENDS);
      break;
    case PM_WAIT_BACKENDS:
      // there might be more backends to wait for
      break;
    case PM_WAIT_XLOG_SHUTDOWN:
    case PM_WAIT_XLOG_ARCHIVAL:
    case PM_WAIT_CHECKPOINTER:
    case PM_WAIT_IO_WORKERS:
      // NB: Similar code exists in PostmasterStateMachine()'s handling
      // of FatalError in PM_STOP_BACKENDS/PM_WAIT_BACKENDS states.
      ConfigurePostmasterWaitSet(false);
      UpdatePMState(PM_WAIT_DEAD_END);
      break;
    case PM_WAIT_DEAD_END:
    case PM_NO_CHILDREN:
      break;
  }
  // .. and if this doesn't happen quickly enough, now the clock is ticking
  // for us to kill them without mercy.
  if (AbortStartTime === 0) {
    AbortStartTime = time(null);
  }
}

/**
 * HandleChildCrash -- cleanup after failed backend, bgwriter, checkpointer,
 * walwriter, autovacuum, archiver, slot sync worker, or background worker.
 *
 * The objectives here are to clean up our local state about the child
 * process, and to signal all other remaining children to quickdie.
 *
 * The caller has already released its PMChild slot.
 */
export function HandleChildCrash(pid: number, exitstatus: number, procname: Ptr): void {
  // We only log messages and send signals if this is the first process
  // crash and we're not doing an immediate shutdown; otherwise, we're only
  // here to update postmaster's idea of live processes.  If we have already
  // signaled children, nonzero exit status is to be expected, so don't
  // clutter log.
  if (FatalError || Shutdown === ImmediateShutdown) {
    return;
  }
  LogChildExit(LOG, procname, pid, exitstatus);
  ereport(15, $c, 2844, 'HandleChildCrash')?.(errmsg("terminating any other active server processes"));
  // Switch into error state. The crashed process has already been removed
  // from ActiveChildList.
  HandleFatalError(PMQUIT_FOR_CRASH, true);
}

/** Log the death of a child process. */
export function LogChildExit(lev: number, procname: Ptr, pid: number, exitstatus: number): void {
  // size of activity_buffer is arbitrary, but set equal to default
  // track_activity_query_size
  let activity: Ptr = null;
  if (exitstatus !== 0) {
    const activity_buffer = newBytes(1024);
    activity = pgstat_get_crashed_backend_activity(pid, activity_buffer, 1024);
  }
  if ((exitstatus & 0x7f) === 0) {
    ereport(lev, $c, 2873, 'LogChildExit')?.(errmsg("%s (PID %d) exited with exit code %d", procname, pid, (exitstatus & 0xff00) >> 8), activity ? errdetail("Failed process was running: %s", activity) : 0);
  // translator: %s is a noun phrase describing a child process, such as
  // "server process"
  } else if (toInt8((exitstatus & 0x7f) + 1) >> 1 > 0) {
    ereport(lev, $c, 2894, 'LogChildExit')?.(errmsg("%s (PID %d) was terminated by signal %d: %s", procname, pid, exitstatus & 0x7f, pg_strsignal(exitstatus & 0x7f)), activity ? errdetail("Failed process was running: %s", activity) : 0);
    // translator: %s is a noun phrase describing a child process, such as
    // "server process"
  } else {
    ereport(lev, $c, 2906, 'LogChildExit')?.(errmsg("%s (PID %d) exited with unrecognized status %d", procname, pid, exitstatus), activity ? errdetail("Failed process was running: %s", activity) : 0);
  }
  // translator: %s is a noun phrase describing a child process, such as
  // "server process"
}

/**
 * Advance the postmaster's state machine and take actions as appropriate
 *
 * This is common code for process_pm_shutdown_request(),
 * process_pm_child_exit() and process_pm_pmsignal(), which process the signals
 * that might mean we need to change state.
 */
export function PostmasterStateMachine(): void {
  // If we're doing a smart shutdown, try to advance that state.
  if (pmState === PM_RUN || pmState === PM_HOT_STANDBY) {
    if (!connsAllowed) {
      // This state ends when we have no normal client backends running.
      // Then we're ready to stop other children.
      if (CountChildren(btmask(B_BACKEND)) === 0) {
        UpdatePMState(PM_STOP_BACKENDS);
      }
    }
  }
  // In the PM_WAIT_BACKENDS state, wait for all the regular backends and
  // processes like autovacuum and background workers that are comparable to
  // backends to exit.
  //
  // PM_STOP_BACKENDS is a transient state that means the same as
  // PM_WAIT_BACKENDS, but we signal the processes first, before waiting for
  // them.  Treating it as a distinct pmState allows us to share this code
  // across multiple shutdown code paths.
  if (pmState === PM_STOP_BACKENDS || pmState === PM_WAIT_BACKENDS) {
    let targetMask = BTYPE_MASK_NONE.$clone();
    // PM_WAIT_BACKENDS state ends when we have no regular backends, no
    // autovac launcher or workers, and no bgworkers (including
    // unconnected ones).
    targetMask.$set(btmask_add_n(targetMask.$clone(), 4, new Int32Array([B_BACKEND, B_AUTOVAC_LAUNCHER, B_AUTOVAC_WORKER, B_BG_WORKER])));
    // No walwriter, bgwriter, slot sync worker, or WAL summarizer either.
    targetMask.$set(btmask_add_n(targetMask.$clone(), 4, new Int32Array([B_WAL_WRITER, B_BG_WRITER, B_SLOTSYNC_WORKER, B_WAL_SUMMARIZER])));
    // If we're in recovery, also stop startup and walreceiver procs
    targetMask.$set(btmask_add_n(targetMask.$clone(), 2, new Int32Array([B_STARTUP, B_WAL_RECEIVER])));
    // If we are doing crash recovery or an immediate shutdown then we
    // expect archiver, checkpointer, io workers and walsender to exit as
    // well, otherwise not.
    if (FatalError || Shutdown >= ImmediateShutdown) {
      targetMask.$set(btmask_add_n(targetMask.$clone(), 4, new Int32Array([B_CHECKPOINTER, B_ARCHIVER, B_IO_WORKER, B_WAL_SENDER])));
    }
    // Normally archiver, checkpointer, IO workers and walsenders will
    // continue running; they will be terminated later after writing the
    // checkpoint record.  We also let dead-end children to keep running
    // for now.  The syslogger process exits last.
    //
    // This assertion checks that we have covered all backend types,
    // either by including them in targetMask, or by noting here that they
    // are allowed to continue running.
    // If we had not yet signaled the processes to exit, do so now
    if (pmState === PM_STOP_BACKENDS) {
      // Forget any pending requests for background workers, since we're
      // no longer willing to launch any new workers.  (If additional
      // requests arrive, BackgroundWorkerStateChange will reject them.)
      ForgetUnstartedBackgroundWorkers();
      SignalChildren(SIGTERM, targetMask.$clone());
      UpdatePMState(PM_WAIT_BACKENDS);
    }
    // Are any of the target processes still running?
    if (CountChildren(targetMask.$clone()) === 0) {
      if (Shutdown >= ImmediateShutdown || FatalError) {
        // Stop any dead-end children and stop creating new ones.
        //
        // NB: Similar code exists in HandleFatalError(), when the
        // error happens in pmState > PM_WAIT_BACKENDS.
        UpdatePMState(PM_WAIT_DEAD_END);
        ConfigurePostmasterWaitSet(false);
        SignalChildren(SIGQUIT, btmask(B_DEAD_END_BACKEND));
        // We already SIGQUIT'd auxiliary processes (other than
        // logger), if any, when we started immediate shutdown or
        // entered FatalError state.
      } else {
        // If we get here, we are proceeding with normal shutdown. All
        // the regular children are gone, and it's time to tell the
        // checkpointer to do a shutdown checkpoint.
        // Start the checkpointer if not running
        if (CheckpointerPMChild === null) {
          CheckpointerPMChild = StartChildProcess(B_CHECKPOINTER);
        }
        // And tell it to write the shutdown checkpoint
        if (CheckpointerPMChild !== null) {
          signal_child(CheckpointerPMChild, SIGINT);
          UpdatePMState(PM_WAIT_XLOG_SHUTDOWN);
        } else {
          // If we failed to fork a checkpointer, just shut down.
          // Any required cleanup will happen at next restart. We
          // set FatalError so that an "abnormal shutdown" message
          // gets logged when we exit.
          //
          // We don't consult send_abort_for_crash here, as it's
          // unlikely that dumping cores would illuminate the reason
          // for checkpointer fork failure.
          //
          // XXX: It may be worth to introduce a different PMQUIT
          // value that signals that the cluster is in a bad state,
          // without a process having crashed. But right now this
          // path is very unlikely to be reached, so it isn't
          // obviously worthwhile adding a distinct error message in
          // quickdie().
          HandleFatalError(PMQUIT_FOR_CRASH, false);
        }
      }
    }
  }
  // The state transition from PM_WAIT_XLOG_SHUTDOWN to
  // PM_WAIT_XLOG_ARCHIVAL is in process_pm_pmsignal(), in response to
  // PMSIGNAL_XLOG_IS_SHUTDOWN.
  if (pmState === PM_WAIT_XLOG_ARCHIVAL) {
    // PM_WAIT_XLOG_ARCHIVAL state ends when there are no children other
    // than checkpointer, io workers and dead-end children left. There
    // shouldn't be any regular backends left by now anyway; what we're
    // really waiting for is for walsenders and archiver to exit.
    if (CountChildren(btmask_all_except_n(4, new Int32Array([B_CHECKPOINTER, B_IO_WORKER, B_LOGGER, B_DEAD_END_BACKEND]))) === 0) {
      UpdatePMState(PM_WAIT_IO_WORKERS);
      SignalChildren(SIGUSR2, btmask(B_IO_WORKER));
    }
  }
  if (pmState === PM_WAIT_IO_WORKERS) {
    // PM_WAIT_IO_WORKERS state ends when there's only checkpointer and
    // dead-end children left.
    if (io_worker_count === 0) {
      UpdatePMState(PM_WAIT_CHECKPOINTER);
      // Now that the processes mentioned above are gone, tell
      // checkpointer to shut down too. That allows checkpointer to
      // perform some last bits of cleanup without other processes
      // interfering.
      if (CheckpointerPMChild !== null) {
        signal_child(CheckpointerPMChild, SIGUSR2);
      }
    }
  }
  // The state transition from PM_WAIT_CHECKPOINTER to PM_WAIT_DEAD_END is
  // in process_pm_child_exit().
  if (pmState === PM_WAIT_DEAD_END) {
    // PM_WAIT_DEAD_END state ends when all other children are gone except
    // for the logger.  During normal shutdown, all that remains are
    // dead-end backends, but in FatalError processing we jump straight
    // here with more processes remaining.  Note that they have already
    // been sent appropriate shutdown signals, either during a normal
    // state transition leading up to PM_WAIT_DEAD_END, or during
    // FatalError processing.
    //
    // The reason we wait is to protect against a new postmaster starting
    // conflicting subprocesses; this isn't an ironclad protection, but it
    // at least helps in the shutdown-and-immediately-restart scenario.
    if (CountChildren(btmask_all_except_n(1, new Int32Array([B_LOGGER]))) === 0) {
      // These other guys should be dead already
      // syslogger is not considered here
      UpdatePMState(PM_NO_CHILDREN);
    }
  }
  // If we've been told to shut down, we exit as soon as there are no
  // remaining children.  If there was a crash, cleanup will occur at the
  // next startup.  (Before PostgreSQL 8.3, we tried to recover from the
  // crash before exiting, but that seems unwise if we are quitting because
  // we got SIGTERM from init --- there may well not be time for recovery
  // before init decides to SIGKILL us.)
  //
  // Note that the syslogger continues to run.  It will exit when it sees
  // EOF on its input pipe, which happens when there are no more upstream
  // processes.
  if (Shutdown > NoShutdown && pmState === PM_NO_CHILDREN) {
    if (FatalError) {
      ereport(15, $c, 3202, 'PostmasterStateMachine')?.(errmsg("abnormal database system shutdown"));
      ExitPostmaster(1);
    } else {
      // Normal exit from the postmaster is here.  We don't need to log
      // anything here, since the UnlinkLockFiles proc_exit callback
      // will do so, and that should be the last user-visible action.
      ExitPostmaster(0);
    }
  }
  // If the startup process failed, or the user does not want an automatic
  // restart after backend crashes, wait for all non-syslogger children to
  // exit, and then exit postmaster.  We don't try to reinitialize when the
  // startup process fails, because more than likely it will just fail again
  // and we will keep trying forever.
  if (pmState === PM_NO_CHILDREN) {
    if (StartupStatus === STARTUP_CRASHED) {
      ereport(15, $c, 3227, 'PostmasterStateMachine')?.(errmsg("shutting down due to startup process failure"));
      ExitPostmaster(1);
    }
    if (!restart_after_crash) {
      ereport(15, $c, 3233, 'PostmasterStateMachine')?.(errmsg("shutting down because \"restart_after_crash\" is off"));
      ExitPostmaster(1);
    }
  }
  // If we need to recover from a crash, wait for all non-syslogger children
  // to exit, then reset shmem and start the startup process.
  if (FatalError && pmState === PM_NO_CHILDREN) {
    ereport(15, $c, 3245, 'PostmasterStateMachine')?.(errmsg("all server processes terminated; reinitializing"));
    // remove leftover temporary files after a crash
    if (remove_temp_files_after_crash) {
      RemovePgTempFiles();
    }
    // allow background workers to immediately restart
    ResetBackgroundWorkerCrashTimes();
    shmem_exit(1);
    // re-read control file into local memory
    LocalProcessControlFile(true);
    // Re-initialize shared memory and semaphores.  Note: We don't call
    // RegisterBuiltinShmemCallbacks(), we keep the old registrations.  In
    // order to re-register structs in extensions, we'd need to reload
    // shared preload libraries, and we don't want to do that.
    ResetShmemAllocator();
    ShmemCallRequestCallbacks();
    CreateSharedMemoryAndSemaphores();
    UpdatePMState(PM_STARTUP);
    // Make sure we can perform I/O while starting up.
    maybe_start_io_workers();
    StartupPMChild = StartChildProcess(B_STARTUP);
    StartupStatus = STARTUP_RUNNING;
    // crash recovery started, reset SIGKILL flag
    AbortStartTime = 0;
    // start accepting server socket connection events again
    ConfigurePostmasterWaitSet(true);
  }
}

export function pmstate_name(state_: number): Ptr {
  switch (state_) {
    case PM_INIT:
      return $("PM_INIT");
    case PM_STARTUP:
      return $("PM_STARTUP");
    case PM_RECOVERY:
      return $("PM_RECOVERY");
    case PM_HOT_STANDBY:
      return $("PM_HOT_STANDBY");
    case PM_RUN:
      return $("PM_RUN");
    case PM_STOP_BACKENDS:
      return $("PM_STOP_BACKENDS");
    case PM_WAIT_BACKENDS:
      return $("PM_WAIT_BACKENDS");
    case PM_WAIT_XLOG_SHUTDOWN:
      return $("PM_WAIT_XLOG_SHUTDOWN");
    case PM_WAIT_XLOG_ARCHIVAL:
      return $("PM_WAIT_XLOG_ARCHIVAL");
    case PM_WAIT_IO_WORKERS:
      return $("PM_WAIT_IO_WORKERS");
    case PM_WAIT_DEAD_END:
      return $("PM_WAIT_DEAD_END");
    case PM_WAIT_CHECKPOINTER:
      return $("PM_WAIT_CHECKPOINTER");
    case PM_NO_CHILDREN:
      return $("PM_NO_CHILDREN");
  }
  abort();
  return $(""); // silence compiler
}

/**
 * Simple wrapper for updating pmState. The main reason to have this wrapper
 * is that it makes it easy to log all state transitions.
 */
export function UpdatePMState(newState: number): void {
  elog(14, $c, 3319, 'UpdatePMState')?.("updating PMState from %s to %s", pmstate_name(pmState), pmstate_name(newState));
  pmState = newState;
}

/**
 * Launch background processes after state change, or relaunch after an
 * existing process has exited.
 *
 * Check the current pmState and the status of any background processes.  If
 * there are any background processes missing that should be running in the
 * current state, but are not, launch them.
 */
export function LaunchMissingBackgroundProcesses(): void {
  // Syslogger is active in all states
  if (SysLoggerPMChild === null && Logging_collector) {
    StartSysLogger();
  }
  // The number of configured workers might have changed, or a prior start
  // of a worker might have failed. Check if we need to start/stop any
  // workers.
  //
  // A config file change will always lead to this function being called, so
  // we always will process the config change in a timely manner.
  maybe_start_io_workers();
  // The checkpointer and the background writer are active from the start,
  // until shutdown is initiated.
  //
  // (If the checkpointer is not running when we enter the
  // PM_WAIT_XLOG_SHUTDOWN state, it is launched one more time to perform
  // the shutdown checkpoint.  That's done in PostmasterStateMachine(), not
  // here.)
  if (pmState === PM_RUN || pmState === PM_RECOVERY || pmState === PM_HOT_STANDBY || pmState === PM_STARTUP) {
    if (CheckpointerPMChild === null) {
      CheckpointerPMChild = StartChildProcess(B_CHECKPOINTER);
    }
    if (BgWriterPMChild === null) {
      BgWriterPMChild = StartChildProcess(B_BG_WRITER);
    }
  }
  // WAL writer is needed only in normal operation (else we cannot be
  // writing any new WAL).
  if (WalWriterPMChild === null && pmState === PM_RUN) {
    WalWriterPMChild = StartChildProcess(B_WAL_WRITER);
  }
  // We don't want autovacuum to run in binary upgrade mode because
  // autovacuum might update relfrozenxid for empty tables before the
  // physical files are put in place.
  if (!IsBinaryUpgrade && AutoVacLauncherPMChild === null && (AutoVacuumingActive() || start_autovac_launcher) && pmState === PM_RUN) {
    AutoVacLauncherPMChild = StartChildProcess(B_AUTOVAC_LAUNCHER);
    if (AutoVacLauncherPMChild !== null) {
      start_autovac_launcher = false; // signal processed
    }
  }
  // If WAL archiving is enabled always, we are allowed to start archiver
  // even during recovery.
  if (PgArchPMChild === null && (XLogArchiveMode > ARCHIVE_MODE_OFF && pmState === PM_RUN || XLogArchiveMode === ARCHIVE_MODE_ALWAYS && (pmState === PM_RECOVERY || pmState === PM_HOT_STANDBY)) && PgArchCanRestart()) {
    PgArchPMChild = StartChildProcess(B_ARCHIVER);
  }
  // If we need to start a slot sync worker, try to do that now
  //
  // We allow to start the slot sync worker when we are on a hot standby,
  // fast or immediate shutdown is not in progress, slot sync parameters are
  // configured correctly, and it is the first time of worker's launch, or
  // enough time has passed since the worker was launched last.
  if (SlotSyncWorkerPMChild === null && pmState === PM_HOT_STANDBY && Shutdown <= SmartShutdown && sync_replication_slots && ValidateSlotSyncParams(LOG) && SlotSyncWorkerCanRestart()) {
    SlotSyncWorkerPMChild = StartChildProcess(B_SLOTSYNC_WORKER);
  }
  // If we need to start a WAL receiver, try to do that now
  //
  // Note: if a walreceiver process is already running, it might seem that
  // we should clear WalReceiverRequested.  However, there's a race
  // condition if the walreceiver terminates and the startup process
  // immediately requests a new one: it's quite possible to get the signal
  // for the request before reaping the dead walreceiver process.  Better to
  // risk launching an extra walreceiver than to miss launching one we need.
  // (The walreceiver code has logic to recognize that it should go away if
  // not needed.)
  if (WalReceiverRequested) {
    if (WalReceiverPMChild === null && (pmState === PM_STARTUP || pmState === PM_RECOVERY || pmState === PM_HOT_STANDBY) && Shutdown <= SmartShutdown) {
      WalReceiverPMChild = StartChildProcess(B_WAL_RECEIVER);
      if (WalReceiverPMChild !== null) {
        WalReceiverRequested = false;
      }
      // else leave the flag set, so we'll try again later
    }
  }
  // If we need to start a WAL summarizer, try to do that now
  if (summarize_wal && WalSummarizerPMChild === null && (pmState === PM_RUN || pmState === PM_HOT_STANDBY) && Shutdown <= SmartShutdown) {
    WalSummarizerPMChild = StartChildProcess(B_WAL_SUMMARIZER);
  }
  // Get other worker processes running, if needed
  if (StartWorkerNeeded || HaveCrashedWorker) {
    maybe_start_bgworkers();
  }
}

/**
 * Return string representation of signal.
 *
 * Because this is only implemented for signals we already rely on in this
 * file we don't need to deal with unimplemented or same-numeric-value signals
 * (as we'd e.g. have to for EWOULDBLOCK / EAGAIN).
 */
export function pm_signame(signal: number): Ptr {
  switch (signal) {
    case 6:
      return $("SIGABRT");
    case 17:
      return $("SIGCHLD");
    case 1:
      return $("SIGHUP");
    case 2:
      return $("SIGINT");
    case 9:
      return $("SIGKILL");
    case 3:
      return $("SIGQUIT");
    case 15:
      return $("SIGTERM");
    case 10:
      return $("SIGUSR1");
    case 12:
      return $("SIGUSR2");
    default:
      // all signals sent by postmaster should be listed here
      return $("(unknown)");
  }
  return $(""); // silence compiler
}

/**
 * Send a signal to a postmaster child process
 *
 * On systems that have setsid(), each child process sets itself up as a
 * process group leader.  For signals that are generally interpreted in the
 * appropriate fashion, we signal the entire process group not just the
 * direct child process.  This allows us to, for example, SIGQUIT a blocked
 * archive_recovery script, or SIGINT a script being run by a backend via
 * system().
 *
 * There is a race condition for recently-forked children: they might not
 * have executed setsid() yet.  So we signal the child directly as well as
 * the group.  We assume such a child will handle the signal before trying
 * to spawn any grandchild processes.  We also assume that signaling the
 * child twice will not cause any problems.
 */
export function signal_child(pmchild: PMChild, signal: number): void {
  const pid: number = pmchild.pid;
  ereport(12, $c, 3501, 'signal_child')?.(errmsg_internal("sending signal %d/%s to %s process with pid %d", signal, pm_signame(signal), GetBackendTypeDesc(pmchild.bkend_type), pmchild.pid));
  if (kill(pid, signal) < 0) {
    elog(12, $c, 3508, 'signal_child')?.("kill(%ld,%d) failed: %m", pid, signal);
  }
  switch (signal) {
    case SIGINT:
    case SIGTERM:
    case SIGQUIT:
    case SIGKILL:
    case SIGABRT:
      if (kill(-pid, signal) < 0) {
        elog(12, $c, 3518, 'signal_child')?.("kill(%ld,%d) failed: %m", -pid, signal);
      }
      break;
    default:
      break;
  }
}

/** Send a signal to the targeted children. */
export function SignalChildren(signal: number, targetMask: BackendTypeMask): boolean {
  let signaled: boolean = false;
  const iter = new dlist_iter();
  for (iter.end = ActiveChildList, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const bp: PMChild = containerOf(iter.cur, PMChild, 32);
    // If we need to distinguish between B_BACKEND and B_WAL_SENDER, check
    // if any B_BACKEND backends have recently announced that they are
    // actually WAL senders.
    if (btmask_contains(targetMask.$clone(), B_WAL_SENDER) !== btmask_contains(targetMask.$clone(), B_BACKEND) && bp.bkend_type === B_BACKEND) {
      if (IsPostmasterChildWalSender(bp.child_slot)) {
        bp.bkend_type = B_WAL_SENDER;
      }
    }
    if (!btmask_contains(targetMask.$clone(), bp.bkend_type)) {
      continue;
    }
    signal_child(bp, signal);
    signaled = true;
  }
  return signaled;
}

/**
 * Send a termination signal to children.  This considers all of our children
 * processes, except syslogger.
 */
export function TerminateChildren(signal: number): void {
  SignalChildren(signal, btmask_all_except_n(1, new Int32Array([B_LOGGER])));
  if (StartupPMChild !== null) {
    if (signal === SIGQUIT || signal === SIGKILL || signal === SIGABRT) {
      StartupStatus = STARTUP_SIGNALED;
    }
  }
}

/**
 * BackendStartup -- start backend process
 *
 * returns: STATUS_ERROR if the fork failed, STATUS_OK otherwise.
 *
 * Note: if you change this code, also consider StartAutovacuumWorker and
 * StartBackgroundWorker.
 */
export function BackendStartup(client_sock: ClientSocket): number {
  let bn: PMChild = null;
  let pid: number = 0;
  let cac: CAC_state = 0;
  const startup_data = new BackendStartupData();
  // Capture time that Postmaster got a socket from accept (for logging
  // connection establishment and setup total duration).
  startup_data.socket_created = GetCurrentTimestamp();
  // Allocate and assign the child slot.  Note we must do this before
  // forking, so that we can handle failures (out of memory or child-process
  // slots) cleanly.
  cac = canAcceptConnections(B_BACKEND);
  if (cac === CAC_OK) {
    // Can change later to B_WAL_SENDER
    bn = AssignPostmasterChildSlot(B_BACKEND);
    if (bn === null) {
      // Too many regular child processes; launch a dead-end child
      // process instead.
      cac = CAC_TOOMANY;
    }
  }
  if (bn === null) {
    bn = AllocDeadEndChild();
    if (bn === null) {
      ereport(15, $c, 3621, 'BackendStartup')?.(errcode(8389), errmsg("out of memory"));
      return STATUS_ERROR;
    }
  }
  // Pass down canAcceptConnections state
  startup_data.canAcceptConnections = cac;
  bn.rw = null;
  // Hasn't asked to be notified about any bgworkers yet
  bn.bgworker_notify = false;
  pid = postmaster_child_launch(bn.bkend_type, bn.child_slot, startup_data, BackendStartupData.$size, client_sock);
  if (pid < 0) {
    // in parent, fork failed
    const save_errno: number = errno;
    ReleasePostmasterChildSlot(bn);
    set_errno(save_errno);
    ereport(15, $c, 3645, 'BackendStartup')?.(errmsg("could not fork new process for connection: %m"));
    report_fork_failure_to_client(client_sock, save_errno);
    return STATUS_ERROR;
  }
  // in parent, successful fork
  ereport(13, $c, 3652, 'BackendStartup')?.(errmsg_internal("forked new %s, pid=%d socket=%d", GetBackendTypeDesc(bn.bkend_type), pid, client_sock.sock));
  // Everything's been successful, it's safe to add this backend to our list
  // of backends.
  bn.pid = pid;
  return STATUS_OK;
}

/**
 * Try to report backend fork() failure to client before we close the
 * connection.  Since we do not care to risk blocking the postmaster on
 * this connection, we set the connection to non-blocking and try only once.
 *
 * This is grungy special-purpose code; we cannot use backend libpq since
 * it's not up and running.
 */
export function report_fork_failure_to_client(client_sock: ClientSocket, errnum: number): void {
  let rc: number = 0;
  const buffer = newBytes(1000);
  // Format the error message packet (always V2 protocol)
  pg_snprintf(buffer, 1000, "E%s%s\n", "could not fork new process for connection: ", pg_strerror(errnum));
  // Set port to non-blocking.  Don't do send() if this fails
  if (!pg_set_noblock(client_sock.sock)) {
    return;
  }
  // We'll retry after EINTR, but ignore all other failures
  do {
    rc = send(client_sock.sock, buffer, strlen(buffer) + 1, 0) | 0;
  } while (rc < 0 && errno === EINTR);
}

/**
 * ExitPostmaster -- cleanup
 *
 * Do NOT call exit() directly --- always go through here!
 */
export function ExitPostmaster(status: number): never {
  // should cleanup shared memory and kill all backends
  // Not sure of the semantics here.  When the Postmaster dies, should the
  // backends all be killed? probably not.
  //
  // MUST    -- vadim 05-10-1999
  proc_exit(status);
  throw new Error('unreachable');
}

/**
 * Handle pmsignal conditions representing requests from backends,
 * and check for promote and logrotate requests from pg_ctl.
 */
export function process_pm_pmsignal(): void {
  let request_state_update: boolean = false;
  pending_pm_pmsignal = 0;
  ereport(13, $c, 3742, 'process_pm_pmsignal')?.(errmsg_internal("postmaster received pmsignal signal"));
  // RECOVERY_STARTED and BEGIN_HOT_STANDBY signals are ignored in
  // unexpected states. If the startup process quickly starts up, completes
  // recovery, exits, we might process the death of the startup process
  // first. We don't want to go back to recovery in that case.
  if (CheckPostmasterSignal(PMSIGNAL_RECOVERY_STARTED) && pmState === PM_STARTUP && Shutdown === NoShutdown) {
    // WAL redo has started. We're out of reinitialization.
    FatalError = false;
    AbortStartTime = 0;
    set_reachedConsistency(false);
    // Start the archiver if we're responsible for (re-)archiving received
    // files.
    if (XLogArchiveMode === ARCHIVE_MODE_ALWAYS) {
      PgArchPMChild = StartChildProcess(B_ARCHIVER);
    }
    // If we aren't planning to enter hot standby mode later, treat
    // RECOVERY_STARTED as meaning we're out of startup, and report status
    // accordingly.
    if (!EnableHotStandby) {
      AddToDataDirLockFile(LOCK_FILE_LINE_PM_STATUS, $("standby "));
    }
    UpdatePMState(PM_RECOVERY);
  }
  if (CheckPostmasterSignal(PMSIGNAL_RECOVERY_CONSISTENT) && pmState === PM_RECOVERY && Shutdown === NoShutdown) {
    set_reachedConsistency(true);
  }
  if (CheckPostmasterSignal(PMSIGNAL_BEGIN_HOT_STANDBY) && (pmState === PM_RECOVERY && Shutdown === NoShutdown)) {
    ereport(15, $c, 3792, 'process_pm_pmsignal')?.(errmsg("database system is ready to accept read-only connections"));
    // Report status
    AddToDataDirLockFile(LOCK_FILE_LINE_PM_STATUS, $("ready   "));
    UpdatePMState(PM_HOT_STANDBY);
    connsAllowed = true;
    // Some workers may be scheduled to start now
    StartWorkerNeeded = true;
  }
  // Process IO worker start requests.
  if (CheckPostmasterSignal(PMSIGNAL_IO_WORKER_GROW)) {
    // No local flag, as the state is exposed through pgaio_worker_*()
    // functions.  This signal is received on potentially actionable level
    // changes, so that maybe_start_io_workers() will run.
  }
  // Process background worker state changes.
  if (CheckPostmasterSignal(PMSIGNAL_BACKGROUND_WORKER_CHANGE)) {
    // Accept new worker requests only if not stopping.
    BackgroundWorkerStateChange(pmState < PM_STOP_BACKENDS);
    StartWorkerNeeded = true;
  }
  // Tell syslogger to rotate logfile if requested
  if (SysLoggerPMChild !== null) {
    if (CheckLogrotateSignal()) {
      signal_child(SysLoggerPMChild, SIGUSR1);
      RemoveLogrotateSignalFiles();
    } else if (CheckPostmasterSignal(PMSIGNAL_ROTATE_LOGFILE)) {
      signal_child(SysLoggerPMChild, SIGUSR1);
    }
  }
  if (CheckPostmasterSignal(PMSIGNAL_START_AUTOVAC_LAUNCHER) && Shutdown <= SmartShutdown && pmState < PM_STOP_BACKENDS) {
    // Start one iteration of the autovacuum daemon, even if autovacuuming
    // is nominally not enabled.  This is so we can have an active defense
    // against transaction ID wraparound.  We set a flag for the main loop
    // to do it rather than trying to do it here --- this is because the
    // autovac process itself may send the signal, and we want to handle
    // that by launching another iteration as soon as the current one
    // completes.
    start_autovac_launcher = true;
  }
  if (CheckPostmasterSignal(PMSIGNAL_START_AUTOVAC_WORKER) && Shutdown <= SmartShutdown && pmState < PM_STOP_BACKENDS) {
    // The autovacuum launcher wants us to start a worker process.
    StartAutovacuumWorker();
  }
  if (CheckPostmasterSignal(PMSIGNAL_START_WALRECEIVER)) {
    // Startup Process wants us to start the walreceiver process.
    WalReceiverRequested = true;
  }
  if (CheckPostmasterSignal(PMSIGNAL_XLOG_IS_SHUTDOWN)) {
    // Checkpointer completed the shutdown checkpoint
    if (pmState === PM_WAIT_XLOG_SHUTDOWN) {
      // If we have an archiver subprocess, tell it to do a last archive
      // cycle and quit. Likewise, if we have walsender processes, tell
      // them to send any remaining WAL and quit.
      // Waken archiver for the last time
      if (PgArchPMChild !== null) {
        signal_child(PgArchPMChild, SIGUSR2);
      }
      // Waken walsenders for the last time. No regular backends should
      // be around anymore.
      SignalChildren(SIGUSR2, btmask(B_WAL_SENDER));
      UpdatePMState(PM_WAIT_XLOG_ARCHIVAL);
    } else if (!FatalError && Shutdown !== ImmediateShutdown) {
      // Checkpointer only ought to perform the shutdown checkpoint
      // during shutdown.  If somehow checkpointer did so in another
      // situation, we have no choice but to crash-restart.
      //
      // It's possible however that we get PMSIGNAL_XLOG_IS_SHUTDOWN
      // outside of PM_WAIT_XLOG_SHUTDOWN if an orderly shutdown was
      // "interrupted" by a crash or an immediate shutdown.
      ereport(15, $c, 3903, 'process_pm_pmsignal')?.(errmsg("WAL was shut down unexpectedly"));
      // Doesn't seem likely to help to take send_abort_for_crash into
      // account here.
      HandleFatalError(PMQUIT_FOR_CRASH, false);
    }
    // Need to run PostmasterStateMachine() to check if we already can go
    // to the next state.
    request_state_update = true;
  }
  // Try to advance postmaster's state machine, if a child requests it.
  if (CheckPostmasterSignal(PMSIGNAL_ADVANCE_STATE_MACHINE)) {
    request_state_update = true;
  }
  // Be careful about the order of this action relative to this function's
  // other actions.  Generally, this should be after other actions, in case
  // they have effects PostmasterStateMachine would need to know about.
  // However, we should do it before the CheckPromoteSignal step, which
  // cannot have any (immediate) effect on the state machine, but does
  // depend on what state we're in now.
  if (request_state_update) {
    PostmasterStateMachine();
  }
  if (StartupPMChild !== null && (pmState === PM_STARTUP || pmState === PM_RECOVERY || pmState === PM_HOT_STANDBY) && CheckPromoteSignal()) {
    // Tell startup process to finish recovery.
    //
    // Leave the promote signal file in place and let the Startup process
    // do the unlink.
    signal_child(StartupPMChild, SIGUSR2);
  }
}

/**
 * Dummy signal handler
 *
 * We use this for signals that we don't actually use in the postmaster,
 * but we do use in backends.  If we were to PG_SIG_IGN such signals in the
 * postmaster, then a newly started backend might drop a signal that arrives
 * before it's able to reconfigure its signal processing.  (See notes in
 * tcop/postgres.c.)
 */
export function dummy_handler(postgres_signal_arg: number, pg_siginfo: pg_signal_info): void {

}

/** Count up number of child processes of specified types. */
export function CountChildren(targetMask: BackendTypeMask): number {
  let cnt: number = 0;
  const iter = new dlist_iter();
  for (iter.end = ActiveChildList, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const bp: PMChild = containerOf(iter.cur, PMChild, 32);
    // If we need to distinguish between B_BACKEND and B_WAL_SENDER, check
    // if any B_BACKEND backends have recently announced that they are
    // actually WAL senders.
    if (btmask_contains(targetMask.$clone(), B_WAL_SENDER) !== btmask_contains(targetMask.$clone(), B_BACKEND) && bp.bkend_type === B_BACKEND) {
      if (IsPostmasterChildWalSender(bp.child_slot)) {
        bp.bkend_type = B_WAL_SENDER;
      }
    }
    if (!btmask_contains(targetMask.$clone(), bp.bkend_type)) {
      continue;
    }
    ereport(11, $c, 3998, 'CountChildren')?.(errmsg_internal("%s process %d is still running", GetBackendTypeDesc(bp.bkend_type), bp.pid));
    cnt++;
  }
  return cnt;
}

/**
 * StartChildProcess -- start an auxiliary process for the postmaster
 *
 * "type" determines what kind of child will be started.  All child types
 * initially go to AuxiliaryProcessMain, which will handle common setup.
 *
 * Return value of StartChildProcess is subprocess' PMChild entry, or NULL on
 * failure.
 */
export function StartChildProcess(type: BackendType): PMChild {
  let pmchild: PMChild = null;
  let pid: number = 0;
  pmchild = AssignPostmasterChildSlot(type);
  if (pmchild === null) {
    if (type === B_AUTOVAC_WORKER) {
      ereport(15, $c, 4027, 'StartChildProcess')?.(errcode(16581), errmsg("no slot available for new autovacuum worker process"));
    } else {
      // shouldn't happen because we allocate enough slots
      elog(15, $c, 4033, 'StartChildProcess')?.("no postmaster child slot available for aux process");
    }
    return null;
  }
  pid = postmaster_child_launch(type, pmchild.child_slot, null, 0, null);
  if (pid < 0) {
    // in parent, fork failed
    ReleasePostmasterChildSlot(pmchild);
    ereport(15, $c, 4043, 'StartChildProcess')?.(errmsg("could not fork \"%s\" process: %m", PostmasterChildName(type)));
    // fork failure is fatal during startup, but there's no need to choke
    // immediately if starting other child types fails.
    if (type === B_STARTUP) {
      ExitPostmaster(1);
    }
    return null;
  }
  // in parent, successful fork
  pmchild.pid = pid;
  return pmchild;
}

/** StartSysLogger -- start the syslogger process */
export function StartSysLogger(): void {
  SysLoggerPMChild = AssignPostmasterChildSlot(B_LOGGER);
  if (SysLoggerPMChild === null) {
    throw elog(24, $c, 4070, 'StartSysLogger')("no postmaster child slot available for syslogger");
  }
  SysLoggerPMChild.pid = SysLogger_Start(SysLoggerPMChild.child_slot);
  if (SysLoggerPMChild.pid === 0) {
    ReleasePostmasterChildSlot(SysLoggerPMChild);
    SysLoggerPMChild = null;
  }
}

/**
 * StartAutovacuumWorker
 *   Start an autovac worker process.
 *
 * This function is here because it enters the resulting PID into the
 * postmaster's private backends list.
 *
 * NB -- this code very roughly matches BackendStartup.
 */
export function StartAutovacuumWorker(): void {
  let bn: PMChild = null;
  // If not in condition to run a process, don't try, but handle it like a
  // fork failure.  This does not normally happen, since the signal is only
  // supposed to be sent by autovacuum launcher when it's OK to do it, but
  // we have to check to avoid race-condition problems during DB state
  // changes.
  if (canAcceptConnections(B_AUTOVAC_WORKER) === CAC_OK) {
    bn = StartChildProcess(B_AUTOVAC_WORKER);
    if (bn) {
      bn.bgworker_notify = false;
      bn.rw = null;
      return;
    }
    // fork failed, fall through to report -- actual error message was
    // logged by StartChildProcess
  }
  // Report the failure to the launcher, if it's running.  (If it's not, we
  // might not even be connected to shared memory, so don't try to call
  // AutoVacWorkerFailed.)  Note that we also need to signal it so that it
  // responds to the condition, but we don't do that here, instead waiting
  // for ServerLoop to do it.  This way we avoid a ping-pong signaling in
  // quick succession between the autovac launcher and postmaster in case
  // things get ugly.
  if (AutoVacLauncherPMChild !== null) {
    AutoVacWorkerFailed();
    avlauncher_needs_signal = true;
  }
}

/** Create the opts file */
export function CreateOptsFile(argc: number, argv: Arr<Ptr>, fullprogname: Ptr): boolean {
  let fp: FILE = null;
  let i: number = 0;
  if ((fp = fopen($("postmaster.opts"), $("w"))) === null) {
    ereport(15, $c, 4148, 'CreateOptsFile')?.(errcode_for_file_access(), errmsg("could not create file \"%s\": %m", "postmaster.opts"));
    return false;
  }
  pg_fprintf(fp, "%s", fullprogname);
  for (i = 1; i < argc; i++) {
    pg_fprintf(fp, " \"%s\"", argv[i]);
  }
  fputs($("\n"), fp);
  if (fclose(fp)) {
    ereport(15, $c, 4161, 'CreateOptsFile')?.(errcode_for_file_access(), errmsg("could not write file \"%s\": %m", "postmaster.opts"));
    return false;
  }
  return true;
}

/**
 * Start a new bgworker.
 * Starting time conditions must have been checked already.
 *
 * Returns true on success, false on failure.
 * In either case, update the RegisteredBgWorker's state appropriately.
 *
 * NB -- this code very roughly matches BackendStartup.
 */
export function StartBackgroundWorker(rw: RegisteredBgWorker): boolean {
  let bn: PMChild = null;
  let worker_pid: number = 0;
  // Allocate and assign the child slot.  Note we must do this before
  // forking, so that we can handle failures (out of memory or child-process
  // slots) cleanly.
  //
  // Treat failure as though the worker had crashed.  That way, the
  // postmaster will wait a bit before attempting to start it again; if we
  // tried again right away, most likely we'd find ourselves hitting the
  // same resource-exhaustion condition.
  bn = AssignPostmasterChildSlot(B_BG_WORKER);
  if (bn === null) {
    ereport(15, $c, 4201, 'StartBackgroundWorker')?.(errcode(16581), errmsg("no slot available for new background worker process"));
    rw.rw_crashed_at = GetCurrentTimestamp();
    return false;
  }
  bn.rw = rw;
  bn.bkend_type = B_BG_WORKER;
  bn.bgworker_notify = false;
  ereport(14, $c, 4211, 'StartBackgroundWorker')?.(errmsg_internal("starting background worker process \"%s\"", rw.rw_worker.bgw_name));
  worker_pid = postmaster_child_launch(B_BG_WORKER, bn.child_slot, rw.rw_worker, BackgroundWorker.$size, null);
  if (worker_pid === -1) {
    // in postmaster, fork failed ...
    ereport(15, $c, 4220, 'StartBackgroundWorker')?.(errmsg("could not fork background worker process: %m"));
    // undo what AssignPostmasterChildSlot did
    ReleasePostmasterChildSlot(bn);
    // mark entry as crashed, so we'll try again later
    rw.rw_crashed_at = GetCurrentTimestamp();
    return false;
  }
  // in postmaster, fork successful ...
  rw.rw_pid = worker_pid;
  bn.pid = rw.rw_pid;
  ReportBackgroundWorkerPID(rw);
  return true;
}

/**
 * Does the current postmaster state require starting a worker with the
 * specified start_time?
 */
export function bgworker_should_start_now(start_time: BgWorkerStartTime): boolean {
  switch (pmState) {
    case PM_NO_CHILDREN:
    case PM_WAIT_CHECKPOINTER:
    case PM_WAIT_DEAD_END:
    case PM_WAIT_XLOG_ARCHIVAL:
    case PM_WAIT_XLOG_SHUTDOWN:
    case PM_WAIT_IO_WORKERS:
    case PM_WAIT_BACKENDS:
    case PM_STOP_BACKENDS:
      break;
    case PM_RUN:
      if (start_time === BgWorkerStart_RecoveryFinished) {
        return true;
      }
    case PM_HOT_STANDBY:
      if (start_time === BgWorkerStart_ConsistentState) {
        return true;
      }
    case PM_RECOVERY:
    case PM_STARTUP:
    case PM_INIT:
      if (start_time === BgWorkerStart_PostmasterStart) {
        return true;
      }
  }
  return false;
}

/**
 * If the time is right, start background worker(s).
 *
 * As a side effect, the bgworker control variables are set or reset
 * depending on whether more workers may need to be started.
 *
 * We limit the number of workers started per call, to avoid consuming the
 * postmaster's attention for too long when many such requests are pending.
 * As long as StartWorkerNeeded is true, ServerLoop will not block and will
 * call this function again after dealing with any other issues.
 */
export function maybe_start_bgworkers(): void {
  let num_launched: number = 0;
  let now: TimestampTz = 0n;
  // During crash recovery, we have no need to be called until the state
  // transition out of recovery.
  if (FatalError) {
    StartWorkerNeeded = false;
    HaveCrashedWorker = false;
    return;
  }
  // Don't need to be called again unless we find a reason for it below
  StartWorkerNeeded = false;
  HaveCrashedWorker = false;
  const iter = new dlist_mutable_iter();
  for (iter.end = BackgroundWorkerList, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    let rw: RegisteredBgWorker = null;
    rw = containerOf(iter.cur, RegisteredBgWorker, 1496);
    // ignore if already running
    if (rw.rw_pid !== 0) {
      continue;
    }
    // if marked for death, clean up and remove from list
    if (rw.rw_terminate) {
      ForgetBackgroundWorker(rw);
      continue;
    }
    // If this worker has crashed previously, maybe it needs to be
    // restarted (unless on registration it specified it doesn't want to
    // be restarted at all).  Check how long ago did a crash last happen.
    // If the last crash is too recent, don't start it right away; let it
    // be restarted once enough time has passed.
    if (rw.rw_crashed_at !== 0n) {
      if (rw.rw_worker.bgw_restart_time === BGW_NEVER_RESTART) {
        let notify_pid: number = 0;
        notify_pid = rw.rw_worker.bgw_notify_pid;
        ForgetBackgroundWorker(rw);
        // Report worker is gone now.
        if (notify_pid !== 0) {
          kill(notify_pid, SIGUSR1);
        }
        continue;
      }
      // read system time only when needed
      if (now === 0n) {
        now = GetCurrentTimestamp();
      }
      if (!TimestampDifferenceExceeds(rw.rw_crashed_at, now, rw.rw_worker.bgw_restart_time * 1000)) {
        // Set flag to remember that we have workers to start later
        HaveCrashedWorker = true;
        continue;
      }
    }
    if (bgworker_should_start_now(rw.rw_worker.bgw_start_time)) {
      // reset crash time before trying to start worker
      rw.rw_crashed_at = 0n;
      // Try to start the worker.
      //
      // On failure, give up processing workers for now, but set
      // StartWorkerNeeded so we'll come back here on the next iteration
      // of ServerLoop to try again.  (We don't want to wait, because
      // there might be additional ready-to-run workers.)  We could set
      // HaveCrashedWorker as well, since this worker is now marked
      // crashed, but there's no need because the next run of this
      // function will do that.
      if (!StartBackgroundWorker(rw)) {
        StartWorkerNeeded = true;
        return;
      }
      // If we've launched as many workers as allowed, quit, but have
      // ServerLoop call us again to look for additional ready-to-run
      // workers.  There might not be any, but we'll find out the next
      // time we run.
      if (++num_launched >= MAX_BGWORKERS_TO_LAUNCH) {
        StartWorkerNeeded = true;
        return;
      }
    }
  }
}

export function maybe_reap_io_worker(pid: number): boolean {
  for (let i: number = 0; i < MAX_IO_WORKERS; ++i) {
    if (io_worker_children[i] !== null && io_worker_children[i].pid === pid) {
      ReleasePostmasterChildSlot(io_worker_children[i]);
      --io_worker_count;
      io_worker_children[i] = null;
      return true;
    }
  }
  return false;
}

/**
 * Returns the next time at which maybe_start_io_workers() would start one or
 * more I/O workers.  Any time in the past means ASAP, and 0 means no worker
 * is currently scheduled.
 *
 * This is called by DetermineSleepTime() and also maybe_start_io_workers()
 * itself, to make sure that they agree.
 */
export function maybe_start_io_workers_scheduled_at(): TimestampTz {
  if (!pgaio_workers_enabled()) {
    return 0n;
  }
  // If we're in final shutting down state, then we're just waiting for all
  // processes to exit.
  if (pmState >= PM_WAIT_IO_WORKERS) {
    return 0n;
  }
  // Don't start new workers during an immediate shutdown either.
  if (Shutdown >= ImmediateShutdown) {
    return 0n;
  }
  // Don't start new workers if we're in the shutdown phase of a crash
  // restart. But we *do* need to start if we're already starting up again.
  if (FatalError && pmState >= PM_STOP_BACKENDS) {
    return 0n;
  }
  // Don't start a worker if we're at or above the maximum.  (Excess workers
  // exit when the GUC is lowered, but the count can be temporarily too high
  // until they are reaped.)
  if (io_worker_count >= io_max_workers) {
    return 0n;
  }
  // If we're under the minimum, start a worker as soon as possible.
  if (io_worker_count < io_min_workers) {
    return TIMESTAMP_MINUS_INFINITY; // start worker ASAP
  }
  // Only proceed if a "grow" signal has been received from a worker.
  if (!pgaio_worker_pm_test_grow_signal_sent()) {
    return 0n;
  }
  // maybe_start_io_workers() should start a new I/O worker after this time,
  // or as soon as possible if is already in the past.
  return io_worker_launch_next_time;
}

/**
 * Start I/O workers if required.  Used at startup, to respond to change of
 * the io_min_workers GUC, when asked to start a new one due to submission
 * queue backlog, and after workers terminate in response to errors (by
 * starting "replacement" workers).
 */
export function maybe_start_io_workers(): void {
  let scheduled_at: TimestampTz = 0n;
  while ((scheduled_at = maybe_start_io_workers_scheduled_at()) !== 0n) {
    const now: TimestampTz = GetCurrentTimestamp();
    let child: PMChild = null;
    let i: number = 0;
    // Still waiting for the scheduled time?
    if (scheduled_at > now) {
      break;
    }
    // Compute next launch time relative to the previous value, so that
    // time spent on the postmaster's other duties don't result in an
    // inaccurate launch interval.
    io_worker_launch_next_time = BigInt.asIntN(64, io_worker_launch_next_time + BigInt.asIntN(64, BigInt(io_worker_launch_interval) * 1000n));
    // If that's already in the past, the interval is either impossibly
    // short or we received no requests for new workers for a period.
    // Compute a new future time relative to now instead.
    if (io_worker_launch_next_time <= now) {
      io_worker_launch_next_time = BigInt.asIntN(64, now + BigInt.asIntN(64, BigInt(io_worker_launch_interval) * 1000n));
    }
    // Check if a grow signal has been received, but the grow request has
    // been canceled since then because work ran out.  We've still
    // advanced the next launch time, to suppress repeat signals from
    // workers until then.
    if (io_worker_count >= io_min_workers && !pgaio_worker_pm_test_grow()) {
      pgaio_worker_pm_clear_grow_signal_sent();
      break;
    }
    // find unused entry in io_worker_children array
    for (i = 0; i < MAX_IO_WORKERS; ++i) {
      if (io_worker_children[i] === null) {
        break;
      }
    }
    if (i === MAX_IO_WORKERS) {
      throw elog(21, $c, 4534, 'maybe_start_io_workers')("could not find a free IO worker slot");
    }
    // Try to launch one.
    child = StartChildProcess(B_IO_WORKER);
    if (child !== null) {
      io_worker_children[i] = child;
      ++io_worker_count;
    } else {
      // Fork failure: we'll try again after the launch interval
      // expires, or be called again without delay if we don't yet have
      // io_min_workers.  Don't loop here though, the postmaster has
      // other duties.
      break;
    }
  }
  // Workers decide when to shut down by themselves, according to the
  // io_max_workers and io_worker_idle_timeout GUCs.
}

/**
 * When a backend asks to be notified about worker state changes, we
 * set a flag in its backend entry.  The background worker machinery needs
 * to know when such backends exit.
 */
export function PostmasterMarkPIDForWorkerNotify(pid: number): boolean {
  let bp: PMChild = null;
  const iter = new dlist_iter();
  for (iter.end = ActiveChildList, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    bp = containerOf(iter.cur, PMChild, 32);
    if (bp.pid === pid) {
      bp.bgworker_notify = true;
      return true;
    }
  }
  return false;
}

// WIN32

/**
 * Initialize one and only handle for monitoring postmaster death.
 *
 * Called once in the postmaster, so that child processes can subsequently
 * monitor if their parent is dead.
 */
export function InitPostmasterDeathWatchHandle(): void {
  // Create a pipe. Postmaster holds the write end of the pipe open
  // (POSTMASTER_FD_OWN), and children hold the read end. Children can pass
  // the read file descriptor to select() to wake up in case postmaster
  // dies, or check for postmaster death with a (read() == 0). Children must
  // close the write end as soon as possible after forking, because EOF
  // won't be signaled in the read end until all processes have closed the
  // write fd. That is taken care of in ClosePostmasterPorts().
  if (pipe(postmaster_alive_fds) < 0) {
    throw ereport(22, $c, 4718, 'InitPostmasterDeathWatchHandle')(errcode_for_file_access(), errmsg_internal("could not create pipe to monitor postmaster death: %m"));
  }
  // Notify fd.c that we've eaten two FDs for the pipe.
  ReserveExternalFD();
  ReserveExternalFD();
  // Set O_NONBLOCK to allow testing for the fd's presence with a read()
  // call.
  if (fcntl(postmaster_alive_fds[POSTMASTER_FD_WATCH], F_SETFL, O_NONBLOCK) === -1) {
    throw ereport(22, $c, 4731, 'InitPostmasterDeathWatchHandle')(errcode_for_socket_access(), errmsg_internal("could not set postmaster death monitoring pipe to nonblocking mode: %m"));
  }
  // WIN32
}

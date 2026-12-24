// startup.c
//
// The Startup process initialises the server and performs any recovery
// actions that have been specified. Notice that there is no "main loop"
// since the Startup process ends as soon as initialisation is complete.
// (in standby mode, one can think of the replay loop as a main loop,
// though.)
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/postmaster/startup.c
import { StartupXLOG } from '../access/transam/xlog.ts';
import { PrimaryConnInfo, PrimarySlotName, StartupRequestWalReceiverRestart, WakeupRecovery, wal_receiver_create_temp_slot } from '../access/transam/xlogrecovery.ts';
import { standbyState } from '../access/transam/xlogutils.ts';
import { UnBlockSig } from '../libpq/pqsignal.ts';
import { AuxiliaryProcessMainCommon } from './auxprocess.ts';
import { on_shmem_exit, proc_exit } from '../storage/ipc/ipc.ts';
import { PostmasterIsAliveInternal } from '../storage/ipc/pmsignal.ts';
import { ProcessProcSignalBarrier, procsignal_sigusr1_handler } from '../storage/ipc/procsignal.ts';
import { ShutdownRecoveryTransactionEnvironment, StandbyDeadLockHandler, StandbyLockTimeoutHandler, StandbyTimeoutHandler } from '../storage/ipc/standby.ts';
import { GetCurrentTimestamp, TimestampDifference } from '../utils/adt/timestamp.ts';
import { IsUnderPostmaster, LogMemoryContextPending, ProcSignalBarrierPending } from '../utils/init/globals.ts';
import { ProcessConfigFile } from '../utils/misc/guc-file.ts';
import { InitializeTimeouts, RegisterTimeout, disable_timeout, enable_timeout_every } from '../utils/misc/timeout.ts';
import { ProcessLogMemoryContextInterrupt, pstrdup } from '../utils/mmgr/mcxt.ts';
import { STANDBY_DISABLED } from '../../include/access/xlogutils.ts';
import { SIGCHLD, SIGHUP, SIGINT, SIGPIPE, SIGTERM, SIGUSR1, SIGUSR2, SIG_SETMASK } from '../../include/system.ts';
import { PGC_SIGHUP } from '../../include/utils/guc.ts';
import { STANDBY_DEADLOCK_TIMEOUT, STANDBY_LOCK_TIMEOUT, STANDBY_TIMEOUT, STARTUP_PROGRESS_TIMEOUT } from '../../include/utils/timeout.ts';
import { $, Arr, Datum, Ptr, intPtr } from '../../runtime/c.ts';
import { strcmp } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { exit, pqsignal_be, sigprocmask } from '../../runtime/process.ts';
import type { pg_signal_info } from '../../include/c.ts';
import type { TimestampTz } from '../../include/datatype/timestamp.ts';

export const POSTMASTER_POLL_RATE_LIMIT = 1024;

// On systems that need to make a system call to find out if the postmaster has
// gone away, we'll do so only every Nth call to ProcessStartupProcInterrupts().
// This only affects how long it takes us to detect the condition while we're
// busy replaying WAL.  Latch waits and similar which should react immediately
// through the usual techniques.
// Flags set by interrupt handlers for later service in the redo loop.
export let got_SIGHUP: number = 0;
export function set_got_SIGHUP(v: number): number { return (got_SIGHUP = v); }

export let shutdown_requested: number = 0;
export function set_shutdown_requested(v: number): number { return (shutdown_requested = v); }

export let promote_signaled: number = 0;
export function set_promote_signaled(v: number): number { return (promote_signaled = v); }

// Flag set when executing a restore command, to tell SIGTERM signal handler
// that it's safe to just proc_exit.
export let in_restore_command: number = 0;
export function set_in_restore_command(v: number): number { return (in_restore_command = v); }

// Time at which the most recent startup operation started.
export let startup_progress_phase_start_time: TimestampTz = 0n;
export function set_startup_progress_phase_start_time(v: TimestampTz): TimestampTz { return (startup_progress_phase_start_time = v); }

// Indicates whether the startup progress interval mentioned by the user is
// elapsed or not. TRUE if timeout occurred, FALSE otherwise.
export let startup_progress_timer_expired: number = 0;
export function set_startup_progress_timer_expired(v: number): number { return (startup_progress_timer_expired = v); }

// Time between progress updates for long-running startup operations.
export let log_startup_progress_interval: number = 10000; // 10 sec
export function set_log_startup_progress_interval(v: number): number { return (log_startup_progress_interval = v); }

// Signal handlers

// Callbacks

// signal handler routines

/** SIGUSR2: set flag to finish recovery */
export function StartupProcTriggerHandler(postgres_signal_arg: number, pg_siginfo: pg_signal_info): void {
  promote_signaled = 1;
  WakeupRecovery();
}

/** SIGHUP: set flag to re-read config file at next convenient time */
export function StartupProcSigHupHandler(postgres_signal_arg: number, pg_siginfo: pg_signal_info): void {
  got_SIGHUP = 1;
  WakeupRecovery();
}

/** SIGTERM: set flag to abort redo and exit */
export function StartupProcShutdownHandler(postgres_signal_arg: number, pg_siginfo: pg_signal_info): void {
  if (in_restore_command) {
    proc_exit(1);
  } else {
    shutdown_requested = 1;
  }
  WakeupRecovery();
}

/**
 * Re-read the config file.
 *
 * If one of the critical walreceiver options has changed, request the startup
 * process to restart the walreceiver.
 */
export function StartupRereadConfig(): void {
  const conninfo: Ptr = pstrdup(PrimaryConnInfo);
  const slotname: Ptr = pstrdup(PrimarySlotName);
  const tempSlot: boolean = wal_receiver_create_temp_slot;
  let conninfoChanged: boolean = false;
  let slotnameChanged: boolean = false;
  let tempSlotChanged: boolean = false;
  ProcessConfigFile(PGC_SIGHUP);
  conninfoChanged = strcmp(conninfo, PrimaryConnInfo) !== 0;
  slotnameChanged = strcmp(slotname, PrimarySlotName) !== 0;
  // wal_receiver_create_temp_slot is used only when we have no slot
  // configured.  We do not need to track this change if it has no effect.
  if (!slotnameChanged && strcmp(PrimarySlotName, $("")) === 0) {
    tempSlotChanged = tempSlot !== wal_receiver_create_temp_slot;
  }
  pfree(conninfo);
  pfree(slotname);
  if (conninfoChanged || slotnameChanged || tempSlotChanged) {
    StartupRequestWalReceiverRestart();
  }
}

/** Process various signals that might be sent to the startup process */
let ProcessStartupProcInterrupts$postmaster_poll_count: number = 0;

export function ProcessStartupProcInterrupts(): void {
  // Process any requests or signals received recently.
  if (got_SIGHUP) {
    got_SIGHUP = 0;
    StartupRereadConfig();
  }
  // Check if we were requested to exit without finishing recovery.
  if (shutdown_requested) {
    proc_exit(1);
  }
  // Emergency bailout if postmaster has died.  This is to avoid the
  // necessity for manual cleanup of all postmaster children.  Do this less
  // frequently on systems for which we don't have signals to make that
  // cheap.
  if (IsUnderPostmaster && ProcessStartupProcInterrupts$postmaster_poll_count++ % POSTMASTER_POLL_RATE_LIMIT === 0 && !PostmasterIsAliveInternal()) {
    exit(1);
  }
  // Process barrier events
  if (ProcSignalBarrierPending) {
    ProcessProcSignalBarrier();
  }
  // Perform logging of memory contexts of this process
  if (LogMemoryContextPending) {
    ProcessLogMemoryContextInterrupt();
  }
}

/** signal handler routines */
export function StartupProcExit(code: number, arg: Datum): void {
  // Shutdown the recovery environment
  if (standbyState !== STANDBY_DISABLED) {
    ShutdownRecoveryTransactionEnvironment();
  }
}

/** Startup Process main entry point */
export function StartupProcessMain(startup_data: any, startup_data_len: number): never {
  AuxiliaryProcessMainCommon();
  // Arrange to clean up at startup process exit
  on_shmem_exit(StartupProcExit, 0);
  // Properly accept or ignore signals the postmaster might send us.
  pqsignal_be(SIGHUP, StartupProcSigHupHandler); // reload config file
  pqsignal_be(SIGINT, intPtr(1) as any as any); // ignore query cancel
  pqsignal_be(SIGTERM, StartupProcShutdownHandler); // request shutdown
  // SIGQUIT handler was already set up by InitPostmasterChild
  InitializeTimeouts(); // establishes SIGALRM handler
  pqsignal_be(SIGPIPE, intPtr(1) as any as any);
  pqsignal_be(SIGUSR1, procsignal_sigusr1_handler);
  pqsignal_be(SIGUSR2, StartupProcTriggerHandler);
  // Reset some signals that are accepted by postmaster but not here
  pqsignal_be(SIGCHLD, null);
  // Register timeouts needed for standby mode
  RegisterTimeout(STANDBY_DEADLOCK_TIMEOUT, StandbyDeadLockHandler);
  RegisterTimeout(STANDBY_TIMEOUT, StandbyTimeoutHandler);
  RegisterTimeout(STANDBY_LOCK_TIMEOUT, StandbyLockTimeoutHandler);
  // Unblock signals (they were blocked when the postmaster forked us)
  sigprocmask(SIG_SETMASK, UnBlockSig, null);
  // Do what we came for.
  StartupXLOG();
  // Exit normally. Exit code 0 tells postmaster that we completed recovery
  // successfully.
  proc_exit(0);
  throw new Error('unreachable');
}

export function PreRestoreCommand(): void {
  // Set in_restore_command to tell the signal handler that we should exit
  // right away on SIGTERM. We know that we're at a safe point to do that.
  // Check if we had already received the signal, so that we don't miss a
  // shutdown request received just before this.
  in_restore_command = 1;
  if (shutdown_requested) {
    proc_exit(1);
  }
}

export function PostRestoreCommand(): void {
  in_restore_command = 0;
}

export function IsPromoteSignaled(): boolean {
  return promote_signaled !== 0;
}

export function ResetPromoteSignaled(): void {
  promote_signaled = 0;
}

/** Set a flag indicating that it's time to log a progress report. */
export function startup_progress_timeout_handler(): void {
  startup_progress_timer_expired = 1;
}

export function disable_startup_progress_timeout(): void {
  // Feature is disabled.
  if (log_startup_progress_interval === 0) {
    return;
  }
  disable_timeout(STARTUP_PROGRESS_TIMEOUT, false);
  startup_progress_timer_expired = 0;
}

/** Set the start timestamp of the current operation and enable the timeout. */
export function enable_startup_progress_timeout(): void {
  let fin_time: TimestampTz = 0n;
  // Feature is disabled.
  if (log_startup_progress_interval === 0) {
    return;
  }
  startup_progress_phase_start_time = GetCurrentTimestamp();
  fin_time = BigInt.asIntN(64, startup_progress_phase_start_time + BigInt.asIntN(64, BigInt(log_startup_progress_interval) * 1000n));
  enable_timeout_every(STARTUP_PROGRESS_TIMEOUT, fin_time, log_startup_progress_interval);
}

/**
 * A thin wrapper to first disable and then enable the startup progress
 * timeout.
 */
export function begin_startup_progress_phase(): void {
  // Feature is disabled.
  if (log_startup_progress_interval === 0) {
    return;
  }
  disable_startup_progress_timeout();
  enable_startup_progress_timeout();
}

/**
 * Report whether startup progress timeout has occurred. Reset the timer flag
 * if it did, set the elapsed time to the out parameters and return true,
 * otherwise return false.
 */
export function has_startup_progress_timeout_expired(secs: Arr<number>, usecs: Arr<number>): boolean {
  const seconds = [0];
  const useconds = [0];
  let now: TimestampTz = 0n;
  // No timeout has occurred.
  if (startup_progress_timer_expired === 0) {
    return false;
  }
  // Calculate the elapsed time.
  now = GetCurrentTimestamp();
  TimestampDifference(startup_progress_phase_start_time, now, seconds, useconds);
  secs[0] = seconds[0];
  usecs[0] = useconds[0];
  startup_progress_timer_expired = 0;
  return true;
}

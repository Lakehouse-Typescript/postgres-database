// syslogger.c
//
// The system logger (syslogger) appeared in Postgres 8.0. It catches all
// stderr output from the postmaster, backends, and other subprocesses
// by redirecting to a pipe, and writes it to a set of logfiles.
// It's possible to have size and age limits for the logfile configured
// in postgresql.conf. If these limits are reached or passed, the
// current logfile is closed and a new one is created (rotated).
// The logfiles are stored in a subdirectory (configurable in
// postgresql.conf), using a user-selectable naming scheme.
//
// Author: Andreas Pflug <pgadmin@pse-consulting.de>
//
// Copyright (c) 2004-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/postmaster/syslogger.c
import { UnBlockSig } from '../libpq/pqsignal.ts';
import { lappend } from '../nodes/list.ts';
import { ConfigReloadPending, SignalHandlerForConfigReload, set_ConfigReloadPending } from './interrupt.ts';
import { postmaster_child_launch } from './launch_backend.ts';
import { redirection_done, set_redirection_done } from './postmaster.ts';
import { MakePGDirectory } from '../storage/file/fd.ts';
import { proc_exit } from '../storage/ipc/ipc.ts';
import { ResetLatch, SetLatch } from '../storage/ipc/latch.ts';
import { AddWaitEventToSet, CreateWaitEventSet, WaitEventSetWait } from '../storage/ipc/waiteventset.ts';
import { set_whereToSendOutput } from '../tcop/postgres.ts';
import { Log_destination, errcode_for_file_access, errcode_for_socket_access, errhint, errmsg, errmsg_internal, write_stderr } from '../utils/error/elog.ts';
import { MyLatch, MyStartTime } from '../utils/init/globals.ts';
import { ProcessConfigFile } from '../utils/misc/guc-file.ts';
import { init_ps_display } from '../utils/misc/ps_status.ts';
import { MemoryContextDelete, PostmasterContext, pstrdup, set_PostmasterContext } from '../utils/mmgr/mcxt.ts';
import { pg_mode_mask } from '../../common/file_perm.ts';
import { appendBinaryStringInfo, initStringInfo } from '../../common/stringinfo.ts';
import { HOURS_PER_DAY, MINS_PER_HOUR, SECS_PER_MINUTE } from '../../include/datatype/timestamp.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { B_LOGGER } from '../../include/miscadmin.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { MAXPGPATH } from '../../include/pg_config_manual.ts';
import { PGINVALID_SOCKET, PG_IOLBF } from '../../include/port.ts';
import { PIPE_HEADER_SIZE, PIPE_MAX_PAYLOAD, PIPE_PROTO_DEST_CSVLOG, PIPE_PROTO_DEST_JSONLOG, PIPE_PROTO_DEST_STDERR, PIPE_PROTO_IS_LAST, PipeProtoHeader } from '../../include/postmaster/syslogger.ts';
import { WL_LATCH_SET, WL_SOCKET_READABLE, WaitEvent } from '../../include/storage/waiteventset.ts';
import { EINTR, EMFILE, ENFILE, ENOENT, INT_MAX, O_WRONLY, SIGALRM, SIGCHLD, SIGHUP, SIGINT, SIGPIPE, SIGQUIT, SIGTERM, SIGUSR1, SIGUSR2, SIG_SETMASK, STDERR_FILENO, STDOUT_FILENO, S_IRUSR, S_IRWXG, S_IRWXO, S_IRWXU, S_IWUSR, stat_ } from '../../include/system.ts';
import { DestNone } from '../../include/tcop/dest.ts';
import { LOG_DESTINATION_CSVLOG, LOG_DESTINATION_JSONLOG, LOG_DESTINATION_STDERR } from '../../include/utils/elog.ts';
import { PGC_SIGHUP } from '../../include/utils/guc.ts';
import { WAIT_EVENT_SYSLOGGER_MAIN } from '../../include/utils/wait_event_types.ts';
import { pg_number_of_ones } from '../../port/pg_bitutils.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, elemAt, globalRef, intPtr, memOf, memcpy, memmove, newArray, newBytes, offOf, ptrTo, samePtr } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import { close, dup2, open, pipe, read, rename, stat, umask, unlink } from '../../runtime/io.ts';
import { errno, set_errno, strcmp, strlcpy, strlen } from '../../runtime/libc.ts';
import { palloc, pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { pqsignal_be, sigprocmask } from '../../runtime/process.ts';
import { fclose, fdopen, fflush, fileno, fopen, ftello, fwrite, pg_fprintf, setvbuf, stderr, stdout } from '../../runtime/stdio.ts';
import { time } from '../../runtime/sys.ts';
import { pg_localtime } from '../../timezone/localtime.ts';
import { log_timezone } from '../../timezone/pgtz.ts';
import { pg_strftime } from '../../timezone/strftime.ts';
import type { WaitEventSet } from '../storage/ipc/waiteventset.ts';
import type { pg_signal_info } from '../../include/c.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { pg_time_t, pg_tm } from '../../include/pgtime.ts';
import type { FILE } from '../../runtime/stdio.ts';

export const NBUFFER_LISTS = 256;

/**
 * Buffers for saving partial messages from different backends.
 *
 * Keep NBUFFER_LISTS lists of these, with the entry for a given source pid
 * being in the list numbered (pid % NBUFFER_LISTS), so as to cut down on
 * the number of entries we have to examine for any one incoming message.
 * There must never be more than one entry for the same source pid.
 *
 * An inactive buffer is not removed from its list, just held for re-use.
 * An inactive buffer has pid == 0 and undefined contents of data.
 */
export class save_buffer extends Struct {
  /** PID of source process */
  pid: number = 0;
  /** accumulated data, as a StringInfo */
  data: StringInfoData = new StringInfoData();
  $copy(s: any): void { this.pid = s.pid; this.data.$set(s.data); }
  $clear(): void { this.pid = 0; this.data.$zero(); }
  static at(p: save_buffer, i: number): save_buffer { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["pid", 0, "i32", 0], ["data", 8, "obj", 0, () => StringInfoData]];
}

export class SysloggerStartupData extends Struct {
  syslogFile: number = 0;
  csvlogFile: number = 0;
  jsonlogFile: number = 0;
  $copy(s: any): void { this.syslogFile = s.syslogFile; this.csvlogFile = s.csvlogFile; this.jsonlogFile = s.jsonlogFile; }
  $clear(): void { this.syslogFile = 0; this.csvlogFile = 0; this.jsonlogFile = 0; }
  static at(p: SysloggerStartupData, i: number): SysloggerStartupData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["syslogFile", 0, "i32", 0], ["csvlogFile", 4, "i32", 0], ["jsonlogFile", 8, "i32", 0]];
}

/** For error reports. */
const $c = 'syslogger.c';

// We read() into a temp buffer twice as big as a chunk, so that any fragment
// left after processing can be moved down to the front and we'll still have
// room to read a full chunk.
// Log rotation signal file path, relative to $PGDATA
// GUC parameters.  Logging_collector cannot be changed after postmaster
// start, but the rest can change at SIGHUP.
export let Logging_collector: boolean = false;
export function set_Logging_collector(v: boolean): boolean { return (Logging_collector = v); }

export let Log_RotationAge: number = HOURS_PER_DAY * MINS_PER_HOUR;
export function set_Log_RotationAge(v: number): number { return (Log_RotationAge = v); }

export let Log_RotationSize: number = 10240;
export function set_Log_RotationSize(v: number): number { return (Log_RotationSize = v); }

export let Log_directory: Ptr = null;
export function set_Log_directory(v: Ptr): Ptr { return (Log_directory = v); }

export let Log_filename: Ptr = null;
export function set_Log_filename(v: Ptr): Ptr { return (Log_filename = v); }

export let Log_truncate_on_rotation: boolean = false;
export function set_Log_truncate_on_rotation(v: boolean): boolean { return (Log_truncate_on_rotation = v); }

export let Log_file_mode: number = S_IRUSR | S_IWUSR;
export function set_Log_file_mode(v: number): number { return (Log_file_mode = v); }

// Indicates to be running in the syslogger process, and that the logging
// file descriptor(s) have been set up.
export let syslogger_setup_done: boolean = false;
export function set_syslogger_setup_done(v: boolean): boolean { return (syslogger_setup_done = v); }

// Private state
export let next_rotation_time: pg_time_t = 0;
export function set_next_rotation_time_var(v: pg_time_t): pg_time_t { return (next_rotation_time = v); }

export let pipe_eof_seen: boolean = false;
export function set_pipe_eof_seen(v: boolean): boolean { return (pipe_eof_seen = v); }

export let rotation_disabled: boolean = false;
export function set_rotation_disabled(v: boolean): boolean { return (rotation_disabled = v); }

export let syslogFile: FILE = null;
export function set_syslogFile(v: FILE): FILE { return (syslogFile = v); }

export let csvlogFile: FILE = null;
export function set_csvlogFile(v: FILE): FILE { return (csvlogFile = v); }

export let jsonlogFile: FILE = null;
export function set_jsonlogFile(v: FILE): FILE { return (jsonlogFile = v); }

export let first_syslogger_file_time: pg_time_t = 0;
export function set_first_syslogger_file_time(v: pg_time_t): pg_time_t { return (first_syslogger_file_time = v); }

export let last_sys_file_name: Ptr = null;
export function set_last_sys_file_name(v: Ptr): Ptr { return (last_sys_file_name = v); }

export let last_csv_file_name: Ptr = null;
export function set_last_csv_file_name(v: Ptr): Ptr { return (last_csv_file_name = v); }

export let last_json_file_name: Ptr = null;
export function set_last_json_file_name(v: Ptr): Ptr { return (last_json_file_name = v); }

// Buffers for saving partial messages from different backends.
//
// Keep NBUFFER_LISTS lists of these, with the entry for a given source pid
// being in the list numbered (pid % NBUFFER_LISTS), so as to cut down on
// the number of entries we have to examine for any one incoming message.
// There must never be more than one entry for the same source pid.
//
// An inactive buffer is not removed from its list, just held for re-use.
// An inactive buffer has pid == 0 and undefined contents of data.
// PID of source process
// accumulated data, as a StringInfo
export const buffer_lists: Arr<List> = newArray(256, null);

// These must be exported for EXEC_BACKEND case ... annoying
export const syslogPipe: Arr<number> = new Int32Array([-1, -1]);

// Flags set by interrupt handlers for later service in the main loop.
export let rotation_requested: number = 0;
export function set_rotation_requested(v: number): number { return (rotation_requested = v); }

// Local subroutines

/**
 * Main entry point for syslogger process
 * argc/argv parameters are valid only in EXEC_BACKEND case.
 */
export function SysLoggerMain(startup_data: any, startup_data_len: number): never {
  const bytes_in_logbuffer = [0];
  let currentLogDir: Ptr = null;
  let currentLogFilename: Ptr = null;
  let currentLogRotationAge: number = 0;
  let now: pg_time_t = 0;
  let wes: WaitEventSet = null;
  {
    // Re-open the error output files that were opened by SysLogger_Start().
    //
    // We expect this will always succeed, which is too optimistic, but if it
    // fails there's not a lot we can do to report the problem anyway.  As
    // coded, we'll just crash on a null pointer dereference after failure...
    const slsdata: SysloggerStartupData = startup_data;
    syslogFile = syslogger_fdopen(slsdata.syslogFile);
    csvlogFile = syslogger_fdopen(slsdata.csvlogFile);
    jsonlogFile = syslogger_fdopen(slsdata.jsonlogFile);
    syslogger_setup_done = true;
  }
  // Now that we're done reading the startup data, release postmaster's
  // working memory context.
  if (PostmasterContext) {
    MemoryContextDelete(PostmasterContext);
    set_PostmasterContext(null);
  }
  now = MyStartTime;
  init_ps_display(null);
  // If we restarted, our stderr is already redirected into our own input
  // pipe.  This is of course pretty useless, not to mention that it
  // interferes with detecting pipe EOF.  Point stderr to /dev/null. This
  // assumes that all interesting messages generated in the syslogger will
  // come through elog.c and will be sent to write_syslogger_file.
  if (redirection_done) {
    const fd: number = open($("/dev/null"), O_WRONLY, 0);
    // The closes might look redundant, but they are not: we want to be
    // darn sure the pipe gets closed even if the open failed.  We can
    // survive running with stderr pointing nowhere, but we can't afford
    // to have extra pipe input descriptors hanging around.
    //
    // As we're just trying to reset these to go to DEVNULL, there's not
    // much point in checking for failure from the close/dup2 calls here,
    // if they fail then presumably the file descriptors are closed and
    // any writes will go into the bitbucket anyway.
    close(STDOUT_FILENO);
    close(STDERR_FILENO);
    if (fd !== -1) {
      dup2(fd, STDOUT_FILENO);
      dup2(fd, STDERR_FILENO);
      close(fd);
    }
  }
  // Syslogger's own stderr can't be the syslogPipe, so set it back to text
  // mode if we didn't just close it. (It was set to binary in
  // SubPostmasterMain).
  // Also close our copy of the write end of the pipe.  This is needed to
  // ensure we can detect pipe EOF correctly.  (But note that in the restart
  // case, the postmaster already did this.)
  if (syslogPipe[1] >= 0) {
    close(syslogPipe[1]);
  }
  syslogPipe[1] = -1;
  // Properly accept or ignore signals the postmaster might send us
  //
  // Note: we ignore all termination signals, and instead exit only when all
  // upstream processes are gone, to ensure we don't miss any dying gasps of
  // broken backends...
  pqsignal_be(SIGHUP, SignalHandlerForConfigReload);
  // set flag to read config
  // file
  pqsignal_be(SIGINT, intPtr(1) as any as any);
  pqsignal_be(SIGTERM, intPtr(1) as any as any);
  pqsignal_be(SIGQUIT, intPtr(1) as any as any);
  pqsignal_be(SIGALRM, intPtr(1) as any as any);
  pqsignal_be(SIGPIPE, intPtr(1) as any as any);
  pqsignal_be(SIGUSR1, sigUsr1Handler); // request log rotation
  pqsignal_be(SIGUSR2, intPtr(1) as any as any);
  // Reset some signals that are accepted by postmaster but not here
  pqsignal_be(SIGCHLD, null);
  sigprocmask(SIG_SETMASK, UnBlockSig, null);
  // WIN32
  // Remember active logfiles' name(s).  We recompute 'em from the reference
  // time because passing down just the pg_time_t is a lot cheaper than
  // passing a whole file path in the EXEC_BACKEND case.
  last_sys_file_name = logfile_getname(first_syslogger_file_time, null);
  if (csvlogFile !== null) {
    last_csv_file_name = logfile_getname(first_syslogger_file_time, $(".csv"));
  }
  if (jsonlogFile !== null) {
    last_json_file_name = logfile_getname(first_syslogger_file_time, $(".json"));
  }
  // remember active logfile parameters
  currentLogDir = pstrdup(Log_directory);
  currentLogFilename = pstrdup(Log_filename);
  currentLogRotationAge = Log_RotationAge;
  // set next planned rotation time
  set_next_rotation_time();
  update_metainfo_datafile();
  // Reset whereToSendOutput, as the postmaster will do (but hasn't yet, at
  // the point where we forked).  This prevents duplicate output of messages
  // from syslogger itself.
  set_whereToSendOutput(DestNone);
  // Set up a reusable WaitEventSet object we'll use to wait for our latch,
  // and (except on Windows) our socket.
  //
  // Unlike all other postmaster child processes, we'll ignore postmaster
  // death because we want to collect final log output from all backends and
  // then exit last.  We'll do that by running until we see EOF on the
  // syslog pipe, which implies that all other backends have exited
  // (including the postmaster).
  wes = CreateWaitEventSet(null, 2);
  AddWaitEventToSet(wes, WL_LATCH_SET, PGINVALID_SOCKET, MyLatch, null);
  AddWaitEventToSet(wes, WL_SOCKET_READABLE, syslogPipe[0], null, null);
  const logbuffer = newBytes(8192);
  // main worker loop
  for (;;) {
    let time_based_rotation: boolean = false;
    let size_rotation_for: number = 0;
    let cur_timeout: number = 0;
    let rc: number = 0;
    // Clear any already-pending wakeups
    ResetLatch(MyLatch);
    // Process any requests or signals received recently.
    if (ConfigReloadPending) {
      set_ConfigReloadPending(0);
      ProcessConfigFile(PGC_SIGHUP);
      // Check if the log directory or filename pattern changed in
      // postgresql.conf. If so, force rotation to make sure we're
      // writing the logfiles in the right place.
      if (strcmp(Log_directory, currentLogDir) !== 0) {
        pfree(currentLogDir);
        currentLogDir = pstrdup(Log_directory);
        rotation_requested = 1;
        // Also, create new directory if not present; ignore errors
        MakePGDirectory(Log_directory);
      }
      if (strcmp(Log_filename, currentLogFilename) !== 0) {
        pfree(currentLogFilename);
        currentLogFilename = pstrdup(Log_filename);
        rotation_requested = 1;
      }
      // Force a rotation if CSVLOG output was just turned on or off and
      // we need to open or close csvlogFile accordingly.
      if ((Log_destination & LOG_DESTINATION_CSVLOG) !== 0 !== (csvlogFile !== null)) {
        rotation_requested = 1;
      }
      // Force a rotation if JSONLOG output was just turned on or off
      // and we need to open or close jsonlogFile accordingly.
      if ((Log_destination & LOG_DESTINATION_JSONLOG) !== 0 !== (jsonlogFile !== null)) {
        rotation_requested = 1;
      }
      // If rotation time parameter changed, reset next rotation time,
      // but don't immediately force a rotation.
      if (currentLogRotationAge !== Log_RotationAge) {
        currentLogRotationAge = Log_RotationAge;
        set_next_rotation_time();
      }
      // If we had a rotation-disabling failure, re-enable rotation
      // attempts after SIGHUP, and force one immediately.
      if (rotation_disabled) {
        rotation_disabled = false;
        rotation_requested = 1;
      }
      // Force rewriting last log filename when reloading configuration.
      // Even if rotation_requested is false, log_destination may have
      // been changed and we don't want to wait the next file rotation.
      update_metainfo_datafile();
    }
    if (Log_RotationAge > 0 && !rotation_disabled) {
      // Do a logfile rotation if it's time
      now = time(null);
      if (now >= next_rotation_time) {
        rotation_requested = +(time_based_rotation = true);
      }
    }
    if (rotation_requested === 0 && Log_RotationSize > 0 && !rotation_disabled) {
      // Do a rotation if file is too big
      if (ftello(syslogFile) >= Log_RotationSize * 1024) {
        rotation_requested = 1;
        size_rotation_for |= LOG_DESTINATION_STDERR;
      }
      if (csvlogFile !== null && ftello(csvlogFile) >= Log_RotationSize * 1024) {
        rotation_requested = 1;
        size_rotation_for |= LOG_DESTINATION_CSVLOG;
      }
      if (jsonlogFile !== null && ftello(jsonlogFile) >= Log_RotationSize * 1024) {
        rotation_requested = 1;
        size_rotation_for |= LOG_DESTINATION_JSONLOG;
      }
    }
    if (rotation_requested) {
      // Force rotation when both values are zero. It means the request
      // was sent by pg_rotate_logfile() or "pg_ctl logrotate".
      if (!time_based_rotation && size_rotation_for === 0) {
        size_rotation_for = LOG_DESTINATION_STDERR | LOG_DESTINATION_CSVLOG | LOG_DESTINATION_JSONLOG;
      }
      logfile_rotate(time_based_rotation, size_rotation_for);
    }
    // Calculate time till next time-based rotation, so that we don't
    // sleep longer than that.  We assume the value of "now" obtained
    // above is still close enough.  Note we can't make this calculation
    // until after calling logfile_rotate(), since it will advance
    // next_rotation_time.
    //
    // Also note that we need to beware of overflow in calculation of the
    // timeout: with large settings of Log_RotationAge, next_rotation_time
    // could be more than INT_MAX msec in the future.  In that case we'll
    // wait no more than INT_MAX msec, and try again.
    if (Log_RotationAge > 0 && !rotation_disabled) {
      let delay: pg_time_t = 0;
      delay = next_rotation_time - now;
      if (delay > 0) {
        if (delay > Math.trunc(INT_MAX / 1000)) {
          delay = Math.trunc(INT_MAX / 1000);
        }
        cur_timeout = delay * 1000; // msec
      } else {
        cur_timeout = 0;
      }
    } else {
      cur_timeout = -1;
    }
    const event = new WaitEvent();
    // Sleep until there's something to do
    rc = WaitEventSetWait(wes, cur_timeout, event, 1, WAIT_EVENT_SYSLOGGER_MAIN);
    if (rc === 1 && event.events === WL_SOCKET_READABLE) {
      let bytesRead: number = 0;
      bytesRead = read(syslogPipe[0], logbuffer.$add(bytes_in_logbuffer[0]), 8192 - bytes_in_logbuffer[0]) | 0;
      if (bytesRead < 0) {
        if (errno !== EINTR) {
          ereport(15, $c, 544, 'SysLoggerMain')?.(errcode_for_socket_access(), errmsg("could not read from logger pipe: %m"));
        }
      } else if (bytesRead > 0) {
        bytes_in_logbuffer[0] += bytesRead;
        process_pipe_input(logbuffer, bytes_in_logbuffer);
        continue;
      } else {
        // Zero bytes read when select() is saying read-ready means
        // EOF on the pipe: that is, there are no longer any processes
        // with the pipe write end open.  Therefore, the postmaster
        // and all backends are shut down, and we are done.
        pipe_eof_seen = true;
        // if there's any data left then force it out now
        flush_pipe_input(logbuffer, bytes_in_logbuffer);
      }
    }
    // WIN32
    // WIN32
    if (pipe_eof_seen) {
      // seeing this message on the real stderr is annoying - so we make
      // it DEBUG1 to suppress in normal use.
      ereport(14, $c, 593, 'SysLoggerMain')?.(errmsg_internal("logger shutting down"));
      // Normal exit from the syslogger is here.  Note that we
      // deliberately do not close syslogFile before exiting; this is to
      // allow for the possibility of elog messages being generated
      // inside proc_exit.  Regular exit() will take care of flushing
      // and closing stdio channels.
      proc_exit(0);
    }
  }
}

/** Postmaster subroutine to start a syslogger subprocess. */
export function SysLogger_Start(child_slot: number): number {
  let sysloggerPid: number = 0;
  let filename: Ptr = null;
  // EXEC_BACKEND
  // If first time through, create the pipe which will receive stderr
  // output.
  //
  // If the syslogger crashes and needs to be restarted, we continue to use
  // the same pipe (indeed must do so, since extant backends will be writing
  // into that pipe).
  //
  // This means the postmaster must continue to hold the read end of the
  // pipe open, so we can pass it down to the reincarnated syslogger. This
  // is a bit klugy but we have little choice.
  //
  // Also note that we don't bother counting the pipe FDs by calling
  // Reserve/ReleaseExternalFD.  There's no real need to account for them
  // accurately in the postmaster or syslogger process, and both ends of the
  // pipe will wind up closed in all other postmaster children.
  if (syslogPipe[0] < 0) {
    if (pipe(syslogPipe) < 0) {
      throw ereport(22, $c, 643, 'SysLogger_Start')(errcode_for_socket_access(), errmsg("could not create pipe for syslog: %m"));
    }
  }
  // Create log directory if not present; ignore errors
  MakePGDirectory(Log_directory);
  // The initial logfile is created right in the postmaster, to verify that
  // the Log_directory is writable.  We save the reference time so that the
  // syslogger child process can recompute this file name.
  //
  // It might look a bit strange to re-do this during a syslogger restart,
  // but we must do so since the postmaster closed syslogFile after the
  // previous fork (and remembering that old file wouldn't be right anyway).
  // Note we always append here, we won't overwrite any existing file.  This
  // is consistent with the normal rules, because by definition this is not
  // a time-based rotation.
  first_syslogger_file_time = time(null);
  filename = logfile_getname(first_syslogger_file_time, null);
  syslogFile = logfile_open(filename, $("a"), false);
  pfree(filename);
  // Likewise for the initial CSV log file, if that's enabled.  (Note that
  // we open syslogFile even when only CSV output is nominally enabled,
  // since some code paths will write to syslogFile anyway.)
  if (Log_destination & LOG_DESTINATION_CSVLOG) {
    filename = logfile_getname(first_syslogger_file_time, $(".csv"));
    csvlogFile = logfile_open(filename, $("a"), false);
    pfree(filename);
  }
  // Likewise for the initial JSON log file, if that's enabled.  (Note that
  // we open syslogFile even when only JSON output is nominally enabled,
  // since some code paths will write to syslogFile anyway.)
  if (Log_destination & LOG_DESTINATION_JSONLOG) {
    filename = logfile_getname(first_syslogger_file_time, $(".json"));
    jsonlogFile = logfile_open(filename, $("a"), false);
    pfree(filename);
  }
  const startup_data = new SysloggerStartupData();
  startup_data.syslogFile = syslogger_fdget(syslogFile);
  startup_data.csvlogFile = syslogger_fdget(csvlogFile);
  startup_data.jsonlogFile = syslogger_fdget(jsonlogFile);
  sysloggerPid = postmaster_child_launch(B_LOGGER, child_slot, startup_data, SysloggerStartupData.$size, null);
  // EXEC_BACKEND
  if (sysloggerPid === -1) {
    ereport(15, $c, 729, 'SysLogger_Start')?.(errmsg("could not fork system logger: %m"));
    return 0;
  }
  // success, in postmaster
  // now we redirect stderr, if not done already
  if (!redirection_done) {
    // Leave a breadcrumb trail when redirecting, in case the user forgets
    // that redirection is active and looks only at the original stderr
    // target file.
    ereport(15, $c, 748, 'SysLogger_Start')?.(errmsg("redirecting log output to logging collector process"), errhint("Future log output will appear in directory \"%s\".", Log_directory));
    fflush(stdout);
    if (dup2(syslogPipe[1], STDOUT_FILENO) < 0) {
      throw ereport(22, $c, 756, 'SysLogger_Start')(errcode_for_file_access(), errmsg("could not redirect stdout: %m"));
    }
    fflush(stderr);
    if (dup2(syslogPipe[1], STDERR_FILENO) < 0) {
      throw ereport(22, $c, 761, 'SysLogger_Start')(errcode_for_file_access(), errmsg("could not redirect stderr: %m"));
    }
    // Now we are done with the write end of the pipe.
    close(syslogPipe[1]);
    syslogPipe[1] = -1;
    set_redirection_done(true);
  }
  // postmaster will never write the file(s); close 'em
  fclose(syslogFile);
  syslogFile = null;
  if (csvlogFile !== null) {
    fclose(csvlogFile);
    csvlogFile = null;
  }
  if (jsonlogFile !== null) {
    fclose(jsonlogFile);
    jsonlogFile = null;
  }
  return sysloggerPid;
}

/**
 * syslogger_fdget() -
 *
 * Utility wrapper to grab the file descriptor of an opened error output
 * file.  Used when building the command to fork the logging collector.
 */
export function syslogger_fdget(file: FILE): number {
  if (file !== null) {
    return fileno(file);
  } else {
    return -1;
  }
  // WIN32
}

/**
 * syslogger_fdopen() -
 *
 * Utility wrapper to re-open an error output file, using the given file
 * descriptor.  Used when parsing arguments in a forked logging collector.
 */
export function syslogger_fdopen(fd: number): FILE {
  let file: FILE = null;
  if (fd !== -1) {
    file = fdopen(fd, $("a"));
    setvbuf(file, null, PG_IOLBF, 0);
  }
  // WIN32
  // WIN32
  return file;
}

// EXEC_BACKEND

// pipe protocol handling

/**
 * Process data received through the syslogger pipe.
 *
 * This routine interprets the log pipe protocol which sends log messages as
 * (hopefully atomic) chunks - such chunks are detected and reassembled here.
 *
 * The protocol has a header that starts with two nul bytes, then has a 16 bit
 * length, the pid of the sending process, and a flag to indicate if it is
 * the last chunk in a message. Incomplete chunks are saved until we read some
 * more, and non-final chunks are accumulated until we get the final chunk.
 *
 * All of this is to avoid 2 problems:
 * . partial messages being written to logfiles (messes rotation), and
 * . messages from different backends being interleaved (messages garbled).
 *
 * Any non-protocol messages are written out directly. These should only come
 * from non-PostgreSQL sources, however (e.g. third party libraries writing to
 * stderr).
 *
 * logbuffer is the data input buffer, and *bytes_in_logbuffer is the number
 * of bytes present.  On exit, any not-yet-eaten data is left-justified in
 * logbuffer, and *bytes_in_logbuffer is updated.
 */
export function process_pipe_input(logbuffer: Ptr, bytes_in_logbuffer: Arr<number>): void {
  let cursor$: Mem = memOf(logbuffer), cursor = offOf(logbuffer);
  let count: number = bytes_in_logbuffer[0];
  let dest: number = LOG_DESTINATION_STDERR;
  // While we have enough for a header, process data...
  while (count >= 10) {
    let chunklen: number = 0;
    let dest_flags: number = 0;
    const p = PipeProtoHeader.alloc();
    // Do we have a valid header?
    memcpy(p, ptrTo(cursor$, cursor), 9 /* data */);
    dest_flags = (p.flags & (PIPE_PROTO_DEST_STDERR | PIPE_PROTO_DEST_CSVLOG | PIPE_PROTO_DEST_JSONLOG)) & 0xff;
    if (p.nuls$at(0) === 0 /* \x0 */ && p.nuls$at(1) === 0 /* \x0 */ && p.len > 0 && p.len <= PIPE_MAX_PAYLOAD && p.pid !== 0 && pg_number_of_ones.$m.u8[pg_number_of_ones.$o + dest_flags] === 1) {
      let buffer_list: List = null;
      let cell: ListCell = null;
      let existing_slot: save_buffer = null;
      let free_slot: save_buffer = null;
      let str: StringInfoData = null;
      chunklen = PIPE_HEADER_SIZE + p.len | 0;
      // Fall out of loop if we don't have the whole chunk yet
      if (count < chunklen) {
        break;
      }
      if ((p.flags & PIPE_PROTO_DEST_STDERR) !== 0) {
        dest = LOG_DESTINATION_STDERR;
      } else if ((p.flags & PIPE_PROTO_DEST_CSVLOG) !== 0) {
        dest = LOG_DESTINATION_CSVLOG;
      } else if ((p.flags & PIPE_PROTO_DEST_JSONLOG) !== 0) {
        dest = LOG_DESTINATION_JSONLOG;
      } else {
        // this should never happen as of the header validation
      }
      // Locate any existing buffer for this source pid
      buffer_list = buffer_lists[p.pid % NBUFFER_LISTS];
      for (let cell__state = { l: buffer_list, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
        const buf: save_buffer = cell.ptr_value;
        if (buf.pid === p.pid) {
          existing_slot = buf;
          break;
        }
        if (buf.pid === 0 && free_slot === null) {
          free_slot = buf;
        }
      }
      if ((p.flags & PIPE_PROTO_IS_LAST) === 0) {
        // Save a complete non-final chunk in a per-pid buffer
        if (existing_slot !== null) {
          // Add chunk to data from preceding chunks
          str = existing_slot.data;
          appendBinaryStringInfo(str, ptrTo(cursor$, cursor + PIPE_HEADER_SIZE), p.len);
        } else {
          // First chunk of message, save in a new buffer
          if (free_slot === null) {
            // Need a free slot, but there isn't one in the list,
            // so create a new one and extend the list with it.
            free_slot = new save_buffer();
            buffer_list = lappend(buffer_list, free_slot);
            buffer_lists[p.pid % NBUFFER_LISTS] = buffer_list;
          }
          free_slot.pid = p.pid;
          str = free_slot.data;
          initStringInfo(str);
          appendBinaryStringInfo(str, ptrTo(cursor$, cursor + PIPE_HEADER_SIZE), p.len);
        }
      } else {
        // Final chunk --- add it to anything saved for that pid, and
        // either way write the whole thing out.
        if (existing_slot !== null) {
          str = existing_slot.data;
          appendBinaryStringInfo(str, ptrTo(cursor$, cursor + PIPE_HEADER_SIZE), p.len);
          write_syslogger_file(str.data, str.len, dest);
          // Mark the buffer unused, and reclaim string storage
          existing_slot.pid = 0;
          pfree(str.data);
        } else {
          // The whole message was one chunk, evidently.
          write_syslogger_file(ptrTo(cursor$, cursor + PIPE_HEADER_SIZE), p.len, dest);
        }
      }
      // Finished processing this chunk
      cursor += chunklen;
      count -= chunklen;
    } else {
      // Process non-protocol data
      // Look for the start of a protocol header.  If found, dump data
      // up to there and repeat the loop.  Otherwise, dump it all and
      // fall out of the loop.  (Note: we want to dump it all if at all
      // possible, so as to avoid dividing non-protocol messages across
      // logfiles.  We expect that in many scenarios, a non-protocol
      // message will arrive all in one read(), and we want to respect
      // the read() boundary if possible.)
      for (chunklen = 1; chunklen < count; chunklen++) {
        if (cursor$.i8[cursor + chunklen] === 0 /* \x0 */) {
          break;
        }
      }
      // fall back on the stderr log as the destination
      write_syslogger_file(ptrTo(cursor$, cursor), chunklen, LOG_DESTINATION_STDERR);
      cursor += chunklen;
      count -= chunklen;
    }
  }
  // We don't have a full chunk, so left-align what remains in the buffer
  if (count > 0 && !samePtr(ptrTo(cursor$, cursor), logbuffer)) {
    memmove(logbuffer, ptrTo(cursor$, cursor), count);
  }
  bytes_in_logbuffer[0] = count;
}

/**
 * Force out any buffered data
 *
 * This is currently used only at syslogger shutdown, but could perhaps be
 * useful at other times, so it is careful to leave things in a clean state.
 */
export function flush_pipe_input(logbuffer: Ptr, bytes_in_logbuffer: Arr<number>): void {
  let i: number = 0;
  // Dump any incomplete protocol messages
  for (i = 0; i < NBUFFER_LISTS; i++) {
    const list: List = buffer_lists[i];
    let cell: ListCell = null;
    for (let cell__state = { l: list, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      const buf: save_buffer = cell.ptr_value;
      if (buf.pid !== 0) {
        const str: StringInfoData = buf.data;
        write_syslogger_file(str.data, str.len, LOG_DESTINATION_STDERR);
        // Mark the buffer unused, and reclaim string storage
        buf.pid = 0;
        pfree(str.data);
      }
    }
  }
  // Force out any remaining pipe data as-is; we don't bother trying to
  // remove any protocol headers that may exist in it.
  if (bytes_in_logbuffer[0] > 0) {
    write_syslogger_file(logbuffer, bytes_in_logbuffer[0], LOG_DESTINATION_STDERR);
  }
  bytes_in_logbuffer[0] = 0;
}

// logfile routines

/**
 * Write text to the currently open logfile
 *
 * This is exported so that elog.c can call it when MyBackendType is B_LOGGER.
 * This allows the syslogger process to record elog messages of its own,
 * even though its stderr does not point at the syslog pipe.
 */
export function write_syslogger_file(buffer: Ptr, count: number, destination: number): void {
  let rc: number = 0;
  let logfile: FILE = null;
  // If we're told to write to a structured log file, but it's not open,
  // dump the data to syslogFile (which is always open) instead.  This can
  // happen if structured output is enabled after postmaster start and we've
  // been unable to open logFile.  There are also race conditions during a
  // parameter change whereby backends might send us structured output
  // before we open the logFile or after we close it.  Writing formatted
  // output to the regular log file isn't great, but it beats dropping log
  // output on the floor.
  //
  // Think not to improve this by trying to open logFile on-the-fly.  Any
  // failure in that would lead to recursion.
  if ((destination & LOG_DESTINATION_CSVLOG) !== 0 && csvlogFile !== null) {
    logfile = csvlogFile;
  } else if ((destination & LOG_DESTINATION_JSONLOG) !== 0 && jsonlogFile !== null) {
    logfile = jsonlogFile;
  } else {
    logfile = syslogFile;
  }
  rc = fwrite(buffer, 1, count, logfile) | 0;
  // Try to report any failure.  We mustn't use ereport because it would
  // just recurse right back here, but write_stderr is OK: it will write
  // either to the postmaster's original stderr, or to /dev/null, but never
  // to our input pipe which would result in a different sort of looping.
  if (rc !== count) {
    write_stderr("could not write to log file: %m\n");
  }
}

// WIN32

/**
 * Open a new logfile with proper permissions and buffering options.
 *
 * If allow_errors is true, we just log any open failure and return NULL
 * (with errno still correct for the fopen failure).
 * Otherwise, errors are treated as fatal.
 */
export function logfile_open(filename: Ptr, mode: Ptr, allow_errors: boolean): FILE {
  let fh: FILE = null;
  let oumask: number = 0;
  // Note we do not let Log_file_mode disable IWUSR, since we certainly want
  // to be able to write the files ourselves.
  oumask = umask((~(Log_file_mode | S_IWUSR) & (S_IRWXU | S_IRWXG | S_IRWXO)) >>> 0);
  fh = fopen(filename, mode);
  umask(oumask);
  if (fh) {
    setvbuf(fh, null, PG_IOLBF, 0);
  } else {
    const save_errno: number = errno;
    ereport(allow_errors ? 15 : 22, $c, 1264, 'logfile_open')?.(errcode_for_file_access(), errmsg("could not open log file \"%s\": %m", filename));
    set_errno(save_errno);
  }
  return fh;
}

/**
 * Do logfile rotation for a single destination, as specified by target_dest.
 * The information stored in *last_file_name and *logFile is updated on a
 * successful file rotation.
 *
 * Returns false if the rotation has been stopped, or true to move on to
 * the processing of other formats.
 */
export function logfile_rotate_dest(time_based_rotation: boolean, size_rotation_for: number, fntime: pg_time_t, target_dest: number, last_file_name: Arr<Ptr>, logFile: Arr<FILE>): boolean {
  let logFileExt: Ptr = null;
  let filename: Ptr = null;
  let fh: FILE = null;
  // If the target destination was just turned off, close the previous file
  // and unregister its data.  This cannot happen for stderr as syslogFile
  // is assumed to be always opened even if stderr is disabled in
  // log_destination.
  if ((Log_destination & target_dest) === 0 && target_dest !== LOG_DESTINATION_STDERR) {
    if (logFile[0] !== null) {
      fclose(logFile[0]);
    }
    logFile[0] = null;
    if (last_file_name[0] !== null) {
      pfree(last_file_name[0]);
    }
    last_file_name[0] = null;
    return true;
  }
  // Leave if it is not time for a rotation or if the target destination has
  // no need to do a rotation based on the size of its file.
  if (!time_based_rotation && (size_rotation_for & target_dest) === 0) {
    return true;
  }
  // file extension depends on the destination type
  if (target_dest === LOG_DESTINATION_STDERR) {
    logFileExt = null;
  } else if (target_dest === LOG_DESTINATION_CSVLOG) {
    logFileExt = $(".csv");
  } else if (target_dest === LOG_DESTINATION_JSONLOG) {
    logFileExt = $(".json");
  } else {
    // cannot happen
  }
  // build the new file name
  filename = logfile_getname(fntime, logFileExt);
  // Decide whether to overwrite or append.  We can overwrite if (a)
  // Log_truncate_on_rotation is set, (b) the rotation was triggered by
  // elapsed time and not something else, and (c) the computed file name is
  // different from what we were previously logging into.
  if (Log_truncate_on_rotation && time_based_rotation && last_file_name[0] !== null && strcmp(filename, last_file_name[0]) !== 0) {
    fh = logfile_open(filename, $("w"), true);
  } else {
    fh = logfile_open(filename, $("a"), true);
  }
  if (fh === null) {
    // ENFILE/EMFILE are not too surprising on a busy system; just keep
    // using the old file till we manage to get a new one.  Otherwise,
    // assume something's wrong with Log_directory and stop trying to
    // create files.
    if (errno !== ENFILE && errno !== EMFILE) {
      ereport(15, $c, 1355, 'logfile_rotate_dest')?.(errmsg("disabling automatic rotation (use SIGHUP to re-enable)"));
      rotation_disabled = true;
    }
    if (filename) {
      pfree(filename);
    }
    return false;
  }
  // fill in the new information
  if (logFile[0] !== null) {
    fclose(logFile[0]);
  }
  logFile[0] = fh;
  // instead of pfree'ing filename, remember it for next time
  if (last_file_name[0] !== null) {
    pfree(last_file_name[0]);
  }
  last_file_name[0] = filename;
  return true;
}

/** perform logfile rotation */
export function logfile_rotate(time_based_rotation: boolean, size_rotation_for: number): void {
  let fntime: pg_time_t = 0;
  rotation_requested = 0;
  // When doing a time-based rotation, invent the new logfile name based on
  // the planned rotation time, not current time, to avoid "slippage" in the
  // file name when we don't do the rotation immediately.
  if (time_based_rotation) {
    fntime = next_rotation_time;
  } else {
    fntime = time(null);
  }
  // file rotation for stderr
  if (!logfile_rotate_dest(time_based_rotation, size_rotation_for, fntime, LOG_DESTINATION_STDERR, globalRef(() => last_sys_file_name, (v) => { last_sys_file_name = v; }, "ptr"), globalRef(() => syslogFile, (v) => { syslogFile = v; }, "ptr"))) {
    return;
  }
  // file rotation for csvlog
  if (!logfile_rotate_dest(time_based_rotation, size_rotation_for, fntime, LOG_DESTINATION_CSVLOG, globalRef(() => last_csv_file_name, (v) => { last_csv_file_name = v; }, "ptr"), globalRef(() => csvlogFile, (v) => { csvlogFile = v; }, "ptr"))) {
    return;
  }
  // file rotation for jsonlog
  if (!logfile_rotate_dest(time_based_rotation, size_rotation_for, fntime, LOG_DESTINATION_JSONLOG, globalRef(() => last_json_file_name, (v) => { last_json_file_name = v; }, "ptr"), globalRef(() => jsonlogFile, (v) => { jsonlogFile = v; }, "ptr"))) {
    return;
  }
  update_metainfo_datafile();
  set_next_rotation_time();
}

/**
 * construct logfile name using timestamp information
 *
 * If suffix isn't NULL, append it to the name, replacing any ".log"
 * that may be in the pattern.
 *
 * Result is palloc'd.
 */
export function logfile_getname(timestamp_in: pg_time_t, suffix: Ptr): Ptr {
  const timestamp = [timestamp_in];
  let filename: Ptr = null;
  let len: number = 0;
  filename = palloc(MAXPGPATH);
  pg_snprintf(filename, MAXPGPATH, "%s/", Log_directory);
  len = strlen(filename) | 0;
  // treat Log_filename as a strftime pattern
  pg_strftime(filename.$add(len), MAXPGPATH - len, Log_filename, pg_localtime(timestamp, log_timezone));
  if (suffix !== null) {
    len = strlen(filename) | 0;
    if (len > 4 && strcmp(filename.$add(len - 4), $(".log")) === 0) {
      len -= 4;
    }
    strlcpy(filename.$add(len), suffix, MAXPGPATH - len);
  }
  return filename;
}

/** Determine the next planned rotation time, and store in next_rotation_time. */
export function set_next_rotation_time(): void {
  const now = [0];
  let tm: pg_tm = null;
  let rotinterval: number = 0;
  // nothing to do if time-based rotation is disabled
  if (Log_RotationAge <= 0) {
    return;
  }
  // The requirements here are to choose the next time > now that is a
  // "multiple" of the log rotation interval.  "Multiple" can be interpreted
  // fairly loosely.  In this version we align to log_timezone rather than
  // GMT.
  rotinterval = Log_RotationAge * SECS_PER_MINUTE; // convert to seconds
  now[0] = time(null);
  tm = pg_localtime(now, log_timezone);
  now[0] += tm.tm_gmtoff;
  now[0] -= now[0] % rotinterval;
  now[0] += rotinterval;
  now[0] -= tm.tm_gmtoff;
  next_rotation_time = now[0];
}

/**
 * Store the name of the file(s) where the log collector, when enabled, writes
 * log messages.  Useful for finding the name(s) of the current log file(s)
 * when there is time-based logfile rotation.  Filenames are stored in a
 * temporary file and which is renamed into the final destination for
 * atomicity.  The file is opened with the same permissions as what gets
 * created in the data directory and has proper buffering options.
 */
export function update_metainfo_datafile(): void {
  let fh: FILE = null;
  let oumask: number = 0;
  if ((Log_destination & LOG_DESTINATION_STDERR) === 0 && (Log_destination & LOG_DESTINATION_CSVLOG) === 0 && (Log_destination & LOG_DESTINATION_JSONLOG) === 0) {
    if (unlink($("current_logfiles")) < 0 && errno !== ENOENT) {
      ereport(15, $c, 1506, 'update_metainfo_datafile')?.(errcode_for_file_access(), errmsg("could not remove file \"%s\": %m", "current_logfiles"));
    }
    return;
  }
  // use the same permissions as the data directory for the new file
  oumask = umask(pg_mode_mask >>> 0);
  fh = fopen($("current_logfiles.tmp"), $("w"));
  umask(oumask);
  if (fh) {
    setvbuf(fh, null, PG_IOLBF, 0);
  } else {
    ereport(15, $c, 1529, 'update_metainfo_datafile')?.(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", "current_logfiles.tmp"));
    return;
  }
  if (last_sys_file_name !== null && (Log_destination & LOG_DESTINATION_STDERR) !== 0) {
    if (pg_fprintf(fh, "stderr %s\n", last_sys_file_name) < 0) {
      ereport(15, $c, 1540, 'update_metainfo_datafile')?.(errcode_for_file_access(), errmsg("could not write file \"%s\": %m", "current_logfiles.tmp"));
      fclose(fh);
      return;
    }
  }
  if (last_csv_file_name !== null && (Log_destination & LOG_DESTINATION_CSVLOG) !== 0) {
    if (pg_fprintf(fh, "csvlog %s\n", last_csv_file_name) < 0) {
      ereport(15, $c, 1553, 'update_metainfo_datafile')?.(errcode_for_file_access(), errmsg("could not write file \"%s\": %m", "current_logfiles.tmp"));
      fclose(fh);
      return;
    }
  }
  if (last_json_file_name !== null && (Log_destination & LOG_DESTINATION_JSONLOG) !== 0) {
    if (pg_fprintf(fh, "jsonlog %s\n", last_json_file_name) < 0) {
      ereport(15, $c, 1566, 'update_metainfo_datafile')?.(errcode_for_file_access(), errmsg("could not write file \"%s\": %m", "current_logfiles.tmp"));
      fclose(fh);
      return;
    }
  }
  fclose(fh);
  if (rename($("current_logfiles.tmp"), $("current_logfiles")) !== 0) {
    ereport(15, $c, 1577, 'update_metainfo_datafile')?.(errcode_for_file_access(), errmsg("could not rename file \"%s\" to \"%s\": %m", "current_logfiles.tmp", "current_logfiles"));
  }
}

// signal handler routines

/**
 * Check to see if a log rotation request has arrived.  Should be
 * called by postmaster after receiving SIGUSR1.
 */
export function CheckLogrotateSignal(): boolean {
  const stat_buf = new stat_();
  if (stat($("logrotate"), stat_buf) === 0) {
    return true;
  }
  return false;
}

/** Remove the file signaling a log rotation request. */
export function RemoveLogrotateSignalFiles(): void {
  unlink($("logrotate"));
}

/** SIGUSR1: set flag to rotate logfile */
export function sigUsr1Handler(postgres_signal_arg: number, pg_siginfo: pg_signal_info): void {
  rotation_requested = 1;
  SetLatch(MyLatch);
}

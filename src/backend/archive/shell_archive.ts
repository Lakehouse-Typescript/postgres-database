// shell_archive.c
//
// This archiving function uses a user-specified shell command (the
// archive_command GUC) to copy write-ahead log files.  It is used as the
// default, but other modules may define their own custom archiving logic.
//
// Copyright (c) 2022-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/archive/shell_archive.c
import { XLogArchiveCommand } from '../access/transam/xlog.ts';
import { set_arch_module_check_errdetail_string } from '../postmaster/pgarch.ts';
import { errdetail, errmsg, errmsg_internal, format_elog_string, pre_format_elog_string } from '../utils/error/elog.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { replace_percent_placeholders } from '../../common/percentrepl.ts';
import { wait_result_is_any_signal } from '../../common/wait_error.ts';
import { ArchiveModuleCallbacks } from '../../include/archive/archive_module.ts';
import { FATAL, LOG } from '../../include/utils/elog.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_ARCHIVE_COMMAND } from '../../include/utils/wait_event_types.ts';
import { make_native_path } from '../../port/path.ts';
import { pg_strsignal } from '../../port/pgstrsignal.ts';
import { $, Ptr, struct, toInt8 } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { errno } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { fflush, system } from '../../runtime/stdio.ts';
import type { ArchiveModuleState } from '../../include/archive/archive_module.ts';

/** For error reports. */
const $c = 'shell_archive.c';
export const shell_archive_callbacks: ArchiveModuleCallbacks = struct(ArchiveModuleCallbacks, { startup_cb: null, check_configured_cb: shell_archive_configured, archive_file_cb: shell_archive_file, shutdown_cb: shell_archive_shutdown });

export function shell_archive_init(): ArchiveModuleCallbacks {
  return shell_archive_callbacks;
}

export function shell_archive_configured(state_: ArchiveModuleState): boolean {
  if (XLogArchiveCommand.$m.i8[XLogArchiveCommand.$o] !== 0 /* \x0 */) {
    return true;
  }
  pre_format_elog_string(errno, null), set_arch_module_check_errdetail_string(format_elog_string("\"%s\" is not set.", "archive_command"));
  return false;
}

export function shell_archive_file(state_: ArchiveModuleState, file: Ptr, path: Ptr): boolean {
  let xlogarchcmd: Ptr = null;
  let nativePath: Ptr = null;
  let rc: number = 0;
  if (path) {
    nativePath = pstrdup(path);
    make_native_path(nativePath);
  }
  xlogarchcmd = replace_percent_placeholders(XLogArchiveCommand, $("archive_command"), "fp", file, nativePath);
  ereport(12, $c, 75, 'shell_archive_file')?.(errmsg_internal("executing archive command \"%s\"", xlogarchcmd));
  fflush(null);
  pgstat_report_wait_start(WAIT_EVENT_ARCHIVE_COMMAND);
  rc = system(xlogarchcmd);
  pgstat_report_wait_end();
  if (rc !== 0) {
    // If either the shell itself, or a called command, died on a signal,
    // abort the archiver.  We do this because system() ignores SIGINT and
    // SIGQUIT while waiting; so a signal is very likely something that
    // should have interrupted us too.  Also die if the shell got a hard
    // "command not found" type of error.  If we overreact it's no big
    // deal, the postmaster will just start the archiver again.
    const lev: number = wait_result_is_any_signal(rc, true) ? FATAL : LOG;
    if ((rc & 0x7f) === 0) {
      ereport(lev, $c, 98, 'shell_archive_file')?.(errmsg("archive command failed with exit code %d", (rc & 0xff00) >> 8), errdetail("The failed archive command was: %s", xlogarchcmd));
    } else if (toInt8((rc & 0x7f) + 1) >> 1 > 0) {
      ereport(lev, $c, 114, 'shell_archive_file')?.(errmsg("archive command was terminated by signal %d: %s", rc & 0x7f, pg_strsignal(rc & 0x7f)), errdetail("The failed archive command was: %s", xlogarchcmd));
    } else {
      ereport(lev, $c, 123, 'shell_archive_file')?.(errmsg("archive command exited with unrecognized status %d", rc), errdetail("The failed archive command was: %s", xlogarchcmd));
    }
    pfree(xlogarchcmd);
    return false;
  }
  pfree(xlogarchcmd);
  elog(14, $c, 135, 'shell_archive_file')?.("archived write-ahead log file \"%s\"", file);
  return true;
}

export function shell_archive_shutdown(state_: ArchiveModuleState): void {
  elog(14, $c, 142, 'shell_archive_shutdown')?.("archiver process shutting down");
}

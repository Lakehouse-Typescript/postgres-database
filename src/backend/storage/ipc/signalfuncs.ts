// signalfuncs.c
//   Functions for signaling backends
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/ipc/signalfuncs.c
import { Logging_collector } from '../../postmaster/syslogger.ts';
import { ResetLatch, WaitLatch } from './latch.ts';
import { SendPostmasterSignal } from './pmsignal.ts';
import { BackendPidGetProc } from './procarray.ts';
import { has_privs_of_role } from '../../utils/adt/acl.ts';
import { errcode, errdetail, errmsg, errmsg_plural } from '../../utils/error/elog.ts';
import { MyLatch, PostmasterPid } from '../../utils/init/globals.ts';
import { GetUserId } from '../../utils/init/miscinit.ts';
import { superuser, superuser_arg } from '../../utils/misc/superuser.ts';
import { ROLE_PG_SIGNAL_AUTOVACUUM_WORKER, ROLE_PG_SIGNAL_BACKEND } from '../../../include/catalog/pg_authid_d.ts';
import { B_AUTOVAC_WORKER } from '../../../include/miscadmin.ts';
import { PMSIGNAL_ROTATE_LOGFILE } from '../../../include/storage/pmsignal.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET, WL_TIMEOUT } from '../../../include/storage/waiteventset.ts';
import { ESRCH, SIGHUP, SIGINT, SIGTERM } from '../../../include/system.ts';
import { WAIT_EVENT_BACKEND_TERMINATION } from '../../../include/utils/wait_event_types.ts';
import { $, Datum } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetInt32, DatumGetInt64 } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import { errno } from '../../../runtime/libc.ts';
import { CHECK_FOR_INTERRUPTS, kill } from '../../../runtime/process.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { PGPROC } from '../../../include/storage/proc.ts';

export const SIGNAL_BACKEND_ERROR = 1;
export const SIGNAL_BACKEND_NOAUTOVAC = 4;
export const SIGNAL_BACKEND_NOSUPERUSER = 3;
export const SIGNAL_BACKEND_NOPERMISSION = 2;
export const SIGNAL_BACKEND_SUCCESS = 0;

/** For error reports. */
const $c = 'signalfuncs.c';

/**
 * Send a signal to another backend.
 *
 * The signal is delivered if the user is either a superuser or the same
 * role as the backend being signaled. For "dangerous" signals, an explicit
 * check for superuser needs to be done prior to calling this function.
 *
 * Returns 0 on success, 1 on general failure, 2 on normal permission error,
 * 3 if the caller needs to be a superuser, and 4 if the caller needs to have
 * privileges of pg_signal_autovacuum_worker.
 *
 * In the event of a general failure (return code 1), a warning message will
 * be emitted. For permission errors, doing that is the responsibility of
 * the caller.
 */
export function pg_signal_backend(pid: number, sig: number): number {
  const proc: PGPROC = BackendPidGetProc(pid);
  // BackendPidGetProc returns NULL if the pid isn't valid; but by the time
  // we reach kill(), a process for which we get a valid proc here might
  // have terminated on its own.  There's no way to acquire a lock on an
  // arbitrary process to prevent that. But since so far all the callers of
  // this mechanism involve some request for ending the process anyway, that
  // it might end on its own first is not a problem.
  //
  // Note that proc will also be NULL if the pid refers to an auxiliary
  // process or the postmaster (neither of which can be signaled via
  // pg_signal_backend()).
  if (proc === null) {
    // This is just a warning so a loop-through-resultset will not abort
    // if one backend terminated on its own during the run.
    ereport(19, $c, 74, 'pg_signal_backend')?.(errmsg("PID %d is not a PostgreSQL backend process", pid));
    return SIGNAL_BACKEND_ERROR;
  }
  // Only allow superusers to signal superuser-owned backends.  Any process
  // not advertising a role might have the importance of a superuser-owned
  // backend, so treat it that way.  As an exception, we allow roles with
  // privileges of pg_signal_autovacuum_worker to signal autovacuum workers
  // (which do not advertise a role).
  //
  // Otherwise, users can signal backends for roles they have privileges of.
  if (proc.roleId === 0 || superuser_arg(proc.roleId)) {
    if (proc.backendType === B_AUTOVAC_WORKER) {
      if (!has_privs_of_role(GetUserId(), ROLE_PG_SIGNAL_AUTOVACUUM_WORKER)) {
        return SIGNAL_BACKEND_NOAUTOVAC;
      }
    } else if (!superuser()) {
      return SIGNAL_BACKEND_NOSUPERUSER;
    }
  } else if (!has_privs_of_role(GetUserId(), proc.roleId) && !has_privs_of_role(GetUserId(), ROLE_PG_SIGNAL_BACKEND)) {
    return SIGNAL_BACKEND_NOPERMISSION;
  }
  // Can the process we just validated above end, followed by the pid being
  // recycled for a new process, before reaching here?  Then we'd be trying
  // to kill the wrong thing.  Seems near impossible when sequential pid
  // assignment and wraparound is used.  Perhaps it could happen on a system
  // where pid re-use is randomized.  That race condition possibility seems
  // too unlikely to worry about.
  // If we have setsid(), signal the backend's whole process group
  if (kill(-pid, sig)) {
    // Again, just a warning to allow loops
    ereport(19, $c, 120, 'pg_signal_backend')?.(errmsg("could not send signal to process %d: %m", pid));
    return SIGNAL_BACKEND_ERROR;
  }
  return SIGNAL_BACKEND_SUCCESS;
}

/**
 * Signal to cancel a backend process.  This is allowed if you are a member of
 * the role whose process is being canceled.
 *
 * Note that only superusers can signal superuser-owned processes.
 */
export function pg_cancel_backend(fcinfo: FunctionCallInfoBaseData): Datum {
  const r: number = pg_signal_backend(DatumGetInt32(fcinfo.args[0].value), SIGINT);
  if (r === SIGNAL_BACKEND_NOSUPERUSER) {
    throw ereport(21, $c, 139, 'pg_cancel_backend')(errcode(16797828), errmsg("permission denied to cancel query"), errdetail("Only roles with the %s attribute may cancel queries of roles with the %s attribute.", "SUPERUSER", "SUPERUSER"));
  }
  if (r === SIGNAL_BACKEND_NOAUTOVAC) {
    throw ereport(21, $c, 146, 'pg_cancel_backend')(errcode(16797828), errmsg("permission denied to cancel query"), errdetail("Only roles with privileges of the \"%s\" role may cancel autovacuum workers.", "pg_signal_autovacuum_worker"));
  }
  if (r === SIGNAL_BACKEND_NOPERMISSION) {
    throw ereport(21, $c, 153, 'pg_cancel_backend')(errcode(16797828), errmsg("permission denied to cancel query"), errdetail("Only roles with privileges of the role whose query is being canceled or with privileges of the \"%s\" role may cancel this query.", "pg_signal_backend"));
  }
  return BoolGetDatum(r === 0);
}

/**
 * Wait until there is no backend process with the given PID and return true.
 * On timeout, a warning is emitted and false is returned.
 */
export function pg_wait_until_termination(pid: number, timeout: bigint): boolean {
  // Wait in steps of waittime milliseconds until this function exits or
  // timeout.
  let waittime: bigint = 100n;
  // Initially remaining time is the entire timeout specified by the user.
  let remainingtime: bigint = timeout;
  // Check existence of the backend. If the backend still exists, then wait
  // for waittime milliseconds, again check for the existence. Repeat this
  // until timeout or an error occurs or a pending interrupt such as query
  // cancel gets processed.
  do {
    if (remainingtime < waittime) {
      waittime = remainingtime;
    }
    if (kill(pid, 0) === -1) {
      if (errno === ESRCH) {
        return true;
      } else {
        throw ereport(21, $c, 196, 'pg_wait_until_termination')(errcode(2600), errmsg("could not check the existence of the backend with PID %d: %m", pid));
      }
    }
    // Process interrupts, if any, before waiting
    CHECK_FOR_INTERRUPTS();
    WaitLatch(MyLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, Number(waittime), WAIT_EVENT_BACKEND_TERMINATION);
    ResetLatch(MyLatch);
    remainingtime = BigInt.asIntN(64, remainingtime - waittime);
  } while (remainingtime > 0n);
  ereport(19, $c, 215, 'pg_wait_until_termination')?.(errmsg_plural($("backend with PID %d did not terminate within %ld millisecond"), $("backend with PID %d did not terminate within %ld milliseconds"), Number(timeout), pid, timeout));
  return false;
}

/**
 * Send a signal to terminate a backend process. This is allowed if you are a
 * member of the role whose process is being terminated. If the timeout input
 * argument is 0, then this function just signals the backend and returns
 * true.  If timeout is nonzero, then it waits until no process has the given
 * PID; if the process ends within the timeout, true is returned, and if the
 * timeout is exceeded, a warning is emitted and false is returned.
 *
 * Note that only superusers can signal superuser-owned processes.
 */
export function pg_terminate_backend(fcinfo: FunctionCallInfoBaseData): Datum {
  let pid: number = 0;
  let r: number = 0;
  let timeout: number = 0; // milliseconds
  pid = DatumGetInt32(fcinfo.args[0].value);
  timeout = Number(BigInt.asIntN(32, DatumGetInt64(fcinfo.args[1].value)));
  if (timeout < 0) {
    throw ereport(21, $c, 245, 'pg_terminate_backend')(errcode(50331778), errmsg("\"timeout\" must not be negative"));
  }
  r = pg_signal_backend(pid, SIGTERM);
  if (r === SIGNAL_BACKEND_NOSUPERUSER) {
    throw ereport(21, $c, 252, 'pg_terminate_backend')(errcode(16797828), errmsg("permission denied to terminate process"), errdetail("Only roles with the %s attribute may terminate processes of roles with the %s attribute.", "SUPERUSER", "SUPERUSER"));
  }
  if (r === SIGNAL_BACKEND_NOAUTOVAC) {
    throw ereport(21, $c, 259, 'pg_terminate_backend')(errcode(16797828), errmsg("permission denied to terminate process"), errdetail("Only roles with privileges of the \"%s\" role may terminate autovacuum workers.", "pg_signal_autovacuum_worker"));
  }
  if (r === SIGNAL_BACKEND_NOPERMISSION) {
    throw ereport(21, $c, 266, 'pg_terminate_backend')(errcode(16797828), errmsg("permission denied to terminate process"), errdetail("Only roles with privileges of the role whose process is being terminated or with privileges of the \"%s\" role may terminate this process.", "pg_signal_backend"));
  }
  // Wait only on success and if actually requested
  if (r === SIGNAL_BACKEND_SUCCESS && timeout > 0) {
    return BoolGetDatum(pg_wait_until_termination(pid, BigInt(timeout)));
  } else {
    return BoolGetDatum(r === 0);
  }
}

/**
 * Signal to reload the database configuration
 *
 * Permission checking for this function is managed through the normal
 * GRANT system.
 */
export function pg_reload_conf(fcinfo: FunctionCallInfoBaseData): Datum {
  if (kill(PostmasterPid, SIGHUP)) {
    ereport(19, $c, 290, 'pg_reload_conf')?.(errmsg("failed to send signal to postmaster: %m"));
    return BoolGetDatum(false);
  }
  return BoolGetDatum(true);
}

/**
 * Rotate log file
 *
 * Permission checking for this function is managed through the normal
 * GRANT system.
 */
export function pg_rotate_logfile(fcinfo: FunctionCallInfoBaseData): Datum {
  if (!Logging_collector) {
    ereport(19, $c, 310, 'pg_rotate_logfile')?.(errmsg("rotation not possible because log collection not active"));
    return BoolGetDatum(false);
  }
  SendPostmasterSignal(PMSIGNAL_ROTATE_LOGFILE);
  return BoolGetDatum(true);
}

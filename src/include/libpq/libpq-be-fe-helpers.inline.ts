import { libpqsrv_is_valid_proxy_option } from '../../backend/libpq/be-fe-helpers.ts';
import { AcquireExternalFD, ReleaseExternalFD } from '../../backend/storage/file/fd.ts';
import { ResetLatch, WaitLatchOrSocket } from '../../backend/storage/ipc/latch.ts';
import { errcode, errdetail, errdetail_internal, errhidecontext, errhidestmt, errhint, errmsg, errmsg_internal } from '../../backend/utils/error/elog.ts';
import { MyLatch } from '../../backend/utils/init/globals.ts';
import { pchomp } from '../../backend/utils/mmgr/mcxt.ts';
import { libpqsrv_PQclear, libpqsrv_PQgetResult, libpqsrv_PQresultStatus } from './libpq-be-fe.inline.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET, WL_SOCKET_READABLE, WL_SOCKET_WRITEABLE } from '../storage/waiteventset.ts';
import { PQconnectPoll, PQconnectStartParams, PQconninfoFree, PQconninfoParse, PQfinish, PQsocket, PQstatus } from '../../interfaces/libpq/fe-connect.ts';
import { PQconsumeInput, PQfreemem, PQisBusy, PQresultErrorMessage, PQsendQuery } from '../../interfaces/libpq/fe-exec.ts';
import { CONNECTION_BAD, PGRES_COPY_BOTH, PGRES_COPY_IN, PGRES_COPY_OUT, PGRES_POLLING_FAILED, PGRES_POLLING_OK, PGRES_POLLING_READING, PGRES_POLLING_WRITING, PQconninfoOption } from '../../interfaces/libpq/libpq-fe.ts';
import { Arr, Ptr, toBytes } from '../../runtime/c.ts';
import { catchError, ereport, finallyError, rethrow, tryEnd, tryStart } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { libpqsrv_PGresult } from './libpq-be-fe.ts';
import type { PostgresPollingStatusType } from '../../interfaces/libpq/libpq-fe.ts';
import type { PGconn, PGresult } from '../../interfaces/libpq/libpq-int.ts';

/**
 * Ensures that the provided conninfo options are considered safe for use by
 * server-side proxies (FDWs, subscriptions, et al).
 *
 * Server extensions should call this function, which will ereport(ERROR) if an
 * unblessed libpq parameter has been passed, before calling libpqsrv_connect or
 * its variants. This keeps new options from later libpq versions from breaking
 * security assumptions for existing releases during a platform library update.
 *
 * Note that the list of blessed options is subject to change during minor
 * version updates within a major release line.
 */
export function libpqsrv_check_proxy_conninfo_opts(opts: PQconninfoOption): void {
  let opt: PQconninfoOption = null;
  for (opt = opts; opt.keyword !== null; opt = PQconninfoOption.at(opt, 1)) {
    if (opt.val !== null && !libpqsrv_is_valid_proxy_option(opt.keyword)) {
      throw ereport(21, 'libpq-be-fe-helpers.h', 68, 'libpqsrv_check_proxy_conninfo_opts')(errcode(16797828), errmsg("permission denied to set connection option \"%s\"", opt.keyword));
    }
  }
}

/**
 * Like libpqsrv_check_proxy_conninfo_opts() above, but additionally parses the
 * conninfo string for the caller.
 */
export function libpqsrv_check_proxy_conninfo(conninfo: Ptr): void {
  let options: PQconninfoOption = null;
  const error = [null] as Arr<Ptr>;
  options = PQconninfoParse(conninfo, error);
  const $ctx1 = tryStart();
  try {
    {
      if (options === null) {
        throw ereport(21, 'libpq-be-fe-helpers.h', 96, 'libpqsrv_check_proxy_conninfo')(error[0] ? errcode(16777728) : errcode(8389), errmsg("could not establish connection"), error[0] ? errdetail_internal("%s", pchomp(error[0])) : errdetail("out of memory"));
      }
      libpqsrv_check_proxy_conninfo_opts(options);
    }
  } finally {
    finallyError($ctx1);
    {
      if (error[0]) {
        PQfreemem(error[0]);
      }
      if (options) {
        PQconninfoFree(options);
      }
    }
  }
}

/**
 * Start a connection using PQconnectStartParams().
 *
 * See libpqsrv_connect_start() for the resource-lifetime rules.
 */
export function libpqsrv_connect_params_start(keywords: Arr<Ptr>, values: Arr<Ptr>, expand_dbname: number): PGconn {
  libpqsrv_connect_prepare();
  return PQconnectStartParams(keywords, values, expand_dbname);
}

/**
 * PQfinish() wrapper that additionally releases the reserved file descriptor.
 *
 * It is allowed to call this with NULL only when the external FD reservation
 * has already been released, for example after calling
 * libpqsrv_connect_complete() with a NULL connection.
 */
export function libpqsrv_disconnect(conn: PGconn): void {
  if (conn === null) {
    return;
  }
  ReleaseExternalFD();
  PQfinish(conn);
}

/** Helper function for all connection establishment functions. */
export function libpqsrv_connect_prepare(): void {
  if (!AcquireExternalFD()) {
    throw ereport(21, 'libpq-be-fe-helpers.h', 233, 'libpqsrv_connect_prepare')(errcode(16777728), errmsg("could not establish connection"), errdetail("There are too many open files on the local server."), errhint("Raise the server's \"max_files_per_process\" and/or \"ulimit -n\" limits."));
  }
}

/**
 * Complete a connection started by libpqsrv_connect_start() or
 * libpqsrv_connect_params_start().
 */
export function libpqsrv_connect_complete(conn: PGconn, wait_event_info: number): void {
  if (conn === null) {
    ReleaseExternalFD();
    return;
  }
  if (PQstatus(conn) === CONNECTION_BAD) {
    return;
  }
  const $ctx1 = tryStart();
  try {
    {
      let status: PostgresPollingStatusType = 0;
      status = PGRES_POLLING_WRITING;
      while (status !== PGRES_POLLING_OK && status !== PGRES_POLLING_FAILED) {
        let io_flag: number = 0;
        let rc: number = 0;
        if (status === PGRES_POLLING_READING) {
          io_flag = WL_SOCKET_READABLE;
        } else {
          io_flag = WL_SOCKET_WRITEABLE;
        }
        rc = WaitLatchOrSocket(MyLatch, WL_EXIT_ON_PM_DEATH | WL_LATCH_SET | io_flag, PQsocket(conn), 0, wait_event_info);
        if (rc & WL_LATCH_SET) {
          ResetLatch(MyLatch);
          CHECK_FOR_INTERRUPTS();
        }
        if (rc & io_flag) {
          status = PQconnectPoll(conn);
        }
      }
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      ReleaseExternalFD();
      PQfinish(conn);
      throw rethrow();
    }
  }
  tryEnd($ctx1);
}

/**
 * PQexec() wrapper that processes interrupts.
 *
 * Unless PQsetnonblocking(conn, 1) is in effect, this can't process
 * interrupts while pushing the query text to the server.  Consider that
 * setting if query strings can be long relative to TCP buffer size.
 *
 * This has the preconditions of PQsendQuery(), not those of PQexec().  Most
 * notably, PQexec() would silently discard any prior query results.
 */
export function libpqsrv_exec(conn: PGconn, query: Ptr, wait_event_info: number): libpqsrv_PGresult {
  if (PQsendQuery(conn, query) === 0) {
    return null;
  }
  return libpqsrv_get_result_last(conn, wait_event_info);
}

/**
 * Like PQexec(), loop over PQgetResult() until it returns NULL or another
 * terminal state.  Return the last non-NULL result or the terminal state.
 */
export function libpqsrv_get_result_last(conn: PGconn, wait_event_info: number): libpqsrv_PGresult {
  let lastResult: libpqsrv_PGresult = null;
  for (;;) {
    let result: libpqsrv_PGresult = null;
    result = libpqsrv_get_result(conn, wait_event_info);
    if (result === null) {
      break;
    }
    libpqsrv_PQclear(lastResult);
    lastResult = result;
    if (libpqsrv_PQresultStatus(lastResult) === PGRES_COPY_IN || libpqsrv_PQresultStatus(lastResult) === PGRES_COPY_OUT || libpqsrv_PQresultStatus(lastResult) === PGRES_COPY_BOTH || PQstatus(conn) === CONNECTION_BAD) {
      break;
    }
  }
  return lastResult;
}

/** Perform the equivalent of PQgetResult(), but watch for interrupts. */
export function libpqsrv_get_result(conn: PGconn, wait_event_info: number): libpqsrv_PGresult {
  while (PQisBusy(conn)) {
    let rc: number = 0;
    rc = WaitLatchOrSocket(MyLatch, WL_EXIT_ON_PM_DEATH | WL_LATCH_SET | WL_SOCKET_READABLE, PQsocket(conn), 0, wait_event_info);
    if (rc & WL_LATCH_SET) {
      ResetLatch(MyLatch);
      CHECK_FOR_INTERRUPTS();
    }
    if (PQconsumeInput(conn) === 0) {
      break;
    }
  }
  return libpqsrv_PQgetResult(conn);
}

export function libpqsrv_notice_receiver(arg: any, res: PGresult): void {
  let message: Ptr = null;
  let len: number = 0;
  const prefix: Ptr = toBytes(arg);
  message = PQresultErrorMessage(res);
  len = strlen(message) | 0;
  if (len > 0 && message.$m.i8[message.$o + (len - 1)] === 10 /* \xa */) {
    len--;
  }
  ereport(15, 'libpq-be-fe-helpers.h', 578, 'libpqsrv_notice_receiver')?.(errmsg_internal("%s: %.*s", prefix, len, message), errhidestmt(true), errhidecontext(true));
}

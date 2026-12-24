// libpqwalreceiver.c
//
// This file contains the libpq-specific parts of walreceiver. It's
// loaded as a dynamic module to avoid linking the main server binary with
// libpq.
//
// Apart from walreceiver, the libpq-specific routines are now being used by
// logical replication workers and slot synchronization.
//
// Portions Copyright (c) 2010-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/replication/libpqwalreceiver/libpqwalreceiver.c
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitEntry } from '../../access/common/tupdesc.ts';
import { PrimaryConnInfo } from '../../access/transam/xlogrecovery.ts';
import { BuildTupleFromCStrings, TupleDescGetAttInMetadata } from '../../executor/execTuples.ts';
import { WalReceiverFunctions, set_WalReceiverFunctions } from '../walreceiver.ts';
import { pg_strtoint32 } from '../../utils/adt/numutils.ts';
import { pg_lsn_in } from '../../utils/adt/pg_lsn.ts';
import { errcode, errdetail, errhint, errmsg } from '../../utils/error/elog.ts';
import { DirectFunctionCall1Coll } from '../../utils/fmgr/fmgr.ts';
import { MyDatabaseId, work_mem } from '../../utils/init/globals.ts';
import { MyBackendType } from '../../utils/init/miscinit.ts';
import { GetDatabaseEncodingName } from '../../utils/mb/mbutils.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset, pchomp, pstrdup } from '../../utils/mmgr/mcxt.ts';
import { tuplestore_begin_heap, tuplestore_puttuple } from '../../utils/sort/tuplestore.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../../common/stringinfo.ts';
import { Pg_magic_struct } from '../../../include/fmgr.ts';
import { PQExpBufferData } from '../../../include/interfaces/libpq/pqexpbuffer.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { libpqsrv_check_proxy_conninfo, libpqsrv_connect_complete, libpqsrv_connect_params_start, libpqsrv_disconnect, libpqsrv_exec, libpqsrv_get_result, libpqsrv_notice_receiver } from '../../../include/libpq/libpq-be-fe-helpers.inline.ts';
import { libpqsrv_PQclear, libpqsrv_PQfname, libpqsrv_PQgetisnull, libpqsrv_PQgetlength, libpqsrv_PQgetvalue, libpqsrv_PQnfields, libpqsrv_PQntuples, libpqsrv_PQresultErrorField, libpqsrv_PQresultStatus } from '../../../include/libpq/libpq-be-fe.inline.ts';
import { B_WAL_RECEIVER } from '../../../include/miscadmin.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { InvalidOid, PG_DIAG_SQLSTATE } from '../../../include/postgres_ext.ts';
import { WALRCV_ERROR, WALRCV_OK_COMMAND, WALRCV_OK_COPY_BOTH, WALRCV_OK_COPY_IN, WALRCV_OK_COPY_OUT, WALRCV_OK_TUPLES, WalRcvExecResult, WalReceiverFunctionsType } from '../../../include/replication/walreceiver.ts';
import { CRS_EXPORT_SNAPSHOT, CRS_NOEXPORT_SNAPSHOT, CRS_USE_SNAPSHOT } from '../../../include/replication/walsender.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { DatumGetLSN } from '../../../include/utils/pg_lsn.inline.ts';
import { WAIT_EVENT_LIBPQWALRECEIVER_CONNECT, WAIT_EVENT_LIBPQWALRECEIVER_RECEIVE } from '../../../include/utils/wait_event_types.ts';
import { PQbackendPID, PQconnectionUsedPassword, PQconninfo, PQconninfoFree, PQconninfoParse, PQerrorMessage, PQhost, PQport, PQserverVersion, PQsetNoticeReceiver, PQsocket, PQstatus } from '../../../interfaces/libpq/fe-connect.ts';
import { PQconsumeInput, PQendcopy, PQflush, PQfreemem, PQgetCopyData, PQputCopyData, PQputCopyEnd } from '../../../interfaces/libpq/fe-exec.ts';
import { CONNECTION_BAD, CONNECTION_OK, PGRES_BAD_RESPONSE, PGRES_COMMAND_OK, PGRES_COPY_BOTH, PGRES_COPY_IN, PGRES_COPY_OUT, PGRES_EMPTY_QUERY, PGRES_FATAL_ERROR, PGRES_NONFATAL_ERROR, PGRES_PIPELINE_ABORTED, PGRES_PIPELINE_SYNC, PGRES_SINGLE_TUPLE, PGRES_TUPLES_CHUNK, PGRES_TUPLES_OK, PQconninfoOption } from '../../../interfaces/libpq/libpq-fe.ts';
import { appendPQExpBuffer, initPQExpBuffer, termPQExpBuffer } from '../../../interfaces/libpq/pqexpbuffer.ts';
import { $, Arr, Layout, Ptr, Struct, charArray, elemAt, fieldBox, memOf, memcpy, newArray, newBytes, offOf, samePtr, shr64, struct, toInt16 } from '../../../runtime/c.ts';
import { CStringGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { atoi, strchr, strcmp, strlen } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, palloc, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf, sscanf } from '../../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TimeLineID, XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { AttInMetadata } from '../../../include/funcapi.ts';
import type { libpqsrv_PGresult } from '../../../include/libpq/libpq-be-fe.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { pgsocket } from '../../../include/port.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { WalRcvStreamOptions } from '../../../include/replication/walreceiver.ts';
import type { CRSSnapshotAction } from '../../../include/replication/walsender.ts';
import type { PGconn } from '../../../interfaces/libpq/libpq-int.ts';

export class WalReceiverConn extends Struct {
  streamConn: PGconn = null;
  logical: boolean = false;
  recvBuf$v: Ptr = null;
  recvBuf$p: Arr<Ptr> = null;
  get recvBuf(): Ptr { const p = this.recvBuf$p; return p === null ? this.recvBuf$v : p[0]; }
  set recvBuf(v: Ptr) { const p = this.recvBuf$p; if (p === null) this.recvBuf$v = v; else p[0] = v; }
  get recvBuf$(): Arr<Ptr> { return (this.recvBuf$p ??= fieldBox(this.recvBuf$v, "ptr")); }
  $copy(s: any): void { this.streamConn = s.streamConn; this.logical = s.logical; this.recvBuf = s.recvBuf; }
  $clear(): void { this.streamConn = null; this.logical = false; this.recvBuf = null; }
  static at(p: WalReceiverConn, i: number): WalReceiverConn { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["streamConn", 0, "ptr", 0], ["logical", 8, "bool", 0], ["recvBuf", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'libpqwalreceiver.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("libpqwalreceiver"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

// Current connection to the primary, if any
// Used to remember if the connection is logical or physical
// Buffer for currently read records
// Prototypes for interface functions
export const PQWalReceiverFunctions: WalReceiverFunctionsType = struct(WalReceiverFunctionsType, { walrcv_connect: libpqrcv_connect, walrcv_check_conninfo: libpqrcv_check_conninfo, walrcv_get_conninfo: libpqrcv_get_conninfo, walrcv_get_senderinfo: libpqrcv_get_senderinfo, walrcv_identify_system: libpqrcv_identify_system, walrcv_get_dbname_from_conninfo: libpqrcv_get_dbname_from_conninfo, walrcv_server_version: libpqrcv_server_version, walrcv_readtimelinehistoryfile: libpqrcv_readtimelinehistoryfile, walrcv_startstreaming: libpqrcv_startstreaming, walrcv_endstreaming: libpqrcv_endstreaming, walrcv_receive: libpqrcv_receive, walrcv_send: libpqrcv_send, walrcv_create_slot: libpqrcv_create_slot, walrcv_alter_slot: libpqrcv_alter_slot, walrcv_get_backend_pid: libpqrcv_get_backend_pid, walrcv_exec: libpqrcv_exec, walrcv_disconnect: libpqrcv_disconnect });

// Prototypes for private functions

/** Module initialization function */
export function _PG_init(): void {
  if (WalReceiverFunctions !== null) {
    throw elog(21, $c, 130, '_PG_init')("libpqwalreceiver already loaded");
  }
  set_WalReceiverFunctions(PQWalReceiverFunctions);
}

/**
 * Establish the connection to the primary server.
 *
 * This function can be used for both replication and regular connections.
 * If it is a replication connection, it could be either logical or physical
 * based on input argument 'logical'.
 *
 * If an error occurs, this function will normally return NULL and set *err
 * to a palloc'ed error message. However, if must_use_password is true and
 * the connection fails to use the password, or if the connection string
 * contains disallowed options, this function will ereport(ERROR). We do this
 * because in that case the error includes a detail and a hint for consistency
 * with other parts of the system, and it's not worth adding the machinery to
 * pass all of those back to the caller just to cover this one case.
 */
export function libpqrcv_connect(conninfo: Ptr, replication: boolean, logical: boolean, must_use_password: boolean, appname: Ptr, err: Arr<Ptr>): WalReceiverConn {
  let conn: WalReceiverConn = null;
  let keys: Arr<Ptr>;
  let vals: Arr<Ptr>;
  let i: number = 0;
  let options_val: Ptr = null;
  let allow_unsafe_opts: boolean = false;
  bad_connection: {
    bad_connection_errmsg: {
      keys = newArray(6, null);
      vals = newArray(6, null);
      i = 0;
      options_val = null;
      allow_unsafe_opts = false;
      // Re-validate connection string. The validation already happened at DDL
      // time, but the subscription owner may have changed. If we don't recheck
      // with the correct must_use_password, it's possible that the connection
      // will obtain the password from a different source, such as PGPASSFILE or
      // PGPASSWORD.
      libpqrcv_check_conninfo(conninfo, must_use_password);
      if (!must_use_password) {
        // CVE-2026-14661: Generally speaking, we want to protect any callers
        // of walrcv_connect() from connection options that could allow
        // elevation of privileges. But we also want to avoid restricting
        // primary_conninfo, which the DBA should have broad control over.
        //
        // For back branches, we detect that case in two ways: either the
        // conninfo pointer we were given is literally the primary_conninfo
        // GUC variable, or the WAL receiver is starting physical replication.
        //
        // This exception isn't granted if must_use_password is true, since we
        // don't know if unsafe options might allow that restriction to be
        // bypassed in other ways. (At time of writing, there are no callers
        // in core Postgres that use PrimaryConnInfo in combination with
        // must_use_password.)
        if (samePtr(conninfo, PrimaryConnInfo) || MyBackendType === B_WAL_RECEIVER && replication && !logical) {
          allow_unsafe_opts = true;
        }
      }
      // Final security check on the proxied connection options.
      if (!allow_unsafe_opts) {
        libpqsrv_check_proxy_conninfo(conninfo);
      }
      // We use the expand_dbname parameter to process the connection string (or
      // URI), and pass some extra options.
      keys[i] = $("dbname");
      vals[i] = conninfo;
      // We can not have logical without replication
      if (replication) {
        keys[++i] = $("replication");
        vals[i] = logical ? $("database") : $("true");
        if (logical) {
          let opt: Ptr = null;
          // Tell the publisher to translate to our encoding
          keys[++i] = $("client_encoding");
          vals[i] = GetDatabaseEncodingName();
          // Force assorted GUC parameters to settings that ensure that the
          // publisher will output data values in a form that is unambiguous
          // to the subscriber.  (We don't want to modify the subscriber's
          // GUC settings, since that might surprise user-defined code
          // running in the subscriber, such as triggers.)  This should
          // match what pg_dump does.
          opt = libpqrcv_get_option_from_conninfo(conninfo, $("options"));
          options_val = psprintf("%s -c datestyle=ISO -c intervalstyle=postgres -c extra_float_digits=3", opt === null ? $("") : opt);
          keys[++i] = $("options");
          vals[i] = options_val;
          if (opt !== null) {
            pfree(opt);
          }
        } else {
          // The database name is ignored by the server in replication mode,
          // but specify "replication" for .pgpass lookup.
          keys[++i] = $("dbname");
          vals[i] = $("replication");
        }
      }
      keys[++i] = $("fallback_application_name");
      vals[i] = appname;
      keys[++i] = null;
      vals[i] = null;
      conn = new WalReceiverConn();
      conn.streamConn = libpqsrv_connect_params_start(keys, vals, 1); // expand_dbname =
      PQsetNoticeReceiver(conn.streamConn, libpqsrv_notice_receiver, $("received message via replication"));
      libpqsrv_connect_complete(conn.streamConn, WAIT_EVENT_LIBPQWALRECEIVER_CONNECT);
      if (options_val !== null) {
        pfree(options_val);
      }
      if (PQstatus(conn.streamConn) !== CONNECTION_OK) {
        break bad_connection_errmsg;
      }
      if (must_use_password && PQconnectionUsedPassword(conn.streamConn) === 0) {
        libpqsrv_disconnect(conn.streamConn);
        pfree(conn);
        throw ereport(21, $c, 274, 'libpqrcv_connect')(errcode(50333058), errmsg("password is required"), errdetail("Non-superuser cannot connect if the server does not request a password."), errhint("Target server's authentication method must be changed, or set password_required=false in the subscription parameters."));
      }
      // Set always-secure search path for the cases where the connection is
      // used to run SQL queries, so malicious users can't get control.
      if (!replication || logical) {
        let res: libpqsrv_PGresult = null;
        res = libpqsrv_exec(conn.streamConn, $("SELECT pg_catalog.set_config('search_path', '', false);"), WAIT_EVENT_LIBPQWALRECEIVER_RECEIVE);
        if (libpqsrv_PQresultStatus(res) !== PGRES_TUPLES_OK) {
          libpqsrv_PQclear(res);
          err[0] = psprintf("could not clear search path: %s", pchomp(PQerrorMessage(conn.streamConn)));
          break bad_connection;
        }
        libpqsrv_PQclear(res);
      }
      conn.logical = logical;
      return conn;
    }
    // error path, using libpq's error message
    err[0] = pchomp(PQerrorMessage(conn.streamConn));
  }
  // error path, error already set
  libpqsrv_disconnect(conn.streamConn);
  pfree(conn);
  return null;
}

/**
 * Validate connection info string.
 *
 * If the connection string can't be parsed, this function will raise
 * an error. If must_use_password is true, the function raises an error
 * if no password is provided in the connection string. In any other case
 * it successfully completes.
 *
 * CVE-2026-14661: We don't check for unsafe options here; instead we defer to
 * libpqrcv_connect() to keep dump/restore from failing. That's not the
 * greatest UX, and it'd be good to improve this after the initial fix lands.
 */
export function libpqrcv_check_conninfo(conninfo: Ptr, must_use_password: boolean): void {
  let opts: PQconninfoOption = null;
  let opt: PQconninfoOption = null;
  const err = [null] as Arr<Ptr>;
  opts = PQconninfoParse(conninfo, err);
  if (opts === null) {
    // The error string is malloc'd, so we must free it explicitly
    const errcopy: Ptr = err[0] ? pstrdup(err[0]) : $("out of memory");
    PQfreemem(err[0]);
    throw ereport(21, $c, 343, 'libpqrcv_check_conninfo')(errcode(16801924), errmsg("invalid connection string syntax: %s", errcopy));
  }
  if (must_use_password) {
    let uses_password: boolean = false;
    for (opt = opts; opt.keyword !== null; opt = PQconninfoOption.at(opt, 1)) {
      // Ignore connection options that are not present.
      if (opt.val === null) {
        continue;
      }
      if (strcmp(opt.keyword, $("password")) === 0 && opt.val.$i8(0) !== 0 /* \x0 */) {
        uses_password = true;
        break;
      }
    }
    if (!uses_password) {
      // malloc'd, so we must free it explicitly
      PQconninfoFree(opts);
      throw ereport(21, $c, 370, 'libpqrcv_check_conninfo')(errcode(50333058), errmsg("password is required"), errdetail("Non-superusers must provide a password in the connection string."));
    }
  }
  PQconninfoFree(opts);
}

/**
 * Return a user-displayable conninfo string.  Any security-sensitive fields
 * are obfuscated.
 */
export function libpqrcv_get_conninfo(conn: WalReceiverConn): Ptr {
  let conn_opts: PQconninfoOption = null;
  let conn_opt: PQconninfoOption = null;
  let retval: Ptr = null;
  const buf = new PQExpBufferData();
  initPQExpBuffer(buf);
  conn_opts = PQconninfo(conn.streamConn);
  if (conn_opts === null) {
    throw ereport(21, $c, 398, 'libpqrcv_get_conninfo')(errcode(8389), errmsg("could not parse connection string: %s", "out of memory"));
  }
  // build a clean connection string from pieces
  for (conn_opt = conn_opts; conn_opt.keyword !== null; conn_opt = PQconninfoOption.at(conn_opt, 1)) {
    let obfuscate: boolean = false;
    // Skip debug and empty options
    if (strchr(conn_opt.dispchar, 68 /* 'D' */) !== null || conn_opt.val === null || conn_opt.val.$i8(0) === 0 /* \x0 */) {
      continue;
    }
    // Obfuscate security-sensitive options
    obfuscate = strchr(conn_opt.dispchar, 42 /* \x2a */) !== null;
    appendPQExpBuffer(buf, "%s%s=%s", buf.len === 0 ? $("") : $(" "), conn_opt.keyword, obfuscate ? $("********") : conn_opt.val);
  }
  PQconninfoFree(conn_opts);
  retval = buf.maxlen === 0 ? null : pstrdup(buf.data);
  termPQExpBuffer(buf);
  return retval;
}

/** Provides information of sender this WAL receiver is connected to. */
export function libpqrcv_get_senderinfo(conn: WalReceiverConn, sender_host: Arr<Ptr>, sender_port: Arr<number>): void {
  let ret: Ptr = null;
  sender_host[0] = null;
  sender_port[0] = 0;
  ret = PQhost(conn.streamConn);
  if (ret !== null && strlen(ret) !== 0) {
    sender_host[0] = pstrdup(ret);
  }
  ret = PQport(conn.streamConn);
  if (ret !== null && strlen(ret) !== 0) {
    sender_port[0] = atoi(ret);
  }
}

/**
 * Check that primary's system identifier matches ours, and fetch the current
 * timeline ID of the primary.
 */
export function libpqrcv_identify_system(conn: WalReceiverConn, primary_tli: Arr<TimeLineID>, server_lsn: Arr<XLogRecPtr>): Ptr {
  let res: libpqsrv_PGresult = null;
  let primary_sysid: Ptr = null;
  // Get the system identifier and timeline ID as a DataRow message from the
  // primary server.
  res = libpqsrv_exec(conn.streamConn, $("IDENTIFY_SYSTEM"), WAIT_EVENT_LIBPQWALRECEIVER_RECEIVE);
  if (libpqsrv_PQresultStatus(res) !== PGRES_TUPLES_OK) {
    throw ereport(21, $c, 472, 'libpqrcv_identify_system')(errcode(16908800), errmsg("could not receive database system identifier and timeline ID from the primary server: %s", pchomp(PQerrorMessage(conn.streamConn))));
  }
  // IDENTIFY_SYSTEM returns 3 columns in 9.3 and earlier, and 4 columns in
  // 9.4 and onwards.
  if (libpqsrv_PQnfields(res) < 3 || libpqsrv_PQntuples(res) !== 1) {
    throw ereport(21, $c, 483, 'libpqrcv_identify_system')(errcode(16908800), errmsg("invalid response from primary server"), errdetail("Could not identify system: got %d rows and %d fields, expected %d rows and %d or more fields.", libpqsrv_PQntuples(res), libpqsrv_PQnfields(res), 1, 3));
  }
  primary_sysid = pstrdup(libpqsrv_PQgetvalue(res, 0, 0));
  primary_tli[0] = pg_strtoint32(libpqsrv_PQgetvalue(res, 0, 1)) >>> 0;
  // Column 2 is the server's current WAL flush position
  if (server_lsn) {
    const hi = [0];
    const lo = [0];
    if (sscanf(libpqsrv_PQgetvalue(res, 0, 2), "%X/%X", hi, lo) !== 2) {
      throw ereport(21, $c, 498, 'libpqrcv_identify_system')(errcode(16908800), errmsg("could not parse WAL location \"%s\"", libpqsrv_PQgetvalue(res, 0, 2)));
    }
    server_lsn[0] = Number(BigInt.asUintN(64, BigInt(hi[0]) << 32n) | BigInt(lo[0]));
  }
  libpqsrv_PQclear(res);
  return primary_sysid;
}

/** Thin wrapper around libpq to obtain server version. */
export function libpqrcv_server_version(conn: WalReceiverConn): number {
  return PQserverVersion(conn.streamConn);
}

/**
 * Get database name from the primary server's conninfo.
 *
 * If dbname is not found in connInfo, return NULL value.
 */
export function libpqrcv_get_dbname_from_conninfo(connInfo: Ptr): Ptr {
  return libpqrcv_get_option_from_conninfo(connInfo, $("dbname"));
}

/**
 * Get the value of the option with the given keyword from the primary
 * server's conninfo.
 *
 * If the option is not found in connInfo, return NULL value.
 */
export function libpqrcv_get_option_from_conninfo(connInfo: Ptr, keyword: Ptr): Ptr {
  let opts: PQconninfoOption = null;
  let option: Ptr = null;
  const err = [null] as Arr<Ptr>;
  opts = PQconninfoParse(connInfo, err);
  if (opts === null) {
    // The error string is malloc'd, so we must free it explicitly
    const errcopy: Ptr = err[0] ? pstrdup(err[0]) : $("out of memory");
    PQfreemem(err[0]);
    throw ereport(21, $c, 550, 'libpqrcv_get_option_from_conninfo')(errcode(16801924), errmsg("invalid connection string syntax: %s", errcopy));
  }
  for (let opt: PQconninfoOption = opts; opt.keyword !== null; opt = PQconninfoOption.at(opt, 1)) {
    // If the same option appears multiple times, then the last one will
    // be returned
    if (strcmp(opt.keyword, keyword) === 0 && opt.val !== null && opt.val.$i8(0) !== 0) {
      if (option) {
        pfree(option);
      }
      option = pstrdup(opt.val);
    }
  }
  PQconninfoFree(opts);
  return option;
}

/**
 * Append a suitably-quoted identifier or string literal to buf.
 * "quote" should be either a double-quote or single-quote character.
 *
 * Caution: this quoting logic is sufficient for identifiers and literals
 * in the replication grammar, but not always in regular SQL.  Specifically,
 * it'd fail for a string literal if standard_conforming_strings is off.
 */
export function appendQuotedString(buf: StringInfoData, str_in: Ptr, quote: number): void {
  let str$ = memOf(str_in), str = offOf(str_in);
  appendStringInfoChar(buf, quote);
  while (str$.i8[str]) {
    const c: number = str$.i8[str++];
    if (c === quote) {
      appendStringInfoChar(buf, c);
    }
    appendStringInfoChar(buf, c);
  }
  appendStringInfoChar(buf, quote);
}

/**
 * Start streaming WAL data from given streaming options.
 *
 * Returns true if we switched successfully to copy-both mode. False
 * means the server received the command and executed it successfully, but
 * didn't switch to copy-mode.  That means that there was no WAL on the
 * requested timeline and starting point, because the server switched to
 * another timeline at or before the requested starting point. On failure,
 * throws an ERROR.
 */
export function libpqrcv_startstreaming(conn: WalReceiverConn, options: WalRcvStreamOptions): boolean {
  let res: libpqsrv_PGresult = null;
  const cmd = new StringInfoData();
  initStringInfo(cmd);
  // Build the command.
  appendStringInfoString(cmd, $("START_REPLICATION"));
  if (options.slotname !== null) {
    appendStringInfoString(cmd, $(" SLOT "));
    appendQuotedString(cmd, options.slotname, 34 /* '"' */);
  }
  if (options.logical) {
    appendStringInfoString(cmd, $(" LOGICAL"));
  }
  appendStringInfo(cmd, " %X/%08X", shr64(options.startpoint, 32) >>> 0, options.startpoint >>> 0);
  // Additional options are different depending on if we are doing logical
  // or physical replication.
  if (options.logical) {
    let pubnames_str: Ptr = null;
    let pubnames: List = null;
    appendStringInfoString(cmd, $(" ("));
    appendStringInfo(cmd, "proto_version '%u'", options.proto.logical.proto_version);
    if (options.proto.logical.streaming_str) {
      appendStringInfoString(cmd, $(", streaming "));
      appendQuotedString(cmd, options.proto.logical.streaming_str, 39 /* ''' */);
    }
    if (options.proto.logical.twophase && PQserverVersion(conn.streamConn) >= 150000) {
      appendStringInfoString(cmd, $(", two_phase 'on'"));
    }
    if (options.proto.logical.origin !== null && PQserverVersion(conn.streamConn) >= 160000) {
      appendStringInfoString(cmd, $(", origin "));
      appendQuotedString(cmd, options.proto.logical.origin, 39 /* ''' */);
    }
    pubnames = options.proto.logical.publication_names;
    pubnames_str = stringlist_to_identifierstr(pubnames);
    appendStringInfoString(cmd, $(", publication_names "));
    appendQuotedString(cmd, pubnames_str, 39 /* ''' */);
    pfree(pubnames_str);
    if (options.proto.logical.binary && PQserverVersion(conn.streamConn) >= 140000) {
      appendStringInfoString(cmd, $(", binary 'true'"));
    }
    appendStringInfoChar(cmd, 41 /* ')' */);
  } else {
    appendStringInfo(cmd, " TIMELINE %u", options.proto.physical.startpointTLI);
  }
  // Start streaming.
  res = libpqsrv_exec(conn.streamConn, cmd.data, WAIT_EVENT_LIBPQWALRECEIVER_RECEIVE);
  pfree(cmd.data);
  if (libpqsrv_PQresultStatus(res) === PGRES_COMMAND_OK) {
    libpqsrv_PQclear(res);
    return false;
  } else if (libpqsrv_PQresultStatus(res) !== PGRES_COPY_BOTH) {
    throw ereport(21, $c, 695, 'libpqrcv_startstreaming')(errcode(16908800), errmsg("could not start WAL streaming: %s", pchomp(PQerrorMessage(conn.streamConn))));
  }
  libpqsrv_PQclear(res);
  return true;
}

/**
 * Stop streaming WAL data. Returns the next timeline's ID in *next_tli, as
 * reported by the server, or 0 if it did not report it.
 */
export function libpqrcv_endstreaming(conn: WalReceiverConn, next_tli: Arr<TimeLineID>): void {
  let res: libpqsrv_PGresult = null;
  // Send copy-end message.  As in libpqsrv_exec, this could theoretically
  // block, but the risk seems small.
  if (PQputCopyEnd(conn.streamConn, null) <= 0 || PQflush(conn.streamConn) !== 0) {
    throw ereport(21, $c, 718, 'libpqrcv_endstreaming')(errcode(100663808), errmsg("could not send end-of-streaming message to primary: %s", pchomp(PQerrorMessage(conn.streamConn))));
  }
  next_tli[0] = 0;
  // After COPY is finished, we should receive a result set indicating the
  // next timeline's ID, or just CommandComplete if the server was shut
  // down.
  //
  // If we had not yet received CopyDone from the backend, PGRES_COPY_OUT is
  // also possible in case we aborted the copy in mid-stream.
  res = libpqsrv_get_result(conn.streamConn, WAIT_EVENT_LIBPQWALRECEIVER_RECEIVE);
  if (libpqsrv_PQresultStatus(res) === PGRES_TUPLES_OK) {
    // Read the next timeline's ID. The server also sends the timeline's
    // starting point, but it is ignored.
    if (libpqsrv_PQnfields(res) < 2 || libpqsrv_PQntuples(res) !== 1) {
      throw ereport(21, $c, 742, 'libpqrcv_endstreaming')(errcode(16908800), errmsg("unexpected result set after end-of-streaming"));
    }
    next_tli[0] = pg_strtoint32(libpqsrv_PQgetvalue(res, 0, 0)) >>> 0;
    libpqsrv_PQclear(res);
    // the result set should be followed by CommandComplete
    res = libpqsrv_get_result(conn.streamConn, WAIT_EVENT_LIBPQWALRECEIVER_RECEIVE);
  } else if (libpqsrv_PQresultStatus(res) === PGRES_COPY_OUT) {
    libpqsrv_PQclear(res);
    // End the copy
    if (PQendcopy(conn.streamConn)) {
      throw ereport(21, $c, 758, 'libpqrcv_endstreaming')(errcode(100663808), errmsg("error while shutting down streaming COPY: %s", pchomp(PQerrorMessage(conn.streamConn))));
    }
    // CommandComplete should follow
    res = libpqsrv_get_result(conn.streamConn, WAIT_EVENT_LIBPQWALRECEIVER_RECEIVE);
  }
  if (libpqsrv_PQresultStatus(res) !== PGRES_COMMAND_OK) {
    throw ereport(21, $c, 769, 'libpqrcv_endstreaming')(errcode(16908800), errmsg("error reading result of streaming command: %s", pchomp(PQerrorMessage(conn.streamConn))));
  }
  libpqsrv_PQclear(res);
  // Verify that there are no more results
  res = libpqsrv_get_result(conn.streamConn, WAIT_EVENT_LIBPQWALRECEIVER_RECEIVE);
  if (res !== null) {
    throw ereport(21, $c, 779, 'libpqrcv_endstreaming')(errcode(16908800), errmsg("unexpected result after CommandComplete: %s", pchomp(PQerrorMessage(conn.streamConn))));
  }
}

/** Fetch the timeline history file for 'tli' from primary. */
export function libpqrcv_readtimelinehistoryfile(conn: WalReceiverConn, tli: TimeLineID, filename: Arr<Ptr>, content: Arr<Ptr>, len: Arr<number>): void {
  let res: libpqsrv_PGresult = null;
  const cmd = newBytes(64);
  // Request the primary to send over the history file for given timeline.
  pg_snprintf(cmd, 64, "TIMELINE_HISTORY %u", tli);
  res = libpqsrv_exec(conn.streamConn, cmd, WAIT_EVENT_LIBPQWALRECEIVER_RECEIVE);
  if (libpqsrv_PQresultStatus(res) !== PGRES_TUPLES_OK) {
    throw ereport(21, $c, 806, 'libpqrcv_readtimelinehistoryfile')(errcode(16908800), errmsg("could not receive timeline history file from the primary server: %s", pchomp(PQerrorMessage(conn.streamConn))));
  }
  if (libpqsrv_PQnfields(res) !== 2 || libpqsrv_PQntuples(res) !== 1) {
    throw ereport(21, $c, 812, 'libpqrcv_readtimelinehistoryfile')(errcode(16908800), errmsg("invalid response from primary server"), errdetail("Expected 1 tuple with 2 fields, got %d tuples with %d fields.", libpqsrv_PQntuples(res), libpqsrv_PQnfields(res)));
  }
  filename[0] = pstrdup(libpqsrv_PQgetvalue(res, 0, 0));
  len[0] = libpqsrv_PQgetlength(res, 0, 1);
  content[0] = palloc(len[0]);
  memcpy(content[0], libpqsrv_PQgetvalue(res, 0, 1), len[0]);
  libpqsrv_PQclear(res);
}

/** Disconnect connection to primary, if any. */
export function libpqrcv_disconnect(conn: WalReceiverConn): void {
  libpqsrv_disconnect(conn.streamConn);
  PQfreemem(conn.recvBuf);
  pfree(conn);
}

/**
 * Receive a message available from XLOG stream.
 *
 * Returns:
 *
 *  If data was received, returns the length of the data. *buffer is set to
 *  point to a buffer holding the received message. The buffer is only valid
 *  until the next libpqrcv_* call.
 *
 *  If no data was available immediately, returns 0, and *wait_fd is set to a
 *  socket descriptor which can be waited on before trying again.
 *
 *  -1 if the server ended the COPY.
 *
 * ereports on error.
 */
export function libpqrcv_receive(conn: WalReceiverConn, buffer: Arr<Ptr>, wait_fd: Arr<pgsocket>): number {
  let rawlen: number = 0;
  PQfreemem(conn.recvBuf);
  conn.recvBuf = null;
  // Try to receive a CopyData message
  rawlen = PQgetCopyData(conn.streamConn, conn.recvBuf$, 1);
  if (rawlen === 0) {
    // Try consuming some data.
    if (PQconsumeInput(conn.streamConn) === 0) {
      throw ereport(21, $c, 867, 'libpqrcv_receive')(errcode(100663808), errmsg("could not receive data from WAL stream: %s", pchomp(PQerrorMessage(conn.streamConn))));
    }
    // Now that we've consumed some input, try again
    rawlen = PQgetCopyData(conn.streamConn, conn.recvBuf$, 1);
    if (rawlen === 0) {
      // Tell caller to try again when our socket is ready.
      wait_fd[0] = PQsocket(conn.streamConn);
      return 0;
    }
  }
  if (rawlen === -1) {
    // end-of-streaming or error
    let res: libpqsrv_PGresult = null;
    res = libpqsrv_get_result(conn.streamConn, WAIT_EVENT_LIBPQWALRECEIVER_RECEIVE);
    if (libpqsrv_PQresultStatus(res) === PGRES_COMMAND_OK) {
      libpqsrv_PQclear(res);
      // Verify that there are no more results.
      res = libpqsrv_get_result(conn.streamConn, WAIT_EVENT_LIBPQWALRECEIVER_RECEIVE);
      if (res !== null) {
        libpqsrv_PQclear(res);
        // If the other side closed the connection orderly (otherwise
        // we'd seen an error, or PGRES_COPY_IN) don't report an error
        // here, but let callers deal with it.
        if (PQstatus(conn.streamConn) === CONNECTION_BAD) {
          return -1;
        }
        throw ereport(21, $c, 906, 'libpqrcv_receive')(errcode(16908800), errmsg("unexpected result after CommandComplete: %s", PQerrorMessage(conn.streamConn)));
      }
      return -1;
    } else if (libpqsrv_PQresultStatus(res) === PGRES_COPY_IN) {
      libpqsrv_PQclear(res);
      return -1;
    } else {
      throw ereport(21, $c, 920, 'libpqrcv_receive')(errcode(16908800), errmsg("could not receive data from WAL stream: %s", pchomp(PQerrorMessage(conn.streamConn))));
    }
  }
  if (rawlen < -1) {
    throw ereport(21, $c, 926, 'libpqrcv_receive')(errcode(16908800), errmsg("could not receive data from WAL stream: %s", pchomp(PQerrorMessage(conn.streamConn))));
  }
  // Return received messages to caller
  buffer[0] = conn.recvBuf;
  return rawlen;
}

/**
 * Send a message to XLOG stream.
 *
 * ereports on error.
 */
export function libpqrcv_send(conn: WalReceiverConn, buffer: Ptr, nbytes: number): void {
  if (PQputCopyData(conn.streamConn, buffer, nbytes) <= 0 || PQflush(conn.streamConn) !== 0) {
    throw ereport(21, $c, 946, 'libpqrcv_send')(errcode(100663808), errmsg("could not send data to WAL stream: %s", pchomp(PQerrorMessage(conn.streamConn))));
  }
}

/**
 * Create new replication slot.
 * Returns the name of the exported snapshot for logical slot or NULL for
 * physical slot.
 */
export function libpqrcv_create_slot(conn: WalReceiverConn, slotname: Ptr, temporary: boolean, two_phase: boolean, failover: boolean, snapshot_action: CRSSnapshotAction, lsn: Arr<XLogRecPtr>): Ptr {
  let res: libpqsrv_PGresult = null;
  let snapshot: Ptr = null;
  let use_new_options_syntax: number = 0;
  use_new_options_syntax = +(PQserverVersion(conn.streamConn) >= 150000);
  const cmd = new StringInfoData();
  initStringInfo(cmd);
  appendStringInfoString(cmd, $("CREATE_REPLICATION_SLOT "));
  appendQuotedString(cmd, slotname, 34 /* '"' */);
  if (temporary) {
    appendStringInfoString(cmd, $(" TEMPORARY"));
  }
  if (conn.logical) {
    appendStringInfoString(cmd, $(" LOGICAL pgoutput "));
    if (use_new_options_syntax) {
      appendStringInfoChar(cmd, 40 /* '(' */);
    }
    if (two_phase) {
      appendStringInfoString(cmd, $("TWO_PHASE"));
      if (use_new_options_syntax) {
        appendStringInfoString(cmd, $(", "));
      } else {
        appendStringInfoChar(cmd, 32 /* ' ' */);
      }
    }
    if (failover) {
      appendStringInfoString(cmd, $("FAILOVER"));
      if (use_new_options_syntax) {
        appendStringInfoString(cmd, $(", "));
      } else {
        appendStringInfoChar(cmd, 32 /* ' ' */);
      }
    }
    if (use_new_options_syntax) {
      switch (snapshot_action) {
        case CRS_EXPORT_SNAPSHOT:
          appendStringInfoString(cmd, $("SNAPSHOT 'export'"));
          break;
        case CRS_NOEXPORT_SNAPSHOT:
          appendStringInfoString(cmd, $("SNAPSHOT 'nothing'"));
          break;
        case CRS_USE_SNAPSHOT:
          appendStringInfoString(cmd, $("SNAPSHOT 'use'"));
          break;
      }
    } else {
      switch (snapshot_action) {
        case CRS_EXPORT_SNAPSHOT:
          appendStringInfoString(cmd, $("EXPORT_SNAPSHOT"));
          break;
        case CRS_NOEXPORT_SNAPSHOT:
          appendStringInfoString(cmd, $("NOEXPORT_SNAPSHOT"));
          break;
        case CRS_USE_SNAPSHOT:
          appendStringInfoString(cmd, $("USE_SNAPSHOT"));
          break;
      }
    }
    if (use_new_options_syntax) {
      appendStringInfoChar(cmd, 41 /* ')' */);
    }
  } else {
    if (use_new_options_syntax) {
      appendStringInfoString(cmd, $(" PHYSICAL (RESERVE_WAL)"));
    } else {
      appendStringInfoString(cmd, $(" PHYSICAL RESERVE_WAL"));
    }
  }
  res = libpqsrv_exec(conn.streamConn, cmd.data, WAIT_EVENT_LIBPQWALRECEIVER_RECEIVE);
  pfree(cmd.data);
  if (libpqsrv_PQresultStatus(res) !== PGRES_TUPLES_OK) {
    throw ereport(21, $c, 1048, 'libpqrcv_create_slot')(errcode(16908800), errmsg("could not create replication slot \"%s\": %s", slotname, pchomp(PQerrorMessage(conn.streamConn))));
  }
  // CREATE_REPLICATION_SLOT returns a single row with four columns
  if (libpqsrv_PQnfields(res) !== 4 || libpqsrv_PQntuples(res) !== 1) {
    throw ereport(21, $c, 1055, 'libpqrcv_create_slot')(errcode(16908800), errmsg("invalid response from primary server"), errdetail("Could not create replication slot \"%s\": got %d rows and %d fields, expected %d rows and %d fields.", slotname, libpqsrv_PQntuples(res), libpqsrv_PQnfields(res), 1, 4));
  }
  if (lsn) {
    lsn[0] = DatumGetLSN(DirectFunctionCall1Coll(pg_lsn_in, InvalidOid, CStringGetDatum(libpqsrv_PQgetvalue(res, 0, 1))));
  }
  if (libpqsrv_PQgetisnull(res, 0, 2) === 0) {
    snapshot = pstrdup(libpqsrv_PQgetvalue(res, 0, 2));
  } else {
    snapshot = null;
  }
  libpqsrv_PQclear(res);
  return snapshot;
}

/** Change the definition of the replication slot. */
export function libpqrcv_alter_slot(conn: WalReceiverConn, slotname: Ptr, failover: Arr<boolean>, two_phase: Arr<boolean>): void {
  let res: libpqsrv_PGresult = null;
  const cmd = new StringInfoData();
  initStringInfo(cmd);
  appendStringInfoString(cmd, $("ALTER_REPLICATION_SLOT "));
  appendQuotedString(cmd, slotname, 34 /* '"' */);
  appendStringInfoString(cmd, $(" ( "));
  if (failover) {
    appendStringInfo(cmd, "FAILOVER %s", failover[0] ? $("true") : $("false"));
  }
  if (failover !== null && two_phase !== null) {
    appendStringInfoString(cmd, $(", "));
  }
  if (two_phase) {
    appendStringInfo(cmd, "TWO_PHASE %s", two_phase[0] ? $("true") : $("false"));
  }
  appendStringInfoString(cmd, $(" );"));
  res = libpqsrv_exec(conn.streamConn, cmd.data, WAIT_EVENT_LIBPQWALRECEIVER_RECEIVE);
  pfree(cmd.data);
  if (libpqsrv_PQresultStatus(res) !== PGRES_COMMAND_OK) {
    throw ereport(21, $c, 1108, 'libpqrcv_alter_slot')(errcode(16908800), errmsg("could not alter replication slot \"%s\": %s", slotname, pchomp(PQerrorMessage(conn.streamConn))));
  }
  libpqsrv_PQclear(res);
}

/** Return PID of remote backend process. */
export function libpqrcv_get_backend_pid(conn: WalReceiverConn): number {
  return PQbackendPID(conn.streamConn);
}

/** Convert tuple query result to tuplestore. */
export function libpqrcv_processTuples(pgres: libpqsrv_PGresult, walres: WalRcvExecResult, nRetTypes: number, retTypes: Arr<Oid>): void {
  let tupn: number = 0;
  let coln: number = 0;
  const nfields: number = libpqsrv_PQnfields(pgres);
  let tuple: HeapTupleData = null;
  let attinmeta: AttInMetadata = null;
  let rowcontext: MemoryContextData = null;
  let oldcontext: MemoryContextData = null;
  // Make sure we got expected number of fields.
  if (nfields !== nRetTypes) {
    throw ereport(21, $c, 1142, 'libpqrcv_processTuples')(errcode(16908800), errmsg("invalid query response"), errdetail("Expected %d fields, got %d fields.", nRetTypes, nfields));
  }
  walres.tuplestore = tuplestore_begin_heap(true, false, work_mem);
  // Create tuple descriptor corresponding to expected result.
  walres.tupledesc = CreateTemplateTupleDesc(nRetTypes);
  for (coln = 0; coln < nRetTypes; coln++) {
    TupleDescInitEntry(walres.tupledesc, toInt16(toInt16(coln) + 1), libpqsrv_PQfname(pgres, coln), retTypes[coln], -1, 0);
  }
  TupleDescFinalize(walres.tupledesc);
  attinmeta = TupleDescGetAttInMetadata(walres.tupledesc);
  // No point in doing more here if there were no tuples returned.
  if (libpqsrv_PQntuples(pgres) === 0) {
    return;
  }
  // Create temporary context for local allocations.
  rowcontext = AllocSetContextCreateInternal(CurrentMemoryContext, $("libpqrcv query result context"), 0, 8192, 8388608);
  // Process returned rows.
  for (tupn = 0; tupn < libpqsrv_PQntuples(pgres); tupn++) {
    CHECK_FOR_INTERRUPTS();
    // Do the allocations in temporary context.
    oldcontext = MemoryContextSwitchTo(rowcontext);
    const cstrs: Arr<Ptr> = newArray(1664, null);
    // Fill cstrs with null-terminated strings of column values.
    for (coln = 0; coln < nfields; coln++) {
      if (libpqsrv_PQgetisnull(pgres, tupn, coln)) {
        cstrs[coln] = null;
      } else {
        cstrs[coln] = libpqsrv_PQgetvalue(pgres, tupn, coln);
      }
    }
    // Convert row to a tuple, and add it to the tuplestore
    tuple = BuildTupleFromCStrings(attinmeta, cstrs);
    tuplestore_puttuple(walres.tuplestore, tuple);
    // Clean up
    MemoryContextSwitchTo(oldcontext);
    MemoryContextReset(rowcontext);
  }
  MemoryContextDelete(rowcontext);
}

/**
 * Public interface for sending generic queries (and commands).
 *
 * This can only be called from process connected to database.
 */
export function libpqrcv_exec(conn: WalReceiverConn, query: Ptr, nRetTypes: number, retTypes: Arr<Oid>): WalRcvExecResult {
  let pgres: libpqsrv_PGresult = null;
  const walres: WalRcvExecResult = new WalRcvExecResult();
  let diag_sqlstate: Ptr = null;
  if (MyDatabaseId === InvalidOid) {
    throw ereport(21, $c, 1214, 'libpqrcv_exec')(errcode(325), errmsg("the query interface requires a database connection"));
  }
  pgres = libpqsrv_exec(conn.streamConn, query, WAIT_EVENT_LIBPQWALRECEIVER_RECEIVE);
  switch (libpqsrv_PQresultStatus(pgres)) {
    case PGRES_TUPLES_OK:
    case PGRES_SINGLE_TUPLE:
    case PGRES_TUPLES_CHUNK:
      walres.status = WALRCV_OK_TUPLES;
      libpqrcv_processTuples(pgres, walres, nRetTypes, retTypes);
      break;
    case PGRES_COPY_IN:
      walres.status = WALRCV_OK_COPY_IN;
      break;
    case PGRES_COPY_OUT:
      walres.status = WALRCV_OK_COPY_OUT;
      break;
    case PGRES_COPY_BOTH:
      walres.status = WALRCV_OK_COPY_BOTH;
      break;
    case PGRES_COMMAND_OK:
      walres.status = WALRCV_OK_COMMAND;
      break;
    // Empty query is considered error.
    case PGRES_EMPTY_QUERY:
      walres.status = WALRCV_ERROR;
      walres.err = $("empty query");
      break;
    case PGRES_PIPELINE_SYNC:
    case PGRES_PIPELINE_ABORTED:
      walres.status = WALRCV_ERROR;
      walres.err = $("unexpected pipeline mode");
      break;
    case PGRES_NONFATAL_ERROR:
    case PGRES_FATAL_ERROR:
    case PGRES_BAD_RESPONSE:
      walres.status = WALRCV_ERROR;
      walres.err = pchomp(PQerrorMessage(conn.streamConn));
      diag_sqlstate = libpqsrv_PQresultErrorField(pgres, PG_DIAG_SQLSTATE);
      if (diag_sqlstate) {
        walres.sqlstate = (diag_sqlstate.$m.i8[diag_sqlstate.$o] - 48 /* '0' */ & 0x3f) + ((diag_sqlstate.$m.i8[diag_sqlstate.$o + 1] - 48 /* '0' */ & 0x3f) << 6) + ((diag_sqlstate.$m.i8[diag_sqlstate.$o + 2] - 48 /* '0' */ & 0x3f) << 12) + ((diag_sqlstate.$m.i8[diag_sqlstate.$o + 3] - 48 /* '0' */ & 0x3f) << 18) + ((diag_sqlstate.$m.i8[diag_sqlstate.$o + 4] - 48 /* '0' */ & 0x3f) << 24);
      }
      break;
  }
  libpqsrv_PQclear(pgres);
  return walres;
}

/**
 * Given a List of strings, return it as single comma separated
 * string, quoting identifiers as needed.
 *
 * This is essentially the reverse of SplitIdentifierString.
 *
 * The caller should pfree the result.
 */
export function stringlist_to_identifierstr(strings: List): Ptr {
  let lc: ListCell = null;
  let first: boolean = true;
  const res = new StringInfoData();
  initStringInfo(res);
  for (let lc__state = { l: strings, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const val: Ptr = lc.ptr_value.sval;
    if (first) {
      first = false;
    } else {
      appendStringInfoChar(res, 44 /* ',' */);
    }
    appendQuotedString(res, val, 34 /* '"' */);
  }
  return res.data;
}

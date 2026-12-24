// backend_startup.c
//   Backend startup code
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/tcop/backend_startup.c
import { EnableHotStandby } from '../access/transam/xlog.ts';
import { reachedConsistency } from '../access/transam/xlogrecovery.ts';
import { secure_open_server, secure_write } from '../libpq/be-secure.ts';
import { be_tls_receive } from '../libpq/be-secure-openssl.ts';
import { pq_buffer_remaining_data, pq_endmsgread, pq_getbytes, pq_init, pq_peekbyte, pq_startmsgread } from '../libpq/pqcomm.ts';
import { pq_beginmessage, pq_endmessage, pq_sendstring } from '../libpq/pqformat.ts';
import { BlockSig, StartupBlockSig } from '../libpq/pqsignal.ts';
import { lappend, list_free, list_free_deep } from '../nodes/list.ts';
import { AuthenticationTimeout, EnableSSL, LoadedSSL, PreAuthDelay, log_hostname, set_ClientAuthInProgress, set_LoadedSSL } from '../postmaster/postmaster.ts';
import { am_db_walsender, am_walsender, set_am_db_walsender, set_am_walsender } from '../replication/walsender.ts';
import { ReserveExternalFD } from '../storage/file/fd.ts';
import { check_on_shmem_exit_lists_are_empty, proc_exit } from '../storage/ipc/ipc.ts';
import { SendCancelRequest } from '../storage/ipc/procsignal.ts';
import { InitProcess } from '../storage/lmgr/proc.ts';
import { PostgresMain, set_whereToSendOutput } from './postgres.ts';
import { parse_bool } from '../utils/adt/bool.ts';
import { SplitIdentifierString } from '../utils/adt/varlena.ts';
import { errcode, errcode_for_socket_access, errdetail, errhint, errmsg, errmsg_internal, format_elog_string, pre_format_elog_string } from '../utils/error/elog.ts';
import { FrontendProtocol, MyClientSocket, MyProcPort, set_FrontendProtocol, set_MyProcPort } from '../utils/init/globals.ts';
import { GetBackendTypeDesc, set_MyBackendType } from '../utils/init/miscinit.ts';
import { guc_malloc, set_GUC_check_errdetail_string } from '../utils/misc/guc.ts';
import { InjectionPointRun, IsInjectionPointAttached } from '../utils/misc/injection_point.ts';
import { init_ps_display } from '../utils/misc/ps_status.ts';
import { InitializeTimeouts, RegisterTimeout, disable_timeout, enable_timeout_after } from '../utils/misc/timeout.ts';
import { MemoryContextStrdup, TopMemoryContext, pstrdup } from '../utils/mmgr/mcxt.ts';
import { pg_getnameinfo_all } from '../../common/ip.ts';
import { pg_clean_ascii } from '../../common/string.ts';
import { appendStringInfo, appendStringInfoString, initStringInfo } from '../../common/stringinfo.ts';
import { STATUS_ERROR, STATUS_OK } from '../../include/c.ts';
import { TIMESTAMP_MINUS_INFINITY } from '../../include/datatype/timestamp.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { CANCEL_REQUEST_CODE, CancelRequestPacket, MAX_STARTUP_PACKET_LENGTH, NEGOTIATE_GSS_CODE, NEGOTIATE_SSL_CODE } from '../../include/libpq/pqcomm.ts';
import { pq_sendint32 } from '../../include/libpq/pqformat.inline.ts';
import { PqMsg_NegotiateProtocolVersion } from '../../include/libpq/protocol.ts';
import { B_WAL_SENDER } from '../../include/miscadmin.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { NAMEDATALEN } from '../../include/pg_config_manual.ts';
import { pg_bswap32 } from '../../include/port/pg_bswap.inline.ts';
import { AF_UNIX, EINTR, NI_NUMERICHOST, NI_NUMERICSERV, SIGTERM, SIG_SETMASK } from '../../include/system.ts';
import { CAC_NOTHOTSTANDBY, CAC_OK, CAC_RECOVERY, CAC_SHUTDOWN, CAC_STARTUP, CAC_TOOMANY, ConnectionTiming, LOG_CONNECTION_ALL, LOG_CONNECTION_AUTHENTICATION, LOG_CONNECTION_AUTHORIZATION, LOG_CONNECTION_ON, LOG_CONNECTION_RECEIPT, LOG_CONNECTION_SETUP_DURATIONS } from '../../include/tcop/backend_startup.ts';
import { DestRemote } from '../../include/tcop/dest.ts';
import { LOG } from '../../include/utils/elog.ts';
import { config_enum_entry } from '../../include/utils/guc.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { set_ps_display } from '../../include/utils/ps_status.inline.ts';
import { STARTUP_PACKET_TIMEOUT } from '../../include/utils/timeout.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Layout, Ptr, Struct, arrAt, asArr, byteBox, bytesOf, elemAt, globalRef, memcpy, newBytes, readU32, scalarBox, setArr, struct, structArray, typed, zeroArr } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { errno, strcmp, strlen, strncmp, strspn } from '../../runtime/libc.ts';
import { palloc, pfree } from '../../runtime/memory.ts';
import { _exit, pg_usleep, pqsignal_be, sigprocmask } from '../../runtime/process.ts';
import { gai_strerror } from '../../runtime/sys.ts';
import { testing } from '../../runtime/testing.ts';
import type { pg_signal_info } from '../../include/c.ts';
import type { ClientSocket, Port } from '../../include/libpq/libpq-be.ts';
import type { ProtocolVersion } from '../../include/libpq/pqcomm.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { BackendStartupData, CAC_state } from '../../include/tcop/backend_startup.ts';
import type { GucSource } from '../../include/utils/guc.ts';

export const STARTUP_CANCEL_KEY_MAX = 256;

/** Cancel request parsed from a startup packet. */
export class PendingCancelRequest extends Struct {
  valid: boolean = false;
  backendPID: number = 0;
  cancel_key_len: number = 0;
  cancel_key: Ptr = newBytes(256);
  $copy(s: any): void { this.valid = s.valid; this.backendPID = s.backendPID; this.cancel_key_len = s.cancel_key_len; setArr(this.cancel_key, s.cancel_key, 256); }
  $clear(): void { this.valid = false; this.backendPID = 0; this.cancel_key_len = 0; zeroArr(this.cancel_key, "mem", 256, null); }
  static at(p: PendingCancelRequest, i: number): PendingCancelRequest { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 268;
  static $layout: Layout = [["valid", 0, "bool", 0], ["backendPID", 4, "i32", 0], ["cancel_key_len", 8, "i32", 0], ["cancel_key", 12, "mem[]", 256]];
}

/** For error reports. */
const $c = 'backend_startup.c';

// GUCs
export let Trace_connection_negotiation: boolean = false;
export function set_Trace_connection_negotiation(v: boolean): boolean { return (Trace_connection_negotiation = v); }

export let log_connections: number = 0;
export function set_log_connections(v: number): number { return (log_connections = v); }

export let log_connections_string: Ptr = null;
export function set_log_connections_string(v: Ptr): Ptr { return (log_connections_string = v); }

// Other globals
// ConnectionTiming stores timestamps of various points in connection
// establishment and setup.
// ready_for_use is initialized to a special value here so we can check if
// we've already set it before doing so in PostgresMain().
export const conn_timing: ConnectionTiming = struct(ConnectionTiming, { ready_for_use: TIMESTAMP_MINUS_INFINITY });

// Cancel request parsed from a startup packet.

/**
 * Entry point for a new backend process.
 *
 * Initialize the connection, read the startup packet, authenticate the
 * client, and start the main processing loop.
 */
export function BackendMain(startup_data: any, startup_data_len: number): never {
  const bsdata: BackendStartupData = startup_data;
  // Need to reinitialize the SSL library in the backend, since the context
  // structures contain function pointers and cannot be passed through the
  // parameter file.
  //
  // If for some reason reload fails (maybe the user installed broken key
  // files), soldier on without SSL; that's better than all connections
  // becoming impossible.
  //
  // XXX should we do this in all child processes?  For the moment it's
  // enough to do it in backend children.
  if (EnableSSL) {
    if (be_tls_receive()) {
      set_LoadedSSL(true);
    } else {
      ereport(15, $c, 116, 'BackendMain')?.(errmsg("SSL configuration could not be loaded in child process"));
    }
  }
  // Perform additional initialization and collect startup packet
  BackendInitialize(MyClientSocket, bsdata.canAcceptConnections);
  // Create a per-backend PGPROC struct in shared memory.  We must do this
  // before we can use LWLocks or access any shared memory.
  InitProcess();
  // Make sure we aren't in PostmasterContext anymore.  (We can't delete it
  // just yet, though, because InitPostgres will need the HBA data.)
  MemoryContextSwitchTo(TopMemoryContext);
  PostgresMain(MyProcPort.database_name, MyProcPort.user_name);
  throw new Error('unreachable');
}

/**
 * BackendInitialize -- initialize an interactive (postmaster-child)
 *       backend process, and collect the client's startup packet.
 *
 * returns: nothing.  Will not return at all if there's any failure.
 *
 * Note: this code does not depend on having any access to shared memory.
 * Indeed, our approach to SIGTERM/timeout handling *requires* that
 * shared memory not have been touched yet; see comments within.
 * In the EXEC_BACKEND case, we are physically attached to shared memory
 * but have not yet set up most of our local pointers to shmem structures.
 */
export function BackendInitialize(client_sock: ClientSocket, cac: CAC_state): void {
  let status: number = 0;
  let ret: number = 0;
  let port: Port = null;
  let oldcontext: MemoryContextData = null;
  // Tell fd.c about the long-lived FD associated with the client_sock
  ReserveExternalFD();
  // PreAuthDelay is a debugging aid for investigating problems in the
  // authentication cycle: it can be set in postgresql.conf to allow time to
  // attach to the newly-forked backend with a debugger.  (See also
  // PostAuthDelay, which we allow clients to pass through PGOPTIONS, but it
  // is not honored until after authentication.)
  if (PreAuthDelay > 0) {
    pg_usleep(PreAuthDelay * 1000000);
  }
  // This flag will remain set until InitPostgres finishes authentication
  set_ClientAuthInProgress(true); // limit visibility of log messages
  // Initialize libpq and enable reporting of ereport errors to the client.
  // Must do this now because authentication uses libpq to send messages.
  //
  // The Port structure and all data structures attached to it are allocated
  // in TopMemoryContext, so that they survive into PostgresMain execution.
  // We need not worry about leaking this storage on failure, since we
  // aren't in the postmaster process anymore.
  oldcontext = MemoryContextSwitchTo(TopMemoryContext);
  port = set_MyProcPort(pq_init(client_sock));
  MemoryContextSwitchTo(oldcontext);
  set_whereToSendOutput(DestRemote); // now safe to ereport to client
  // set these to empty in case they are needed before we set them up
  port.remote_host = $("");
  port.remote_port = $("");
  // We arrange to do _exit(1) if we receive SIGTERM or timeout while trying
  // to collect the startup packet; while SIGQUIT results in _exit(2).
  // Otherwise the postmaster cannot shutdown the database FAST or IMMED
  // cleanly if a buggy client fails to send the packet promptly.
  //
  // Exiting with _exit(1) is only possible because we have not yet touched
  // shared memory; therefore no outside-the-process state needs to get
  // cleaned up.
  pqsignal_be(SIGTERM, process_startup_packet_die);
  // SIGQUIT handler was already set up by InitPostmasterChild
  InitializeTimeouts(); // establishes SIGALRM handler
  sigprocmask(SIG_SETMASK, StartupBlockSig, null);
  const remote_host = newBytes(1025);
  // Get the remote host name and port for logging and status display.
  remote_host.$m.i8[remote_host.$o] = 0 /* \x0 */;
  const remote_port = newBytes(32);
  remote_port.$m.i8[remote_port.$o] = 0 /* \x0 */;
  if ((ret = pg_getnameinfo_all(port.raddr, port.raddr.salen | 0, remote_host, 1025, remote_port, 32, (log_hostname ? 0 : NI_NUMERICHOST) | NI_NUMERICSERV)) !== 0) {
    ereport(19, $c, 224, 'BackendInitialize')?.(errmsg_internal("pg_getnameinfo_all() failed: %s", gai_strerror(ret)));
  }
  // Save remote_host and remote_port in port structure (after this, they
  // will appear in log_line_prefix data for log messages).
  port.remote_host = MemoryContextStrdup(TopMemoryContext, remote_host);
  port.remote_port = MemoryContextStrdup(TopMemoryContext, remote_port);
  // And now we can log that the connection was received, if enabled
  if (log_connections & LOG_CONNECTION_RECEIPT) {
    if (remote_port.$m.i8[remote_port.$o]) {
      ereport(15, $c, 239, 'BackendInitialize')?.(errmsg("connection received: host=%s port=%s", remote_host, remote_port));
    } else {
      ereport(15, $c, 244, 'BackendInitialize')?.(errmsg("connection received: host=%s", remote_host));
    }
  }
  // For testing client error handling
  if (testing) {
    InjectionPointRun($("backend-initialize"), null);
  }
  if (testing && IsInjectionPointAttached($("backend-initialize-v2-error"))) {
    // This simulates an early error from a pre-v14 server, which used the
    // version 2 protocol for any errors that occurred before processing
    // the startup packet.
    set_FrontendProtocol(131072);
    throw elog(22, $c, 260, 'BackendInitialize')("protocol version 2 error triggered");
  }
  // If we did a reverse lookup to name, we might as well save the results
  // rather than possibly repeating the lookup during authentication.
  //
  // Note that we don't want to specify NI_NAMEREQD above, because then we'd
  // get nothing useful for a client without an rDNS entry.  Therefore, we
  // must check whether we got a numeric IPv4 or IPv6 address, and not save
  // it into remote_hostname if so.  (This test is conservative and might
  // sometimes classify a hostname as numeric, but an error in that
  // direction is safe; it only results in a possible extra lookup.)
  if (log_hostname && ret === 0 && strspn(remote_host, $("0123456789.")) < strlen(remote_host) && strspn(remote_host, $("0123456789ABCDEFabcdef:")) < strlen(remote_host)) {
    port.remote_hostname = MemoryContextStrdup(TopMemoryContext, remote_host);
  }
  // Ready to begin client interaction.  We will give up and _exit(1) after
  // a time delay, so that a broken client can't hog a connection
  // indefinitely.  PreAuthDelay and any DNS interactions above don't count
  // against the time limit.
  //
  // Note: AuthenticationTimeout is applied here while waiting for the
  // startup packet, and then again in InitPostgres for the duration of any
  // authentication operations.  So a hostile client could tie up the
  // process for nearly twice AuthenticationTimeout before we kick him off.
  //
  // Note: because PostgresMain will call InitializeTimeouts again, the
  // registration of STARTUP_PACKET_TIMEOUT will be lost.  This is okay
  // since we never use it again after this function.
  RegisterTimeout(STARTUP_PACKET_TIMEOUT, StartupPacketTimeoutHandler);
  enable_timeout_after(STARTUP_PACKET_TIMEOUT, AuthenticationTimeout * 1000);
  // Handle direct SSL handshake
  status = ProcessSSLStartup(port);
  const cancel_req = new PendingCancelRequest();
  // Receive the startup packet, which may be a cancel request, in which
  // case it is delayed for later dispatch.
  if (status === STATUS_OK) {
    status = ProcessStartupPacket(port, cancel_req);
  }
  // If we're going to reject the connection due to database state, say so
  // now instead of wasting cycles on an authentication exchange. (This also
  // allows a pg_ping utility to be written.)
  if (status === STATUS_OK) {
    switch (cac) {
      case CAC_STARTUP:
        throw ereport(22, $c, 321, 'BackendInitialize')(errcode(50463173), errmsg("the database system is starting up"));
        break;
      case CAC_NOTHOTSTANDBY:
        if (!EnableHotStandby) {
          throw ereport(22, $c, 327, 'BackendInitialize')(errcode(50463173), errmsg("the database system is not accepting connections"), errdetail("Hot standby mode is disabled."));
        } else if (reachedConsistency) {
          throw ereport(22, $c, 332, 'BackendInitialize')(errcode(50463173), errmsg("the database system is not yet accepting connections"), errdetail("Recovery snapshot is not yet ready for hot standby."), errhint("To enable hot standby, close write transactions with more than %d subtransactions on the primary server.", 64));
        } else {
          throw ereport(22, $c, 339, 'BackendInitialize')(errcode(50463173), errmsg("the database system is not yet accepting connections"), errdetail("Consistent recovery state has not been yet reached."));
        }
        break;
      case CAC_SHUTDOWN:
        throw ereport(22, $c, 345, 'BackendInitialize')(errcode(50463173), errmsg("the database system is shutting down"));
        break;
      case CAC_RECOVERY:
        throw ereport(22, $c, 350, 'BackendInitialize')(errcode(50463173), errmsg("the database system is in recovery mode"));
        break;
      case CAC_TOOMANY:
        throw ereport(22, $c, 355, 'BackendInitialize')(errcode(12485), errmsg("sorry, too many clients already"));
        break;
      case CAC_OK:
        break;
    }
  }
  // Disable the timeout, and prevent SIGTERM again.
  disable_timeout(STARTUP_PACKET_TIMEOUT, false);
  sigprocmask(SIG_SETMASK, BlockSig, null);
  // As a safety check that nothing in startup has yet performed
  // shared-memory modifications that would need to be undone if we had
  // exited through SIGTERM or timeout above, check that no on_shmem_exit
  // handlers have been registered yet.  (This isn't terribly bulletproof,
  // since someone might misuse an on_proc_exit handler for shmem cleanup,
  // but it's a cheap and helpful check.  We cannot disallow on_proc_exit
  // handlers unfortunately, since pq_init() already registered one.)
  check_on_shmem_exit_lists_are_empty();
  // Now that STARTUP_PACKET_TIMEOUT is disabled and SIGTERM is blocked, it
  // is safe to touch shared memory.  Fire the cancel request.
  if (cancel_req.valid) {
    SendCancelRequest(cancel_req.backendPID, cancel_req.cancel_key, cancel_req.cancel_key_len);
  }
  // Stop here if it was bad or a cancel packet.  ProcessStartupPacket
  // already did any appropriate error reporting.
  if (status !== STATUS_OK) {
    proc_exit(0);
  }
  const ps_data = new StringInfoData();
  // Now that we have the user and database name, we can set the process
  // title for ps.  It's good to do this as early as possible in startup.
  initStringInfo(ps_data);
  if (am_walsender) {
    appendStringInfo(ps_data, "%s ", GetBackendTypeDesc(B_WAL_SENDER));
  }
  appendStringInfo(ps_data, "%s ", port.user_name);
  if (port.database_name.$i8(0) !== 0 /* \x0 */) {
    appendStringInfo(ps_data, "%s ", port.database_name);
  }
  appendStringInfoString(ps_data, port.remote_host);
  if (port.remote_port.$i8(0) !== 0 /* \x0 */) {
    appendStringInfo(ps_data, "(%s)", port.remote_port);
  }
  init_ps_display(ps_data.data);
  pfree(ps_data.data);
  set_ps_display($("initializing"));
}

/**
 * Check for a direct SSL connection.
 *
 * This happens before the startup packet so we are careful not to actually
 * read any bytes from the stream if it's not a direct SSL connection.
 */
export function ProcessSSLStartup(port: Port): number {
  let firstbyte: number = 0;
  reject: {
    pq_startmsgread();
    firstbyte = pq_peekbyte();
    pq_endmsgread();
    if (firstbyte === -1) {
      // Like in ProcessStartupPacket, if we get no data at all, don't
      // clutter the log with a complaint.
      return STATUS_ERROR;
    }
    if (firstbyte !== 0x16) {
      // Not an SSL handshake message
      return STATUS_OK;
    }
    // First byte indicates standard SSL handshake message
    //
    // (It can't be a Postgres startup length because in network byte order
    // that would be a startup packet hundreds of megabytes long)
    if (!LoadedSSL || port.laddr.ss_family === AF_UNIX) {
      // SSL not supported
      break reject;
    }
    if (secure_open_server(port) === -1) {
      // we assume secure_open_server() sent an appropriate TLS alert
      // already
      break reject;
    }
    if (!port.alpn_used) {
      ereport(16, $c, 474, 'ProcessSSLStartup')?.(errcode(16908800), errmsg("received direct SSL connection request without ALPN protocol negotiation extension"));
      break reject;
    }
    if (Trace_connection_negotiation) {
      ereport(15, $c, 481, 'ProcessSSLStartup')?.(errmsg("direct SSL connection accepted"));
    }
    return STATUS_OK;
  }
  if (Trace_connection_negotiation) {
    ereport(15, $c, 491, 'ProcessSSLStartup')?.(errmsg("direct SSL connection rejected"));
  }
  return STATUS_ERROR;
}

/**
 * Read a client's startup packet and do something according to it.
 *
 * Returns STATUS_OK or STATUS_ERROR, or might call ereport(FATAL) and
 * not return at all.
 *
 * (Note that ereport(FATAL) stuff is sent to the client, so only use it
 * if that's what you want.  Return STATUS_ERROR if you don't want to
 * send anything to the client, which would typically be appropriate
 * if we detect a communications failure.)
 */
export function ProcessStartupPacket(port: Port, cancel_req: PendingCancelRequest): number {
  let len = scalarBox("i32", 0);
  let buf: Ptr = null;
  let proto: ProtocolVersion = 0;
  let oldcontext: MemoryContextData = null;
  let gss_done: boolean = false;
  let ssl_done: boolean = false;
  buf = null;
  // Set ssl_done and/or gss_done when negotiation of an encrypted layer
  // (currently, TLS or GSSAPI) is completed.  A successful negotiation of
  // either encryption layer sets both flags, but a rejected negotiation
  // sets only the flag for that layer, since the client may wish to try the
  // other one.  We should make no assumption here about the order in which
  // the client may make requests.
  gss_done = false;
  ssl_done = false;
  retry$again: for (;;) {
    fail: {
      pq_startmsgread();
      // Grab the first byte of the length word separately, so that we can tell
      // whether we have no data at all or an incomplete packet.  (This might
      // sound inefficient, but it's not really, because of buffering in
      // pqcomm.c.)
      if (pq_getbytes(typed(len, "i32"), 1) === -1) {
        // If we get no data at all, don't clutter the log with a complaint;
        // such cases often occur for legitimate reasons.  An example is that
        // we might be here after responding to NEGOTIATE_SSL_CODE, and if the
        // client didn't like our response, it'll probably just drop the
        // connection.  Service-monitoring software also often just opens and
        // closes a connection without sending anything.  (So do port
        // scanners, which may be less benign, but it's not really our job to
        // notice those.)
        break fail;
      }
      if (pq_getbytes(bytesOf(len, "i32").$add(1), 3) === -1) {
        // Got a partial length word, so bleat about that
        if (!ssl_done && !gss_done) {
          ereport(16, $c, 557, 'ProcessStartupPacket')?.(errcode(16908800), errmsg("incomplete startup packet"));
        }
        break fail;
      }
      len[0] = pg_bswap32(len[0] >>> 0) | 0;
      len[0] -= 4;
      if (len[0] < 4 || len[0] > MAX_STARTUP_PACKET_LENGTH) {
        ereport(16, $c, 569, 'ProcessStartupPacket')?.(errcode(16908800), errmsg("invalid length of startup packet"));
        break fail;
      }
      // Allocate space to hold the startup packet, plus one extra byte that's
      // initialized to be zero.  This ensures we will have null termination of
      // all strings inside the packet.
      buf = palloc(len[0] + 1);
      buf.$m.i8[buf.$o + len[0]] = 0 /* \x0 */;
      if (pq_getbytes(buf, len[0]) === -1) {
        ereport(16, $c, 585, 'ProcessStartupPacket')?.(errcode(16908800), errmsg("incomplete startup packet"));
        break fail;
      }
      pq_endmsgread();
      // The first field is either a protocol version number or a special
      // request code.
      port.proto = proto = pg_bswap32(readU32(buf));
      if (proto === CANCEL_REQUEST_CODE) {
        ProcessCancelRequestPacket(port, buf, len[0], cancel_req);
        // Not really an error, but we don't want to proceed further
        break fail;
      }
      if (proto === NEGOTIATE_SSL_CODE && !ssl_done) {
        const SSLok = byteBox(0);
        // No SSL when disabled or on Unix sockets.
        //
        // Also no SSL negotiation if we already have a direct SSL connection
        if (!LoadedSSL || port.laddr.ss_family === AF_UNIX || port.ssl_in_use) {
          SSLok.$m.i8[SSLok.$o] = 78 /* 'N' */;
        } else {
          SSLok.$m.i8[SSLok.$o] = 83 /* 'S' */; // Support for SSL
        }
        if (Trace_connection_negotiation) {
          if (SSLok.$m.i8[SSLok.$o] === 83 /* 'S' */) {
            ereport(15, $c, 627, 'ProcessStartupPacket')?.(errmsg("SSLRequest accepted"));
          } else {
            ereport(15, $c, 630, 'ProcessStartupPacket')?.(errmsg("SSLRequest rejected"));
          }
        }
        while (secure_write(port, SSLok, 1) !== 1) {
          if (errno === EINTR) {
            continue;
          }
          // if interrupted, just retry
          ereport(16, $c, 638, 'ProcessStartupPacket')?.(errcode_for_socket_access(), errmsg("failed to send SSL negotiation response: %m"));
          break fail;
          // close the connection
        }
        if (SSLok.$m.i8[SSLok.$o] === 83 /* 'S' */ && secure_open_server(port) === -1) {
          break fail;
        }
        pfree(buf);
        buf = null;
        // At this point we should have no data already buffered.  If we do,
        // it was received before we performed the SSL handshake, so it wasn't
        // encrypted and indeed may have been injected by a man-in-the-middle.
        // We report this case to the client.
        if (pq_buffer_remaining_data() > 0) {
          throw ereport(22, $c, 659, 'ProcessStartupPacket')(errcode(16908800), errmsg("received unencrypted data after SSL request"), errdetail("This could be either a client-software bug or evidence of an attempted man-in-the-middle attack."));
        }
        // regular startup packet, cancel, etc packet should follow, but not
        // another SSL negotiation request, and a GSS request should only
        // follow if SSL was rejected (client may negotiate in either order)
        ssl_done = true;
        if (SSLok.$m.i8[SSLok.$o] === 83 /* 'S' */) {
          // We are done with SSL and negotiated correctly, so consider the
          // same for GSS.
          gss_done = true;
        }
        continue retry$again;
      } else if (proto === NEGOTIATE_GSS_CODE && !gss_done) {
        const GSSok = byteBox(78 /* 'N' */);
        if (Trace_connection_negotiation) {
          if (GSSok.$m.i8[GSSok.$o] === 71 /* 'G' */) {
            ereport(15, $c, 698, 'ProcessStartupPacket')?.(errmsg("GSSENCRequest accepted"));
          } else {
            ereport(15, $c, 701, 'ProcessStartupPacket')?.(errmsg("GSSENCRequest rejected"));
          }
        }
        while (secure_write(port, GSSok, 1) !== 1) {
          if (errno === EINTR) {
            continue;
          }
          ereport(16, $c, 709, 'ProcessStartupPacket')?.(errcode_for_socket_access(), errmsg("failed to send GSSAPI negotiation response: %m"));
          break fail;
          // close the connection
        }
        pfree(buf);
        buf = null;
        // At this point we should have no data already buffered.  If we do,
        // it was received before we performed the GSS handshake, so it wasn't
        // encrypted and indeed may have been injected by a man-in-the-middle.
        // We report this case to the client.
        if (pq_buffer_remaining_data() > 0) {
          throw ereport(22, $c, 730, 'ProcessStartupPacket')(errcode(16908800), errmsg("received unencrypted data after GSSAPI encryption request"), errdetail("This could be either a client-software bug or evidence of an attempted man-in-the-middle attack."));
        }
        // regular startup packet, cancel, etc packet should follow, but not
        // another GSS negotiation request, and an SSL request should only
        // follow if GSS was rejected (client may negotiate in either order)
        gss_done = true;
        if (GSSok.$m.i8[GSSok.$o] === 71 /* 'G' */) {
          // We are done with GSS and negotiated correctly, so consider the
          // same for SSL.
          ssl_done = true;
        }
        continue retry$again;
      }
      // Could add additional special packet types here
      // Set FrontendProtocol now so that ereport() knows what format to send if
      // we fail during startup. We use the protocol version requested by the
      // client unless it's higher than the latest version we support. It's
      // possible that error message fields might look different in newer
      // protocol versions, but that's something those new clients should be
      // able to deal with.
      set_FrontendProtocol(proto < 196610 ? proto : 196610);
      // Check that the major protocol version is in range.
      if (proto >>> 16 < 3 || proto >>> 16 > 3) {
        throw ereport(22, $c, 767, 'ProcessStartupPacket')(errcode(1088), errmsg("unsupported frontend protocol %u.%u: server supports %u.0 to %u.%u", proto >>> 16, proto & 0xffff, 3, 3, 2));
      }
      // Now fetch parameters out of startup packet and save them into the Port
      // structure.
      oldcontext = MemoryContextSwitchTo(TopMemoryContext);
      {
        // Handle protocol version 3 startup packet
        let offset: number = 4;
        let unrecognized_protocol_options: List = null;
        // Scan packet body for name/option pairs.  We can assume any string
        // beginning within the packet body is null-terminated, thanks to
        // zeroing extra byte above.
        port.guc_options = null;
        while (offset < len[0]) {
          const nameptr: Ptr = buf.$add(offset);
          let valoffset: number = 0;
          let valptr: Ptr = null;
          if (nameptr.$m.i8[nameptr.$o] === 0 /* \x0 */) {
            break;
          }
          // found packet terminator
          valoffset = offset + strlen(nameptr) + 1 | 0;
          if (valoffset >= len[0]) {
            break;
          }
          // missing value, will complain below
          valptr = buf.$add(valoffset);
          if (strcmp(nameptr, $("database")) === 0) {
            port.database_name = pstrdup(valptr);
          } else if (strcmp(nameptr, $("user")) === 0) {
            port.user_name = pstrdup(valptr);
          } else if (strcmp(nameptr, $("options")) === 0) {
            port.cmdline_options = pstrdup(valptr);
          } else if (strcmp(nameptr, $("replication")) === 0) {
            // Due to backward compatibility concerns the replication
            // parameter is a hybrid beast which allows the value to be
            // either boolean or the string 'database'. The latter
            // connects to a specific database which is e.g. required for
            // logical decoding while.
            if (strcmp(valptr, $("database")) === 0) {
              set_am_walsender(true);
              set_am_db_walsender(true);
            } else if (!parse_bool(valptr, globalRef(() => am_walsender, (v) => { set_am_walsender(v); }, "bool"))) {
              throw ereport(22, $c, 827, 'ProcessStartupPacket')(errcode(50856066), errmsg("invalid value for parameter \"%s\": \"%s\"", "replication", valptr), errhint("Valid values are: \"false\", 0, \"true\", 1, \"database\"."));
            }
          } else if (strncmp(nameptr, $("_pq_."), 5) === 0) {
            // Any option beginning with _pq_. is reserved for use as a
            // protocol-level option, but at present no such options are
            // defined.
            unrecognized_protocol_options = lappend(unrecognized_protocol_options, pstrdup(nameptr));
          } else {
            // Assume it's a generic GUC option
            port.guc_options = lappend(port.guc_options, pstrdup(nameptr));
            port.guc_options = lappend(port.guc_options, pstrdup(valptr));
            // Copy application_name to port if we come across it.  This
            // is done so we can log the application_name in the
            // connection authorization message.  Note that the GUC would
            // be used but we haven't gone through GUC setup yet.
            if (strcmp(nameptr, $("application_name")) === 0) {
              port.application_name = pg_clean_ascii(valptr, 0);
            }
          }
          offset = valoffset + strlen(valptr) + 1 | 0;
        }
        // If we didn't find a packet terminator exactly at the end of the
        // given packet length, complain.
        if (offset !== len[0] - 1) {
          throw ereport(22, $c, 871, 'ProcessStartupPacket')(errcode(16908800), errmsg("invalid startup packet layout: expected terminator as last byte"));
        }
        // If the client requested a newer protocol version or if the client
        // requested any protocol options we didn't recognize, let them know
        // the newest minor protocol version we do support and the names of
        // any unrecognized options.
        if ((proto & 0xffff) > 2 || unrecognized_protocol_options !== null) {
          SendNegotiateProtocolVersion(unrecognized_protocol_options);
        }
        list_free_deep(unrecognized_protocol_options);
      }
      // Check a user name was given.
      if (port.user_name === null || port.user_name.$i8(0) === 0 /* \x0 */) {
        throw ereport(22, $c, 890, 'ProcessStartupPacket')(errcode(514), errmsg("no PostgreSQL user name specified in startup packet"));
      }
      // The database defaults to the user name.
      if (port.database_name === null || port.database_name.$i8(0) === 0 /* \x0 */) {
        port.database_name = pstrdup(port.user_name);
      }
      // Truncate given database and user names to length of a Postgres name.
      // This avoids lookup failures when overlength names are given.
      if (strlen(port.database_name) >= NAMEDATALEN) {
        port.database_name.$put(NAMEDATALEN - 1, 0 /* \x0 */);
      }
      if (strlen(port.user_name) >= NAMEDATALEN) {
        port.user_name.$put(NAMEDATALEN - 1, 0 /* \x0 */);
      }
      if (am_walsender) {
        set_MyBackendType(B_WAL_SENDER);
      }
      // Normal walsender backends, e.g. for streaming replication, are not
      // connected to a particular database. But walsenders used for logical
      // replication need to connect to a specific database. We allow streaming
      // replication commands to be issued even if connected to a database as it
      // can make sense to first make a basebackup and then stream changes
      // starting from that.
      if (am_walsender && !am_db_walsender) {
        port.database_name.$put(0, 0 /* \x0 */);
      }
      // Done filling the Port structure
      MemoryContextSwitchTo(oldcontext);
      pfree(buf);
      return STATUS_OK;
    }
    break;
  }
  // be tidy, just to avoid Valgrind complaints
  if (buf) {
    pfree(buf);
  }
  return STATUS_ERROR;
}

/**
 * The client has sent a cancel request packet, not a normal
 * start-a-new-connection packet.  Parse, validate, then stash the parsed
 * request in *cancel_req so that BackendInitialize() can dispatch it later
 * to SendCancelRequest().  Nothing is sent back to the client.
 */
export function ProcessCancelRequestPacket(port: Port, pkt: any, pktlen: number, cancel_req: PendingCancelRequest): void {
  let canc: CancelRequestPacket = null;
  let len: number = 0;
  if (pktlen < 8 /* cancelAuthCode */) {
    ereport(16, $c, 954, 'ProcessCancelRequestPacket')?.(errcode(16908800), errmsg("invalid length of cancel request packet"));
    return;
  }
  len = pktlen - 8 /* cancelAuthCode */ | 0;
  if (len === 0 || len > STARTUP_CANCEL_KEY_MAX) {
    ereport(16, $c, 962, 'ProcessCancelRequestPacket')?.(errcode(16908800), errmsg("invalid length of cancel key in cancel request packet"));
    return;
  }
  canc = CancelRequestPacket.of(pkt);
  cancel_req.backendPID = pg_bswap32(canc.backendPID) | 0;
  cancel_req.cancel_key_len = len;
  memcpy(cancel_req.cancel_key, canc.cancelAuthCode, len);
  cancel_req.valid = true;
}

/**
 * Send a NegotiateProtocolVersion to the client.  This lets the client know
 * that they have either requested a newer minor protocol version than we are
 * able to speak, or at least one protocol option that we don't understand, or
 * possibly both. FrontendProtocol has already been set to the version
 * requested by the client or the highest version we know how to speak,
 * whichever is older. If the highest version that we know how to speak is too
 * old for the client, it can abandon the connection.
 *
 * We also include in the response a list of protocol options we didn't
 * understand.  This allows clients to include optional parameters that might
 * be present either in newer protocol versions or third-party protocol
 * extensions without fear of having to reconnect if those options are not
 * understood, while at the same time making certain that the client is aware
 * of which options were actually accepted.
 */
export function SendNegotiateProtocolVersion(unrecognized_protocol_options: List): void {
  let lc: ListCell = null;
  const buf = new StringInfoData();
  pq_beginmessage(buf, PqMsg_NegotiateProtocolVersion);
  pq_sendint32(buf, FrontendProtocol);
  pq_sendint32(buf, list_length(unrecognized_protocol_options) >>> 0);
  for (let lc__state = { l: unrecognized_protocol_options, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    pq_sendstring(buf, lc.ptr_value);
  }
  pq_endmessage(buf);
  // no need to flush, some other message will follow
}

/**
 * SIGTERM while processing startup packet.
 *
 * Running proc_exit() from a signal handler would be quite unsafe.
 * However, since we have not yet touched shared memory, we can just
 * pull the plug and exit without running any atexit handlers.
 *
 * One might be tempted to try to send a message, or log one, indicating
 * why we are disconnecting.  However, that would be quite unsafe in itself.
 * Also, it seems undesirable to provide clues about the database's state
 * to a client that has not yet completed authentication, or even sent us
 * a startup packet.
 */
export function process_startup_packet_die(postgres_signal_arg: number, pg_siginfo: pg_signal_info): void {
  _exit(1);
}

/**
 * Timeout while processing startup packet.
 * As for process_startup_packet_die(), we exit via _exit(1).
 */
export function StartupPacketTimeoutHandler(): void {
  _exit(1);
}

/**
 * Helper for the log_connections GUC check hook.
 *
 * `elemlist` is a listified version of the string input passed to the
 * log_connections GUC check hook, check_log_connections().
 * check_log_connections() is responsible for cleaning up `elemlist`.
 *
 * validate_log_connections_options() returns false if an error was
 * encountered and the GUC input could not be validated and true otherwise.
 *
 * `flags` returns the flags that should be stored in the log_connections GUC
 * by its assign hook.
 */
let validate_log_connections_options$compat_options: config_enum_entry[] = structArray(config_enum_entry, 8, [{ name: $("off"), val: 0 }, { name: $("false"), val: 0 }, { name: $("no"), val: 0 }, { name: $("0"), val: 0 }, { name: $("on"), val: LOG_CONNECTION_ON }, { name: $("true"), val: LOG_CONNECTION_ON }, { name: $("yes"), val: LOG_CONNECTION_ON }, { name: $("1"), val: LOG_CONNECTION_ON }]);
let validate_log_connections_options$options: config_enum_entry[] = structArray(config_enum_entry, 5, [{ name: $("receipt"), val: LOG_CONNECTION_RECEIPT }, { name: $("authentication"), val: LOG_CONNECTION_AUTHENTICATION }, { name: $("authorization"), val: LOG_CONNECTION_AUTHORIZATION }, { name: $("setup_durations"), val: LOG_CONNECTION_SETUP_DURATIONS }, { name: $("all"), val: LOG_CONNECTION_ALL }]);

export function validate_log_connections_options(elemlist: List, flags: Arr<number>): boolean {
  let l: ListCell = null;
  let item: Ptr = null;
  // For backwards compatibility, we accept these tokens by themselves.
  //
  // Prior to PostgreSQL 18, log_connections was a boolean GUC that accepted
  // any unambiguous substring of 'true', 'false', 'yes', 'no', 'on', and
  // 'off'. Since log_connections became a list of strings in 18, we only
  // accept complete option strings.
  flags[0] = 0;
  // If an empty string was passed, we're done
  if (list_length(elemlist) === 0) {
    return true;
  }
  // Now check for the backwards compatibility options. They must always be
  // specified on their own, so we error out if the first option is a
  // backwards compatibility option and other options are also specified.
  item = list_nth_cell(elemlist, 0).ptr_value;
  for (let i: number = 0; i < 8; i++) {
    const option = validate_log_connections_options$compat_options[i].$clone();
    if (pg_strcasecmp(item, option.name) !== 0) {
      continue;
    }
    if (list_length(elemlist) > 1) {
      pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Cannot specify log_connections option \"%s\" in a list with other options.", item));
      return false;
    }
    flags[0] = option.val >>> 0;
    return true;
  }
  // Now check the aspect options. The empty string was already handled
  for (let l__state = { l: elemlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    next: {
      item = l.ptr_value;
      for (let i: number = 0; i < 5; i++) {
        const option = validate_log_connections_options$options[i].$clone();
        if (pg_strcasecmp(item, option.name) === 0) {
          flags[0] = (flags[0] | option.val >>> 0) >>> 0;
          break next;
        }
      }
      pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Invalid option \"%s\".", item));
      return false;
    }
  }
  return true;
}

/** GUC check hook for log_connections */
export function check_log_connections(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  const flags = [0];
  let rawstring: Ptr = null;
  const elemlist = [null] as Arr<List>;
  let success: boolean = false;
  // Need a modifiable copy of string
  rawstring = pstrdup(newval[0]);
  if (!SplitIdentifierString(rawstring, 44 /* ',' */, elemlist)) {
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Invalid list syntax in parameter \"%s\".", "log_connections"));
    pfree(rawstring);
    list_free(elemlist[0]);
    return false;
  }
  // Validation logic is all in the helper
  success = validate_log_connections_options(elemlist[0], flags);
  // Time for cleanup
  pfree(rawstring);
  list_free(elemlist[0]);
  if (!success) {
    return false;
  }
  // We succeeded, so allocate `extra` and save the flags there for use by
  // assign_log_connections().
  extra[0] = guc_malloc(LOG, 4);
  if (extra[0] === null) {
    return false;
  }
  asArr(extra[0], "i32")[0] = flags[0] | 0;
  return true;
}

/** GUC assign hook for log_connections */
export function assign_log_connections(newval: Ptr, extra: any): void {
  log_connections = asArr(extra, "i32")[0] >>> 0;
}

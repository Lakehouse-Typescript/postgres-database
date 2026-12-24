// fe-cancel.c
//   functions related to query cancellation
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/interfaces/libpq/fe-cancel.c
import { STATUS_ERROR, STATUS_OK } from '../../include/c.ts';
import { pg_prng_state } from '../../include/common/pg_prng.ts';
import { PQExpBufferData } from '../../include/interfaces/libpq/pqexpbuffer.ts';
import { AddrInfo, CancelRequestPacket, SockAddr } from '../../include/libpq/pqcomm.ts';
import { PGINVALID_SOCKET } from '../../include/port.ts';
import { pg_bswap32 } from '../../include/port/pg_bswap.inline.ts';
import { AF_UNIX, EINTR, SOCK_STREAM, SOL_SOCKET, SO_KEEPALIVE, __CONST_SOCKADDR_ARG, sockaddr } from '../../include/system.ts';
import { PQconnectPoll, PQerrorMessage, PQfinish, PQsocket, PQstatus, pqClosePGconn, pqConnectDBComplete, pqConnectDBStart, pqConnectOptions2, pqCopyPGconn, pqMakeEmptyPGconn, pqParseIntParam, pqReleaseConnHosts } from './fe-connect.ts';
import { libpq_append_conn_error, pqFlush, pqPutMsgEnd, pqPutMsgStart, pqPutnchar, pqReadData } from './fe-misc.ts';
import { CONNECTION_ALLOCATED, CONNECTION_AWAITING_RESPONSE, CONNECTION_BAD, CONNECTION_OK, PGRES_POLLING_FAILED, PGRES_POLLING_OK, PGRES_POLLING_READING } from './libpq-fe.ts';
import { PGNoticeHooks, PGconn, pg_conn_host } from './libpq-int.ts';
import { resetPQExpBuffer } from './pqexpbuffer.ts';
import { $, Layout, Mem, Ptr, Struct, allocObjs, allocOf, bare, byteBox, bytesOf, elemAt, fieldBox, memOf, memcpy, memset, newArray, newBytes, offOf, ptrTo, scalarBox, setPlain, sizeof, struct, toInt8 } from '../../runtime/c.ts';
import { close, connect, recv, send, setsockopt, socket } from '../../runtime/io.ts';
import { errno, free, malloc, set_errno, strcat, strdup, strlcpy, strlen, strncat } from '../../runtime/libc.ts';
import type { pgsocket } from '../../include/port.ts';
import type { ConnStatusType, PostgresPollingStatusType } from './libpq-fe.ts';
import type { Arr } from '../../runtime/c.ts';

/**
 * pg_cancel_conn (backing struct for PGcancelConn) is a wrapper around a
 * PGconn to send cancellations using PQcancelBlocking and PQcancelStart.
 * This isn't just a typedef because we want the compiler to complain when a
 * PGconn is passed to a function that expects a PGcancelConn, and vice versa.
 */
export class PGcancelConn extends bare(PGconn) {
  constructor() { super(); this.pghost = null; this.pghostaddr = null; this.pgport = null; this.connect_timeout = null; this.pgtcp_user_timeout = null; this.client_encoding_initial = null; this.pgoptions = null; this.appname = null; this.fbappname = null; this.dbName = null; this.replication = null; this.pgservice = null; this.pguser = null; this.pgpass = null; this.pgpassfile = null; this.channel_binding = null; this.keepalives = null; this.keepalives_idle = null; this.keepalives_interval = null; this.keepalives_count = null; this.sslmode = null; this.sslnegotiation = null; this.sslcompression = null; this.sslkey = null; this.sslcert = null; this.sslpassword = null; this.sslcertmode = null; this.sslrootcert = null; this.sslcrl = null; this.sslcrldir = null; this.sslsni = null; this.requirepeer = null; this.gssencmode = null; this.krbsrvname = null; this.gsslib = null; this.gssdelegation = null; this.min_protocol_version = null; this.max_protocol_version = null; this.ssl_min_protocol_version = null; this.ssl_max_protocol_version = null; this.target_session_attrs = null; this.require_auth = null; this.load_balance_hosts = null; this.scram_client_key = null; this.scram_server_key = null; this.sslkeylogfile = null; this.cancelRequest = false; this.oauth_issuer = null; this.oauth_issuer_id = null; this.oauth_discovery_uri = null; this.oauth_client_id = null; this.oauth_client_secret = null; this.oauth_scope = null; this.oauth_token = null; this.oauth_ca_file = null; this.oauth_want_retry = false; this.Pfdebug = null; this.traceFlags = 0; this.noticeHooks = new PGNoticeHooks(); this.events = null; this.nEvents = 0; this.eventArraySize = 0; this.status = 0; this.asyncStatus = 0; this.xactStatus = 0; this.last_sqlstate = newBytes(6); this.options_valid = false; this.nonblocking = false; this.pipelineStatus = 0; this.partialResMode = false; this.singleRowMode = false; this.maxChunkSize = 0; this.copy_is_binary = 0; this.copy_already_done = 0; this.notifyHead = null; this.notifyTail = null; this.nconnhost = 0; this.whichhost = 0; this.connhost = null; this.connip = null; this.cmd_queue_head = null; this.cmd_queue_tail = null; this.cmd_queue_recycle = null; this.sock = 0; this.laddr = SockAddr.alloc(); this.raddr = SockAddr.alloc(); this.pversion = 0; this.sversion = 0; this.pversion_negotiated = false; this.auth_req_received = false; this.password_needed = false; this.gssapi_used = false; this.sigpipe_so = false; this.sigpipe_flag = false; this.write_failed = false; this.write_err_msg = null; this.auth_required = false; this.allowed_auth_methods = 0; this.allowed_sasl_mechs = newArray(2, null); this.client_finished_auth = false; this.current_auth_response = 0; this.async_auth = null; this.cleanup_async_auth = null; this.altsock$v = 0; this.altsock$p = null; this.target_server_type = 0; this.load_balance_type = 0; this.try_next_addr = false; this.try_next_host = false; this.naddr = 0; this.whichaddr = 0; this.addr = null; this.send_appname = false; this.scram_client_key_len = 0; this.scram_client_key_binary = null; this.scram_server_key_len = 0; this.scram_server_key_binary = null; this.min_pversion$v = 0; this.min_pversion$p = null; this.max_pversion$v = 0; this.max_pversion$p = null; this.be_pid$v = 0; this.be_pid$p = null; this.be_cancel_key_len = 0; this.be_cancel_key = null; this.pstatus = null; this.client_encoding = 0; this.std_strings = false; this.default_transaction_read_only = 0; this.in_hot_standby = 0; this.verbosity = 0; this.show_context = 0; this.lobjfuncs = null; this.prng_state = new pg_prng_state(); this.inBuffer = null; this.inBufSize = 0; this.inStart = 0; this.inCursor = 0; this.inEnd = 0; this.outBuffer = null; this.outBufSize = 0; this.outCount = 0; this.outMsgStart = 0; this.outMsgEnd = 0; this.rowBuf = null; this.rowBufLen = 0; this.result = null; this.error_result = false; this.saved_result = null; this.sasl = null; this.sasl_state = null; this.scram_sha_256_iterations = 0; this.allowed_enc_methods = 0; this.failed_enc_methods = 0; this.current_enc_method = 0; this.ssl_in_use = false; this.ssl_handshake_started = false; this.ssl_cert_requested = false; this.ssl_cert_sent = false; this.last_read_was_eof = false; this.ssl = null; this.peer = null; this.engine = null; this.errorMessage = new PQExpBufferData(); this.errorReported = 0; this.workBuffer = new PQExpBufferData(); }
  $copy(s: any): void { super.$copy(s);  }
  $clear(): void { super.$clear();  }
  static at(p: PGcancelConn, i: number): PGcancelConn { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 1320;
  static $layout: Layout = [];
}

/**
 * pg_cancel (backing struct for PGcancel) stores all data necessary to send a
 * cancel request.
 */
export class PGcancel extends Struct {
  /** Remote address */
  raddr: SockAddr = SockAddr.alloc();
  /** PID of to-be-canceled backend */
  be_pid: number = 0;
  /** tcp user timeout */
  pgtcp_user_timeout$v: number = 0;
  pgtcp_user_timeout$p: Arr<number> = null;
  get pgtcp_user_timeout(): number { const p = this.pgtcp_user_timeout$p; return p === null ? this.pgtcp_user_timeout$v : p[0]; }
  set pgtcp_user_timeout(v: number) { const p = this.pgtcp_user_timeout$p; if (p === null) this.pgtcp_user_timeout$v = v; else p[0] = v; }
  get pgtcp_user_timeout$(): Arr<number> { return (this.pgtcp_user_timeout$p ??= fieldBox(this.pgtcp_user_timeout$v, "i32")); }
  /** use TCP keepalives? */
  keepalives$v: number = 0;
  keepalives$p: Arr<number> = null;
  get keepalives(): number { const p = this.keepalives$p; return p === null ? this.keepalives$v : p[0]; }
  set keepalives(v: number) { const p = this.keepalives$p; if (p === null) this.keepalives$v = v; else p[0] = v; }
  get keepalives$(): Arr<number> { return (this.keepalives$p ??= fieldBox(this.keepalives$v, "i32")); }
  /** time between TCP keepalives */
  keepalives_idle$v: number = 0;
  keepalives_idle$p: Arr<number> = null;
  get keepalives_idle(): number { const p = this.keepalives_idle$p; return p === null ? this.keepalives_idle$v : p[0]; }
  set keepalives_idle(v: number) { const p = this.keepalives_idle$p; if (p === null) this.keepalives_idle$v = v; else p[0] = v; }
  get keepalives_idle$(): Arr<number> { return (this.keepalives_idle$p ??= fieldBox(this.keepalives_idle$v, "i32")); }
  keepalives_interval$v: number = 0;
  keepalives_interval$p: Arr<number> = null;
  get keepalives_interval(): number { const p = this.keepalives_interval$p; return p === null ? this.keepalives_interval$v : p[0]; }
  set keepalives_interval(v: number) { const p = this.keepalives_interval$p; if (p === null) this.keepalives_interval$v = v; else p[0] = v; }
  get keepalives_interval$(): Arr<number> { return (this.keepalives_interval$p ??= fieldBox(this.keepalives_interval$v, "i32")); }
  keepalives_count$v: number = 0;
  keepalives_count$p: Arr<number> = null;
  get keepalives_count(): number { const p = this.keepalives_count$p; return p === null ? this.keepalives_count$v : p[0]; }
  set keepalives_count(v: number) { const p = this.keepalives_count$p; if (p === null) this.keepalives_count$v = v; else p[0] = v; }
  get keepalives_count$(): Arr<number> { return (this.keepalives_count$p ??= fieldBox(this.keepalives_count$v, "i32")); }
  /** in network byte order */
  cancel_pkt_len$v: number = 0;
  cancel_pkt_len$p: Arr<number> = null;
  get cancel_pkt_len(): number { const p = this.cancel_pkt_len$p; return p === null ? this.cancel_pkt_len$v : p[0]; }
  set cancel_pkt_len(v: number) { const p = this.cancel_pkt_len$p; if (p === null) this.cancel_pkt_len$v = v; else p[0] = v; }
  get cancel_pkt_len$(): Arr<number> { return (this.cancel_pkt_len$p ??= fieldBox(this.cancel_pkt_len$v, "i32")); }
  /** CancelRequestPacket */
  cancel_req: Ptr = null;
  $copy(s: any): void { this.raddr.$set(s.raddr); this.be_pid = s.be_pid; this.pgtcp_user_timeout = s.pgtcp_user_timeout; this.keepalives = s.keepalives; this.keepalives_idle = s.keepalives_idle; this.keepalives_interval = s.keepalives_interval; this.keepalives_count = s.keepalives_count; this.cancel_pkt_len = s.cancel_pkt_len; }
  $clear(): void { memset(this.raddr, 0, SockAddr.$size); this.be_pid = 0; this.pgtcp_user_timeout = 0; this.keepalives = 0; this.keepalives_idle = 0; this.keepalives_interval = 0; this.keepalives_count = 0; this.cancel_pkt_len = 0; }
  static at(p: PGcancel, i: number): PGcancel { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 168;
  static $layout: Layout = [["raddr", 0, "mem", 0, () => SockAddr], ["be_pid", 136, "i32", 0], ["pgtcp_user_timeout", 140, "i32", 0], ["keepalives", 144, "i32", 0], ["keepalives_idle", 148, "i32", 0], ["keepalives_interval", 152, "i32", 0], ["keepalives_count", 156, "i32", 0], ["cancel_pkt_len", 160, "i32", 0], ["cancel_req", 164, "mem[]", -1]];
}

// pg_cancel_conn (backing struct for PGcancelConn) is a wrapper around a
// PGconn to send cancellations using PQcancelBlocking and PQcancelStart.
// This isn't just a typedef because we want the compiler to complain when a
// PGconn is passed to a function that expects a PGcancelConn, and vice versa.

// pg_cancel (backing struct for PGcancel) stores all data necessary to send a
// cancel request.

// Remote address

// PID of to-be-canceled backend

// tcp user timeout

// use TCP keepalives?

// time between TCP keepalives

// time between TCP keepalive
// retransmits

// maximum number of TCP keepalive
// retransmits

// Pre-constructed cancel request packet starts here

// in network byte order

// CancelRequestPacket

/**
 *   PQcancelCreate
 *
 * Create and return a PGcancelConn, which can be used to securely cancel a
 * query on the given connection.
 *
 * This requires either following the non-blocking flow through
 * PQcancelStart() and PQcancelPoll(), or the blocking PQcancelBlocking().
 */
export function PQcancelCreate(conn: PGconn): PGcancelConn {
  let cancelConn: PGconn = null;
  let originalHost: pg_conn_host;
  oom_error: {
    cancelConn = pqMakeEmptyPGconn();
    originalHost = new pg_conn_host();
    if (cancelConn === null) {
      return null;
    }
    // Check we have an open connection
    if (conn === null) {
      libpq_append_conn_error(cancelConn, "connection pointer is NULL");
      return cancelConn as any as PGcancelConn;
    }
    if (conn.sock === PGINVALID_SOCKET) {
      libpq_append_conn_error(cancelConn, "connection not open");
      return cancelConn as any as PGcancelConn;
    }
    // Check that we have received a cancellation key
    if (conn.be_cancel_key_len === 0) {
      libpq_append_conn_error(cancelConn, "no cancellation key received");
      return cancelConn as any as PGcancelConn;
    }
    // Indicate that this connection is used to send a cancellation
    cancelConn.cancelRequest = true;
    if (!pqCopyPGconn(conn, cancelConn)) {
      return cancelConn as any as PGcancelConn;
    }
    // Compute derived options
    if (!pqConnectOptions2(cancelConn)) {
      return cancelConn as any as PGcancelConn;
    }
    // Copy cancellation token data from the original connection
    cancelConn.be_pid = conn.be_pid;
    if (conn.be_cancel_key !== null) {
      cancelConn.be_cancel_key = malloc(conn.be_cancel_key_len);
      if (cancelConn.be_cancel_key === null) {
        break oom_error;
      }
      memcpy(cancelConn.be_cancel_key, conn.be_cancel_key, conn.be_cancel_key_len);
    }
    cancelConn.be_cancel_key_len = conn.be_cancel_key_len;
    cancelConn.pversion = conn.pversion;
    // Cancel requests should not iterate over all possible hosts. The request
    // needs to be sent to the exact host and address that the original
    // connection used. So we manually create the host and address arrays with
    // a single element after freeing the host array that we generated from
    // the connection options.
    pqReleaseConnHosts(cancelConn);
    cancelConn.nconnhost = 1;
    cancelConn.naddr = 1;
    cancelConn.connhost = allocObjs(pg_conn_host, cancelConn.nconnhost);
    if (cancelConn.connhost === null) {
      break oom_error;
    }
    originalHost.$set(pg_conn_host.at(conn.connhost, conn.whichhost));
    cancelConn.connhost.type = originalHost.type;
    if (originalHost.host) {
      cancelConn.connhost.host = strdup(originalHost.host);
      if (cancelConn.connhost.host === null) {
        break oom_error;
      }
    }
    if (originalHost.hostaddr) {
      cancelConn.connhost.hostaddr = strdup(originalHost.hostaddr);
      if (cancelConn.connhost.hostaddr === null) {
        break oom_error;
      }
    }
    if (originalHost.port) {
      cancelConn.connhost.port = strdup(originalHost.port);
      if (cancelConn.connhost.port === null) {
        break oom_error;
      }
    }
    if (originalHost.password) {
      cancelConn.connhost.password = strdup(originalHost.password);
      if (cancelConn.connhost.password === null) {
        break oom_error;
      }
    }
    cancelConn.addr = allocObjs(AddrInfo, cancelConn.naddr);
    if (cancelConn.addr === null) {
      break oom_error;
    }
    setPlain(cancelConn.addr.addr, conn.raddr, 136);
    cancelConn.addr.family = conn.raddr.ss_family;
    cancelConn.status = CONNECTION_ALLOCATED;
    return cancelConn as any as PGcancelConn;
  }
  cancelConn.status = CONNECTION_BAD;
  libpq_append_conn_error(cancelConn, "out of memory");
  return cancelConn as any as PGcancelConn;
}

/**
 *   PQcancelBlocking
 *
 * Send a cancellation request in a blocking fashion.
 * Returns 1 if successful 0 if not.
 */
export function PQcancelBlocking(cancelConn: PGcancelConn): number {
  if (PQcancelStart(cancelConn) === 0) {
    return 0;
  }
  return pqConnectDBComplete(cancelConn);
}

/**
 *   PQcancelStart
 *
 * Starts sending a cancellation request in a non-blocking fashion. Returns
 * 1 if successful 0 if not.
 */
export function PQcancelStart(cancelConn: PGcancelConn): number {
  if (cancelConn === null || cancelConn.status === CONNECTION_BAD) {
    return 0;
  }
  if (cancelConn.status !== CONNECTION_ALLOCATED) {
    libpq_append_conn_error(cancelConn, "cancel request is already being sent on this connection");
    cancelConn.status = CONNECTION_BAD;
    return 0;
  }
  return pqConnectDBStart(cancelConn);
}

/**
 *   PQcancelPoll
 *
 * Poll a cancel connection. For usage details see PQconnectPoll.
 */
export function PQcancelPoll(cancelConn: PGcancelConn): PostgresPollingStatusType {
  const conn: PGconn = cancelConn;
  let n: number = 0;
  // We leave most of the connection establishment to PQconnectPoll, since
  // it's very similar to normal connection establishment. But once we get
  // to the CONNECTION_AWAITING_RESPONSE we need to start doing our own
  // thing.
  if (conn.status !== CONNECTION_AWAITING_RESPONSE) {
    return PQconnectPoll(conn);
  }
  // At this point we are waiting on the server to close the connection,
  // which is its way of communicating that the cancel has been handled.
  n = pqReadData(conn);
  if (n === 0) {
    return PGRES_POLLING_READING;
  }
  // If we receive an error report it, but only if errno is non-zero.
  // Otherwise we assume it's an EOF, which is what we expect from the
  // server.
  //
  // We skip this for Windows, because Windows is a bit special in its EOF
  // behaviour for TCP. Sometimes it will error with an ECONNRESET when
  // there is a clean connection closure. See these threads for details:
  // https://www.postgresql.org/message-id/flat/90b34057-4176-7bb0-0dbb-9822a5f6425b%40greiz-reinsdorf.de
  //
  // https://www.postgresql.org/message-id/flat/CA%2BhUKG%2BOeoETZQ%3DQw5Ub5h3tmwQhBmDA%3DnuNO3KG%3DzWfUypFAw%40mail.gmail.com
  //
  // PQcancel ignores such errors and reports success for the cancellation
  // anyway, so even if this is not always correct we do the same here.
  if (n < 0 && errno !== 0) {
    conn.status = CONNECTION_BAD;
    return PGRES_POLLING_FAILED;
  }
  // We don't expect any data, only connection closure. So if we strangely
  // do receive some data we consider that an error.
  if (n > 0) {
    libpq_append_conn_error(conn, "unexpected response from server");
    conn.status = CONNECTION_BAD;
    return PGRES_POLLING_FAILED;
  }
  // Getting here means that we received an EOF, which is what we were
  // expecting -- the cancel request has completed.
  cancelConn.status = CONNECTION_OK;
  resetPQExpBuffer(conn.errorMessage);
  return PGRES_POLLING_OK;
}

/**
 *   PQcancelStatus
 *
 * Get the status of a cancel connection.
 */
export function PQcancelStatus(cancelConn: PGcancelConn): ConnStatusType {
  return PQstatus(cancelConn);
}

/**
 *   PQcancelSocket
 *
 * Get the socket of the cancel connection.
 */
export function PQcancelSocket(cancelConn: PGcancelConn): number {
  return PQsocket(cancelConn);
}

/**
 *   PQcancelErrorMessage
 *
 * Returns the error message most recently generated by an operation on the
 * cancel connection.
 */
export function PQcancelErrorMessage(cancelConn: PGcancelConn): Ptr {
  return PQerrorMessage(cancelConn);
}

/**
 *   PQcancelReset
 *
 * Resets the cancel connection, so it can be reused to send a new cancel
 * request.
 */
export function PQcancelReset(cancelConn: PGcancelConn): void {
  pqClosePGconn(cancelConn);
  cancelConn.status = CONNECTION_ALLOCATED;
  cancelConn.whichhost = 0;
  cancelConn.whichaddr = 0;
  cancelConn.try_next_host = false;
  cancelConn.try_next_addr = false;
}

/**
 *   PQcancelFinish
 *
 * Closes and frees the cancel connection.
 */
export function PQcancelFinish(cancelConn: PGcancelConn): void {
  PQfinish(cancelConn);
}

/**
 * PQgetCancel: get a PGcancel structure corresponding to a connection.
 *
 * A copy is needed to be able to cancel a running query from a different
 * thread. If the same structure is used all structure members would have
 * to be individually locked (if the entire structure was locked, it would
 * be impossible to cancel a synchronous query because the structure would
 * have to stay locked for the duration of the query).
 */
export function PQgetCancel(conn: PGconn): PGcancel {
  let cancel: PGcancel = null;
  let cancel_req_len: number = 0;
  let req: CancelRequestPacket = null;
  fail: {
    if (conn === null) {
      return null;
    }
    if (conn.sock === PGINVALID_SOCKET) {
      return null;
    }
    // Check that we have received a cancellation key
    if (conn.be_cancel_key_len === 0) {
      // In case there is no cancel key, return an all-zero PGcancel object.
      // Actually calling PQcancel on this will fail, but we allow creating
      // the PGcancel object anyway. Arguably it would be better return NULL
      // to indicate that cancellation is not possible, but there'd be no
      // way for the caller to distinguish "out of memory" from "server did
      // not send a cancel key". Also, this is how PGgetCancel() has always
      // behaved, and if we changed it, some clients would stop working
      // altogether with servers that don't support cancellation. (The
      // modern PQcancelCreate() function returns a failed connection object
      // instead.)
      //
      // The returned dummy object has cancel_pkt_len == 0; we check for
      // that in PQcancel() to identify it as a dummy.
      return new PGcancel();
    }
    cancel_req_len = 8 /* cancelAuthCode */ + conn.be_cancel_key_len | 0;
    cancel = allocOf(PGcancel, 164 /* cancel_req */ + cancel_req_len);
    if (cancel === null) {
      return null;
    }
    memcpy(cancel.raddr, conn.raddr, sizeof(SockAddr));
    // We use -1 to indicate an unset connection option
    cancel.pgtcp_user_timeout = -1;
    cancel.keepalives = -1;
    cancel.keepalives_idle = -1;
    cancel.keepalives_interval = -1;
    cancel.keepalives_count = -1;
    if (conn.pgtcp_user_timeout !== null) {
      if (!pqParseIntParam(conn.pgtcp_user_timeout, cancel.pgtcp_user_timeout$, conn, $("tcp_user_timeout"))) {
        break fail;
      }
    }
    if (conn.keepalives !== null) {
      if (!pqParseIntParam(conn.keepalives, cancel.keepalives$, conn, $("keepalives"))) {
        break fail;
      }
    }
    if (conn.keepalives_idle !== null) {
      if (!pqParseIntParam(conn.keepalives_idle, cancel.keepalives_idle$, conn, $("keepalives_idle"))) {
        break fail;
      }
    }
    if (conn.keepalives_interval !== null) {
      if (!pqParseIntParam(conn.keepalives_interval, cancel.keepalives_interval$, conn, $("keepalives_interval"))) {
        break fail;
      }
    }
    if (conn.keepalives_count !== null) {
      if (!pqParseIntParam(conn.keepalives_count, cancel.keepalives_count$, conn, $("keepalives_count"))) {
        break fail;
      }
    }
    req = CancelRequestPacket.of(cancel.cancel_req);
    req.cancelRequestCode = pg_bswap32(80877102);
    req.backendPID = pg_bswap32(conn.be_pid >>> 0);
    memcpy(req.cancelAuthCode, conn.be_cancel_key, conn.be_cancel_key_len);
    // include the length field itself in the length
    cancel.cancel_pkt_len = pg_bswap32(cancel_req_len + 4 >>> 0) | 0;
    return cancel;
  }
  free(cancel);
  return null;
}

/**
 * PQsendCancelRequest
 *  Submit a CancelRequest message, but don't wait for it to finish
 *
 * Returns: 1 if successfully submitted
 *     0 if error (conn->errorMessage is set)
 */
export function PQsendCancelRequest(cancelConn: PGconn): number {
  // Start the message.
  if (pqPutMsgStart(0, cancelConn)) {
    return STATUS_ERROR;
  }
  const req = CancelRequestPacket.alloc();
  // Send the message body.
  memset(req, 0, 8 /* cancelAuthCode */);
  req.cancelRequestCode = pg_bswap32(80877102);
  req.backendPID = pg_bswap32(cancelConn.be_pid >>> 0);
  if (pqPutnchar(req, 8 /* cancelAuthCode */, cancelConn)) {
    return STATUS_ERROR;
  }
  if (pqPutnchar(cancelConn.be_cancel_key, cancelConn.be_cancel_key_len, cancelConn)) {
    return STATUS_ERROR;
  }
  // Finish the message.
  if (pqPutMsgEnd(cancelConn)) {
    return STATUS_ERROR;
  }
  // Flush to ensure backend gets it.
  if (pqFlush(cancelConn)) {
    return STATUS_ERROR;
  }
  return STATUS_OK;
}

/** PQfreeCancel: free a cancel structure */
export function PQfreeCancel(cancel: PGcancel): void {
  free(cancel);
}

/**
 * Sets an integer socket option on a TCP socket, if the provided value is
 * not negative.  Returns false if setsockopt fails for some reason.
 *
 * CAUTION: This needs to be signal safe, since it's used by PQcancel.
 */
export function optional_setsockopt(fd: number, protoid: number, optid: number, value_in: number): boolean {
  const value = scalarBox("i32", value_in);
  if (value[0] < 0) {
    return true;
  }
  if (setsockopt(fd, protoid, optid, bytesOf(value, "i32"), 4) < 0) {
    return false;
  }
  return true;
}

/**
 * PQcancel: old, non-encrypted, but signal-safe way of requesting query cancel
 *
 * The return value is true if the cancel request was successfully
 * dispatched, false if not (in which case an error message is available).
 * Note: successful dispatch is no guarantee that there will be any effect at
 * the backend.  The application must read the operation result as usual.
 *
 * On failure, an error message is stored in *errbuf, which must be of size
 * errbufsize (recommended size is 256 bytes).  *errbuf is not changed on
 * success return.
 *
 * CAUTION: we want this routine to be safely callable from a signal handler
 * (for example, an application might want to call it in a SIGINT handler).
 * This means we cannot use any C library routine that might be non-reentrant.
 * malloc/free are often non-reentrant, and anything that might call them is
 * just as dangerous.  We avoid sprintf here for that reason.  Building up
 * error messages with strcpy/strcat is tedious but should be quite safe.
 * We also save/restore errno in case the signal handler support doesn't.
 */
export function PQcancel(cancel: PGcancel, errbuf: Ptr, errbufsize: number): number {
  let $tmp: Ptr;
  let save_errno: number = 0;
  let tmpsock: pgsocket = 0;
  let maxlen: number = 0;
  let recvbuf = byteBox(0);
  let cancel_pkt_len: number = 0;
  cancel_errReturn: {
    save_errno = errno;
    tmpsock = PGINVALID_SOCKET;
    if (cancel === null) {
      strlcpy(errbuf, $("PQcancel() -- no cancel object supplied"), errbufsize);
      // strlcpy probably doesn't change errno, but be paranoid
      set_errno(save_errno);
      return 0;
    }
    if (cancel.cancel_pkt_len === 0) {
      // This is a dummy PGcancel object, see PQgetCancel
      strlcpy(errbuf, $("PQcancel() -- no cancellation key received"), errbufsize);
      // strlcpy probably doesn't change errno, but be paranoid
      set_errno(save_errno);
      return 0;
    }
    // We need to open a temporary connection to the postmaster. Do this with
    // only kernel calls.
    if ((tmpsock = socket(cancel.raddr.ss_family, SOCK_STREAM, 0)) === PGINVALID_SOCKET) {
      strlcpy(errbuf, $("PQcancel() -- socket() failed: "), errbufsize);
      break cancel_errReturn;
    }
    // Since this connection will only be used to send a single packet of
    // data, we don't need NODELAY.  We also don't set the socket to
    // nonblocking mode, because the API definition of PQcancel requires the
    // cancel to be sent in a blocking way.
    //
    // We do set socket options related to keepalives and other TCP timeouts.
    // This ensures that this function does not block indefinitely when
    // reasonable keepalive and timeout settings have been provided.
    if (cancel.raddr.ss_family !== AF_UNIX && cancel.keepalives !== 0) {
      if (!optional_setsockopt(tmpsock, SOL_SOCKET, SO_KEEPALIVE, 1)) {
        strlcpy(errbuf, $("PQcancel() -- setsockopt(SO_KEEPALIVE) failed: "), errbufsize);
        break cancel_errReturn;
      }
      // WIN32
      // WIN32
      // TCP_USER_TIMEOUT works the same way on Unix and Windows
    }
    retry3$again: for (;;) {
      if (connect(tmpsock, struct(__CONST_SOCKADDR_ARG, { __sockaddr__: sockaddr.of(cancel.raddr) }), cancel.raddr.salen) < 0) {
        if (errno === EINTR) {
          // Interrupted system call - we'll just try again
          continue retry3$again;
        }
        strlcpy(errbuf, $("PQcancel() -- connect() failed: "), errbufsize);
        break cancel_errReturn;
      }
      cancel_pkt_len = pg_bswap32(cancel.cancel_pkt_len >>> 0) | 0;
      break;
    }
    retry4$again: for (;;) {
      // Send the cancel request packet. It starts with the message length at
      // cancel_pkt_len, followed by the actual packet.
      if (send(tmpsock, bytesOf(cancel.cancel_pkt_len$, "i32"), cancel_pkt_len, 0) !== cancel_pkt_len) {
        if (errno === EINTR) {
          // Interrupted system call - we'll just try again
          continue retry4$again;
        }
        strlcpy(errbuf, $("PQcancel() -- send() failed: "), errbufsize);
        break cancel_errReturn;
      }
      break;
    }
    retry5$again: for (;;) {
      // Wait for the postmaster to close the connection, which indicates that
      // it's processed the request.  Without this delay, we might issue another
      // command only to find that our cancel zaps that command instead of the
      // one we thought we were canceling.  Note we don't actually expect this
      // read to obtain any data, we are just waiting for EOF to be signaled.
      if (recv(tmpsock, recvbuf, 1, 0) < 0) {
        if (errno === EINTR) {
          // Interrupted system call - we'll just try again
          continue retry5$again;
        }
        // we ignore other error conditions
      }
      // All done
      close(tmpsock);
      set_errno(save_errno);
      return 1;
    }
  }
  // Make sure we don't overflow the error buffer. Leave space for the \n at
  // the end, and for the terminating zero.
  maxlen = errbufsize - strlen(errbuf) - 2 | 0;
  if (maxlen >= 0) {
    // We can't invoke strerror here, since it's not signal-safe.  Settle
    // for printing the decimal value of errno.  Even that has to be done
    // the hard way.
    let val: number = errno;
    let bufp$: Mem = null, bufp = 0;
    const buf = newBytes(32);
    bufp$ = memOf($tmp = buf.$add(32 + -1)), bufp = offOf($tmp);
    bufp$.i8[bufp] = 0 /* \x0 */;
    do {
      bufp$.i8[--bufp] = toInt8(val % 10 + 48 /* '0' */);
      val = Math.trunc(val / 10);
    } while (val > 0);
    bufp -= 6;
    memcpy(ptrTo(bufp$, bufp), $("error "), 6);
    strncat(errbuf, ptrTo(bufp$, bufp), maxlen);
    strcat(errbuf, $("\n"));
  }
  if (tmpsock !== PGINVALID_SOCKET) {
    close(tmpsock);
  }
  set_errno(save_errno);
  return 0;
}

/**
 * PQrequestCancel: old, not thread-safe function for requesting query cancel
 *
 * Returns true if able to send the cancel request, false if not.
 *
 * On failure, the error message is saved in conn->errorMessage; this means
 * that this can't be used when there might be other active operations on
 * the connection object.
 *
 * NOTE: error messages will be cut off at the current size of the
 * error message buffer, since we dare not try to expand conn->errorMessage!
 */
export function PQrequestCancel(conn: PGconn): number {
  let r: number = 0;
  let cancel: PGcancel = null;
  // Check we have an open connection
  if (conn === null) {
    return 0;
  }
  if (conn.sock === PGINVALID_SOCKET) {
    strlcpy(conn.errorMessage.data, $("PQrequestCancel() -- connection is not open\n"), conn.errorMessage.maxlen);
    conn.errorMessage.len = strlen(conn.errorMessage.data);
    conn.errorReported = 0;
    return 0;
  }
  cancel = PQgetCancel(conn);
  if (cancel) {
    r = PQcancel(cancel, conn.errorMessage.data, conn.errorMessage.maxlen | 0);
    PQfreeCancel(cancel);
  } else {
    strlcpy(conn.errorMessage.data, $("out of memory"), conn.errorMessage.maxlen);
    r = 0;
  }
  if (r === 0) {
    conn.errorMessage.len = strlen(conn.errorMessage.data);
    conn.errorReported = 0;
  }
  return r;
}

// fe-connect.c
//   functions related to setting up a connection to the backend
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/interfaces/libpq/fe-connect.c
import { pg_b64_dec_len, pg_b64_decode } from '../../common/base64.ts';
import { pg_encoding_to_char_private } from '../../common/encnames.ts';
import { pg_freeaddrinfo_all, pg_getaddrinfo_all, pg_getnameinfo_all } from '../../common/ip.ts';
import { pg_prng_seed, pg_prng_seed_check, pg_prng_uint64_range } from '../../common/pg_prng.ts';
import { pg_strip_crlf } from '../../common/string.ts';
import { STATUS_ERROR, STATUS_OK } from '../../include/c.ts';
import { pg_prng_state } from '../../include/common/pg_prng.ts';
import { SCRAM_MAX_KEY_LEN, SCRAM_SHA_256_DEFAULT_ITERATIONS } from '../../include/common/scram-common.ts';
import { PGEVT_CONNDESTROY, PGEVT_CONNRESET, PGEventConnDestroy, PGEventConnReset } from '../../include/interfaces/libpq/libpq-events.ts';
import { PQExpBufferData } from '../../include/interfaces/libpq/pqexpbuffer.ts';
import { AddrInfo, PG_PROTOCOL_EARLIEST, PG_PROTOCOL_LATEST, SockAddr, UNIXSOCK_PATH_BUFLEN } from '../../include/libpq/pqcomm.ts';
import { is_unixsock_path } from '../../include/libpq/pqcomm.inline.ts';
import { AUTH_REQ_GSS, AUTH_REQ_GSS_CONT, AUTH_REQ_MD5, AUTH_REQ_OK, AUTH_REQ_PASSWORD, AUTH_REQ_SASL, AUTH_REQ_SASL_CONT, AUTH_REQ_SASL_FIN, AUTH_REQ_SSPI, PqMsg_AuthenticationRequest, PqMsg_ErrorResponse, PqMsg_NegotiateProtocolVersion, PqMsg_Terminate } from '../../include/libpq/protocol.ts';
import { PG_SQL_ASCII } from '../../include/mb/pg_wchar.ts';
import { DEF_PGPORT } from '../../include/pg_config.ts';
import { MAXPGPATH } from '../../include/pg_config_manual.ts';
import { PGINVALID_SOCKET } from '../../include/port.ts';
import { pg_bswap32 } from '../../include/port/pg_bswap.inline.ts';
import { PG_DIAG_SQLSTATE } from '../../include/postgres_ext.ts';
import { AF_INET, AF_INET6, AF_UNIX, AF_UNSPEC, AI_NUMERICHOST, EINPROGRESS, EINTR, ENOSYS, IPPROTO_TCP, NI_MAXHOST, NI_NUMERICSERV, PTHREAD_MUTEX_TIMED_NP, SOCK_CLOEXEC, SOCK_NONBLOCK, SOCK_STREAM, SOL_SOCKET, SO_ERROR, SO_KEEPALIVE, S_IRWXG, S_IRWXO, TCP_KEEPCNT, TCP_KEEPINTVL, TCP_NODELAY, TCP_USER_TIMEOUT, _ISspace, __CONST_SOCKADDR_ARG, __SOCKADDR_ARG, addrinfo, passwd, pthread_mutex_t, sockaddr, sockaddr_in, sockaddr_in6, stat_, timeval } from '../../include/system.ts';
import { pg_fe_getauthname, pg_fe_getusername, pg_fe_sendauth } from './fe-auth.ts';
import { pg_oauth_mech, pqClearOAuthToken } from './fe-auth-oauth.ts';
import { pg_scram_mech } from './fe-auth-scram.ts';
import { PQcancelPoll, PQsendCancelRequest } from './fe-cancel.ts';
import { PQclear, PQconsumeInput, PQexec, PQgetResult, PQgetvalue, PQisBusy, PQntuples, PQresultErrorField, PQresultErrorMessage, PQresultStatus, PQsendQueryContinue, pqClearAsyncResult } from './fe-exec.ts';
import { PQgetCurrentTimeUSec, libpq_append_conn_error, libpq_append_error, pqCheckInBufferSpace, pqFlush, pqGetInt, pqGetc, pqGets_append, pqParseDone, pqPutMsgEnd, pqPutMsgStart, pqPutnchar, pqReadData, pqWaitTimed } from './fe-misc.ts';
import { pqBuildStartupPacket3, pqGetErrorNotice3, pqGetNegotiateProtocolVersion3 } from './fe-protocol3.ts';
import { pqsecure_close, pqsecure_open_client } from './fe-secure.ts';
import { pqTraceOutputCharResponse } from './fe-trace.ts';
import { CONNECTION_AUTHENTICATING, CONNECTION_AUTH_OK, CONNECTION_AWAITING_RESPONSE, CONNECTION_BAD, CONNECTION_CHECK_STANDBY, CONNECTION_CHECK_TARGET, CONNECTION_CHECK_WRITABLE, CONNECTION_CONSUME, CONNECTION_GSS_STARTUP, CONNECTION_MADE, CONNECTION_NEEDED, CONNECTION_OK, CONNECTION_SSL_STARTUP, CONNECTION_STARTED, PGRES_COMMAND_OK, PGRES_FATAL_ERROR, PGRES_POLLING_FAILED, PGRES_POLLING_OK, PGRES_POLLING_READING, PGRES_POLLING_WRITING, PGRES_TUPLES_OK, PQERRORS_DEFAULT, PQPING_NO_ATTEMPT, PQPING_NO_RESPONSE, PQPING_OK, PQPING_REJECT, PQSHOW_CONTEXT_ERRORS, PQTRANS_ACTIVE, PQTRANS_IDLE, PQTRANS_UNKNOWN, PQ_PIPELINE_OFF, PQconninfoOption } from './libpq-fe.ts';
import { CHT_HOST_ADDRESS, CHT_HOST_NAME, CHT_UNIX_SOCKET, ENC_ERROR, ENC_GSSAPI, ENC_PLAINTEXT, ENC_SSL, LOAD_BALANCE_DISABLE, LOAD_BALANCE_RANDOM, PGASYNC_BUSY, PGASYNC_IDLE, PGEvent, PG_BOOL_NO, PG_BOOL_UNKNOWN, PG_BOOL_YES, PGconn, PGdataValue, PQEnvironmentOption, SERVER_TYPE_ANY, SERVER_TYPE_PREFER_STANDBY, SERVER_TYPE_PREFER_STANDBY_PASS2, SERVER_TYPE_PRIMARY, SERVER_TYPE_READ_ONLY, SERVER_TYPE_READ_WRITE, SERVER_TYPE_STANDBY, pg_conn_host } from './libpq-int.ts';
import { appendPQExpBuffer, appendPQExpBufferChar, appendPQExpBufferStr, enlargePQExpBuffer, initPQExpBuffer, resetPQExpBuffer, termPQExpBuffer } from './pqexpbuffer.ts';
import { pg_get_encoding_from_locale } from '../../port/chklocale.ts';
import { pg_inet_net_ntop } from '../../port/inet_net_ntop.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, addrOf, allocObjs, allocOf, byteBox, bytesOf, charArray, copyAs, elemAt, firstOf, memOf, memcpy, memset, newBytes, offOf, onLoad, ptrTo, recast, refAt, samePtr, scalarBox, sizeof, struct, structArray, textFieldAt, toInt8, typed } from '../../runtime/c.ts';
import { close, connect, fstat, getpeereid, getsockname, getsockopt, setsockopt, socket, stat } from '../../runtime/io.ts';
import { __ctype_b_loc, errno, free, malloc, set_errno, strchr, strcmp, strdup, strlcpy, strlen, strncmp, strtol } from '../../runtime/libc.ts';
import { pg_snprintf, pg_sprintf, pg_strerror_r } from '../../runtime/printf.ts';
import { getpid, pthread_mutex_lock, pthread_mutex_unlock } from '../../runtime/process.ts';
import { fclose, feof, ferror, fgets, fileno, fopen, pg_fprintf, stderr } from '../../runtime/stdio.ts';
import { gai_strerror, getenv, geteuid, getpwuid_r, gettimeofday, pg_link_canary_is_frontend, pg_strong_random } from '../../runtime/sys.ts';
import type { AuthRequest, ProtocolVersion } from '../../include/libpq/pqcomm.ts';
import type { sockaddr_storage } from '../../include/system.ts';
import type { pg_fe_sasl_mech } from './fe-auth-sasl.ts';
import type { PGcancelConn } from './fe-cancel.ts';
import type { ConnStatusType, PGContextVisibility, PGPing, PGTransactionStatusType, PGVerbosity, PGnotify, PGpipelineStatus, PQnoticeProcessor, PQnoticeReceiver, PostgresPollingStatusType, pg_usec_time_t, pgthreadlock_t } from './libpq-fe.ts';
import type { PGcmdQueueEntry, PGresult, pgParameterStatus } from './libpq-int.ts';
import type { FILE } from '../../runtime/stdio.ts';

export const SASL_MECHANISM_COUNT = 2;
export const PG_TCP_KEEPALIVE_IDLE = 4;
export const MAX_ERRLEN = 30000;

/**
 * Definition of the conninfo parameters and their fallback resources.
 *
 * If Environment-Var and Compiled-in are specified as NULL, no
 * fallback is available. If after all no value can be determined
 * for an option, an error is returned.
 *
 * The value for the username is treated specially in conninfo_add_defaults.
 * If the value is not obtained any other way, the username is determined
 * by pg_fe_getauthname().
 *
 * The Label and Disp-Char entries are provided for applications that
 * want to use PQconndefaults() to create a generic database connection
 * dialog. Disp-Char is defined as follows:
 *   ""    Normal input field
 *   "*"    Password field - hide value
 *   "D"    Debug option - don't show by default
 *
 * NB: Server-side clients -- dblink, postgres_fdw, libpqrcv -- use dispchar to
 * determine which options to expose to end users, and how. Changing dispchar
 * has compatibility and security implications for those clients. For example,
 * postgres_fdw will attach a "*" option to USER MAPPING instead of the default
 * SERVER, and it disallows setting "D" options entirely.
 *
 * PQconninfoOptions[] is a constant static array that we use to initialize
 * a dynamically allocated working copy.  All the "val" fields in
 * PQconninfoOptions[] *must* be NULL.  In a working copy, non-null "val"
 * fields point to malloc'd strings that should be freed when the working
 * array is freed (see PQconninfoFree).
 *
 * The first part of each struct is identical to the one in libpq-fe.h,
 * which is required since we memcpy() data between the two!
 */
export class internalPQconninfoOption extends Struct {
  /** The keyword of the option */
  keyword: Ptr = null;
  /** Fallback environment variable name */
  envvar: Ptr = null;
  /** Fallback compiled in default value */
  compiled: Ptr = null;
  /** Option's current value, or NULL */
  val: Ptr = null;
  /** Label for field in connect dialog */
  label: Ptr = null;
  dispchar: Ptr = null;
  /** Field size in characters for dialog */
  dispsize: number = 0;
  /** Offset into PGconn struct, -1 if not there */
  connofs: number = 0;
  $copy(s: any): void { this.keyword = s.keyword; this.envvar = s.envvar; this.compiled = s.compiled; this.val = s.val; this.label = s.label; this.dispchar = s.dispchar; this.dispsize = s.dispsize; this.connofs = s.connofs; }
  $clear(): void { this.keyword = null; this.envvar = null; this.compiled = null; this.val = null; this.label = null; this.dispchar = null; this.dispsize = 0; this.connofs = 0; }
  static at(p: internalPQconninfoOption, i: number): internalPQconninfoOption { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["keyword", 0, "ptr", 0], ["envvar", 8, "ptr", 0], ["compiled", 16, "ptr", 0], ["val", 24, "ptr", 0], ["label", 32, "ptr", 0], ["dispchar", 40, "ptr", 0], ["dispsize", 48, "i32", 0], ["connofs", 56, "n64", 0]];
}

// Pre-9.0 servers will return this SQLSTATE if asked to set
// application_name in a startup packet.  We hard-wire the value rather
// than looking into errcodes.h since it reflects historical behavior
// rather than that of the current code.
// This is part of the protocol so just define it
// This too
// Cope with the various platform-specific ways to spell TCP keepalive socket
// options.  This doesn't cover Windows, which as usual does its own thing.
// TCP_KEEPIDLE is the name of this option on Linux and *BSD
// fall back options if they are not specified by arguments or defined
// by environment variables
// Definition of the conninfo parameters and their fallback resources.
//
// If Environment-Var and Compiled-in are specified as NULL, no
// fallback is available. If after all no value can be determined
// for an option, an error is returned.
//
// The value for the username is treated specially in conninfo_add_defaults.
// If the value is not obtained any other way, the username is determined
// by pg_fe_getauthname().
//
// The Label and Disp-Char entries are provided for applications that
// want to use PQconndefaults() to create a generic database connection
// dialog. Disp-Char is defined as follows:
//   ""    Normal input field
//   "*"    Password field - hide value
//   "D"    Debug option - don't show by default
//
// NB: Server-side clients -- dblink, postgres_fdw, libpqrcv -- use dispchar to
// determine which options to expose to end users, and how. Changing dispchar
// has compatibility and security implications for those clients. For example,
// postgres_fdw will attach a "*" option to USER MAPPING instead of the default
// SERVER, and it disallows setting "D" options entirely.
//
// PQconninfoOptions[] is a constant static array that we use to initialize
// a dynamically allocated working copy.  All the "val" fields in
// PQconninfoOptions[] *must* be NULL.  In a working copy, non-null "val"
// fields point to malloc'd strings that should be freed when the working
// array is freed (see PQconninfoFree).
//
// The first part of each struct is identical to the one in libpq-fe.h,
// which is required since we memcpy() data between the two!
// The keyword of the option
// Fallback environment variable name
// Fallback compiled in default value
// Option's current value, or NULL
// Label for field in connect dialog
// Indicates how to display this field in a
// connect dialog. Values are: "" Display
// entered value as is "*" Password field -
// hide value "D"  Debug option - don't show
// by default
// Field size in characters for dialog
// ---
// Anything above this comment must be synchronized with
// PQconninfoOption in libpq-fe.h, since we memcpy() data
// between them!
// ---
// Offset into PGconn struct, -1 if not there
export const PQconninfoOptions: internalPQconninfoOption[] = structArray(internalPQconninfoOption, 52, [{ keyword: $("service"), envvar: $("PGSERVICE"), compiled: null, val: null, label: $("Database-Service"), dispchar: $(""), dispsize: 20, connofs: 88 /* pgservice */ }, { keyword: $("user"), envvar: $("PGUSER"), compiled: null, val: null, label: $("Database-User"), dispchar: $(""), dispsize: 20, connofs: 96 /* pguser */ }, { keyword: $("password"), envvar: $("PGPASSWORD"), compiled: null, val: null, label: $("Database-Password"), dispchar: $("*"), dispsize: 20, connofs: 104 /* pgpass */ }, { keyword: $("passfile"), envvar: $("PGPASSFILE"), compiled: null, val: null, label: $("Database-Password-File"), dispchar: $(""), dispsize: 64, connofs: 112 /* pgpassfile */ }, { keyword: $("channel_binding"), envvar: $("PGCHANNELBINDING"), compiled: $("prefer"), val: null, label: $("Channel-Binding"), dispchar: $(""), dispsize: 8, connofs: 120 /* channel_binding */ }, { keyword: $("connect_timeout"), envvar: $("PGCONNECT_TIMEOUT"), compiled: null, val: null, label: $("Connect-timeout"), dispchar: $(""), dispsize: 10, connofs: 24 /* connect_timeout */ }, { keyword: $("dbname"), envvar: $("PGDATABASE"), compiled: null, val: null, label: $("Database-Name"), dispchar: $(""), dispsize: 20, connofs: 72 /* dbName */ }, { keyword: $("host"), envvar: $("PGHOST"), compiled: null, val: null, label: $("Database-Host"), dispchar: $(""), dispsize: 40, connofs: 0 /* pghost */ }, { keyword: $("hostaddr"), envvar: $("PGHOSTADDR"), compiled: null, val: null, label: $("Database-Host-IP-Address"), dispchar: $(""), dispsize: 45, connofs: 8 /* pghostaddr */ }, { keyword: $("port"), envvar: $("PGPORT"), compiled: $("5432"), val: null, label: $("Database-Port"), dispchar: $(""), dispsize: 6, connofs: 16 /* pgport */ }, { keyword: $("client_encoding"), envvar: $("PGCLIENTENCODING"), compiled: null, val: null, label: $("Client-Encoding"), dispchar: $(""), dispsize: 10, connofs: 40 /* client_encoding_initial */ }, { keyword: $("options"), envvar: $("PGOPTIONS"), compiled: $(""), val: null, label: $("Backend-Options"), dispchar: $(""), dispsize: 40, connofs: 48 /* pgoptions */ }, { keyword: $("application_name"), envvar: $("PGAPPNAME"), compiled: null, val: null, label: $("Application-Name"), dispchar: $(""), dispsize: 64, connofs: 56 /* appname */ }, { keyword: $("fallback_application_name"), envvar: null, compiled: null, val: null, label: $("Fallback-Application-Name"), dispchar: $(""), dispsize: 64, connofs: 64 /* fbappname */ }, { keyword: $("keepalives"), envvar: null, compiled: null, val: null, label: $("TCP-Keepalives"), dispchar: $(""), dispsize: 1, connofs: 128 /* keepalives */ }, { keyword: $("keepalives_idle"), envvar: null, compiled: null, val: null, label: $("TCP-Keepalives-Idle"), dispchar: $(""), dispsize: 10, connofs: 136 /* keepalives_idle */ }, { keyword: $("keepalives_interval"), envvar: null, compiled: null, val: null, label: $("TCP-Keepalives-Interval"), dispchar: $(""), dispsize: 10, connofs: 144 /* keepalives_interval */ }, { keyword: $("keepalives_count"), envvar: null, compiled: null, val: null, label: $("TCP-Keepalives-Count"), dispchar: $(""), dispsize: 10, connofs: 152 /* keepalives_count */ }, { keyword: $("tcp_user_timeout"), envvar: null, compiled: null, val: null, label: $("TCP-User-Timeout"), dispchar: $(""), dispsize: 10, connofs: 32 /* pgtcp_user_timeout */ }, { keyword: $("sslmode"), envvar: $("PGSSLMODE"), compiled: $("prefer"), val: null, label: $("SSL-Mode"), dispchar: $(""), dispsize: 12, connofs: 160 /* sslmode */ }, { keyword: $("sslnegotiation"), envvar: $("PGSSLNEGOTIATION"), compiled: $("postgres"), val: null, label: $("SSL-Negotiation"), dispchar: $(""), dispsize: 9, connofs: 168 /* sslnegotiation */ }, { keyword: $("sslcompression"), envvar: $("PGSSLCOMPRESSION"), compiled: $("0"), val: null, label: $("SSL-Compression"), dispchar: $(""), dispsize: 1, connofs: 176 /* sslcompression */ }, { keyword: $("sslcert"), envvar: $("PGSSLCERT"), compiled: null, val: null, label: $("SSL-Client-Cert"), dispchar: $(""), dispsize: 64, connofs: 192 /* sslcert */ }, { keyword: $("sslkey"), envvar: $("PGSSLKEY"), compiled: null, val: null, label: $("SSL-Client-Key"), dispchar: $(""), dispsize: 64, connofs: 184 /* sslkey */ }, { keyword: $("sslcertmode"), envvar: $("PGSSLCERTMODE"), compiled: null, val: null, label: $("SSL-Client-Cert-Mode"), dispchar: $(""), dispsize: 8, connofs: 208 /* sslcertmode */ }, { keyword: $("sslpassword"), envvar: null, compiled: null, val: null, label: $("SSL-Client-Key-Password"), dispchar: $("*"), dispsize: 20, connofs: 200 /* sslpassword */ }, { keyword: $("sslrootcert"), envvar: $("PGSSLROOTCERT"), compiled: null, val: null, label: $("SSL-Root-Certificate"), dispchar: $(""), dispsize: 64, connofs: 216 /* sslrootcert */ }, { keyword: $("sslcrl"), envvar: $("PGSSLCRL"), compiled: null, val: null, label: $("SSL-Revocation-List"), dispchar: $(""), dispsize: 64, connofs: 224 /* sslcrl */ }, { keyword: $("sslcrldir"), envvar: $("PGSSLCRLDIR"), compiled: null, val: null, label: $("SSL-Revocation-List-Dir"), dispchar: $(""), dispsize: 64, connofs: 232 /* sslcrldir */ }, { keyword: $("sslsni"), envvar: $("PGSSLSNI"), compiled: $("1"), val: null, label: $("SSL-SNI"), dispchar: $(""), dispsize: 1, connofs: 240 /* sslsni */ }, { keyword: $("requirepeer"), envvar: $("PGREQUIREPEER"), compiled: null, val: null, label: $("Require-Peer"), dispchar: $(""), dispsize: 10, connofs: 248 /* requirepeer */ }, { keyword: $("require_auth"), envvar: $("PGREQUIREAUTH"), compiled: null, val: null, label: $("Require-Auth"), dispchar: $(""), dispsize: 14, connofs: 328 /* require_auth */ }, { keyword: $("min_protocol_version"), envvar: $("PGMINPROTOCOLVERSION"), compiled: null, val: null, label: $("Min-Protocol-Version"), dispchar: $(""), dispsize: 6, connofs: 288 /* min_protocol_version */ }, { keyword: $("max_protocol_version"), envvar: $("PGMAXPROTOCOLVERSION"), compiled: null, val: null, label: $("Max-Protocol-Version"), dispchar: $(""), dispsize: 6, connofs: 296 /* max_protocol_version */ }, { keyword: $("ssl_min_protocol_version"), envvar: $("PGSSLMINPROTOCOLVERSION"), compiled: $("TLSv1.2"), val: null, label: $("SSL-Minimum-Protocol-Version"), dispchar: $(""), dispsize: 8, connofs: 304 /* ssl_min_protocol_version */ }, { keyword: $("ssl_max_protocol_version"), envvar: $("PGSSLMAXPROTOCOLVERSION"), compiled: null, val: null, label: $("SSL-Maximum-Protocol-Version"), dispchar: $(""), dispsize: 8, connofs: 312 /* ssl_max_protocol_version */ }, { keyword: $("gssencmode"), envvar: $("PGGSSENCMODE"), compiled: $("disable"), val: null, label: $("GSSENC-Mode"), dispchar: $(""), dispsize: 8, connofs: 256 /* gssencmode */ }, { keyword: $("krbsrvname"), envvar: $("PGKRBSRVNAME"), compiled: $("postgres"), val: null, label: $("Kerberos-service-name"), dispchar: $(""), dispsize: 20, connofs: 264 /* krbsrvname */ }, { keyword: $("gsslib"), envvar: $("PGGSSLIB"), compiled: null, val: null, label: $("GSS-library"), dispchar: $(""), dispsize: 7, connofs: 272 /* gsslib */ }, { keyword: $("gssdelegation"), envvar: $("PGGSSDELEGATION"), compiled: $("0"), val: null, label: $("GSS-delegation"), dispchar: $(""), dispsize: 1, connofs: 280 /* gssdelegation */ }, { keyword: $("replication"), envvar: null, compiled: null, val: null, label: $("Replication"), dispchar: $("D"), dispsize: 5, connofs: 80 /* replication */ }, { keyword: $("target_session_attrs"), envvar: $("PGTARGETSESSIONATTRS"), compiled: $("any"), val: null, label: $("Target-Session-Attrs"), dispchar: $(""), dispsize: 15, connofs: 320 /* target_session_attrs */ }, { keyword: $("load_balance_hosts"), envvar: $("PGLOADBALANCEHOSTS"), compiled: $("disable"), val: null, label: $("Load-Balance-Hosts"), dispchar: $(""), dispsize: 8, connofs: 336 /* load_balance_hosts */ }, { keyword: $("scram_client_key"), envvar: null, compiled: null, val: null, label: $("SCRAM-Client-Key"), dispchar: $("D"), dispsize: SCRAM_MAX_KEY_LEN * 2, connofs: 344 /* scram_client_key */ }, { keyword: $("scram_server_key"), envvar: null, compiled: null, val: null, label: $("SCRAM-Server-Key"), dispchar: $("D"), dispsize: SCRAM_MAX_KEY_LEN * 2, connofs: 352 /* scram_server_key */ }, { keyword: $("oauth_issuer"), envvar: null, compiled: null, val: null, label: $("OAuth-Issuer"), dispchar: $(""), dispsize: 40, connofs: 376 /* oauth_issuer */ }, { keyword: $("oauth_client_id"), envvar: null, compiled: null, val: null, label: $("OAuth-Client-ID"), dispchar: $(""), dispsize: 40, connofs: 400 /* oauth_client_id */ }, { keyword: $("oauth_client_secret"), envvar: null, compiled: null, val: null, label: $("OAuth-Client-Secret"), dispchar: $("*"), dispsize: 40, connofs: 408 /* oauth_client_secret */ }, { keyword: $("oauth_scope"), envvar: null, compiled: null, val: null, label: $("OAuth-Scope"), dispchar: $(""), dispsize: 15, connofs: 416 /* oauth_scope */ }, { keyword: $("oauth_ca_file"), envvar: $("PGOAUTHCAFILE"), compiled: null, val: null, label: $("OAuth-CA-File"), dispchar: $(""), dispsize: 64, connofs: 432 /* oauth_ca_file */ }, { keyword: $("sslkeylogfile"), envvar: null, compiled: null, val: null, label: $("SSL-Key-Log-File"), dispchar: $("D"), dispsize: 64, connofs: 360 /* sslkeylogfile */ }, { keyword: null, envvar: null, compiled: null, val: null, label: null, dispchar: null, dispsize: 0 }]);

// sizeof("require") == 8
// strlen(INT32_MAX) == 10
// should be just '0' or '1'
// strlen(INT32_MAX) == 10
// strlen(INT32_MAX) == 10
// strlen(INT32_MAX) == 10
// strlen(INT32_MAX) == 10
// ssl options are allowed even without client SSL support because the
// client can still handle SSL modes "disable" and "allow". Other
// parameters have no effect on non-SSL connections, so there is no reason
// to exclude them since none of them are mandatory.
// sizeof("verify-full") == 12
// sizeof("postgres") == 9
// sizeof("disable") == 8
// sizeof("scram-sha-256") == 14
// sizeof("latest") = 6
// sizeof("latest") = 6
// sizeof("TLSv1.x") == 8
// sizeof("TLSv1.x") == 8
// As with SSL, all GSS options are exposed even in builds that don't have
// support.
// sizeof("disable") == 8
// Kerberos and GSSAPI authentication support specifying the service name
// sizeof("gssapi") == 7
// sizeof("prefer-standby") = 15
// sizeof("disable") = 8
// OAuth v2
// Terminating entry --- MUST BE LAST
export const EnvironmentOptions: PQEnvironmentOption[] = structArray(PQEnvironmentOption, 4, [{ envName: $("PGDATESTYLE"), pgName: $("datestyle") }, { envName: $("PGTZ"), pgName: $("timezone") }, { envName: $("PGGEQO"), pgName: $("geqo") }, { envName: null, pgName: null }]);

// common user-interface settings
// internal performance-related settings
export let supported_sasl_mechs: Arr<pg_fe_sasl_mech> = null;
onLoad(() => { supported_sasl_mechs = [pg_scram_mech, pg_oauth_mech]; });

// The connection URI must start with either of the following designators:
export const uri_designator: Ptr = charArray("postgresql://", 14);
export const short_uri_designator: Ptr = charArray("postgres://", 12);

// global variable because fe-auth.c needs to access it
export let pg_g_threadlock: pgthreadlock_t = default_threadlock;
export function set_pg_g_threadlock(v: pgthreadlock_t): pgthreadlock_t { return (pg_g_threadlock = v); }

/**
 *   pqDropConnection
 *
 * Close any physical connection to the server, and reset associated
 * state inside the connection object.  We don't release state that
 * would be needed to reconnect, though, nor local state that might still
 * be useful later.
 *
 * We can always flush the output buffer, since there's no longer any hope
 * of sending that data.  However, unprocessed input data might still be
 * valuable, so the caller must tell us whether to flush that or not.
 */
export function pqDropConnection(conn: PGconn, flushInput: boolean): void {
  // Drop any SSL state
  pqsecure_close(conn);
  // Close the socket itself
  if (conn.sock !== PGINVALID_SOCKET) {
    close(conn.sock);
  }
  conn.sock = PGINVALID_SOCKET;
  // Optionally discard any unread data
  if (flushInput) {
    conn.inStart = conn.inCursor = conn.inEnd = 0;
  }
  // Always discard any unsent data
  conn.outCount = 0;
  // Likewise, discard any pending pipelined commands
  pqFreeCommandQueue(conn.cmd_queue_head);
  conn.cmd_queue_head = conn.cmd_queue_tail = null;
  pqFreeCommandQueue(conn.cmd_queue_recycle);
  conn.cmd_queue_recycle = null;
  // Free authentication/encryption state
  if (conn.cleanup_async_auth) {
    // Any in-progress async authentication should be torn down first so
    // that cleanup_async_auth() can depend on the other authentication
    // state if necessary.
    conn.cleanup_async_auth(conn);
    conn.cleanup_async_auth = null;
  }
  conn.async_auth = null;
  // cleanup_async_auth() should have done this, but make sure
  conn.altsock = PGINVALID_SOCKET;
  if (conn.sasl_state) {
    conn.sasl.free(conn.sasl_state);
    conn.sasl_state = null;
  }
}

/**
 * pqFreeCommandQueue
 * Free all the entries of PGcmdQueueEntry queue passed.
 */
export function pqFreeCommandQueue(queue: PGcmdQueueEntry): void {
  while (queue !== null) {
    const cur: PGcmdQueueEntry = queue;
    queue = cur.next;
    free(cur.query);
    free(cur);
  }
}

/**
 *   pqDropServerData
 *
 * Clear all connection state data that was received from (or deduced about)
 * the server.  This is essential to do between connection attempts to
 * different servers, else we may incorrectly hold over some data from the
 * old server.
 *
 * It would be better to merge this into pqDropConnection, perhaps, but
 * right now we cannot because that function is called immediately on
 * detection of connection loss (cf. pqReadData, for instance).  This data
 * should be kept until we are actually starting a new connection.
 */
export function pqDropServerData(conn: PGconn): void {
  let notify: PGnotify = null;
  let pstatus: pgParameterStatus = null;
  // Forget pending notifies
  notify = conn.notifyHead;
  while (notify !== null) {
    const prev: PGnotify = notify;
    notify = notify.next;
    free(prev);
  }
  conn.notifyHead = conn.notifyTail = null;
  // Reset ParameterStatus data, as well as variables deduced from it
  pstatus = conn.pstatus;
  while (pstatus !== null) {
    const prev: pgParameterStatus = pstatus;
    pstatus = pstatus.next;
    free(prev);
  }
  conn.pstatus = null;
  conn.client_encoding = PG_SQL_ASCII;
  conn.std_strings = false;
  conn.default_transaction_read_only = PG_BOOL_UNKNOWN;
  conn.in_hot_standby = PG_BOOL_UNKNOWN;
  conn.scram_sha_256_iterations = SCRAM_SHA_256_DEFAULT_ITERATIONS;
  conn.sversion = 0;
  // Drop large-object lookup data
  free(conn.lobjfuncs);
  conn.lobjfuncs = null;
  // Reset assorted other per-connection state
  conn.last_sqlstate.$put(0, 0 /* \x0 */);
  conn.pversion_negotiated = false;
  conn.auth_req_received = false;
  conn.client_finished_auth = false;
  conn.password_needed = false;
  conn.gssapi_used = false;
  conn.write_failed = false;
  free(conn.write_err_msg);
  conn.write_err_msg = null;
  conn.oauth_want_retry = false;
  // Cancel connections need to retain their be_pid and be_cancel_key across
  // PQcancelReset invocations, otherwise they would not have access to the
  // secret token of the connection they are supposed to cancel.
  if (!conn.cancelRequest) {
    conn.be_pid = 0;
    if (conn.be_cancel_key !== null) {
      free(conn.be_cancel_key);
      conn.be_cancel_key = null;
    }
    conn.be_cancel_key_len = 0;
  }
}

//   Connecting to a Database
//
// There are now six different ways a user of this API can connect to the
// database.  Two are not recommended for use in new code, because of their
// lack of extensibility with respect to the passing of options to the
// backend.  These are PQsetdb and PQsetdbLogin (the former now being a macro
// to the latter).
//
// If it is desired to connect in a synchronous (blocking) manner, use the
// function PQconnectdb or PQconnectdbParams. The former accepts a string of
// option = value pairs (or a URI) which must be parsed; the latter takes two
// NULL terminated arrays instead.
//
// To connect in an asynchronous (non-blocking) manner, use the functions
// PQconnectStart or PQconnectStartParams (which differ in the same way as
// PQconnectdb and PQconnectdbParams) and PQconnectPoll.
//
// The non-exported functions pqConnectDBStart, pqConnectDBComplete are
// part of the connection procedure implementation.

/**
 *   PQconnectdbParams
 *
 * establishes a connection to a postgres backend through the postmaster
 * using connection information in two arrays.
 *
 * The keywords array is defined as
 *
 *    const char *params[] = {"option1", "option2", NULL}
 *
 * The values array is defined as
 *
 *    const char *values[] = {"value1", "value2", NULL}
 *
 * Returns a PGconn* which is needed for all subsequent libpq calls, or NULL
 * if a memory allocation failed.
 * If the status field of the connection returned is CONNECTION_BAD,
 * then some fields may be null'ed out instead of having valid values.
 *
 * You should call PQfinish (if conn is not NULL) regardless of whether this
 * call succeeded.
 */
export function PQconnectdbParams(keywords: Arr<Ptr>, values: Arr<Ptr>, expand_dbname: number): PGconn {
  const conn: PGconn = PQconnectStartParams(keywords, values, expand_dbname);
  if (conn !== null && conn.status !== CONNECTION_BAD) {
    pqConnectDBComplete(conn);
  }
  return conn;
}

/**
 *   PQpingParams
 *
 * check server status, accepting parameters identical to PQconnectdbParams
 */
export function PQpingParams(keywords: Arr<Ptr>, values: Arr<Ptr>, expand_dbname: number): PGPing {
  const conn: PGconn = PQconnectStartParams(keywords, values, expand_dbname);
  let ret: PGPing = 0;
  ret = internal_ping(conn);
  PQfinish(conn);
  return ret;
}

/**
 *   PQconnectdb
 *
 * establishes a connection to a postgres backend through the postmaster
 * using connection information in a string.
 *
 * The conninfo string is either a whitespace-separated list of
 *
 *    option = value
 *
 * definitions or a URI (refer to the documentation for details.) Value
 * might be a single value containing no whitespaces or a single quoted
 * string. If a single quote should appear anywhere in the value, it must be
 * escaped with a backslash like \'
 *
 * Returns a PGconn* which is needed for all subsequent libpq calls, or NULL
 * if a memory allocation failed.
 * If the status field of the connection returned is CONNECTION_BAD,
 * then some fields may be null'ed out instead of having valid values.
 *
 * You should call PQfinish (if conn is not NULL) regardless of whether this
 * call succeeded.
 */
export function PQconnectdb(conninfo: Ptr): PGconn {
  const conn: PGconn = PQconnectStart(conninfo);
  if (conn !== null && conn.status !== CONNECTION_BAD) {
    pqConnectDBComplete(conn);
  }
  return conn;
}

/**
 *   PQping
 *
 * check server status, accepting parameters identical to PQconnectdb
 */
export function PQping(conninfo: Ptr): PGPing {
  const conn: PGconn = PQconnectStart(conninfo);
  let ret: PGPing = 0;
  ret = internal_ping(conn);
  PQfinish(conn);
  return ret;
}

/**
 *   PQconnectStartParams
 *
 * Begins the establishment of a connection to a postgres backend through the
 * postmaster using connection information in a struct.
 *
 * See comment for PQconnectdbParams for the definition of the string format.
 *
 * Returns a PGconn*.  If NULL is returned, a malloc error has occurred, and
 * you should not attempt to proceed with this connection.  If the status
 * field of the connection returned is CONNECTION_BAD, an error has
 * occurred. In this case you should call PQfinish on the result, (perhaps
 * inspecting the error message first).  Other fields of the structure may not
 * be valid if that occurs.  If the status field is not CONNECTION_BAD, then
 * this stage has succeeded - call PQconnectPoll, using select(2) to see when
 * this is necessary.
 *
 * See PQconnectPoll for more info.
 */
export function PQconnectStartParams(keywords: Arr<Ptr>, values: Arr<Ptr>, expand_dbname: number): PGconn {
  let conn: PGconn = null;
  let connOptions: PQconninfoOption = null;
  // Allocate memory for the conn structure.  Note that we also expect this
  // to initialize conn->errorMessage to empty.  All subsequent steps during
  // connection initialization will only append to that buffer.
  conn = pqMakeEmptyPGconn();
  if (conn === null) {
    return null;
  }
  // Parse the conninfo arrays
  connOptions = conninfo_array_parse(keywords, values, conn.errorMessage, true, expand_dbname);
  if (connOptions === null) {
    conn.status = CONNECTION_BAD;
    // errorMessage is already set
    return conn;
  }
  // Move option values into conn structure
  if (!fillPGconn(conn, connOptions)) {
    PQconninfoFree(connOptions);
    return conn;
  }
  // Free the option info - all is in conn now
  PQconninfoFree(connOptions);
  // Compute derived options
  if (!pqConnectOptions2(conn)) {
    return conn;
  }
  // Connect to the database
  if (pqConnectDBStart(conn) === 0) {
    // Just in case we failed to set it in pqConnectDBStart
    conn.status = CONNECTION_BAD;
  }
  return conn;
}

/**
 *   PQconnectStart
 *
 * Begins the establishment of a connection to a postgres backend through the
 * postmaster using connection information in a string.
 *
 * See comment for PQconnectdb for the definition of the string format.
 *
 * Returns a PGconn*.  If NULL is returned, a malloc error has occurred, and
 * you should not attempt to proceed with this connection.  If the status
 * field of the connection returned is CONNECTION_BAD, an error has
 * occurred. In this case you should call PQfinish on the result, (perhaps
 * inspecting the error message first).  Other fields of the structure may not
 * be valid if that occurs.  If the status field is not CONNECTION_BAD, then
 * this stage has succeeded - call PQconnectPoll, using select(2) to see when
 * this is necessary.
 *
 * See PQconnectPoll for more info.
 */
export function PQconnectStart(conninfo: Ptr): PGconn {
  let conn: PGconn = null;
  // Allocate memory for the conn structure.  Note that we also expect this
  // to initialize conn->errorMessage to empty.  All subsequent steps during
  // connection initialization will only append to that buffer.
  conn = pqMakeEmptyPGconn();
  if (conn === null) {
    return null;
  }
  // Parse the conninfo string
  if (!connectOptions1(conn, conninfo)) {
    return conn;
  }
  // Compute derived options
  if (!pqConnectOptions2(conn)) {
    return conn;
  }
  // Connect to the database
  if (pqConnectDBStart(conn) === 0) {
    // Just in case we failed to set it in pqConnectDBStart
    conn.status = CONNECTION_BAD;
  }
  return conn;
}

/**
 * Move option values into conn structure
 *
 * Don't put anything cute here --- intelligence should be in
 * pqConnectOptions2 ...
 *
 * Returns true on success. On failure, returns false and sets error message.
 */
export function fillPGconn(conn: PGconn, connOptions: PQconninfoOption): boolean {
  let option: internalPQconninfoOption = null;
  for (option = firstOf(PQconninfoOptions); option.keyword; option = internalPQconninfoOption.at(option, 1)) {
    if (option.connofs >= 0) {
      const tmp: Ptr = conninfo_getval(connOptions, option.keyword);
      if (tmp) {
        const connmember: Arr<Ptr> = textFieldAt(conn, option.connofs);
        free(connmember[0]);
        connmember[0] = strdup(tmp);
        if (connmember[0] === null) {
          libpq_append_conn_error(conn, "out of memory");
          return false;
        }
      }
    }
  }
  return true;
}

/**
 * Copy over option values from srcConn to dstConn
 *
 * Don't put anything cute here --- intelligence should be in
 * pqConnectOptions2 ...
 *
 * Returns true on success. On failure, returns false and sets error message of
 * dstConn.
 */
export function pqCopyPGconn(srcConn: PGconn, dstConn: PGconn): boolean {
  let option: internalPQconninfoOption = null;
  // copy over connection options
  for (option = firstOf(PQconninfoOptions); option.keyword; option = internalPQconninfoOption.at(option, 1)) {
    if (option.connofs >= 0) {
      const tmp: Arr<Ptr> = textFieldAt(srcConn, option.connofs);
      if (tmp[0]) {
        const dstConnmember: Arr<Ptr> = textFieldAt(dstConn, option.connofs);
        if (dstConnmember[0]) {
          free(dstConnmember[0]);
        }
        dstConnmember[0] = strdup(tmp[0]);
        if (dstConnmember[0] === null) {
          libpq_append_conn_error(dstConn, "out of memory");
          return false;
        }
      }
    }
  }
  return true;
}

/**
 *   connectOptions1
 *
 * Internal subroutine to set up connection parameters given an already-
 * created PGconn and a conninfo string.  Derived settings should be
 * processed by calling pqConnectOptions2 next.  (We split them because
 * PQsetdbLogin overrides defaults in between.)
 *
 * Returns true if OK, false if trouble (in which case errorMessage is set
 * and so is conn->status).
 */
export function connectOptions1(conn: PGconn, conninfo: Ptr): boolean {
  let connOptions: PQconninfoOption = null;
  // Parse the conninfo string
  connOptions = parse_connection_string(conninfo, conn.errorMessage, true);
  if (connOptions === null) {
    conn.status = CONNECTION_BAD;
    // errorMessage is already set
    return false;
  }
  // Move option values into conn structure
  if (!fillPGconn(conn, connOptions)) {
    conn.status = CONNECTION_BAD;
    PQconninfoFree(connOptions);
    return false;
  }
  // Free the option info - all is in conn now
  PQconninfoFree(connOptions);
  return true;
}

/** Count the number of elements in a simple comma-separated list. */
export function count_comma_separated_elems(input_in: Ptr): number {
  let input$ = memOf(input_in), input = offOf(input_in);
  let n: number = 0;
  n = 1;
  for (; input$.i8[input] !== 0 /* \x0 */; ptrTo(input$, input++)) {
    if (input$.i8[input] === 44 /* ',' */) {
      n++;
    }
  }
  return n;
}

/**
 * Parse a simple comma-separated list.
 *
 * On each call, returns a malloc'd copy of the next element, and sets *more
 * to indicate whether there are any more elements in the list after this,
 * and updates *startptr to point to the next element, if any.
 *
 * On out of memory, returns NULL.
 */
export function parse_comma_separated_list(startptr: Arr<Ptr>, more: Arr<boolean>): Ptr {
  let p: Ptr = null;
  const s: Ptr = startptr[0];
  let e$: Mem = null, e = 0;
  let len: number = 0;
  // Search for the end of the current element; a comma or end-of-string
  // acts as a terminator.
  e$ = memOf(s), e = offOf(s);
  while (e$.i8[e] !== 0 /* \x0 */ && e$.i8[e] !== 44 /* ',' */) {
    ++e;
  }
  more[0] = e$.i8[e] === 44 /* ',' */;
  len = e - s.$o;
  p = malloc(1 * (len + 1));
  if (p) {
    memcpy(p, s, len);
    p.$m.i8[p.$o + len] = 0 /* \x0 */;
  }
  startptr[0] = ptrTo(e$, e + 1);
  return p;
}

/**
 * Initializes the prng_state field of the connection. We want something
 * unpredictable, so if possible, use high-quality random bits for the
 * seed. Otherwise, fall back to a seed based on the connection address,
 * timestamp and PID.
 */
export function libpq_prng_init(conn: PGconn): void {
  let rseed: bigint = 0n;
  if (pg_strong_random(conn.prng_state, pg_prng_state.$size) ? +pg_prng_seed_check(conn.prng_state) : 0) {
    return;
  }
  const tval = new timeval();
  gettimeofday(tval, null);
  rseed = BigInt(addrOf(conn)) ^ BigInt.asUintN(64, BigInt(getpid())) ^ BigInt.asUintN(64, BigInt(tval.tv_usec)) ^ BigInt.asUintN(64, BigInt(tval.tv_sec));
  pg_prng_seed(conn.prng_state, rseed);
}

/**
 * Fills the connection's allowed_sasl_mechs list with all supported SASL
 * mechanisms.
 */
export function fill_allowed_sasl_mechs(conn: PGconn): void {
  // ---
  // We only support two mechanisms at the moment, so rather than deal with a
  // linked list, conn->allowed_sasl_mechs is an array of static length. We
  // rely on the compile-time assertion here to keep us honest.
  //
  // To add a new mechanism to require_auth,
  // - add it to supported_sasl_mechs,
  // - update the length of conn->allowed_sasl_mechs,
  // - handle the new mechanism name in the require_auth portion of
  //   pqConnectOptions2(), below.
  for (let i: number = 0; i < SASL_MECHANISM_COUNT; i++) {
    conn.allowed_sasl_mechs[i] = supported_sasl_mechs[i];
  }
}

/** Clears the connection's allowed_sasl_mechs list. */
export function clear_allowed_sasl_mechs(conn: PGconn): void {
  for (let i: number = 0; i < 2; i++) {
    conn.allowed_sasl_mechs[i] = null;
  }
}

/**
 * Helper routine that searches the static allowed_sasl_mechs list for a
 * specific mechanism.
 */
export function index_of_allowed_sasl_mech(conn: PGconn, mech: pg_fe_sasl_mech): number {
  for (let i: number = 0; i < 2; i++) {
    if (conn.allowed_sasl_mechs[i] === mech) {
      return i;
    }
  }
  return -1;
}

/**
 *   pqConnectOptions2
 *
 * Compute derived connection options after absorbing all user-supplied info.
 *
 * Returns true if OK, false if trouble (in which case errorMessage is set
 * and so is conn->status).
 */
export function pqConnectOptions2(conn: PGconn): boolean {
  let i: number = 0;
  let method$: Mem = null, method = 0;
  let part: Ptr = null;
  let bits: number = 0;
  let mech: pg_fe_sasl_mech = null;
  oom_error: {
    // Allocate memory for details about each host to which we might possibly
    // try to connect.  For that, count the number of elements in the hostaddr
    // or host options.  If neither is given, assume one host.
    conn.whichhost = 0;
    if (conn.pghostaddr !== null && conn.pghostaddr.$i8(0) !== 0 /* \x0 */) {
      conn.nconnhost = count_comma_separated_elems(conn.pghostaddr);
    } else if (conn.pghost !== null && conn.pghost.$i8(0) !== 0 /* \x0 */) {
      conn.nconnhost = count_comma_separated_elems(conn.pghost);
    } else {
      conn.nconnhost = 1;
    }
    conn.connhost = allocObjs(pg_conn_host, conn.nconnhost);
    if (conn.connhost === null) {
      break oom_error;
    }
    // We now have one pg_conn_host structure per possible host.  Fill in the
    // host and hostaddr fields for each, by splitting the parameter strings.
    if (conn.pghostaddr !== null && conn.pghostaddr.$i8(0) !== 0 /* \x0 */) {
      const s = [conn.pghostaddr];
      const more = [true];
      for (i = 0; i < conn.nconnhost && more[0]; i++) {
        pg_conn_host.at(conn.connhost, i).hostaddr = parse_comma_separated_list(s, more);
        if (pg_conn_host.at(conn.connhost, i).hostaddr === null) {
          break oom_error;
        }
      }
      // If hostaddr was given, the array was allocated according to the
      // number of elements in the hostaddr list, so it really should be the
      // right size.
    }
    if (conn.pghost !== null && conn.pghost.$i8(0) !== 0 /* \x0 */) {
      const s = [conn.pghost];
      const more = [true];
      for (i = 0; i < conn.nconnhost && more[0]; i++) {
        pg_conn_host.at(conn.connhost, i).host = parse_comma_separated_list(s, more);
        if (pg_conn_host.at(conn.connhost, i).host === null) {
          break oom_error;
        }
      }
      // Check for wrong number of host items.
      if (more[0] || i !== conn.nconnhost) {
        conn.status = CONNECTION_BAD;
        libpq_append_conn_error(conn, "could not match %d host names to %d hostaddr values", count_comma_separated_elems(conn.pghost), conn.nconnhost);
        return false;
      }
    }
    // Now, for each host slot, identify the type of address spec, and fill in
    // the default address if nothing was given.
    for (i = 0; i < conn.nconnhost; i++) {
      const ch: pg_conn_host = pg_conn_host.at(conn.connhost, i);
      if (ch.hostaddr !== null && ch.hostaddr.$i8(0) !== 0 /* \x0 */) {
        ch.type = CHT_HOST_ADDRESS;
      } else if (ch.host !== null && ch.host.$i8(0) !== 0 /* \x0 */) {
        ch.type = CHT_HOST_NAME;
        if (is_unixsock_path(ch.host)) {
          ch.type = CHT_UNIX_SOCKET;
        }
      } else {
        free(ch.host);
        // This bit selects the default host location.  If you change
        // this, see also pg_regress.
        if ($("/tmp").$i8(0)) {
          ch.host = strdup($("/tmp"));
          ch.type = CHT_UNIX_SOCKET;
        } else {
          ch.host = strdup($("localhost"));
          ch.type = CHT_HOST_NAME;
        }
        if (ch.host === null) {
          break oom_error;
        }
      }
    }
    // Next, work out the port number corresponding to each host name.
    //
    // Note: unlike the above for host names, this could leave the port fields
    // as null or empty strings.  We will substitute DEF_PGPORT whenever we
    // read such a port field.
    if (conn.pgport !== null && conn.pgport.$i8(0) !== 0 /* \x0 */) {
      const s = [conn.pgport];
      const more = [true];
      for (i = 0; i < conn.nconnhost && more[0]; i++) {
        pg_conn_host.at(conn.connhost, i).port = parse_comma_separated_list(s, more);
        if (pg_conn_host.at(conn.connhost, i).port === null) {
          break oom_error;
        }
      }
      // If exactly one port was given, use it for every host.  Otherwise,
      // there must be exactly as many ports as there were hosts.
      if (i === 1 && !more[0]) {
        for (i = 1; i < conn.nconnhost; i++) {
          pg_conn_host.at(conn.connhost, i).port = strdup(conn.connhost.port);
          if (pg_conn_host.at(conn.connhost, i).port === null) {
            break oom_error;
          }
        }
      } else if (more[0] || i !== conn.nconnhost) {
        conn.status = CONNECTION_BAD;
        libpq_append_conn_error(conn, "could not match %d port numbers to %d hosts", count_comma_separated_elems(conn.pgport), conn.nconnhost);
        return false;
      }
    }
    // If user name was not given, fetch it.  (Most likely, the fetch will
    // fail, since the only way we get here is if pg_fe_getauthname() failed
    // during conninfo_add_defaults().  But now we want an error message.)
    if (conn.pguser === null || conn.pguser.$i8(0) === 0 /* \x0 */) {
      free(conn.pguser);
      conn.pguser = pg_fe_getauthname(conn.errorMessage);
      if (conn.pguser === null) {
        conn.status = CONNECTION_BAD;
        return false;
      }
    }
    // If database name was not given, default it to equal user name
    if (conn.dbName === null || conn.dbName.$i8(0) === 0 /* \x0 */) {
      free(conn.dbName);
      conn.dbName = strdup(conn.pguser);
      if (conn.dbName === null) {
        break oom_error;
      }
    }
    // If password was not given, try to look it up in password file.  Note
    // that the result might be different for each host/port pair.
    if (conn.pgpass === null || conn.pgpass.$i8(0) === 0 /* \x0 */) {
      // If password file wasn't specified, use ~/PGPASSFILE
      if (conn.pgpassfile === null || conn.pgpassfile.$i8(0) === 0 /* \x0 */) {
        const homedir = newBytes(1024);
        if (pqGetHomeDirectory(homedir, 1024)) {
          free(conn.pgpassfile);
          conn.pgpassfile = malloc(MAXPGPATH);
          if (conn.pgpassfile === null) {
            break oom_error;
          }
          pg_snprintf(conn.pgpassfile, MAXPGPATH, "%s/%s", homedir, ".pgpass");
        }
      }
      if (conn.pgpassfile !== null && conn.pgpassfile.$i8(0) !== 0 /* \x0 */) {
        for (i = 0; i < conn.nconnhost; i++) {
          // Try to get a password for this host from file.  We use host
          // for the hostname search key if given, else hostaddr (at
          // least one of them is guaranteed nonempty by now).
          let pwhost: Ptr = pg_conn_host.at(conn.connhost, i).host;
          const password_errmsg = [null] as Arr<Ptr>;
          if (pwhost === null || pwhost.$m.i8[pwhost.$o] === 0 /* \x0 */) {
            pwhost = pg_conn_host.at(conn.connhost, i).hostaddr;
          }
          pg_conn_host.at(conn.connhost, i).password = passwordFromFile(pwhost, pg_conn_host.at(conn.connhost, i).port, conn.dbName, conn.pguser, conn.pgpassfile, password_errmsg);
          if (password_errmsg[0] !== null) {
            conn.status = CONNECTION_BAD;
            libpq_append_conn_error(conn, "%s", password_errmsg[0]);
            return false;
          }
        }
      }
    }
    // parse and validate require_auth option
    if (conn.require_auth !== null && conn.require_auth.$i8(0) !== 0) {
      const s = [conn.require_auth];
      let first: boolean = false;
      const more = [false];
      let negated: boolean = false;
      // By default, start from an empty set of allowed methods and
      // mechanisms, and add to it.
      conn.auth_required = true;
      conn.allowed_auth_methods = 0;
      clear_allowed_sasl_mechs(conn);
      for (first = true, more[0] = true; more[0]; first = false) {
        duplicate: {
          bits = 0;
          mech = null;
          part = parse_comma_separated_list(s, more);
          if (part === null) {
            break oom_error;
          }
          // Check for negation, e.g. '!password'. If one element is
          // negated, they all have to be.
          method$ = memOf(part), method = offOf(part);
          if (method$.i8[method] === 33 /* '!' */) {
            if (first) {
              // Switch to a permissive set of allowed methods and
              // mechanisms, and subtract from it.
              conn.auth_required = false;
              conn.allowed_auth_methods = 4294967295;
              fill_allowed_sasl_mechs(conn);
            } else if (!negated) {
              conn.status = CONNECTION_BAD;
              libpq_append_conn_error(conn, "negative require_auth method \"%s\" cannot be mixed with non-negative methods", ptrTo(method$, method));
              free(part);
              return false;
            }
            negated = true;
            method++;
          } else if (negated) {
            conn.status = CONNECTION_BAD;
            libpq_append_conn_error(conn, "require_auth method \"%s\" cannot be mixed with negative methods", ptrTo(method$, method));
            free(part);
            return false;
          }
          // First group: methods that can be handled solely with the
          // authentication request codes.
          if (strcmp(ptrTo(method$, method), $("password")) === 0) {
            bits = 1 << AUTH_REQ_PASSWORD;
          } else if (strcmp(ptrTo(method$, method), $("md5")) === 0) {
            bits = 1 << AUTH_REQ_MD5;
          } else if (strcmp(ptrTo(method$, method), $("gss")) === 0) {
            bits = 1 << AUTH_REQ_GSS;
            bits = (bits | 1 << AUTH_REQ_GSS_CONT) >>> 0;
          } else if (strcmp(ptrTo(method$, method), $("sspi")) === 0) {
            bits = 1 << AUTH_REQ_SSPI;
            bits = (bits | 1 << AUTH_REQ_GSS_CONT) >>> 0;
          // Next group: SASL mechanisms. All of these use the same request
          // codes, so the list of allowed mechanisms is tracked separately.
          //
          // supported_sasl_mechs must contain all mechanisms handled here.
          } else if (strcmp(ptrTo(method$, method), $("scram-sha-256")) === 0) {
            mech = pg_scram_mech;
          } else if (strcmp(ptrTo(method$, method), $("oauth")) === 0) {
            mech = pg_oauth_mech;
          // Final group: meta-options.
          } else if (strcmp(ptrTo(method$, method), $("none")) === 0) {
            // Special case: let the user explicitly allow (or disallow)
            // connections where the server does not send an explicit
            // authentication challenge, such as "trust" and "cert" auth.
            if (negated) { // "!none"
              if (conn.auth_required) {
                break duplicate;
              }
              conn.auth_required = true;
            } else {
              // "none"
              if (!conn.auth_required) {
                break duplicate;
              }
              conn.auth_required = false;
            }
            free(part);
            continue;
            // avoid the bitmask manipulation below
          } else {
            conn.status = CONNECTION_BAD;
            libpq_append_conn_error(conn, "invalid %s value: \"%s\"", "require_auth", ptrTo(method$, method));
            free(part);
            return false;
          }
          if (mech) {
            // Update the mechanism set only. The method bitmask will be
            // updated for SASL further down.
            if (negated) {
              // Remove the existing mechanism from the list.
              i = index_of_allowed_sasl_mech(conn, mech);
              if (i < 0) {
                break duplicate;
              }
              conn.allowed_sasl_mechs[i] = null;
            } else {
              // Find a space to put the new mechanism (after making
              // sure it's not already there).
              i = index_of_allowed_sasl_mech(conn, mech);
              if (i >= 0) {
                break duplicate;
              }
              i = index_of_allowed_sasl_mech(conn, null);
              if (i < 0) {
                // Should not happen; the pointer list is corrupted.
                conn.status = CONNECTION_BAD;
                libpq_append_conn_error(conn, "internal error: no space in allowed_sasl_mechs");
                free(part);
                return false;
              }
              conn.allowed_sasl_mechs[i] = mech;
            }
          } else {
            // Update the method bitmask.
            if (negated) {
              if ((conn.allowed_auth_methods & bits) >>> 0 === 0) {
                break duplicate;
              }
              conn.allowed_auth_methods = (conn.allowed_auth_methods & ~bits >>> 0) >>> 0;
            } else {
              if ((conn.allowed_auth_methods & bits) >>> 0 === bits) {
                break duplicate;
              }
              conn.allowed_auth_methods = (conn.allowed_auth_methods | bits) >>> 0;
            }
          }
          free(part);
          continue;
        }
        // A duplicated method probably indicates a typo in a setting
        // where typos are extremely risky.
        conn.status = CONNECTION_BAD;
        libpq_append_conn_error(conn, "require_auth method \"%s\" is specified more than once", part);
        free(part);
        return false;
      }
      {
        // Finally, allow SASL authentication requests if (and only if) we've
        // allowed any mechanisms.
        let allowed: boolean = false;
        const sasl_bits: number = 7168;
        for (i = 0; i < 2; i++) {
          if (conn.allowed_sasl_mechs[i]) {
            allowed = true;
            break;
          }
        }
        // For the standard case, add the SASL bits to the (default-empty)
        // set if needed. For the negated case, remove them.
        if (!negated && allowed) {
          conn.allowed_auth_methods = (conn.allowed_auth_methods | sasl_bits) >>> 0;
        } else if (negated && !allowed) {
          conn.allowed_auth_methods = (conn.allowed_auth_methods & ~sasl_bits >>> 0) >>> 0;
        }
      }
    }
    // validate channel_binding option
    if (conn.channel_binding) {
      if (strcmp(conn.channel_binding, $("disable")) !== 0 && strcmp(conn.channel_binding, $("prefer")) !== 0 && strcmp(conn.channel_binding, $("require")) !== 0) {
        conn.status = CONNECTION_BAD;
        libpq_append_conn_error(conn, "invalid %s value: \"%s\"", "channel_binding", conn.channel_binding);
        return false;
      }
    } else {
      conn.channel_binding = strdup($("prefer"));
      if (conn.channel_binding === null) {
        break oom_error;
      }
    }
    // validate sslmode option
    if (conn.sslmode) {
      if (strcmp(conn.sslmode, $("disable")) !== 0 && strcmp(conn.sslmode, $("allow")) !== 0 && strcmp(conn.sslmode, $("prefer")) !== 0 && strcmp(conn.sslmode, $("require")) !== 0 && strcmp(conn.sslmode, $("verify-ca")) !== 0 && strcmp(conn.sslmode, $("verify-full")) !== 0) {
        conn.status = CONNECTION_BAD;
        libpq_append_conn_error(conn, "invalid %s value: \"%s\"", "sslmode", conn.sslmode);
        return false;
      }
    } else {
      conn.sslmode = strdup($("prefer"));
      if (conn.sslmode === null) {
        break oom_error;
      }
    }
    // validate sslnegotiation option, default is "postgres" for the postgres
    // style negotiated connection with an extra round trip but more options.
    if (conn.sslnegotiation) {
      if (strcmp(conn.sslnegotiation, $("postgres")) !== 0 && strcmp(conn.sslnegotiation, $("direct")) !== 0) {
        conn.status = CONNECTION_BAD;
        libpq_append_conn_error(conn, "invalid %s value: \"%s\"", "sslnegotiation", conn.sslnegotiation);
        return false;
      }
      // Don't allow direct SSL negotiation with sslmode='prefer', because
      // that poses a risk of unintentional fallback to plaintext connection
      // when connecting to a pre-v17 server that does not support direct
      // SSL connections. To keep things simple, don't allow it with
      // sslmode='allow' or sslmode='disable' either. If a user goes through
      // the trouble of setting sslnegotiation='direct', they probably
      // intend to use SSL, and sslmode=disable or allow is probably a user
      // mistake anyway.
      if (conn.sslnegotiation.$i8(0) === 100 /* 'd' */ && conn.sslmode.$i8(0) !== 114 /* 'r' */ && conn.sslmode.$i8(0) !== 118 /* 'v' */) {
        conn.status = CONNECTION_BAD;
        libpq_append_conn_error(conn, "weak sslmode \"%s\" may not be used with sslnegotiation=direct (use \"require\", \"verify-ca\", or \"verify-full\")", conn.sslmode);
        return false;
      }
    } else {
      conn.sslnegotiation = strdup($("postgres"));
      if (conn.sslnegotiation === null) {
        break oom_error;
      }
    }
    // If sslrootcert=system, make sure our chosen sslmode is compatible.
    if (conn.sslrootcert !== null && strcmp(conn.sslrootcert, $("system")) === 0 && strcmp(conn.sslmode, $("verify-full")) !== 0) {
      conn.status = CONNECTION_BAD;
      libpq_append_conn_error(conn, "weak sslmode \"%s\" may not be used with sslrootcert=system (use \"verify-full\")", conn.sslmode);
      return false;
    }
    // Validate TLS protocol versions for ssl_min_protocol_version and
    // ssl_max_protocol_version.
    if (!sslVerifyProtocolVersion(conn.ssl_min_protocol_version)) {
      conn.status = CONNECTION_BAD;
      libpq_append_conn_error(conn, "invalid \"%s\" value: \"%s\"", "ssl_min_protocol_version", conn.ssl_min_protocol_version);
      return false;
    }
    if (!sslVerifyProtocolVersion(conn.ssl_max_protocol_version)) {
      conn.status = CONNECTION_BAD;
      libpq_append_conn_error(conn, "invalid \"%s\" value: \"%s\"", "ssl_max_protocol_version", conn.ssl_max_protocol_version);
      return false;
    }
    // Check if the range of SSL protocols defined is correct.  This is done
    // at this early step because this is independent of the SSL
    // implementation used, and this avoids unnecessary cycles with an
    // already-built SSL context when the connection is being established, as
    // it would be doomed anyway.
    if (!sslVerifyProtocolRange(conn.ssl_min_protocol_version, conn.ssl_max_protocol_version)) {
      conn.status = CONNECTION_BAD;
      libpq_append_conn_error(conn, "invalid SSL protocol version range");
      return false;
    }
    // validate sslcertmode option
    if (conn.sslcertmode) {
      if (strcmp(conn.sslcertmode, $("disable")) !== 0 && strcmp(conn.sslcertmode, $("allow")) !== 0 && strcmp(conn.sslcertmode, $("require")) !== 0) {
        conn.status = CONNECTION_BAD;
        libpq_append_conn_error(conn, "invalid %s value: \"%s\"", "sslcertmode", conn.sslcertmode);
        return false;
      }
      // Without a certificate callback, the current implementation can't
      // figure out if a certificate was actually requested, so "require" is
      // useless.
      if (strcmp(conn.sslcertmode, $("require")) === 0) {
        conn.status = CONNECTION_BAD;
        libpq_append_conn_error(conn, "%s value \"%s\" is not supported (check OpenSSL version)", "sslcertmode", conn.sslcertmode);
        return false;
      }
    } else {
      conn.sslcertmode = strdup($("allow"));
      if (conn.sslcertmode === null) {
        break oom_error;
      }
    }
    // validate gssencmode option
    if (conn.gssencmode) {
      if (strcmp(conn.gssencmode, $("disable")) !== 0 && strcmp(conn.gssencmode, $("prefer")) !== 0 && strcmp(conn.gssencmode, $("require")) !== 0) {
        conn.status = CONNECTION_BAD;
        libpq_append_conn_error(conn, "invalid %s value: \"%s\"", "gssencmode", conn.gssencmode);
        return false;
      }
      if (strcmp(conn.gssencmode, $("require")) === 0) {
        conn.status = CONNECTION_BAD;
        libpq_append_conn_error(conn, "gssencmode value \"%s\" invalid when GSSAPI support is not compiled in", conn.gssencmode);
        return false;
      }
    } else {
      conn.gssencmode = strdup($("disable"));
      if (conn.gssencmode === null) {
        break oom_error;
      }
    }
    // validate target_session_attrs option, and set target_server_type
    if (conn.target_session_attrs) {
      if (strcmp(conn.target_session_attrs, $("any")) === 0) {
        conn.target_server_type = SERVER_TYPE_ANY;
      } else if (strcmp(conn.target_session_attrs, $("read-write")) === 0) {
        conn.target_server_type = SERVER_TYPE_READ_WRITE;
      } else if (strcmp(conn.target_session_attrs, $("read-only")) === 0) {
        conn.target_server_type = SERVER_TYPE_READ_ONLY;
      } else if (strcmp(conn.target_session_attrs, $("primary")) === 0) {
        conn.target_server_type = SERVER_TYPE_PRIMARY;
      } else if (strcmp(conn.target_session_attrs, $("standby")) === 0) {
        conn.target_server_type = SERVER_TYPE_STANDBY;
      } else if (strcmp(conn.target_session_attrs, $("prefer-standby")) === 0) {
        conn.target_server_type = SERVER_TYPE_PREFER_STANDBY;
      } else {
        conn.status = CONNECTION_BAD;
        libpq_append_conn_error(conn, "invalid %s value: \"%s\"", "target_session_attrs", conn.target_session_attrs);
        return false;
      }
    } else {
      conn.target_server_type = SERVER_TYPE_ANY;
    }
    if (conn.scram_client_key) {
      let len: number = 0;
      len = pg_b64_dec_len(strlen(conn.scram_client_key) | 0);
      conn.scram_client_key_binary = malloc(len);
      if (conn.scram_client_key_binary === null) {
        break oom_error;
      }
      len = pg_b64_decode(conn.scram_client_key, strlen(conn.scram_client_key) | 0, conn.scram_client_key_binary, len);
      if (len < 0) {
        libpq_append_conn_error(conn, "invalid SCRAM client key");
        return false;
      }
      if (len !== SCRAM_MAX_KEY_LEN) {
        libpq_append_conn_error(conn, "invalid SCRAM client key length: %d", len);
        return false;
      }
      conn.scram_client_key_len = len;
    }
    if (conn.scram_server_key) {
      let len: number = 0;
      len = pg_b64_dec_len(strlen(conn.scram_server_key) | 0);
      conn.scram_server_key_binary = malloc(len);
      if (conn.scram_server_key_binary === null) {
        break oom_error;
      }
      len = pg_b64_decode(conn.scram_server_key, strlen(conn.scram_server_key) | 0, conn.scram_server_key_binary, len);
      if (len < 0) {
        libpq_append_conn_error(conn, "invalid SCRAM server key");
        return false;
      }
      if (len !== SCRAM_MAX_KEY_LEN) {
        libpq_append_conn_error(conn, "invalid SCRAM server key length: %d", len);
        return false;
      }
      conn.scram_server_key_len = len;
    }
    // validate load_balance_hosts option, and set load_balance_type
    if (conn.load_balance_hosts) {
      if (strcmp(conn.load_balance_hosts, $("disable")) === 0) {
        conn.load_balance_type = LOAD_BALANCE_DISABLE;
      } else if (strcmp(conn.load_balance_hosts, $("random")) === 0) {
        conn.load_balance_type = LOAD_BALANCE_RANDOM;
      } else {
        conn.status = CONNECTION_BAD;
        libpq_append_conn_error(conn, "invalid %s value: \"%s\"", "load_balance_hosts", conn.load_balance_hosts);
        return false;
      }
    } else {
      conn.load_balance_type = LOAD_BALANCE_DISABLE;
    }
    if (conn.load_balance_type === LOAD_BALANCE_RANDOM) {
      libpq_prng_init(conn);
      // This is the "inside-out" variant of the Fisher-Yates shuffle
      // algorithm. Notionally, we append each new value to the array and
      // then swap it with a randomly-chosen array element (possibly
      // including itself, else we fail to generate permutations with the
      // last integer last).  The swap step can be optimized by combining it
      // with the insertion.
      for (i = 1; i < conn.nconnhost; i++) {
        const j: number = Number(BigInt.asIntN(32, pg_prng_uint64_range(conn.prng_state, 0n, BigInt.asUintN(64, BigInt(i)))));
        const temp = pg_conn_host.at(conn.connhost, j).$clone();
        pg_conn_host.at(conn.connhost, j).$set(pg_conn_host.at(conn.connhost, i));
        pg_conn_host.at(conn.connhost, i).$set(temp);
      }
    }
    if (conn.min_protocol_version) {
      if (!pqParseProtocolVersion(conn.min_protocol_version, conn.min_pversion$, conn, $("min_protocol_version"))) {
        conn.status = CONNECTION_BAD;
        return false;
      }
    } else {
      conn.min_pversion = PG_PROTOCOL_EARLIEST;
    }
    if (conn.max_protocol_version) {
      if (!pqParseProtocolVersion(conn.max_protocol_version, conn.max_pversion$, conn, $("max_protocol_version"))) {
        conn.status = CONNECTION_BAD;
        return false;
      }
    } else {
      // To not break connecting to older servers/poolers that do not yet
      // support NegotiateProtocolVersion, default to the 3.0 protocol at
      // least for a while longer. Except when min_protocol_version is set
      // to something larger, then we might as well default to the latest.
      if (conn.min_pversion > 196608) {
        conn.max_pversion = PG_PROTOCOL_LATEST;
      } else {
        conn.max_pversion = 196608;
      }
    }
    if (conn.min_pversion > conn.max_pversion) {
      conn.status = CONNECTION_BAD;
      libpq_append_conn_error(conn, "\"%s\" is greater than \"%s\"", "min_protocol_version", "max_protocol_version");
      return false;
    }
    // Resolve special "auto" client_encoding from the locale
    if (conn.client_encoding_initial !== null && strcmp(conn.client_encoding_initial, $("auto")) === 0) {
      free(conn.client_encoding_initial);
      conn.client_encoding_initial = strdup(pg_encoding_to_char_private(pg_get_encoding_from_locale(null, true)));
      if (conn.client_encoding_initial === null) {
        break oom_error;
      }
    }
    // Only if we get this far is it appropriate to try to connect. (We need a
    // state flag, rather than just the boolean result of this function, in
    // case someone tries to PQreset() the PGconn.)
    conn.options_valid = true;
    return true;
  }
  conn.status = CONNECTION_BAD;
  libpq_append_conn_error(conn, "out of memory");
  return false;
}

/**
 *   PQconndefaults
 *
 * Construct a default connection options array, which identifies all the
 * available options and shows any default values that are available from the
 * environment etc.  On error (eg out of memory), NULL is returned.
 *
 * Using this function, an application may determine all possible options
 * and their current default values.
 *
 * NOTE: as of PostgreSQL 7.0, the returned array is dynamically allocated
 * and should be freed when no longer needed via PQconninfoFree().  (In prior
 * versions, the returned array was static, but that's not thread-safe.)
 * Pre-7.0 applications that use this function will see a small memory leak
 * until they are updated to call PQconninfoFree.
 */
export function PQconndefaults(): PQconninfoOption {
  let connOptions: PQconninfoOption = null;
  const errorBuf = new PQExpBufferData();
  // We don't actually report any errors here, but callees want a buffer
  initPQExpBuffer(errorBuf);
  if (errorBuf.maxlen === 0) {
    return null; // out of memory already :-(
  }
  connOptions = conninfo_init(errorBuf);
  if (connOptions !== null) {
    // pass NULL errorBuf to ignore errors
    if (!conninfo_add_defaults(connOptions, null)) {
      PQconninfoFree(connOptions);
      connOptions = null;
    }
  }
  termPQExpBuffer(errorBuf);
  return connOptions;
}

/**
 *   PQsetdbLogin
 *
 * establishes a connection to a postgres backend through the postmaster
 * at the specified host and port.
 *
 * returns a PGconn* which is needed for all subsequent libpq calls
 *
 * if the status field of the connection returned is CONNECTION_BAD,
 * then only the errorMessage is likely to be useful.
 */
export function PQsetdbLogin(pghost: Ptr, pgport: Ptr, pgoptions: Ptr, pgtty: Ptr, dbName: Ptr, login: Ptr, pwd: Ptr): PGconn {
  let conn: PGconn = null;
  oom_error: {
    // Allocate memory for the conn structure.  Note that we also expect this
    // to initialize conn->errorMessage to empty.  All subsequent steps during
    // connection initialization will only append to that buffer.
    conn = pqMakeEmptyPGconn();
    if (conn === null) {
      return null;
    }
    // If the dbName parameter contains what looks like a connection string,
    // parse it into conn struct using connectOptions1.
    if (dbName !== null && recognized_connection_string(dbName)) {
      if (!connectOptions1(conn, dbName)) {
        return conn;
      }
    } else {
      // Old-style path: first, parse an empty conninfo string in order to
      // set up the same defaults that PQconnectdb() would use.
      if (!connectOptions1(conn, $(""))) {
        return conn;
      }
      // Insert dbName parameter value into struct
      if (dbName !== null && dbName.$m.i8[dbName.$o] !== 0 /* \x0 */) {
        free(conn.dbName);
        conn.dbName = strdup(dbName);
        if (conn.dbName === null) {
          break oom_error;
        }
      }
    }
    // Insert remaining parameters into struct, overriding defaults (as well
    // as any conflicting data from dbName taken as a conninfo).
    if (pghost !== null && pghost.$m.i8[pghost.$o] !== 0 /* \x0 */) {
      free(conn.pghost);
      conn.pghost = strdup(pghost);
      if (conn.pghost === null) {
        break oom_error;
      }
    }
    if (pgport !== null && pgport.$m.i8[pgport.$o] !== 0 /* \x0 */) {
      free(conn.pgport);
      conn.pgport = strdup(pgport);
      if (conn.pgport === null) {
        break oom_error;
      }
    }
    if (pgoptions !== null && pgoptions.$m.i8[pgoptions.$o] !== 0 /* \x0 */) {
      free(conn.pgoptions);
      conn.pgoptions = strdup(pgoptions);
      if (conn.pgoptions === null) {
        break oom_error;
      }
    }
    if (login !== null && login.$m.i8[login.$o] !== 0 /* \x0 */) {
      free(conn.pguser);
      conn.pguser = strdup(login);
      if (conn.pguser === null) {
        break oom_error;
      }
    }
    if (pwd !== null && pwd.$m.i8[pwd.$o] !== 0 /* \x0 */) {
      free(conn.pgpass);
      conn.pgpass = strdup(pwd);
      if (conn.pgpass === null) {
        break oom_error;
      }
    }
    // Compute derived options
    if (!pqConnectOptions2(conn)) {
      return conn;
    }
    // Connect to the database
    if (pqConnectDBStart(conn)) {
      pqConnectDBComplete(conn);
    }
    return conn;
  }
  conn.status = CONNECTION_BAD;
  libpq_append_conn_error(conn, "out of memory");
  return conn;
}

/**
 * connectNoDelay -
 * Sets the TCP_NODELAY socket option.
 * Returns 1 if successful, 0 if not.
 */
export function connectNoDelay(conn: PGconn): number {
  const on = scalarBox("i32", 1);
  if (setsockopt(conn.sock, IPPROTO_TCP, TCP_NODELAY, bytesOf(on, "i32"), 4) < 0) {
    const sebuf = newBytes(256);
    libpq_append_conn_error(conn, "could not set socket to TCP no delay mode: %s", pg_strerror_r(errno, sebuf, 256));
    return 0;
  }
  return 1;
}

/**
 * Write currently connected IP address into host_addr (of len host_addr_len).
 * If unable to, set it to the empty string.
 */
export function getHostaddr(conn: PGconn, host_addr: Ptr, host_addr_len: number): void {
  const addr: sockaddr_storage = conn.raddr;
  if (addr.ss_family === AF_INET) {
    if (pg_inet_net_ntop(AF_INET, refAt(sockaddr_in.of(addr).sin_addr, 0, "u32"), 32, host_addr, host_addr_len) === null) {
      host_addr.$m.i8[host_addr.$o] = 0 /* \x0 */;
    }
  } else if (addr.ss_family === AF_INET6) {
    if (pg_inet_net_ntop(AF_INET6, sockaddr_in6.of(addr).sin6_addr.__in6_u.__u6_addr8, 128, host_addr, host_addr_len) === null) {
      host_addr.$m.i8[host_addr.$o] = 0 /* \x0 */;
    }
  } else {
    host_addr.$m.i8[host_addr.$o] = 0 /* \x0 */;
  }
}

/**
 * emitHostIdentityInfo -
 * Speculatively append "connection to server so-and-so failed: " to
 * conn->errorMessage once we've identified the current connection target
 * address.  This ensures that any subsequent error message will be properly
 * attributed to the server we couldn't connect to.  conn->raddr must be
 * valid, and the result of getHostaddr() must be supplied.
 */
export function emitHostIdentityInfo(conn: PGconn, host_addr: Ptr): void {
  if (conn.raddr.ss_family === AF_UNIX) {
    const service = newBytes(1025);
    pg_getnameinfo_all(conn.raddr, conn.raddr.salen | 0, null, 0, service, 1025, NI_NUMERICSERV);
    appendPQExpBuffer(conn.errorMessage, "connection to server on socket \"%s\" failed: ", service);
  } else {
    let displayed_host: Ptr = null;
    let displayed_port: Ptr = null;
    // To which host and port were we actually connecting?
    if (pg_conn_host.at(conn.connhost, conn.whichhost).type === CHT_HOST_ADDRESS) {
      displayed_host = pg_conn_host.at(conn.connhost, conn.whichhost).hostaddr;
    } else {
      displayed_host = pg_conn_host.at(conn.connhost, conn.whichhost).host;
    }
    displayed_port = pg_conn_host.at(conn.connhost, conn.whichhost).port;
    if (displayed_port === null || displayed_port.$m.i8[displayed_port.$o] === 0 /* \x0 */) {
      displayed_port = $("5432");
    }
    // If the user did not supply an IP address using 'hostaddr', and
    // 'host' was missing or does not match our lookup, display the
    // looked-up IP address.
    if (pg_conn_host.at(conn.connhost, conn.whichhost).type !== CHT_HOST_ADDRESS && host_addr.$m.i8[host_addr.$o] !== 0 && strcmp(displayed_host, host_addr) !== 0) {
      appendPQExpBuffer(conn.errorMessage, "connection to server at \"%s\" (%s), port %s failed: ", displayed_host, host_addr, displayed_port);
    } else {
      appendPQExpBuffer(conn.errorMessage, "connection to server at \"%s\", port %s failed: ", displayed_host, displayed_port);
    }
  }
}

/**
 * connectFailureMessage -
 * create a friendly error message on connection failure,
 * using the given errno value.  Use this for error cases that
 * imply that there's no server there.
 */
export function connectFailureMessage(conn: PGconn, errorno: number): void {
  const sebuf = newBytes(256);
  appendPQExpBuffer(conn.errorMessage, "%s\n", pg_strerror_r(errorno, sebuf, 256));
  if (conn.raddr.ss_family === AF_UNIX) {
    libpq_append_conn_error(conn, "\tIs the server running locally and accepting connections on that socket?");
  } else {
    libpq_append_conn_error(conn, "\tIs the server running on that host and accepting TCP/IP connections?");
  }
}

/**
 * Should we use keepalives?  Returns 1 if yes, 0 if no, and -1 if
 * conn->keepalives is set to a value which is not parseable as an
 * integer.
 */
export function useKeepalives(conn: PGconn): number {
  const val = [0];
  if (conn.keepalives === null) {
    return 1;
  }
  if (!pqParseIntParam(conn.keepalives, val, conn, $("keepalives"))) {
    return -1;
  }
  return val[0] !== 0 ? 1 : 0;
}

/** Set the keepalive idle timer. */
export function setKeepalivesIdle(conn: PGconn): number {
  const idle = scalarBox("i32", 0);
  if (conn.keepalives_idle === null) {
    return 1;
  }
  if (!pqParseIntParam(conn.keepalives_idle, idle, conn, $("keepalives_idle"))) {
    return 0;
  }
  if (idle[0] < 0) {
    idle[0] = 0;
  }
  if (setsockopt(conn.sock, IPPROTO_TCP, PG_TCP_KEEPALIVE_IDLE, bytesOf(idle, "i32"), 4) < 0) {
    const sebuf = newBytes(256);
    libpq_append_conn_error(conn, "%s(%s) failed: %s", "setsockopt", "TCP_KEEPIDLE", pg_strerror_r(errno, sebuf, 256));
    return 0;
  }
  return 1;
}

/** Set the keepalive interval. */
export function setKeepalivesInterval(conn: PGconn): number {
  const interval = scalarBox("i32", 0);
  if (conn.keepalives_interval === null) {
    return 1;
  }
  if (!pqParseIntParam(conn.keepalives_interval, interval, conn, $("keepalives_interval"))) {
    return 0;
  }
  if (interval[0] < 0) {
    interval[0] = 0;
  }
  if (setsockopt(conn.sock, IPPROTO_TCP, TCP_KEEPINTVL, bytesOf(interval, "i32"), 4) < 0) {
    const sebuf = newBytes(256);
    libpq_append_conn_error(conn, "%s(%s) failed: %s", "setsockopt", "TCP_KEEPINTVL", pg_strerror_r(errno, sebuf, 256));
    return 0;
  }
  return 1;
}

/**
 * Set the count of lost keepalive packets that will trigger a connection
 * break.
 */
export function setKeepalivesCount(conn: PGconn): number {
  const count = scalarBox("i32", 0);
  if (conn.keepalives_count === null) {
    return 1;
  }
  if (!pqParseIntParam(conn.keepalives_count, count, conn, $("keepalives_count"))) {
    return 0;
  }
  if (count[0] < 0) {
    count[0] = 0;
  }
  if (setsockopt(conn.sock, IPPROTO_TCP, TCP_KEEPCNT, bytesOf(count, "i32"), 4) < 0) {
    const sebuf = newBytes(256);
    libpq_append_conn_error(conn, "%s(%s) failed: %s", "setsockopt", "TCP_KEEPCNT", pg_strerror_r(errno, sebuf, 256));
    return 0;
  }
  return 1;
}

// WIN32

// WIN32

/** Set the TCP user timeout. */
export function setTCPUserTimeout(conn: PGconn): number {
  const timeout = scalarBox("i32", 0);
  if (conn.pgtcp_user_timeout === null) {
    return 1;
  }
  if (!pqParseIntParam(conn.pgtcp_user_timeout, timeout, conn, $("tcp_user_timeout"))) {
    return 0;
  }
  if (timeout[0] < 0) {
    timeout[0] = 0;
  }
  if (setsockopt(conn.sock, IPPROTO_TCP, TCP_USER_TIMEOUT, bytesOf(timeout, "i32"), 4) < 0) {
    const sebuf = newBytes(256);
    libpq_append_conn_error(conn, "%s(%s) failed: %s", "setsockopt", "TCP_USER_TIMEOUT", pg_strerror_r(errno, sebuf, 256));
    return 0;
  }
  return 1;
}

/**
 * pqConnectDBStart -
 *   Begin the process of making a connection to the backend.
 *
 * Returns 1 if successful, 0 if not.
 */
export function pqConnectDBStart(conn: PGconn): number {
  connect_errReturn: {
    if (conn === null) {
      return 0;
    }
    if (!conn.options_valid) {
      break connect_errReturn;
    }
    // Check for bad linking to backend-internal versions of src/common
    // functions (see comments in link-canary.c for the reason we need this).
    // Nobody but developers should see this message, so we don't bother
    // translating it.
    if (!pg_link_canary_is_frontend()) {
      appendPQExpBufferStr(conn.errorMessage, $("libpq is incorrectly linked to backend functions\n"));
      break connect_errReturn;
    }
    // Ensure our buffers are empty
    conn.inStart = conn.inCursor = conn.inEnd = 0;
    conn.outCount = 0;
    // Set up to try to connect to the first host.  (Setting whichhost = -1 is
    // a bit of a cheat, but PQconnectPoll will advance it to 0 before
    // anything else looks at it.)
    //
    // Cancel requests are special though, they should only try one host and
    // address, and these fields have already been set up in PQcancelCreate,
    // so leave these fields alone for cancel requests.
    if (!conn.cancelRequest) {
      conn.whichhost = -1;
      conn.try_next_host = true;
      conn.try_next_addr = false;
    }
    conn.status = CONNECTION_NEEDED;
    // Also reset the target_server_type state if needed
    if (conn.target_server_type === SERVER_TYPE_PREFER_STANDBY_PASS2) {
      conn.target_server_type = SERVER_TYPE_PREFER_STANDBY;
    }
    // The code for processing CONNECTION_NEEDED state is in PQconnectPoll(),
    // so that it can easily be re-executed if needed again during the
    // asynchronous startup process.  However, we must run it once here,
    // because callers expect a success return from this routine to mean that
    // we are in PGRES_POLLING_WRITING connection state.
    if (PQconnectPoll(conn) === PGRES_POLLING_WRITING) {
      return 1;
    }
  }
  // If we managed to open a socket, close it immediately rather than
  // waiting till PQfinish.  (The application cannot have gotten the socket
  // from PQsocket yet, so this doesn't risk breaking anything.)
  pqDropConnection(conn, true);
  conn.status = CONNECTION_BAD;
  return 0;
}

/**
 *   pqConnectDBComplete
 *
 * Block and complete a connection.
 *
 * Returns 1 on success, 0 on failure.
 */
export function pqConnectDBComplete(conn: PGconn): number {
  let flag: PostgresPollingStatusType = PGRES_POLLING_WRITING;
  let end_time: pg_usec_time_t = -1n;
  const timeout = [0];
  let last_whichhost: number = -2; // certainly different from whichhost
  let last_whichaddr: number = -2; // certainly different from whichaddr
  if (conn === null || conn.status === CONNECTION_BAD) {
    return 0;
  }
  // Set up a time limit, if connect_timeout is greater than zero.
  if (conn.connect_timeout !== null) {
    if (!pqParseIntParam(conn.connect_timeout, timeout, conn, $("connect_timeout"))) {
      // mark the connection as bad to report the parsing failure
      conn.status = CONNECTION_BAD;
      return 0;
    }
  }
  for (;;) {
    let ret: number = 0;
    // (Re)start the connect_timeout timer if it's active and we are
    // considering a different host than we were last time through.  If
    // we've already succeeded, though, needn't recalculate.
    if (flag !== PGRES_POLLING_OK && timeout[0] > 0 && (conn.whichhost !== last_whichhost || conn.whichaddr !== last_whichaddr)) {
      end_time = BigInt.asIntN(64, PQgetCurrentTimeUSec() + BigInt.asIntN(64, BigInt(timeout[0]) * 1000000n));
      last_whichhost = conn.whichhost;
      last_whichaddr = conn.whichaddr;
    }
    // Wait, if necessary.  Note that the initial state (just after
    // PQconnectStart) is to wait for the socket to select for writing.
    switch (flag) {
      case PGRES_POLLING_OK:
        return 1; // success!
      case PGRES_POLLING_READING:
        ret = pqWaitTimed(1, 0, conn, end_time);
        if (ret === -1) {
          // hard failure, eg select() problem, aborts everything
          conn.status = CONNECTION_BAD;
          return 0;
        }
        break;
      case PGRES_POLLING_WRITING:
        ret = pqWaitTimed(0, 1, conn, end_time);
        if (ret === -1) {
          // hard failure, eg select() problem, aborts everything
          conn.status = CONNECTION_BAD;
          return 0;
        }
        break;
      default:
        // Just in case we failed to set it in PQconnectPoll
        conn.status = CONNECTION_BAD;
        return 0;
    }
    if (ret === 1) {
      // connect_timeout elapsed
      // Give up on current server/address, try the next one.
      conn.try_next_addr = true;
      conn.status = CONNECTION_NEEDED;
    }
    // Now try to advance the state machine.
    if (conn.cancelRequest) {
      flag = PQcancelPoll(conn as any as PGcancelConn);
    } else {
      flag = PQconnectPoll(conn);
    }
  }
}

/**
 *   PQconnectPoll
 *
 * Poll an asynchronous connection.
 *
 * Returns a PostgresPollingStatusType.
 * Before calling this function, use select(2) to determine when data
 * has arrived..
 *
 * You must call PQfinish whether or not this fails.
 *
 * This function and PQconnectStart are intended to allow connections to be
 * made without blocking the execution of your program on remote I/O. However,
 * there are a number of caveats:
 *
 *  o  If you call PQtrace, ensure that the stream object into which you trace
 *   will not block.
 *  o  If you do not supply an IP address for the remote host (i.e. you
 *   supply a host name instead) then PQconnectStart will block on
 *   getaddrinfo.  You will be fine if using Unix sockets (i.e. by
 *   supplying neither a host name nor a host address).
 *  o  If your backend wants to use Kerberos authentication then you must
 *   supply both a host name and a host address, otherwise this function
 *   may block on gethostname.
 */
export function PQconnectPoll(conn: PGconn): PostgresPollingStatusType {
  let reset_connection_state_machine: boolean = false;
  let need_new_connection: boolean = false;
  let res: PGresult = null;
  let sebuf: Ptr;
  let optval = scalarBox("i32", 0);
  error_return: {
    reset_connection_state_machine = false;
    need_new_connection = false;
    sebuf = newBytes(256);
    if (conn === null) {
      return PGRES_POLLING_FAILED;
    }
    // Get the new data
    switch (conn.status) {
      // We really shouldn't have been polled in these two cases, but we
      // can handle it.
      case CONNECTION_BAD:
        return PGRES_POLLING_FAILED;
      case CONNECTION_OK:
        return PGRES_POLLING_OK;
      // These are reading states
      case CONNECTION_AWAITING_RESPONSE:
      case CONNECTION_AUTH_OK:
      case CONNECTION_CHECK_WRITABLE:
      case CONNECTION_CONSUME:
      case CONNECTION_CHECK_STANDBY:
        {
          // Load waiting data
          const n: number = pqReadData(conn);
          if (n < 0) {
            break error_return;
          }
          if (n === 0) {
            return PGRES_POLLING_READING;
          }
          break;
        }
      // These are writing states, so we just proceed.
      case CONNECTION_STARTED:
      case CONNECTION_MADE:
        break;
      // Special cases: proceed without waiting.
      case CONNECTION_SSL_STARTUP:
      case CONNECTION_NEEDED:
      case CONNECTION_GSS_STARTUP:
      case CONNECTION_CHECK_TARGET:
      case CONNECTION_AUTHENTICATING:
        break;
      default:
        libpq_append_conn_error(conn, "invalid connection state, probably indicative of memory corruption");
        break error_return;
    }
    keep_going$again: for (;;) {
      // We will come back to here until there is
      // nothing left to do.
      // Time to advance to next address, or next host if no more addresses?
      if (conn.try_next_addr) {
        if (conn.whichaddr < conn.naddr) {
          conn.whichaddr++;
          reset_connection_state_machine = true;
        } else {
          conn.try_next_host = true;
        }
        conn.try_next_addr = false;
      }
      // Time to advance to next connhost[] entry?
      if (conn.try_next_host) {
        let ch: pg_conn_host = null;
        const addrlist = [null] as Arr<addrinfo>;
        const thisport = [0];
        let ret: number = 0;
        if (conn.whichhost + 1 < conn.nconnhost) {
          conn.whichhost++;
        } else {
          // Oops, no more hosts.
          //
          // If we are trying to connect in "prefer-standby" mode, then drop
          // the standby requirement and start over. Don't do this for
          // cancel requests though, since we are certain the list of
          // servers won't change as the target_server_type option is not
          // applicable to those connections.
          //
          // Otherwise, an appropriate error message is already set up, so
          // we just need to set the right status.
          if (conn.target_server_type === SERVER_TYPE_PREFER_STANDBY && conn.nconnhost > 0 && !conn.cancelRequest) {
            conn.target_server_type = SERVER_TYPE_PREFER_STANDBY_PASS2;
            conn.whichhost = 0;
          } else {
            break error_return;
          }
        }
        // Drop any address info for previous host
        release_conn_addrinfo(conn);
        // Look up info for the new host.  On failure, log the problem in
        // conn->errorMessage, then loop around to try the next host.  (Note
        // we don't clear try_next_host until we've succeeded.)
        ch = pg_conn_host.at(conn.connhost, conn.whichhost);
        const hint = new addrinfo();
        // Initialize hint structure
        hint.ai_socktype = SOCK_STREAM;
        hint.ai_family = AF_UNSPEC;
        // Figure out the port number we're going to use.
        if (ch.port === null || ch.port.$i8(0) === 0 /* \x0 */) {
          thisport[0] = DEF_PGPORT;
        } else {
          if (!pqParseIntParam(ch.port, thisport, conn, $("port"))) {
            break error_return;
          }
          if (thisport[0] < 1 || thisport[0] > 65535) {
            libpq_append_conn_error(conn, "invalid port number: \"%s\"", ch.port);
            continue keep_going$again;
          }
        }
        const portstr = newBytes(1024);
        pg_snprintf(portstr, 1024, "%d", thisport[0]);
        // Use pg_getaddrinfo_all() to resolve the address
        switch (ch.type) {
          case CHT_HOST_NAME:
            ret = pg_getaddrinfo_all(ch.host, portstr, hint, addrlist);
            if (ret !== 0 || addrlist[0] === null) {
              libpq_append_conn_error(conn, "could not translate host name \"%s\" to address: %s", ch.host, gai_strerror(ret));
              continue keep_going$again;
            }
            break;
          case CHT_HOST_ADDRESS:
            hint.ai_flags = AI_NUMERICHOST;
            ret = pg_getaddrinfo_all(ch.hostaddr, portstr, hint, addrlist);
            if (ret !== 0 || addrlist[0] === null) {
              libpq_append_conn_error(conn, "could not parse network address \"%s\": %s", ch.hostaddr, gai_strerror(ret));
              continue keep_going$again;
            }
            break;
          case CHT_UNIX_SOCKET:
            hint.ai_family = AF_UNIX;
            pg_snprintf(portstr, 1024, "%s/.s.PGSQL.%d", ch.host, thisport[0]);
            if (strlen(portstr) >= UNIXSOCK_PATH_BUFLEN) {
              libpq_append_conn_error(conn, "Unix-domain socket path \"%s\" is too long (maximum %zu bytes)", portstr, UNIXSOCK_PATH_BUFLEN - 1);
              continue keep_going$again;
            }
            // NULL hostname tells pg_getaddrinfo_all to parse the service
            // name as a Unix-domain socket path.
            ret = pg_getaddrinfo_all(null, portstr, hint, addrlist);
            if (ret !== 0 || addrlist[0] === null) {
              libpq_append_conn_error(conn, "could not translate Unix-domain socket path \"%s\" to address: %s", portstr, gai_strerror(ret));
              continue keep_going$again;
            }
            break;
        }
        // Store a copy of the addrlist in private memory so we can perform
        // randomization for load balancing.
        ret = store_conn_addrinfo(conn, addrlist[0]);
        pg_freeaddrinfo_all(hint.ai_family, addrlist[0]);
        if (ret) {
          break error_return;
        }
        // message already logged
        // If random load balancing is enabled we shuffle the addresses.
        if (conn.load_balance_type === LOAD_BALANCE_RANDOM) {
          // This is the "inside-out" variant of the Fisher-Yates shuffle
          // algorithm. Notionally, we append each new value to the array
          // and then swap it with a randomly-chosen array element (possibly
          // including itself, else we fail to generate permutations with
          // the last integer last).  The swap step can be optimized by
          // combining it with the insertion.
          //
          // We don't need to initialize conn->prng_state here, because that
          // already happened in pqConnectOptions2.
          for (let i: number = 1; i < conn.naddr; i++) {
            const j: number = Number(BigInt.asIntN(32, pg_prng_uint64_range(conn.prng_state, 0n, BigInt.asUintN(64, BigInt(i)))));
            const temp = AddrInfo.at(conn.addr, j).$clone();
            AddrInfo.at(conn.addr, j).$set(AddrInfo.at(conn.addr, i));
            AddrInfo.at(conn.addr, i).$set(temp);
          }
        }
        reset_connection_state_machine = true;
        conn.try_next_host = false;
      }
      // Reset connection state machine?
      if (reset_connection_state_machine) {
        // (Re) initialize our connection control variables for a set of
        // connection attempts to a single server address.  These variables
        // must persist across individual connection attempts, but we must
        // reset them when we start to consider a new server.
        conn.pversion = conn.max_pversion;
        conn.send_appname = true;
        conn.failed_enc_methods = 0;
        conn.current_enc_method = 0;
        conn.allowed_enc_methods = 0;
        reset_connection_state_machine = false;
        need_new_connection = true;
      }
      // Force a new connection (perhaps to the same server as before)?
      if (need_new_connection) {
        // Drop any existing connection
        pqDropConnection(conn, true);
        // Reset all state obtained from old server
        pqDropServerData(conn);
        // Drop any PGresult we might have, too
        conn.asyncStatus = PGASYNC_IDLE;
        conn.xactStatus = PQTRANS_IDLE;
        conn.pipelineStatus = PQ_PIPELINE_OFF;
        pqClearAsyncResult(conn);
        // Reset conn->status to put the state machine in the right state
        conn.status = CONNECTION_NEEDED;
        need_new_connection = false;
      }
      // Decide what to do next, if server rejects SSL or GSS negotiation, but
      // the connection is still valid.  If there are no options left, error out
      // with 'msg'.
      // Decide what to do next, if connection fails.  If there are no options
      // left, return with an error.  The error message has already been written
      // to the connection's error buffer.
      // Now try to advance the state machine for this connection
      switch (conn.status) {
        case CONNECTION_NEEDED:
          {
            {
              // Try to initiate a connection to one of the addresses
              // returned by pg_getaddrinfo_all().  conn->whichaddr is the
              // next one to try.
              //
              // The extra level of braces here is historical.  It's not
              // worth reindenting this whole switch case to remove 'em.
              let sock_type: number = 0;
              let addr_cur: AddrInfo = null;
              // Advance to next possible host, if we've tried all of
              // the addresses for the current host.
              if (conn.whichaddr === conn.naddr) {
                conn.try_next_host = true;
                continue keep_going$again;
              }
              addr_cur = AddrInfo.at(conn.addr, conn.whichaddr);
              // Remember current address for possible use later
              memcpy(conn.raddr, addr_cur.addr, sizeof(SockAddr));
              // Choose the encryption method to try first.  Do this
              // before establishing the connection, so that if none of
              // the modes allowed by the connections options are
              // available, we can error out before establishing the
              // connection.
              if (!init_allowed_encryption_methods(conn)) {
                break error_return;
              }
              // Set connip, too.  Note we purposely ignore strdup
              // failure; not a big problem if it fails.
              if (conn.connip !== null) {
                free(conn.connip);
                conn.connip = null;
              }
              const host_addr = newBytes(1025);
              getHostaddr(conn, host_addr, NI_MAXHOST);
              if (host_addr.$m.i8[host_addr.$o]) {
                conn.connip = strdup(host_addr);
              }
              // Try to create the socket
              sock_type = SOCK_STREAM;
              // Atomically mark close-on-exec, if possible on this
              // platform, so that there isn't a window where a
              // subprogram executed by another thread inherits the
              // socket.  See fallback code below.
              sock_type |= SOCK_CLOEXEC;
              // We might as well skip a system call for nonblocking
              // mode too, if we can.
              sock_type |= SOCK_NONBLOCK;
              conn.sock = socket(addr_cur.family, sock_type, 0);
              if (conn.sock === PGINVALID_SOCKET) {
                const errorno: number = errno;
                // Silently ignore socket() failure if we have more
                // addresses to try; this reduces useless chatter in
                // cases where the address list includes both IPv4 and
                // IPv6 but kernel only accepts one family.
                if (conn.whichaddr < conn.naddr || conn.whichhost + 1 < conn.nconnhost) {
                  conn.try_next_addr = true;
                  continue keep_going$again;
                }
                emitHostIdentityInfo(conn, host_addr);
                libpq_append_conn_error(conn, "could not create socket: %s", pg_strerror_r(errorno, sebuf, 256));
                break error_return;
              }
              // Once we've identified a target address, all errors
              // except the preceding socket()-failure case should be
              // prefixed with host-identity information.  (If the
              // connection succeeds, the contents of conn->errorMessage
              // won't matter, so this is harmless.)
              emitHostIdentityInfo(conn, host_addr);
              // Select socket options: no delay of outgoing data for
              // TCP sockets, nonblock mode, close-on-exec.  Try the
              // next address if any of this fails.
              if (addr_cur.family !== AF_UNIX) {
                if (connectNoDelay(conn) === 0) {
                  // error message already created
                  conn.try_next_addr = true;
                  continue keep_going$again;
                }
              }
              if (addr_cur.family !== AF_UNIX) {
                const on = scalarBox("i32", 1);
                const usekeepalives: number = useKeepalives(conn);
                let err: number = 0;
                if (usekeepalives < 0) {
                  // error is already reported
                  err = 1;
                } else if (usekeepalives === 0) {
                  // Do nothing
                } else if (setsockopt(conn.sock, SOL_SOCKET, SO_KEEPALIVE, bytesOf(on, "i32"), 4) < 0) {
                  libpq_append_conn_error(conn, "%s(%s) failed: %s", "setsockopt", "SO_KEEPALIVE", pg_strerror_r(errno, sebuf, 256));
                  err = 1;
                } else if (setKeepalivesIdle(conn) === 0 || setKeepalivesInterval(conn) === 0 || setKeepalivesCount(conn) === 0) {
                  err = 1;
                // WIN32
                // WIN32
                } else if (setTCPUserTimeout(conn) === 0) {
                  err = 1;
                }
                if (err) {
                  conn.try_next_addr = true;
                  continue keep_going$again;
                }
              }
              // We have three methods of blocking SIGPIPE during
              // send() calls to this socket:
              //
              // - setsockopt(sock, SO_NOSIGPIPE)
              // - send(sock, ..., MSG_NOSIGNAL)
              // - setting the signal mask to SIG_IGN during send()
              //
              // The third method requires three syscalls per send,
              // so we prefer either of the first two, but they are
              // less portable.  The state is tracked in the following
              // members of PGconn:
              //
              // conn->sigpipe_so    - we have set up SO_NOSIGPIPE
              // conn->sigpipe_flag  - we're specifying MSG_NOSIGNAL
              //
              // If we can use SO_NOSIGPIPE, then set sigpipe_so here
              // and we're done.  Otherwise, set sigpipe_flag so that
              // we will try MSG_NOSIGNAL on sends.  If we get an error
              // with MSG_NOSIGNAL, we'll clear that flag and revert to
              // signal masking.
              conn.sigpipe_so = false;
              conn.sigpipe_flag = true;
              // MSG_NOSIGNAL
              // SO_NOSIGPIPE
              // Start/make connection.  This should not block, since we
              // are in nonblock mode.  If it does, well, too bad.
              if (connect(conn.sock, struct(__CONST_SOCKADDR_ARG, { __sockaddr__: sockaddr.of(addr_cur.addr) }), addr_cur.addr.salen) < 0) {
                if (errno === EINPROGRESS || errno === EINTR) {
                  // This is fine - we're in non-blocking mode, and
                  // the connection is in progress.  Tell caller to
                  // wait for write-ready on socket.
                  conn.status = CONNECTION_STARTED;
                  return PGRES_POLLING_WRITING;
                }
                // otherwise, trouble
              } else {
                // Hm, we're connected already --- seems the "nonblock
                // connection" wasn't.  Advance the state machine and
                // go do the next stuff.
                conn.status = CONNECTION_STARTED;
                continue keep_going$again;
              }
              // This connection failed.  Add the error report to
              // conn->errorMessage, then try the next address if any.
              connectFailureMessage(conn, errno);
              conn.try_next_addr = true;
              continue keep_going$again;
            }
          }
        case CONNECTION_STARTED:
          {
            const optlen = [4];
            // Write ready, since we've made it here, so the connection
            // has been made ... or has failed.
            // Now check (using getsockopt) that there is not an error
            // state waiting for us on the socket.
            if (getsockopt(conn.sock, SOL_SOCKET, SO_ERROR, bytesOf(optval, "i32"), optlen) === -1) {
              libpq_append_conn_error(conn, "could not get socket error status: %s", pg_strerror_r(errno, sebuf, 256));
              break error_return;
            } else if (optval[0] !== 0) {
              // When using a nonblocking connect, we will typically see
              // connect failures at this point, so provide a friendly
              // error message.
              connectFailureMessage(conn, optval[0]);
              // Try the next address if any, just as in the case where
              // connect() returned failure immediately.
              conn.try_next_addr = true;
              continue keep_going$again;
            }
            // Fill in the client address
            conn.laddr.salen = 128;
            if (getsockname(conn.sock, struct(__SOCKADDR_ARG, { __sockaddr__: sockaddr.of(conn.laddr) }), refAt(conn.laddr, 128, "u32")) < 0) {
              libpq_append_conn_error(conn, "could not get client address from socket: %s", pg_strerror_r(errno, sebuf, 256));
              break error_return;
            }
            // Implement requirepeer check, if requested and it's a
            // Unix-domain socket.
            if (conn.requirepeer !== null && conn.requirepeer.$i8(0) !== 0 && conn.raddr.ss_family === AF_UNIX) {
              let remote_username: Ptr = null;
              const uid = [0];
              const gid = [0];
              set_errno(0);
              if (getpeereid(conn.sock, uid, gid) !== 0) {
                // Provide special error message if getpeereid is a
                // stub
                if (errno === ENOSYS) {
                  libpq_append_conn_error(conn, "requirepeer parameter is not supported on this platform");
                } else {
                  libpq_append_conn_error(conn, "could not get peer credentials: %s", pg_strerror_r(errno, sebuf, 256));
                }
                break error_return;
              }
              remote_username = pg_fe_getusername(uid[0], conn.errorMessage);
              if (remote_username === null) {
                break error_return;
              }
              // message already logged
              if (strcmp(remote_username, conn.requirepeer) !== 0) {
                libpq_append_conn_error(conn, "requirepeer specifies \"%s\", but actual peer user name is \"%s\"", conn.requirepeer, remote_username);
                free(remote_username);
                break error_return;
              }
              free(remote_username);
              // WIN32
              // WIN32
            }
            // Make sure we can write before advancing to next step.
            conn.status = CONNECTION_MADE;
            return PGRES_POLLING_WRITING;
          }
        case CONNECTION_MADE:
          {
            let startpacket: Ptr = null;
            const packetlen = [0];
            // If SSL is enabled, start the SSL negotiation. We will come
            // back here after SSL encryption has been established, with
            // ssl_in_use set.
            if (conn.current_enc_method === ENC_SSL && !conn.ssl_in_use) {
              // If traditional postgres SSL negotiation is used, send
              // the SSL request.  In direct negotiation, jump straight
              // into the SSL handshake.
              if (conn.sslnegotiation.$i8(0) === 112 /* 'p' */) {
                const pv = scalarBox("u32", 0);
                // Send the SSL request packet.
                //
                // Theoretically, this could block, but it really
                // shouldn't since we only got here if the socket is
                // write-ready.
                pv[0] = pg_bswap32(80877103);
                if (pqPacketSend(conn, 0, typed(pv, "u32"), 4) !== STATUS_OK) {
                  libpq_append_conn_error(conn, "could not send SSL negotiation packet: %s", pg_strerror_r(errno, sebuf, 256));
                  break error_return;
                }
                // Ok, wait for response
                conn.status = CONNECTION_SSL_STARTUP;
                return PGRES_POLLING_READING;
              } else {
                conn.status = CONNECTION_SSL_STARTUP;
                return PGRES_POLLING_WRITING;
              }
            }
            // USE_SSL
            // For cancel requests this is as far as we need to go in the
            // connection establishment. Now we can actually send our
            // cancellation request.
            if (conn.cancelRequest) {
              if (PQsendCancelRequest(conn) !== STATUS_OK) {
                libpq_append_conn_error(conn, "could not send cancel packet: %s", pg_strerror_r(errno, sebuf, 256));
                break error_return;
              }
              conn.status = CONNECTION_AWAITING_RESPONSE;
              return PGRES_POLLING_READING;
            }
            // We have now established encryption, or we are happy to
            // proceed without.
            // Build the startup packet.
            startpacket = pqBuildStartupPacket3(conn, packetlen, firstOf(EnvironmentOptions));
            if (startpacket === null) {
              libpq_append_conn_error(conn, "out of memory");
              break error_return;
            }
            // Send the startup packet.
            //
            // Theoretically, this could block, but it really shouldn't
            // since we only got here if the socket is write-ready.
            if (pqPacketSend(conn, 0, startpacket, packetlen[0]) !== STATUS_OK) {
              libpq_append_conn_error(conn, "could not send startup packet: %s", pg_strerror_r(errno, sebuf, 256));
              free(startpacket);
              break error_return;
            }
            free(startpacket);
            conn.status = CONNECTION_AWAITING_RESPONSE;
            return PGRES_POLLING_READING;
          }
        // Handle SSL negotiation: wait for postmaster messages and
        // respond as necessary.
        case CONNECTION_SSL_STARTUP:
          {
            let pollres: PostgresPollingStatusType = 0;
            // On first time through with traditional SSL negotiation, get
            // the postmaster's response to our SSLRequest packet. With
            // sslnegotiation='direct', go straight to initiating SSL.
            if (!conn.ssl_in_use && conn.sslnegotiation.$i8(0) === 112 /* 'p' */) {
              // We use pqReadData here since it has the logic to
              // distinguish no-data-yet from connection closure. Since
              // conn->ssl isn't set, a plain recv() will occur.
              const SSLok = byteBox(0);
              let rdresult: number = 0;
              rdresult = pqReadData(conn);
              if (rdresult < 0) {
                // errorMessage is already filled in
                break error_return;
              }
              if (rdresult === 0) {
                // caller failed to wait for data
                return PGRES_POLLING_READING;
              }
              if (pqGetc(SSLok, conn) < 0) {
                // should not happen really
                return PGRES_POLLING_READING;
              }
              if (SSLok.$m.i8[SSLok.$o] === 83 /* 'S' */) {
                if (conn.Pfdebug) {
                  pqTraceOutputCharResponse(conn, $("SSLResponse"), SSLok.$m.i8[SSLok.$o]);
                }
                // mark byte consumed
                conn.inStart = conn.inCursor;
              } else if (SSLok.$m.i8[SSLok.$o] === 78 /* 'N' */) {
                if (conn.Pfdebug) {
                  pqTraceOutputCharResponse(conn, $("SSLResponse"), SSLok.$m.i8[SSLok.$o]);
                }
                // mark byte consumed
                conn.inStart = conn.inCursor;
                // The connection is still valid, so if it's OK to
                // continue without SSL, we can proceed using this
                // connection.  Otherwise return with an error.
                switch (encryption_negotiation_failed(conn)) {
                  case 0:
                    libpq_append_conn_error(conn, "server does not support SSL, but SSL was required");
                    break error_return;
                  case 1:
                    conn.status = CONNECTION_MADE;
                    return PGRES_POLLING_WRITING;
                  case 2:
                    need_new_connection = true;
                    continue keep_going$again;
                }
              } else if (SSLok.$m.i8[SSLok.$o] === 69 /* 'E' */) {
                // Server failure of some sort, such as failure to
                // fork a backend process.  Don't bother retrieving
                // the error message; we should not trust it as the
                // server has not been authenticated yet.
                libpq_append_conn_error(conn, "server sent an error response during SSL exchange");
                break error_return;
              } else {
                libpq_append_conn_error(conn, "received invalid response to SSL negotiation: %c", SSLok.$m.i8[SSLok.$o]);
                break error_return;
              }
            }
            // Begin or continue the SSL negotiation process.
            pollres = pqsecure_open_client(conn);
            if (pollres === PGRES_POLLING_OK) {
              // At this point we should have no data already buffered.
              // If we do, it was received before we performed the SSL
              // handshake, so it wasn't encrypted and indeed may have
              // been injected by a man-in-the-middle.
              if (conn.inCursor !== conn.inEnd) {
                libpq_append_conn_error(conn, "received unencrypted data after SSL response");
                break error_return;
              }
              // SSL handshake done, ready to send startup packet
              conn.status = CONNECTION_MADE;
              return PGRES_POLLING_WRITING;
            }
            if (pollres === PGRES_POLLING_FAILED) {
              // SSL handshake failed.  We will retry with a plaintext
              // connection, if permitted by sslmode.
              if (connection_failed(conn)) {
                need_new_connection = true;
                continue keep_going$again;
              } else {
                break error_return;
              }
            }
            // Else, return POLLING_READING or POLLING_WRITING status
            return pollres;
            // !USE_SSL
            // USE_SSL
          }
        case CONNECTION_GSS_STARTUP:
          {
            // !ENABLE_GSS
            // unreachable
            break error_return;
            // ENABLE_GSS
          }
        // Handle authentication exchange: wait for postmaster messages
        // and respond as necessary.
        case CONNECTION_AWAITING_RESPONSE:
          {
            const beresp = byteBox(0);
            const msgLength = [0];
            let avail: number = 0;
            const areq = scalarBox("u32", 0);
            let res: number = 0;
            const async = [false];
            // Scan the message from current point (note that if we find
            // the message is incomplete, we will return without advancing
            // inStart, and resume here next time).
            conn.inCursor = conn.inStart;
            // Read type byte
            if (pqGetc(beresp, conn)) {
              // We'll come back when there is more data
              return PGRES_POLLING_READING;
            }
            // Validate message type: we expect only an authentication
            // request, NegotiateProtocolVersion, or an error here.
            // Anything else probably means it's not Postgres on the other
            // end at all.
            if (beresp.$m.i8[beresp.$o] !== PqMsg_AuthenticationRequest && beresp.$m.i8[beresp.$o] !== PqMsg_ErrorResponse && beresp.$m.i8[beresp.$o] !== PqMsg_NegotiateProtocolVersion) {
              libpq_append_conn_error(conn, "expected authentication request from server, but received %c", beresp.$m.i8[beresp.$o]);
              break error_return;
            }
            // Read message length word
            if (pqGetInt(msgLength, 4, conn)) {
              // We'll come back when there is more data
              return PGRES_POLLING_READING;
            }
            // Try to validate message length before using it.
            //
            // Authentication requests can't be very large, although GSS
            // auth requests may not be that small.  Same for
            // NegotiateProtocolVersion.
            //
            // Errors can be a little larger, but not huge.  If we see a
            // large apparent length in an error, it means we're really
            // talking to a pre-3.0-protocol server; cope.  (Before
            // version 14, the server also used the old protocol for
            // errors that happened before processing the startup packet.)
            if (beresp.$m.i8[beresp.$o] === PqMsg_AuthenticationRequest && (msgLength[0] < 8 || msgLength[0] > 2000)) {
              libpq_append_conn_error(conn, "received invalid authentication request");
              break error_return;
            }
            if (beresp.$m.i8[beresp.$o] === PqMsg_NegotiateProtocolVersion && (msgLength[0] < 8 || msgLength[0] > 2000)) {
              libpq_append_conn_error(conn, "received invalid protocol negotiation message");
              break error_return;
            }
            if (beresp.$m.i8[beresp.$o] === PqMsg_ErrorResponse && (msgLength[0] < 8 || msgLength[0] > MAX_ERRLEN)) {
              // Handle error from a pre-3.0 server
              conn.inCursor = conn.inStart + 1; // reread data
              if (pqGets_append(conn.errorMessage, conn)) {
                // We may not have authenticated the server yet, so
                // don't let the buffer grow forever.
                avail = conn.inEnd - conn.inCursor;
                if (avail > MAX_ERRLEN) {
                  libpq_append_conn_error(conn, "received invalid error message");
                  break error_return;
                }
                // We'll come back when there is more data
                return PGRES_POLLING_READING;
              }
              // OK, we read the message; mark data consumed
              pqParseDone(conn, conn.inCursor);
              // Before 7.2, the postmaster didn't always end its
              // messages with a newline, so add one if needed to
              // conform to libpq conventions.
              if (conn.errorMessage.len === 0 || conn.errorMessage.data.$i8(conn.errorMessage.len - 1) !== 10 /* \xa */) {
                appendPQExpBufferChar(conn.errorMessage, 10 /* \xa */);
              }
              break error_return;
            }
            // Can't process if message body isn't all here yet.
            //
            // After this check passes, any further EOF during parsing
            // implies that the server sent a bad/truncated message.
            // Reading more bytes won't help in that case, so don't return
            // PGRES_POLLING_READING after this point.
            msgLength[0] -= 4;
            avail = conn.inEnd - conn.inCursor;
            if (avail < msgLength[0]) {
              // Before returning, try to enlarge the input buffer if
              // needed to hold the whole message; see notes in
              // pqParseInput3.
              if (pqCheckInBufferSpace(conn.inCursor + msgLength[0], conn)) {
                break error_return;
              }
              // We'll come back when there is more data
              return PGRES_POLLING_READING;
            }
            // Handle errors.
            if (beresp.$m.i8[beresp.$o] === PqMsg_ErrorResponse) {
              if (pqGetErrorNotice3(conn, true)) {
                libpq_append_conn_error(conn, "received invalid error message");
                break error_return;
              }
              // OK, we read the message; mark data consumed
              pqParseDone(conn, conn.inCursor);
              // If error is "cannot connect now", try the next host if
              // any (but we don't want to consider additional addresses
              // for this host, nor is there much point in changing SSL
              // or GSS mode).  This is helpful when dealing with
              // standby servers that might not be in hot-standby state.
              if (strcmp(conn.last_sqlstate, $("57P03")) === 0) {
                conn.try_next_host = true;
                continue keep_going$again;
              }
              // Check to see if we should mention pgpassfile
              pgpassfileWarning(conn);
              if (connection_failed(conn)) {
                need_new_connection = true;
                continue keep_going$again;
              } else {
                break error_return;
              }
            // Handle NegotiateProtocolVersion
            } else if (beresp.$m.i8[beresp.$o] === PqMsg_NegotiateProtocolVersion) {
              if (conn.pversion_negotiated) {
                libpq_append_conn_error(conn, "received duplicate protocol negotiation message");
                break error_return;
              }
              if (pqGetNegotiateProtocolVersion3(conn)) {
                // pqGetNegotiateProtocolVersion3 set error already
                break error_return;
              }
              conn.pversion_negotiated = true;
              // OK, we read the message; mark data consumed
              pqParseDone(conn, conn.inCursor);
              continue keep_going$again;
            }
            // It is an authentication request.
            conn.auth_req_received = true;
            // Get the type of request.
            if (pqGetInt(recast(areq, "i32"), 4, conn)) {
              // can't happen because we checked the length already
              libpq_append_conn_error(conn, "received invalid authentication request");
              break error_return;
            }
            msgLength[0] -= 4;
            // Process the rest of the authentication request message, and
            // respond to it if necessary.
            //
            // Note that conn->pghost must be non-NULL if we are going to
            // avoid the Kerberos code doing a hostname look-up.
            res = pg_fe_sendauth(areq[0], msgLength[0], conn, async);
            if (async[0] && res === STATUS_OK) {
              // We'll come back later once we're ready to respond.
              // Don't consume the request yet.
              conn.status = CONNECTION_AUTHENTICATING;
              continue keep_going$again;
            }
            // OK, we have processed the message; mark data consumed.  We
            // don't call pqParseDone here because we already traced this
            // message inside pg_fe_sendauth.
            conn.inStart = conn.inCursor;
            if (res !== STATUS_OK) {
              // OAuth connections may perform two-step discovery, where
              // the first connection is a dummy.
              if (conn.sasl === pg_oauth_mech && conn.oauth_want_retry) {
                need_new_connection = true;
                continue keep_going$again;
              }
              break error_return;
            }
            // Just make sure that any data sent by pg_fe_sendauth is
            // flushed out.  Although this theoretically could block, it
            // really shouldn't since we don't send large auth responses.
            if (pqFlush(conn)) {
              break error_return;
            }
            if (areq[0] === AUTH_REQ_OK) {
              // We are done with authentication exchange
              conn.status = CONNECTION_AUTH_OK;
              // Set asyncStatus so that PQgetResult will think that
              // what comes back next is the result of a query.  See
              // below.
              conn.asyncStatus = PGASYNC_BUSY;
            }
            // Look to see if we have more data yet.
            continue keep_going$again;
          }
        case CONNECTION_AUTHENTICATING:
          {
            let status: PostgresPollingStatusType = 0;
            if (conn.async_auth === null || conn.cleanup_async_auth === null) {
              // programmer error; should not happen
              libpq_append_conn_error(conn, "internal error: async authentication has no handler");
              break error_return;
            }
            // Drive some external authentication work.
            status = conn.async_auth(conn);
            if (status === PGRES_POLLING_FAILED) {
              break error_return;
            }
            if (status === PGRES_POLLING_OK) {
              // Done. Tear down the async implementation.
              conn.cleanup_async_auth(conn);
              conn.cleanup_async_auth = null;
              // Cleanup must unset altsock, both as an indication that
              // it's been released, and to stop pqSocketCheck from
              // looking at the wrong socket after async auth is done.
              if (conn.altsock !== PGINVALID_SOCKET) {
                libpq_append_conn_error(conn, "internal error: async cleanup did not release polling socket");
                break error_return;
              }
              // Reenter the authentication exchange with the server. We
              // didn't consume the message that started external
              // authentication, so it'll be reprocessed as if we just
              // received it.
              conn.status = CONNECTION_AWAITING_RESPONSE;
              continue keep_going$again;
            }
            // Caller needs to poll some more. conn->async_auth() should
            // have assigned an altsock to poll on.
            if (conn.altsock === PGINVALID_SOCKET) {
              libpq_append_conn_error(conn, "internal error: async authentication did not set a socket for polling");
              break error_return;
            }
            return status;
          }
        case CONNECTION_AUTH_OK:
          {
            // Now we expect to hear from the backend. A ReadyForQuery
            // message indicates that startup is successful, but we might
            // also get an Error message indicating failure. (Notice
            // messages indicating nonfatal warnings are also allowed by
            // the protocol, as are ParameterStatus and BackendKeyData
            // messages.) Easiest way to handle this is to let
            // PQgetResult() read the messages. We just have to fake it
            // out about the state of the connection, by setting
            // asyncStatus = PGASYNC_BUSY (done above).
            if (PQisBusy(conn)) {
              return PGRES_POLLING_READING;
            }
            res = PQgetResult(conn);
            // NULL return indicating we have gone to IDLE state is
            // expected
            if (res) {
              if (res.resultStatus !== PGRES_FATAL_ERROR) {
                libpq_append_conn_error(conn, "unexpected message from server during startup");
              } else if (conn.send_appname && (conn.appname !== null || conn.fbappname !== null)) {
                // If we tried to send application_name, check to see
                // if the error is about that --- pre-9.0 servers will
                // reject it at this stage of the process.  If so,
                // close the connection and retry without sending
                // application_name.  We could possibly get a false
                // SQLSTATE match here and retry uselessly, but there
                // seems no great harm in that; we'll just get the
                // same error again if it's unrelated.
                let sqlstate: Ptr = null;
                sqlstate = PQresultErrorField(res, PG_DIAG_SQLSTATE);
                if (sqlstate !== null && strcmp(sqlstate, $("42704")) === 0) {
                  PQclear(res);
                  conn.send_appname = false;
                  need_new_connection = true;
                  continue keep_going$again;
                }
              }
              // if the resultStatus is FATAL, then conn->errorMessage
              // already has a copy of the error; needn't copy it back.
              // But add a newline if it's not there already, since
              // postmaster error messages may not have one.
              if (conn.errorMessage.len <= 0 || conn.errorMessage.data.$i8(conn.errorMessage.len - 1) !== 10 /* \xa */) {
                appendPQExpBufferChar(conn.errorMessage, 10 /* \xa */);
              }
              PQclear(res);
              break error_return;
            }
            // Almost there now ...
            conn.status = CONNECTION_CHECK_TARGET;
            continue keep_going$again;
          }
        case CONNECTION_CHECK_TARGET:
          {
            // If a read-write, read-only, primary, or standby connection
            // is required, see if we have one.
            if (conn.target_server_type === SERVER_TYPE_READ_WRITE || conn.target_server_type === SERVER_TYPE_READ_ONLY) {
              let read_only_server: boolean = false;
              // If the server didn't report
              // "default_transaction_read_only" or "in_hot_standby" at
              // startup, we must determine its state by sending the
              // query "SHOW transaction_read_only".  This GUC exists in
              // all server versions that support 3.0 protocol.
              if (conn.default_transaction_read_only === PG_BOOL_UNKNOWN || conn.in_hot_standby === PG_BOOL_UNKNOWN) {
                // We use PQsendQueryContinue so that
                // conn->errorMessage does not get cleared.  We need
                // to preserve any error messages related to previous
                // hosts we have tried and failed to connect to.
                conn.status = CONNECTION_OK;
                if (PQsendQueryContinue(conn, $("SHOW transaction_read_only")) === 0) {
                  break error_return;
                }
                // We'll return to this state when we have the answer
                conn.status = CONNECTION_CHECK_WRITABLE;
                return PGRES_POLLING_READING;
              }
              // OK, we can make the test
              read_only_server = conn.default_transaction_read_only === PG_BOOL_YES || conn.in_hot_standby === PG_BOOL_YES;
              if (conn.target_server_type === SERVER_TYPE_READ_WRITE ? read_only_server : !read_only_server) {
                // Wrong server state, reject and try the next host
                if (conn.target_server_type === SERVER_TYPE_READ_WRITE) {
                  libpq_append_conn_error(conn, "session is read-only");
                } else {
                  libpq_append_conn_error(conn, "session is not read-only");
                }
                // Close connection politely.
                conn.status = CONNECTION_OK;
                sendTerminateConn(conn);
                // Try next host if any, but we don't want to consider
                // additional addresses for this host.
                conn.try_next_host = true;
                continue keep_going$again;
              }
            } else if (conn.target_server_type === SERVER_TYPE_PRIMARY || conn.target_server_type === SERVER_TYPE_STANDBY || conn.target_server_type === SERVER_TYPE_PREFER_STANDBY) {
              // If the server didn't report "in_hot_standby" at
              // startup, we must determine its state by sending the
              // query "SELECT pg_catalog.pg_is_in_recovery()".  Servers
              // before 9.0 don't have that function, but by the same
              // token they don't have any standby mode, so we may just
              // assume the result.
              if (conn.sversion < 90000) {
                conn.in_hot_standby = PG_BOOL_NO;
              }
              if (conn.in_hot_standby === PG_BOOL_UNKNOWN) {
                // We use PQsendQueryContinue so that
                // conn->errorMessage does not get cleared.  We need
                // to preserve any error messages related to previous
                // hosts we have tried and failed to connect to.
                conn.status = CONNECTION_OK;
                if (PQsendQueryContinue(conn, $("SELECT pg_catalog.pg_is_in_recovery()")) === 0) {
                  break error_return;
                }
                // We'll return to this state when we have the answer
                conn.status = CONNECTION_CHECK_STANDBY;
                return PGRES_POLLING_READING;
              }
              // OK, we can make the test
              if (conn.target_server_type === SERVER_TYPE_PRIMARY ? conn.in_hot_standby === PG_BOOL_YES : conn.in_hot_standby === PG_BOOL_NO) {
                // Wrong server state, reject and try the next host
                if (conn.target_server_type === SERVER_TYPE_PRIMARY) {
                  libpq_append_conn_error(conn, "server is in hot standby mode");
                } else {
                  libpq_append_conn_error(conn, "server is not in hot standby mode");
                }
                // Close connection politely.
                conn.status = CONNECTION_OK;
                sendTerminateConn(conn);
                // Try next host if any, but we don't want to consider
                // additional addresses for this host.
                conn.try_next_host = true;
                continue keep_going$again;
              }
            }
            // Don't hold onto any OAuth tokens longer than necessary.
            pqClearOAuthToken(conn);
            // For non cancel requests we can release the address list
            // now. For cancel requests we never actually resolve
            // addresses and instead the addrinfo exists for the lifetime
            // of the connection.
            if (!conn.cancelRequest) {
              release_conn_addrinfo(conn);
            }
            // Contents of conn->errorMessage are no longer interesting
            // (and it seems some clients expect it to be empty after a
            // successful connection).
            resetPQExpBuffer(conn.errorMessage), conn.errorReported = 0;
            // We are open for business!
            conn.status = CONNECTION_OK;
            return PGRES_POLLING_OK;
          }
        case CONNECTION_CONSUME:
          {
            // This state just makes sure the connection is idle after
            // we've obtained the result of a SHOW or SELECT query.  Once
            // we're clear, return to CONNECTION_CHECK_TARGET state to
            // decide what to do next.  We must transiently set status =
            // CONNECTION_OK in order to use the result-consuming
            // subroutines.
            conn.status = CONNECTION_OK;
            if (PQconsumeInput(conn) === 0) {
              break error_return;
            }
            if (PQisBusy(conn)) {
              conn.status = CONNECTION_CONSUME;
              return PGRES_POLLING_READING;
            }
            // Call PQgetResult() again until we get a NULL result
            res = PQgetResult(conn);
            if (res !== null) {
              PQclear(res);
              conn.status = CONNECTION_CONSUME;
              return PGRES_POLLING_READING;
            }
            conn.status = CONNECTION_CHECK_TARGET;
            continue keep_going$again;
          }
        case CONNECTION_CHECK_WRITABLE:
          {
            // Waiting for result of "SHOW transaction_read_only".  We
            // must transiently set status = CONNECTION_OK in order to use
            // the result-consuming subroutines.
            conn.status = CONNECTION_OK;
            if (PQconsumeInput(conn) === 0) {
              break error_return;
            }
            if (PQisBusy(conn)) {
              conn.status = CONNECTION_CHECK_WRITABLE;
              return PGRES_POLLING_READING;
            }
            res = PQgetResult(conn);
            if (res !== null && PQresultStatus(res) === PGRES_TUPLES_OK && PQntuples(res) === 1) {
              const val: Ptr = PQgetvalue(res, 0, 0);
              // "transaction_read_only = on" proves that at least one
              // of default_transaction_read_only and in_hot_standby is
              // on, but we don't actually know which.  We don't care
              // though for the purpose of identifying a read-only
              // session, so satisfy the CONNECTION_CHECK_TARGET code by
              // claiming they are both on.  On the other hand, if it's
              // a read-write session, they are certainly both off.
              if (strncmp(val, $("on"), 2) === 0) {
                conn.default_transaction_read_only = PG_BOOL_YES;
                conn.in_hot_standby = PG_BOOL_YES;
              } else {
                conn.default_transaction_read_only = PG_BOOL_NO;
                conn.in_hot_standby = PG_BOOL_NO;
              }
              PQclear(res);
              // Finish reading messages before continuing
              conn.status = CONNECTION_CONSUME;
              continue keep_going$again;
            }
            // Something went wrong with "SHOW transaction_read_only".
            PQclear(res);
            // Append error report to conn->errorMessage.
            libpq_append_conn_error(conn, "\"%s\" failed", "SHOW transaction_read_only");
            // Close connection politely.
            conn.status = CONNECTION_OK;
            sendTerminateConn(conn);
            // Try next host.
            conn.try_next_host = true;
            continue keep_going$again;
          }
        case CONNECTION_CHECK_STANDBY:
          {
            // Waiting for result of "SELECT pg_is_in_recovery()".  We
            // must transiently set status = CONNECTION_OK in order to use
            // the result-consuming subroutines.
            conn.status = CONNECTION_OK;
            if (PQconsumeInput(conn) === 0) {
              break error_return;
            }
            if (PQisBusy(conn)) {
              conn.status = CONNECTION_CHECK_STANDBY;
              return PGRES_POLLING_READING;
            }
            res = PQgetResult(conn);
            if (res !== null && PQresultStatus(res) === PGRES_TUPLES_OK && PQntuples(res) === 1) {
              const val: Ptr = PQgetvalue(res, 0, 0);
              if (strncmp(val, $("t"), 1) === 0) {
                conn.in_hot_standby = PG_BOOL_YES;
              } else {
                conn.in_hot_standby = PG_BOOL_NO;
              }
              PQclear(res);
              // Finish reading messages before continuing
              conn.status = CONNECTION_CONSUME;
              continue keep_going$again;
            }
            // Something went wrong with "SELECT pg_is_in_recovery()".
            PQclear(res);
            // Append error report to conn->errorMessage.
            libpq_append_conn_error(conn, "\"%s\" failed", "SELECT pg_is_in_recovery()");
            // Close connection politely.
            conn.status = CONNECTION_OK;
            sendTerminateConn(conn);
            // Try next host.
            conn.try_next_host = true;
            continue keep_going$again;
          }
        default:
          libpq_append_conn_error(conn, "invalid connection state %d, probably indicative of memory corruption", conn.status);
          break error_return;
      }
      break;
    }
  }
  // Unreachable
  // We used to close the socket at this point, but that makes it awkward
  // for those above us if they wish to remove this socket from their own
  // records (an fd_set for example).  We'll just have this socket closed
  // when PQfinish is called (which is compulsory even after an error, since
  // the connection structure must be freed).
  conn.status = CONNECTION_BAD;
  return PGRES_POLLING_FAILED;
}

/** Initialize the state machine for negotiating encryption */
export function init_allowed_encryption_methods(conn: PGconn): boolean {
  if (conn.raddr.ss_family === AF_UNIX) {
    // Don't request SSL or GSSAPI over Unix sockets
    conn.allowed_enc_methods &= -7;
    // XXX: we probably should not do this. sslmode=require works
    // differently
    if (conn.gssencmode.$i8(0) === 114 /* 'r' */) {
      libpq_append_conn_error(conn, "GSSAPI encryption required but it is not supported over a local socket");
      conn.allowed_enc_methods = 0;
      conn.current_enc_method = ENC_ERROR;
      return false;
    }
    conn.allowed_enc_methods = ENC_PLAINTEXT;
    conn.current_enc_method = ENC_PLAINTEXT;
    return true;
  }
  // initialize based on sslmode and gssencmode
  conn.allowed_enc_methods = 0;
  // sslmode anything but 'disable', and GSSAPI not required
  if (conn.sslmode.$i8(0) !== 100 /* 'd' */ && conn.gssencmode.$i8(0) !== 114 /* 'r' */) {
    conn.allowed_enc_methods |= ENC_SSL;
  }
  if ((conn.sslmode.$i8(0) === 100 /* 'd' */ || conn.sslmode.$i8(0) === 112 /* 'p' */ || conn.sslmode.$i8(0) === 97 /* 'a' */) && (conn.gssencmode.$i8(0) === 100 /* 'd' */ || conn.gssencmode.$i8(0) === 112 /* 'p' */)) {
    conn.allowed_enc_methods |= ENC_PLAINTEXT;
  }
  return select_next_encryption_method(conn, false);
}

/**
 * Out-of-line portion of the ENCRYPTION_NEGOTIATION_FAILED() macro in the
 * PQconnectPoll state machine.
 *
 * Return value:
 *  0: connection failed and we are out of encryption methods to try. return an error
 *  1: Retry with next connection method. The TCP connection is still valid and in
 *     known state, so we can proceed with the negotiating next method without
 *     reconnecting.
 *  2: Disconnect, and retry with next connection method.
 *
 * conn->current_enc_method is updated to the next method to try.
 */
export function encryption_negotiation_failed(conn: PGconn): number {
  conn.failed_enc_methods |= conn.current_enc_method;
  if (select_next_encryption_method(conn, true)) {
    // An existing connection cannot be reused for direct SSL
    if (conn.current_enc_method === ENC_SSL && conn.sslnegotiation.$i8(0) === 100 /* 'd' */) {
      return 2;
    } else {
      return 1;
    }
  } else {
    return 0;
  }
}

/**
 * Out-of-line portion of the CONNECTION_FAILED() macro
 *
 * Returns true, if we should reconnect and retry with a different encryption
 * method.  conn->current_enc_method is updated to the next method to try.
 */
export function connection_failed(conn: PGconn): boolean {
  conn.failed_enc_methods |= conn.current_enc_method;
  return select_next_encryption_method(conn, false);
}

/**
 * Choose the next encryption method to try. If this is a retry,
 * conn->failed_enc_methods has already been updated. The function sets
 * conn->current_enc_method to the next method to try. Returns false if no
 * encryption methods remain.
 */
export function select_next_encryption_method(conn: PGconn, have_valid_connection: boolean): boolean {
  let remaining_methods: number = 0;
  remaining_methods = conn.allowed_enc_methods & ~conn.failed_enc_methods;
  // Try GSSAPI before SSL
  // The order between SSL encryption and plaintext depends on sslmode. With
  // sslmode=allow, try plaintext connection before SSL. With
  // sslmode=prefer, it's the other way round. With other modes, we only try
  // plaintext or SSL connections so the order they're listed here doesn't
  // matter.
  if (conn.sslmode.$i8(0) === 97 /* 'a' */) {
    if ((remaining_methods & 0x1) !== 0) {
      conn.current_enc_method = 0x1;
      return true;
    }
  }
  if ((remaining_methods & 0x4) !== 0) {
    conn.current_enc_method = 0x4;
    return true;
  }
  if (conn.sslmode.$i8(0) !== 97 /* 'a' */) {
    if ((remaining_methods & 0x1) !== 0) {
      conn.current_enc_method = 0x1;
      return true;
    }
  }
  // No more options
  conn.current_enc_method = ENC_ERROR;
  return false;
}

/**
 * internal_ping
 *   Determine if a server is running and if we can connect to it.
 *
 * The argument is a connection that's been started, but not completed.
 */
export function internal_ping(conn: PGconn): PGPing {
  // Say "no attempt" if we never got to PQconnectPoll
  if (conn === null || !conn.options_valid) {
    return PQPING_NO_ATTEMPT;
  }
  // Attempt to complete the connection
  if (conn.status !== CONNECTION_BAD) {
    pqConnectDBComplete(conn);
  }
  // Definitely OK if we succeeded
  if (conn.status !== CONNECTION_BAD) {
    return PQPING_OK;
  }
  // Here begins the interesting part of "ping": determine the cause of the
  // failure in sufficient detail to decide what to return.  We do not want
  // to report that the server is not up just because we didn't have a valid
  // password, for example.  In fact, any sort of authentication request
  // implies the server is up.  (We need this check since the libpq side of
  // things might have pulled the plug on the connection before getting an
  // error as such from the postmaster.)
  if (conn.auth_req_received) {
    return PQPING_OK;
  }
  // If we failed to get any ERROR response from the postmaster, report
  // PQPING_NO_RESPONSE.  This result could be somewhat misleading for a
  // pre-7.4 server, since it won't send back a SQLSTATE, but those are long
  // out of support.  Another corner case where the server could return a
  // failure without a SQLSTATE is fork failure, but PQPING_NO_RESPONSE
  // isn't totally unreasonable for that anyway.  We expect that every other
  // failure case in a modern server will produce a report with a SQLSTATE.
  //
  // NOTE: whenever we get around to making libpq generate SQLSTATEs for
  // client-side errors, we should either not store those into
  // last_sqlstate, or add an extra flag so we can tell client-side errors
  // apart from server-side ones.
  if (strlen(conn.last_sqlstate) !== 5) {
    return PQPING_NO_RESPONSE;
  }
  // Report PQPING_REJECT if server says it's not accepting connections.
  if (strcmp(conn.last_sqlstate, $("57P03")) === 0) {
    return PQPING_REJECT;
  }
  // Any other SQLSTATE can be taken to indicate that the server is up.
  // Presumably it didn't like our username, password, or database name; or
  // perhaps it had some transient failure, but that should not be taken as
  // meaning "it's down".
  return PQPING_OK;
}

/**
 * pqMakeEmptyPGconn
 *  - create a PGconn data structure with (as yet) no interesting data
 */
export function pqMakeEmptyPGconn(): PGconn {
  let conn: PGconn = null;
  // WIN32
  conn = new PGconn();
  if (conn === null) {
    return conn;
  }
  // Zero all pointers and booleans
  conn.$zero();
  // install default notice hooks
  conn.noticeHooks.noticeRec = defaultNoticeReceiver;
  conn.noticeHooks.noticeProc = defaultNoticeProcessor;
  conn.status = CONNECTION_BAD;
  conn.asyncStatus = PGASYNC_IDLE;
  conn.pipelineStatus = PQ_PIPELINE_OFF;
  conn.xactStatus = PQTRANS_IDLE;
  conn.options_valid = false;
  conn.nonblocking = false;
  conn.client_encoding = PG_SQL_ASCII;
  conn.std_strings = false; // unless server says differently
  conn.default_transaction_read_only = PG_BOOL_UNKNOWN;
  conn.in_hot_standby = PG_BOOL_UNKNOWN;
  conn.scram_sha_256_iterations = SCRAM_SHA_256_DEFAULT_ITERATIONS;
  conn.verbosity = PQERRORS_DEFAULT;
  conn.show_context = PQSHOW_CONTEXT_ERRORS;
  conn.sock = PGINVALID_SOCKET;
  conn.altsock = PGINVALID_SOCKET;
  conn.Pfdebug = null;
  // We try to send at least 8K at a time, which is the usual size of pipe
  // buffers on Unix systems.  That way, when we are sending a large amount
  // of data, we avoid incurring extra kernel context swaps for partial
  // bufferloads.  The output buffer is initially made 16K in size, and we
  // try to dump it after accumulating 8K.
  //
  // With the same goal of minimizing context swaps, the input buffer will
  // be enlarged anytime it has less than 8K free, so we initially allocate
  // twice that.
  conn.inBufSize = 16384;
  conn.inBuffer = malloc(conn.inBufSize);
  conn.outBufSize = 16384;
  conn.outBuffer = malloc(conn.outBufSize);
  conn.rowBufLen = 32;
  conn.rowBuf = allocObjs(PGdataValue, conn.rowBufLen);
  initPQExpBuffer(conn.errorMessage);
  initPQExpBuffer(conn.workBuffer);
  if (conn.inBuffer === null || conn.outBuffer === null || conn.rowBuf === null || (conn.errorMessage === null || conn.errorMessage.maxlen === 0) || (conn.workBuffer === null || conn.workBuffer.maxlen === 0)) {
    // out of memory already :-(
    freePGconn(conn);
    conn = null;
  }
  return conn;
}

/**
 * freePGconn
 *  - free an idle (closed) PGconn data structure
 *
 * NOTE: this should not overlap any functionality with pqClosePGconn().
 * Clearing/resetting of transient state belongs there; what we do here is
 * release data that is to be held for the life of the PGconn structure.
 * If a value ought to be cleared/freed during PQreset(), do it there not here.
 */
export function freePGconn(conn: PGconn): void {
  // let any event procs clean up their state data
  for (let i: number = 0; i < conn.nEvents; i++) {
    const evt = new PGEventConnDestroy();
    evt.conn = conn;
    PGEvent.at(conn.events, i).proc(PGEVT_CONNDESTROY, evt, PGEvent.at(conn.events, i).passThrough);
    free(PGEvent.at(conn.events, i).name);
  }
  // free everything not freed in pqClosePGconn
  free(conn.pghost);
  free(conn.pghostaddr);
  free(conn.pgport);
  free(conn.connect_timeout);
  free(conn.pgtcp_user_timeout);
  free(conn.client_encoding_initial);
  free(conn.pgoptions);
  free(conn.appname);
  free(conn.fbappname);
  free(conn.dbName);
  free(conn.replication);
  free(conn.pgservice);
  free(conn.pguser);
  if (conn.pgpass) {
    memset(conn.pgpass, 0, strlen(conn.pgpass));
    free(conn.pgpass);
  }
  free(conn.pgpassfile);
  free(conn.channel_binding);
  free(conn.keepalives);
  free(conn.keepalives_idle);
  free(conn.keepalives_interval);
  free(conn.keepalives_count);
  free(conn.sslmode);
  free(conn.sslnegotiation);
  free(conn.sslcompression);
  free(conn.sslkey);
  free(conn.sslcert);
  if (conn.sslpassword) {
    memset(conn.sslpassword, 0, strlen(conn.sslpassword));
    free(conn.sslpassword);
  }
  free(conn.sslcertmode);
  free(conn.sslrootcert);
  free(conn.sslcrl);
  free(conn.sslcrldir);
  free(conn.sslsni);
  free(conn.requirepeer);
  free(conn.gssencmode);
  free(conn.krbsrvname);
  free(conn.gsslib);
  free(conn.gssdelegation);
  free(conn.min_protocol_version);
  free(conn.max_protocol_version);
  free(conn.ssl_min_protocol_version);
  free(conn.ssl_max_protocol_version);
  free(conn.target_session_attrs);
  free(conn.require_auth);
  free(conn.load_balance_hosts);
  free(conn.scram_client_key);
  free(conn.scram_server_key);
  free(conn.sslkeylogfile);
  free(conn.oauth_issuer);
  free(conn.oauth_issuer_id);
  free(conn.oauth_discovery_uri);
  free(conn.oauth_client_id);
  free(conn.oauth_client_secret);
  free(conn.oauth_ca_file);
  free(conn.oauth_scope);
  // Note that conn->Pfdebug is not ours to close or free
  free(conn.events);
  pqReleaseConnHosts(conn);
  free(conn.connip);
  release_conn_addrinfo(conn);
  free(conn.scram_client_key_binary);
  free(conn.scram_server_key_binary);
  // if this is a cancel connection, be_cancel_key may still be allocated
  free(conn.be_cancel_key);
  free(conn.inBuffer);
  free(conn.outBuffer);
  free(conn.rowBuf);
  termPQExpBuffer(conn.errorMessage);
  termPQExpBuffer(conn.workBuffer);
  free(conn);
}

/**
 * pqReleaseConnHosts
 *  - Free the host list in the PGconn.
 */
export function pqReleaseConnHosts(conn: PGconn): void {
  if (conn.connhost) {
    for (let i: number = 0; i < conn.nconnhost; ++i) {
      free(pg_conn_host.at(conn.connhost, i).host);
      free(pg_conn_host.at(conn.connhost, i).hostaddr);
      free(pg_conn_host.at(conn.connhost, i).port);
      if (pg_conn_host.at(conn.connhost, i).password !== null) {
        memset(pg_conn_host.at(conn.connhost, i).password, 0, strlen(pg_conn_host.at(conn.connhost, i).password));
        free(pg_conn_host.at(conn.connhost, i).password);
      }
    }
    free(conn.connhost);
    conn.connhost = null;
  }
}

/**
 * store_conn_addrinfo
 *  - copy addrinfo to PGconn object
 *
 * Copies the addrinfos from addrlist to the PGconn object such that the
 * addrinfos can be manipulated by libpq. Returns a positive integer on
 * failure, otherwise zero.
 */
export function store_conn_addrinfo(conn: PGconn, addrlist: addrinfo): number {
  let ai: addrinfo = addrlist;
  conn.whichaddr = 0;
  conn.naddr = 0;
  while (ai) {
    ai = ai.ai_next;
    conn.naddr++;
  }
  conn.addr = allocObjs(AddrInfo, conn.naddr);
  if (conn.addr === null) {
    libpq_append_conn_error(conn, "out of memory");
    return 1;
  }
  ai = addrlist;
  for (let i: number = 0; i < conn.naddr; i++) {
    AddrInfo.at(conn.addr, i).family = ai.ai_family;
    memcpy(AddrInfo.at(conn.addr, i).addr, ai.ai_addr, ai.ai_addrlen);
    AddrInfo.at(conn.addr, i).addr.salen = ai.ai_addrlen;
    ai = ai.ai_next;
  }
  return 0;
}

/**
 * release_conn_addrinfo
 *  - Free any addrinfo list in the PGconn.
 */
export function release_conn_addrinfo(conn: PGconn): void {
  if (conn.addr) {
    free(conn.addr);
    conn.addr = null;
  }
}

/**
 * sendTerminateConn
 *  - Send a terminate message to backend.
 */
export function sendTerminateConn(conn: PGconn): void {
  // The Postgres cancellation protocol does not have a notion of a
  // Terminate message, so don't send one.
  if (conn.cancelRequest) {
    return;
  }
  // Note that the protocol doesn't allow us to send Terminate messages
  // during the startup phase.
  if (conn.sock !== PGINVALID_SOCKET && conn.status === CONNECTION_OK) {
    // Try to send "close connection" message to backend. Ignore any
    // error.
    pqPutMsgStart(PqMsg_Terminate, conn);
    pqPutMsgEnd(conn);
    pqFlush(conn);
  }
}

/**
 * pqClosePGconn
 *  - properly close a connection to the backend
 *
 * This should reset or release all transient state, but NOT the connection
 * parameters.  On exit, the PGconn should be in condition to start a fresh
 * connection with the same parameters (see PQreset()).
 */
export function pqClosePGconn(conn: PGconn): void {
  // If possible, send Terminate message to close the connection politely.
  sendTerminateConn(conn);
  // Must reset the blocking status so a possible reconnect will work.
  //
  // Don't call PQsetnonblocking() because it will fail if it's unable to
  // flush the connection.
  conn.nonblocking = false;
  // Close the connection, reset all transient state, flush I/O buffers.
  // Note that this includes clearing conn's error state; we're no longer
  // interested in any failures associated with the old connection, and we
  // want a clean slate for any new connection attempt.
  pqDropConnection(conn, true);
  conn.status = CONNECTION_BAD; // Well, not really _bad_ - just absent
  conn.asyncStatus = PGASYNC_IDLE;
  conn.xactStatus = PQTRANS_IDLE;
  conn.pipelineStatus = PQ_PIPELINE_OFF;
  pqClearOAuthToken(conn);
  pqClearAsyncResult(conn); // deallocate result
  resetPQExpBuffer(conn.errorMessage), conn.errorReported = 0;
  // Release addrinfo, but since cancel requests never change their addrinfo
  // we don't do that. Otherwise we would have to rebuild it during a
  // PQcancelReset.
  if (!conn.cancelRequest) {
    release_conn_addrinfo(conn);
  }
  // Reset all state obtained from server, too
  pqDropServerData(conn);
}

/**
 * PQfinish: properly close a connection to the backend. Also frees
 * the PGconn data structure so it shouldn't be re-used after this.
 */
export function PQfinish(conn: PGconn): void {
  if (conn) {
    pqClosePGconn(conn);
    freePGconn(conn);
  }
}

/**
 * PQreset: resets the connection to the backend by closing the
 * existing connection and creating a new one.
 */
export function PQreset(conn: PGconn): void {
  if (conn) {
    pqClosePGconn(conn);
    if (pqConnectDBStart(conn) !== 0 && pqConnectDBComplete(conn) !== 0) {
      // Notify event procs of successful reset.
      let i: number = 0;
      for (i = 0; i < conn.nEvents; i++) {
        const evt = new PGEventConnReset();
        evt.conn = conn;
        PGEvent.at(conn.events, i).proc(PGEVT_CONNRESET, evt, PGEvent.at(conn.events, i).passThrough);
      }
    }
  }
}

/**
 * PQresetStart:
 * resets the connection to the backend
 * closes the existing connection and makes a new one
 * Returns 1 on success, 0 on failure.
 */
export function PQresetStart(conn: PGconn): number {
  if (conn) {
    pqClosePGconn(conn);
    return pqConnectDBStart(conn);
  }
  return 0;
}

/**
 * PQresetPoll:
 * resets the connection to the backend
 * closes the existing connection and makes a new one
 */
export function PQresetPoll(conn: PGconn): PostgresPollingStatusType {
  if (conn) {
    const status: PostgresPollingStatusType = PQconnectPoll(conn);
    if (status === PGRES_POLLING_OK) {
      // Notify event procs of successful reset.
      let i: number = 0;
      for (i = 0; i < conn.nEvents; i++) {
        const evt = new PGEventConnReset();
        evt.conn = conn;
        PGEvent.at(conn.events, i).proc(PGEVT_CONNRESET, evt, PGEvent.at(conn.events, i).passThrough);
      }
    }
    return status;
  }
  return PGRES_POLLING_FAILED;
}

/**
 * pqPacketSend() -- convenience routine to send a message to server.
 *
 * pack_type: the single-byte message type code.  (Pass zero for startup
 * packets, which have no message type code.)
 *
 * buf, buf_len: contents of message.  The given length includes only what
 * is in buf; the message type and message length fields are added here.
 *
 * RETURNS: STATUS_ERROR if the write fails, STATUS_OK otherwise.
 * SIDE_EFFECTS: may block.
 */
export function pqPacketSend(conn: PGconn, pack_type: number, buf: any, buf_len: number): number {
  // Start the message.
  if (pqPutMsgStart(pack_type, conn)) {
    return STATUS_ERROR;
  }
  // Send the message body.
  if (pqPutnchar(buf, buf_len, conn)) {
    return STATUS_ERROR;
  }
  // Finish the message.
  if (pqPutMsgEnd(conn)) {
    return STATUS_ERROR;
  }
  // Flush to ensure backend gets it.
  if (pqFlush(conn)) {
    return STATUS_ERROR;
  }
  return STATUS_OK;
}

// USE_LDAP

/**
 * parseServiceInfo: if a service name has been given, look it up and absorb
 * connection options from it into *options.
 *
 * Returns 0 on success, nonzero on failure.  On failure, if errorMessage
 * isn't null, also store an error message there.  (Note: the only reason
 * this function and related ones don't dump core on errorMessage == NULL
 * is the undocumented fact that appendPQExpBuffer does nothing when passed
 * a null PQExpBuffer pointer.)
 */
export function parseServiceInfo(options: PQconninfoOption, errorMessage: PQExpBufferData): number {
  let service: Ptr = null;
  let serviceFile: Ptr;
  let env: Ptr = null;
  let group_found = [false];
  let status: number = 0;
  let stat_buf: stat_;
  next_file: {
    service = conninfo_getval(options, $("service"));
    serviceFile = newBytes(1024);
    group_found[0] = false;
    stat_buf = new stat_();
    // We have to special-case the environment variable PGSERVICE here, since
    // this is and should be called before inserting environment defaults for
    // other connection options.
    if (service === null) {
      service = getenv($("PGSERVICE"));
    }
    // If no service name given, nothing to do
    if (service === null) {
      return 0;
    }
    // Try PGSERVICEFILE if specified, else try ~/.pg_service.conf (if that
    // exists).
    if ((env = getenv($("PGSERVICEFILE"))) !== null) {
      strlcpy(serviceFile, env, 1024);
    } else {
      const homedir = newBytes(1024);
      if (!pqGetHomeDirectory(homedir, 1024)) {
        break next_file;
      }
      pg_snprintf(serviceFile, MAXPGPATH, "%s/%s", homedir, ".pg_service.conf");
      if (stat(serviceFile, stat_buf) !== 0) {
        break next_file;
      }
    }
    status = parseServiceFile(serviceFile, service, options, errorMessage, group_found);
    if (group_found[0] || status !== 0) {
      return status;
    }
  }
  last_file: {
    // This could be used by any application so we can't use the binary
    // location to find our config files.
    pg_snprintf(serviceFile, MAXPGPATH, "%s/pg_service.conf", getenv($("PGSYSCONFDIR")) ? getenv($("PGSYSCONFDIR")) : $("/usr/local/pgsql/etc/postgresql"));
    if (stat(serviceFile, stat_buf) !== 0) {
      break last_file;
    }
    status = parseServiceFile(serviceFile, service, options, errorMessage, group_found);
    if (status !== 0) {
      return status;
    }
  }
  if (!group_found[0]) {
    libpq_append_error(errorMessage, "definition of service \"%s\" not found", service);
    return 3;
  }
  return 0;
}

export function parseServiceFile(serviceFile: Ptr, service: Ptr, options: PQconninfoOption, errorMessage: PQExpBufferData, group_found: Arr<boolean>): number {
  let $tmp: Ptr;
  let result: number = 0;
  let linenr: number = 0;
  let i: number = 0;
  let f: FILE = null;
  let line$: Mem = null, line = 0;
  let buf: Ptr;
  exit: {
    result = 0;
    linenr = 0;
    buf = newBytes(1024);
    group_found[0] = false;
    f = fopen(serviceFile, $("r"));
    if (f === null) {
      libpq_append_error(errorMessage, "service file \"%s\" not found", serviceFile);
      return 1;
    }
    while ((line$ = memOf($tmp = fgets(buf, 1024, f)), line = offOf($tmp), $tmp) !== null) {
      let len: number = 0;
      linenr++;
      if (strlen(ptrTo(line$, line)) >= 1023) {
        libpq_append_error(errorMessage, "line %d too long in service file \"%s\"", linenr, serviceFile);
        result = 2;
        break exit;
      }
      // ignore whitespace at end of line, especially the newline
      len = strlen(ptrTo(line$, line)) | 0;
      while (len > 0 && (__ctype_b_loc()[0][line$.i8[line + (len - 1)] & 0xff] & _ISspace) !== 0) {
        line$.i8[line + --len] = 0 /* \x0 */;
      }
      // ignore leading whitespace too
      while (line$.i8[line] !== 0 && (__ctype_b_loc()[0][line$.i8[line] & 0xff] & _ISspace) !== 0) {
        line++;
      }
      // ignore comments and empty lines
      if (line$.i8[line] === 0 /* \x0 */ || line$.i8[line] === 35 /* '#' */) {
        continue;
      }
      // Check for right groupname
      if (line$.i8[line] === 91 /* '[' */) {
        if (group_found[0]) {
          // end of desired group reached; return success
          break exit;
        }
        if (strncmp(ptrTo(line$, line + 1), service, strlen(service)) === 0 && line$.i8[line + (strlen(service) + 1)] === 93 /* ']' */) {
          group_found[0] = true;
        } else {
          group_found[0] = false;
        }
      } else {
        if (group_found[0]) {
          // Finally, we are in the right group and can parse the line
          let key: Ptr = null;
          let val$: Mem = null, val = 0;
          let found_keyword: boolean = false;
          key = ptrTo(line$, line);
          val$ = memOf($tmp = strchr(ptrTo(line$, line), 61 /* '=' */)), val = offOf($tmp);
          if (val$ === null) {
            libpq_append_error(errorMessage, "syntax error in service file \"%s\", line %d", serviceFile, linenr);
            result = 3;
            break exit;
          }
          val$.i8[val++] = 0 /* \x0 */;
          if (strcmp(key, $("service")) === 0) {
            libpq_append_error(errorMessage, "nested service specifications not supported in service file \"%s\", line %d", serviceFile, linenr);
            result = 3;
            break exit;
          }
          // Set the parameter --- but don't override any previous
          // explicit setting.
          found_keyword = false;
          for (i = 0; PQconninfoOption.at(options, i).keyword; i++) {
            if (strcmp(PQconninfoOption.at(options, i).keyword, key) === 0) {
              if (PQconninfoOption.at(options, i).val === null) {
                PQconninfoOption.at(options, i).val = strdup(ptrTo(val$, val));
              }
              if (PQconninfoOption.at(options, i).val === null) {
                libpq_append_error(errorMessage, "out of memory");
                result = 3;
                break exit;
              }
              found_keyword = true;
              break;
            }
          }
          if (!found_keyword) {
            libpq_append_error(errorMessage, "syntax error in service file \"%s\", line %d", serviceFile, linenr);
            result = 3;
            break exit;
          }
        }
      }
    }
  }
  fclose(f);
  return result;
}

/**
 *   PQconninfoParse
 *
 * Parse a string like PQconnectdb() would do and return the
 * resulting connection options array.  NULL is returned on failure.
 * The result contains only options specified directly in the string,
 * not any possible default values.
 *
 * If errmsg isn't NULL, *errmsg is set to NULL on success, or a malloc'd
 * string on failure (use PQfreemem to free it).  In out-of-memory conditions
 * both *errmsg and the result could be NULL.
 *
 * NOTE: the returned array is dynamically allocated and should
 * be freed when no longer needed via PQconninfoFree().
 */
export function PQconninfoParse(conninfo: Ptr, errmsg: Arr<Ptr>): PQconninfoOption {
  let connOptions: PQconninfoOption = null;
  if (errmsg) {
    errmsg[0] = null; // default
  }
  const errorBuf = new PQExpBufferData();
  initPQExpBuffer(errorBuf);
  if (errorBuf.maxlen === 0) {
    return null; // out of memory already :-(
  }
  connOptions = parse_connection_string(conninfo, errorBuf, false);
  if (connOptions === null && errmsg !== null) {
    errmsg[0] = errorBuf.data;
  } else {
    termPQExpBuffer(errorBuf);
  }
  return connOptions;
}

/** Build a working copy of the constant PQconninfoOptions array. */
export function conninfo_init(errorMessage: PQExpBufferData): PQconninfoOption {
  let options: PQconninfoOption = null;
  let opt_dest: PQconninfoOption = null;
  let cur_opt: internalPQconninfoOption = null;
  // Get enough memory for all options in PQconninfoOptions, even if some
  // end up being filtered out.
  options = allocOf(PQconninfoOption, 2912);
  if (options === null) {
    libpq_append_error(errorMessage, "out of memory");
    return null;
  }
  opt_dest = options;
  for (cur_opt = firstOf(PQconninfoOptions); cur_opt.keyword; cur_opt = internalPQconninfoOption.at(cur_opt, 1)) {
    // Only copy the public part of the struct, not the full internal
    copyAs(opt_dest, "obj", cur_opt, "obj", PQconninfoOption.$size);
    opt_dest = PQconninfoOption.at(opt_dest, 1);
  }
  opt_dest.$zero();
  return options;
}

/**
 * Connection string parser
 *
 * Returns a malloc'd PQconninfoOption array, if parsing is successful.
 * Otherwise, NULL is returned and an error message is added to errorMessage.
 *
 * If use_defaults is true, default values are filled in (from a service file,
 * environment variables, etc).
 */
export function parse_connection_string(connstr: Ptr, errorMessage: PQExpBufferData, use_defaults: boolean): PQconninfoOption {
  // Parse as URI if connection string matches URI prefix
  if (uri_prefix_length(connstr) !== 0) {
    return conninfo_uri_parse(connstr, errorMessage, use_defaults);
  }
  // Parse as default otherwise
  return conninfo_parse(connstr, errorMessage, use_defaults);
}

/**
 * Checks if connection string starts with either of the valid URI prefix
 * designators.
 *
 * Returns the URI prefix length, 0 if the string doesn't contain a URI prefix.
 *
 * XXX this is duplicated in psql/common.c.
 */
export function uri_prefix_length(connstr: Ptr): number {
  if (strncmp(connstr, uri_designator, 13) === 0) {
    return 13;
  }
  if (strncmp(connstr, short_uri_designator, 11) === 0) {
    return 11;
  }
  return 0;
}

/**
 * Recognized connection string either starts with a valid URI prefix or
 * contains a "=" in it.
 *
 * Must be consistent with parse_connection_string: anything for which this
 * returns true should at least look like it's parseable by that routine.
 *
 * XXX this is duplicated in psql/common.c
 */
export function recognized_connection_string(connstr: Ptr): boolean {
  return uri_prefix_length(connstr) !== 0 || strchr(connstr, 61 /* '=' */) !== null;
}

/**
 * Subroutine for parse_connection_string
 *
 * Deal with a string containing key=value pairs.
 */
export function conninfo_parse(conninfo: Ptr, errorMessage: PQExpBufferData, use_defaults: boolean): PQconninfoOption {
  let pname: Ptr = null;
  let pval: Ptr = null;
  let buf: Ptr = null;
  let cp$: Mem = null, cp = 0;
  let cp2$: Mem = null, cp2 = 0;
  let options: PQconninfoOption = null;
  // Make a working copy of PQconninfoOptions
  options = conninfo_init(errorMessage);
  if (options === null) {
    return null;
  }
  // Need a modifiable copy of the input string
  if ((buf = strdup(conninfo)) === null) {
    libpq_append_error(errorMessage, "out of memory");
    PQconninfoFree(options);
    return null;
  }
  cp$ = memOf(buf), cp = offOf(buf);
  while (cp$.i8[cp]) {
    // Skip blanks before the parameter name
    if (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISspace) {
      cp++;
      continue;
    }
    // Get the parameter name
    pname = ptrTo(cp$, cp);
    while (cp$.i8[cp]) {
      if (cp$.i8[cp] === 61 /* '=' */) {
        break;
      }
      if (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISspace) {
        cp$.i8[cp++] = 0 /* \x0 */;
        while (cp$.i8[cp]) {
          if ((__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISspace) === 0) {
            break;
          }
          cp++;
        }
        break;
      }
      cp++;
    }
    // Check that there is a following '='
    if (cp$.i8[cp] !== 61 /* '=' */) {
      libpq_append_error(errorMessage, "missing \"=\" after \"%s\" in connection info string", pname);
      PQconninfoFree(options);
      free(buf);
      return null;
    }
    cp$.i8[cp++] = 0 /* \x0 */;
    // Skip blanks after the '='
    while (cp$.i8[cp]) {
      if ((__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISspace) === 0) {
        break;
      }
      cp++;
    }
    // Get the parameter value
    pval = ptrTo(cp$, cp);
    if (cp$.i8[cp] !== 39 /* ''' */) {
      cp2$ = memOf(pval), cp2 = offOf(pval);
      while (cp$.i8[cp]) {
        if (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISspace) {
          cp$.i8[cp++] = 0 /* \x0 */;
          break;
        }
        if (cp$.i8[cp] === 92 /* '\' */) {
          cp++;
          if (cp$.i8[cp] !== 0 /* \x0 */) {
            cp2$.i8[cp2++] = cp$.i8[cp++];
          }
        } else {
          cp2$.i8[cp2++] = cp$.i8[cp++];
        }
      }
      cp2$.i8[cp2] = 0 /* \x0 */;
    } else {
      cp2$ = memOf(pval), cp2 = offOf(pval);
      cp++;
      for (;;) {
        if (cp$.i8[cp] === 0 /* \x0 */) {
          libpq_append_error(errorMessage, "unterminated quoted string in connection info string");
          PQconninfoFree(options);
          free(buf);
          return null;
        }
        if (cp$.i8[cp] === 92 /* '\' */) {
          cp++;
          if (cp$.i8[cp] !== 0 /* \x0 */) {
            cp2$.i8[cp2++] = cp$.i8[cp++];
          }
          continue;
        }
        if (cp$.i8[cp] === 39 /* ''' */) {
          cp2$.i8[cp2] = 0 /* \x0 */;
          cp++;
          break;
        }
        cp2$.i8[cp2++] = cp$.i8[cp++];
      }
    }
    // Now that we have the name and the value, store the record.
    if (conninfo_storeval(options, pname, pval, errorMessage, false, false) === null) {
      PQconninfoFree(options);
      free(buf);
      return null;
    }
  }
  // Done with the modifiable input string
  free(buf);
  // Add in defaults if the caller wants that.
  if (use_defaults) {
    if (!conninfo_add_defaults(options, errorMessage)) {
      PQconninfoFree(options);
      return null;
    }
  }
  return options;
}

/**
 * Conninfo array parser routine
 *
 * If successful, a malloc'd PQconninfoOption array is returned.
 * If not successful, NULL is returned and an error message is
 * appended to errorMessage.
 * Defaults are supplied (from a service file, environment variables, etc)
 * for unspecified options, but only if use_defaults is true.
 *
 * If expand_dbname is non-zero, and the value passed for the first occurrence
 * of "dbname" keyword is a connection string (as indicated by
 * recognized_connection_string) then parse and process it, overriding any
 * previously processed conflicting keywords. Subsequent keywords will take
 * precedence, however. In-tree programs generally specify expand_dbname=true,
 * so command-line arguments naming a database can use a connection string.
 * Some code acquires arbitrary database names from known-literal sources like
 * PQdb(), PQconninfoParse() and pg_database.datname.  When connecting to such
 * a database, in-tree code first wraps the name in a connection string.
 */
export function conninfo_array_parse(keywords: Arr<Ptr>, values: Arr<Ptr>, errorMessage: PQExpBufferData, use_defaults: boolean, expand_dbname: number): PQconninfoOption {
  let options: PQconninfoOption = null;
  let dbname_options: PQconninfoOption = null;
  let option: PQconninfoOption = null;
  let i: number = 0;
  // If expand_dbname is non-zero, check keyword "dbname" to see if val is
  // actually a recognized connection string.
  while (expand_dbname !== 0 && keywords[i] !== null) {
    const pname: Ptr = keywords[i];
    const pvalue: Ptr = values[i];
    // first find "dbname" if any
    if (strcmp(pname, $("dbname")) === 0 && pvalue !== null) {
      // If value is a connection string, parse it, but do not use
      // defaults here -- those get picked up later. We only want to
      // override for those parameters actually passed.
      if (recognized_connection_string(pvalue)) {
        dbname_options = parse_connection_string(pvalue, errorMessage, false);
        if (dbname_options === null) {
          return null;
        }
      }
      break;
    }
    ++i;
  }
  // Make a working copy of PQconninfoOptions
  options = conninfo_init(errorMessage);
  if (options === null) {
    PQconninfoFree(dbname_options);
    return null;
  }
  // Parse the keywords/values arrays
  i = 0;
  while (keywords[i]) {
    const pname: Ptr = keywords[i];
    const pvalue: Ptr = values[i];
    if (pvalue !== null && pvalue.$m.i8[pvalue.$o] !== 0 /* \x0 */) {
      // Search for the param record
      for (option = options; option.keyword !== null; option = PQconninfoOption.at(option, 1)) {
        if (strcmp(option.keyword, pname) === 0) {
          break;
        }
      }
      // Check for invalid connection option
      if (option.keyword === null) {
        libpq_append_error(errorMessage, "invalid connection option \"%s\"", pname);
        PQconninfoFree(options);
        PQconninfoFree(dbname_options);
        return null;
      }
      // If we are on the first dbname parameter, and we have a parsed
      // connection string, copy those parameters across, overriding any
      // existing previous settings.
      if (strcmp(pname, $("dbname")) === 0 && dbname_options !== null) {
        let str_option: PQconninfoOption = null;
        for (str_option = dbname_options; str_option.keyword !== null; str_option = PQconninfoOption.at(str_option, 1)) {
          if (str_option.val !== null) {
            let k: number = 0;
            for (k = 0; PQconninfoOption.at(options, k).keyword; k++) {
              if (strcmp(PQconninfoOption.at(options, k).keyword, str_option.keyword) === 0) {
                free(PQconninfoOption.at(options, k).val);
                PQconninfoOption.at(options, k).val = strdup(str_option.val);
                if (PQconninfoOption.at(options, k).val === null) {
                  libpq_append_error(errorMessage, "out of memory");
                  PQconninfoFree(options);
                  PQconninfoFree(dbname_options);
                  return null;
                }
                break;
              }
            }
          }
        }
        // Forget the parsed connection string, so that any subsequent
        // dbname parameters will not be expanded.
        PQconninfoFree(dbname_options);
        dbname_options = null;
      } else {
        // Store the value, overriding previous settings
        free(option.val);
        option.val = strdup(pvalue);
        if (option.val === null) {
          libpq_append_error(errorMessage, "out of memory");
          PQconninfoFree(options);
          PQconninfoFree(dbname_options);
          return null;
        }
      }
    }
    ++i;
  }
  PQconninfoFree(dbname_options);
  // Add in defaults if the caller wants that.
  if (use_defaults) {
    if (!conninfo_add_defaults(options, errorMessage)) {
      PQconninfoFree(options);
      return null;
    }
  }
  return options;
}

/**
 * Add the default values for any unspecified options to the connection
 * options array.
 *
 * Defaults are obtained from a service file, environment variables, etc.
 *
 * Returns true if successful, otherwise false; errorMessage, if supplied,
 * is filled in upon failure.  Note that failure to locate a default value
 * is not an error condition here --- we just leave the option's value as
 * NULL.
 */
export function conninfo_add_defaults(options: PQconninfoOption, errorMessage: PQExpBufferData): boolean {
  let option: PQconninfoOption = null;
  let sslmode_default: PQconninfoOption = null;
  let sslrootcert: PQconninfoOption = null;
  let tmp: Ptr = null;
  // If there's a service spec, use it to obtain any not-explicitly-given
  // parameters.  Ignore error if no error message buffer is passed because
  // there is no way to pass back the failure message.
  if (parseServiceInfo(options, errorMessage) !== 0 && errorMessage !== null) {
    return false;
  }
  // Get the fallback resources for parameters not specified in the conninfo
  // string nor the service.
  for (option = options; option.keyword !== null; option = PQconninfoOption.at(option, 1)) {
    if (strcmp(option.keyword, $("sslrootcert")) === 0) {
      sslrootcert = option; // save for later
    }
    if (option.val !== null) {
      continue;
    }
    // Value was in conninfo or service
    // Try to get the environment variable fallback
    if (option.envvar !== null) {
      if ((tmp = getenv(option.envvar)) !== null) {
        option.val = strdup(tmp);
        if (option.val === null) {
          if (errorMessage) {
            libpq_append_error(errorMessage, "out of memory");
          }
          return false;
        }
        continue;
      }
    }
    // Interpret the deprecated PGREQUIRESSL environment variable.  Per
    // tradition, translate values starting with "1" to sslmode=require,
    // and ignore other values.  Given both PGREQUIRESSL=1 and PGSSLMODE,
    // PGSSLMODE takes precedence; the opposite was true before v9.3.
    if (strcmp(option.keyword, $("sslmode")) === 0) {
      const requiresslenv: Ptr = getenv($("PGREQUIRESSL"));
      if (requiresslenv !== null && requiresslenv.$m.i8[requiresslenv.$o] === 49 /* '1' */) {
        option.val = strdup($("require"));
        if (option.val === null) {
          if (errorMessage) {
            libpq_append_error(errorMessage, "out of memory");
          }
          return false;
        }
        continue;
      }
      // sslmode is not specified. Let it be filled in with the compiled
      // default for now, but if sslrootcert=system, we'll override the
      // default later before returning.
      sslmode_default = option;
    }
    // No environment variable specified or the variable isn't set - try
    // compiled-in default
    if (option.compiled !== null) {
      option.val = strdup(option.compiled);
      if (option.val === null) {
        if (errorMessage) {
          libpq_append_error(errorMessage, "out of memory");
        }
        return false;
      }
      continue;
    }
    // Special handling for "user" option.  Note that if pg_fe_getauthname
    // fails, we just leave the value as NULL; there's no need for this to
    // be an error condition if the caller provides a user name.  The only
    // reason we do this now at all is so that callers of PQconndefaults
    // will see a correct default (barring error, of course).
    if (strcmp(option.keyword, $("user")) === 0) {
      option.val = pg_fe_getauthname(null);
      continue;
    }
  }
  // Special handling for sslrootcert=system with no sslmode explicitly
  // defined. In this case we want to strengthen the default sslmode to
  // verify-full.
  if (sslmode_default !== null && sslrootcert !== null) {
    if (sslrootcert.val !== null && strcmp(sslrootcert.val, $("system")) === 0) {
      free(sslmode_default.val);
      sslmode_default.val = strdup($("verify-full"));
      if (sslmode_default.val === null) {
        if (errorMessage) {
          libpq_append_error(errorMessage, "out of memory");
        }
        return false;
      }
    }
  }
  return true;
}

/**
 * Subroutine for parse_connection_string
 *
 * Deal with a URI connection string.
 */
export function conninfo_uri_parse(uri: Ptr, errorMessage: PQExpBufferData, use_defaults: boolean): PQconninfoOption {
  let options: PQconninfoOption = null;
  // Make a working copy of PQconninfoOptions
  options = conninfo_init(errorMessage);
  if (options === null) {
    return null;
  }
  if (!conninfo_uri_parse_options(options, uri, errorMessage)) {
    PQconninfoFree(options);
    return null;
  }
  // Add in defaults if the caller wants that.
  if (use_defaults) {
    if (!conninfo_add_defaults(options, errorMessage)) {
      PQconninfoFree(options);
      return null;
    }
  }
  return options;
}

/**
 * conninfo_uri_parse_options
 *   Actual URI parser.
 *
 * If successful, returns true while the options array is filled with parsed
 * options from the URI.
 * If not successful, returns false and fills errorMessage accordingly.
 *
 * Parses the connection URI string in 'uri' according to the URI syntax (RFC
 * 3986):
 *
 * postgresql://[user[:password]@][netloc][:port][/dbname][?param1=value1&...]
 *
 * where "netloc" is a hostname, an IPv4 address, or an IPv6 address surrounded
 * by literal square brackets.  As an extension, we also allow multiple
 * netloc[:port] specifications, separated by commas:
 *
 * postgresql://[user[:password]@][netloc][:port][,...][/dbname][?param1=value1&...]
 *
 * Any of the URI parts might use percent-encoding (%xy).
 */
export function conninfo_uri_parse_options(options: PQconninfoOption, uri: Ptr, errorMessage: PQExpBufferData): boolean {
  let prefix_len: number = 0;
  let p$: Mem = null, p = 0;
  let buf: Ptr = null;
  let start$: Mem = null, start = 0;
  let prevchar: number = 0;
  let user: Ptr = null;
  let host: Ptr = null;
  let retval: boolean = false;
  let hostbuf: PQExpBufferData;
  let portbuf: PQExpBufferData;
  cleanup: {
    buf = null;
    prevchar = 0 /* \x0 */;
    user = null;
    host = null;
    retval = false;
    hostbuf = new PQExpBufferData();
    portbuf = new PQExpBufferData();
    initPQExpBuffer(hostbuf);
    initPQExpBuffer(portbuf);
    if (hostbuf.maxlen === 0 || portbuf.maxlen === 0) {
      libpq_append_error(errorMessage, "out of memory");
      break cleanup;
    }
    // need a modifiable copy of the input URI
    buf = strdup(uri);
    if (buf === null) {
      libpq_append_error(errorMessage, "out of memory");
      break cleanup;
    }
    start$ = memOf(buf), start = offOf(buf);
    // Skip the URI prefix
    prefix_len = uri_prefix_length(uri);
    if (prefix_len === 0) {
      // Should never happen
      libpq_append_error(errorMessage, "invalid URI propagated to internal parser routine: \"%s\"", uri);
      break cleanup;
    }
    start += prefix_len;
    p$ = start$, p = start;
    // Look ahead for possible user credentials designator
    while (p$.i8[p] !== 0 && p$.i8[p] !== 64 /* '@' */ && p$.i8[p] !== 47 /* \x2f */) {
      ++p;
    }
    if (p$.i8[p] === 64 /* '@' */) {
      // Found username/password designator, so URI should be of the form
      // "scheme://user[:password]@[netloc]".
      user = ptrTo(start$, start);
      p$ = memOf(user), p = offOf(user);
      while (p$.i8[p] !== 58 /* ':' */ && p$.i8[p] !== 64 /* '@' */) {
        ++p;
      }
      // Save last char and cut off at end of user name
      prevchar = p$.i8[p];
      p$.i8[p] = 0 /* \x0 */;
      if (user.$m.i8[user.$o] !== 0 && conninfo_storeval(options, $("user"), user, errorMessage, false, true) === null) {
        break cleanup;
      }
      if (prevchar === 58 /* ':' */) {
        const password: Ptr = ptrTo(p$, p + 1);
        while (p$.i8[p] !== 64 /* '@' */) {
          ++p;
        }
        p$.i8[p] = 0 /* \x0 */;
        if (password.$m.i8[password.$o] !== 0 && conninfo_storeval(options, $("password"), password, errorMessage, false, true) === null) {
          break cleanup;
        }
      }
      // Advance past end of parsed user name or password token
      ++p;
    } else {
      // No username/password designator found.  Reset to start of URI.
      p$ = start$, p = start;
    }
    // There may be multiple netloc[:port] pairs, each separated from the next
    // by a comma.  When we initially enter this loop, "p" has been
    // incremented past optional URI credential information at this point and
    // now points at the "netloc" part of the URI.  On subsequent loop
    // iterations, "p" has been incremented past the comma separator and now
    // points at the start of the next "netloc".
    for (;;) {
      // Look for IPv6 address.
      if (p$.i8[p] === 91 /* '[' */) {
        host = ptrTo(p$, ++p);
        while (p$.i8[p] !== 0 && p$.i8[p] !== 93 /* ']' */) {
          ++p;
        }
        if (p$.i8[p] === 0) {
          libpq_append_error(errorMessage, "end of string reached when looking for matching \"]\" in IPv6 host address in URI: \"%s\"", uri);
          break cleanup;
        }
        if (samePtr(ptrTo(p$, p), host)) {
          libpq_append_error(errorMessage, "IPv6 host address may not be empty in URI: \"%s\"", uri);
          break cleanup;
        }
        // Cut off the bracket and advance
        p$.i8[p++] = 0 /* \x0 */;
        // The address may be followed by a port specifier or a slash or a
        // query or a separator comma.
        if (p$.i8[p] !== 0 && p$.i8[p] !== 58 /* ':' */ && p$.i8[p] !== 47 /* \x2f */ && p$.i8[p] !== 63 /* '?' */ && p$.i8[p] !== 44 /* ',' */) {
          libpq_append_error(errorMessage, "unexpected character \"%c\" at position %d in URI (expected \":\" or \"/\"): \"%s\"", p$.i8[p], p - buf.$o + 1 | 0, uri);
          break cleanup;
        }
      } else {
        // not an IPv6 address: DNS-named or IPv4 netloc
        host = ptrTo(p$, p);
        // Look for port specifier (colon) or end of host specifier
        // (slash) or query (question mark) or host separator (comma).
        while (p$.i8[p] !== 0 && p$.i8[p] !== 58 /* ':' */ && p$.i8[p] !== 47 /* \x2f */ && p$.i8[p] !== 63 /* '?' */ && p$.i8[p] !== 44 /* ',' */) {
          ++p;
        }
      }
      // Save the hostname terminator before we null it
      prevchar = p$.i8[p];
      p$.i8[p] = 0 /* \x0 */;
      appendPQExpBufferStr(hostbuf, host);
      if (prevchar === 58 /* ':' */) {
        const port: Ptr = ptrTo(p$, ++p); // advance past host terminator
        while (p$.i8[p] !== 0 && p$.i8[p] !== 47 /* \x2f */ && p$.i8[p] !== 63 /* '?' */ && p$.i8[p] !== 44 /* ',' */) {
          ++p;
        }
        prevchar = p$.i8[p];
        p$.i8[p] = 0 /* \x0 */;
        appendPQExpBufferStr(portbuf, port);
      }
      if (prevchar !== 44 /* ',' */) {
        break;
      }
      ++p; // advance past comma separator
      appendPQExpBufferChar(hostbuf, 44 /* ',' */);
      appendPQExpBufferChar(portbuf, 44 /* ',' */);
    }
    // Save final values for host and port.
    if (hostbuf.maxlen === 0 || portbuf.maxlen === 0) {
      break cleanup;
    }
    if (hostbuf.data.$i8(0) !== 0 && conninfo_storeval(options, $("host"), hostbuf.data, errorMessage, false, true) === null) {
      break cleanup;
    }
    if (portbuf.data.$i8(0) !== 0 && conninfo_storeval(options, $("port"), portbuf.data, errorMessage, false, true) === null) {
      break cleanup;
    }
    if (prevchar !== 0 && prevchar !== 63 /* '?' */) {
      const dbname: Ptr = ptrTo(p$, ++p); // advance past host terminator
      // Look for query parameters
      while (p$.i8[p] !== 0 && p$.i8[p] !== 63 /* '?' */) {
        ++p;
      }
      prevchar = p$.i8[p];
      p$.i8[p] = 0 /* \x0 */;
      // Avoid setting dbname to an empty string, as it forces the default
      // value (username) and ignores $PGDATABASE, as opposed to not setting
      // it at all.
      if (dbname.$m.i8[dbname.$o] !== 0 && conninfo_storeval(options, $("dbname"), dbname, errorMessage, false, true) === null) {
        break cleanup;
      }
    }
    if (prevchar) {
      ++p; // advance past terminator
      if (!conninfo_uri_parse_params(ptrTo(p$, p), options, errorMessage)) {
        break cleanup;
      }
    }
    // everything parsed okay
    retval = true;
  }
  termPQExpBuffer(hostbuf);
  termPQExpBuffer(portbuf);
  free(buf);
  return retval;
}

/**
 * Connection URI parameters parser routine
 *
 * If successful, returns true while connOptions is filled with parsed
 * parameters.  Otherwise, returns false and fills errorMessage appropriately.
 *
 * Destructively modifies 'params' buffer.
 */
export function conninfo_uri_parse_params(params: Ptr, connOptions: PQconninfoOption, errorMessage: PQExpBufferData): boolean {
  while (params.$m.i8[params.$o]) {
    let keyword: Ptr = params;
    let value: Ptr = null;
    let p$: Mem = memOf(params), p = offOf(params);
    let malloced: boolean = false;
    let oldmsglen: number = 0;
    // Scan the params string for '=' and '&', marking the end of keyword
    // and value respectively.
    for (;;) {
      if (p$.i8[p] === 61 /* '=' */) {
        // Was there '=' already?
        if (value !== null) {
          libpq_append_error(errorMessage, "extra key/value separator \"=\" in URI query parameter: \"%s\"", keyword);
          return false;
        }
        // Cut off keyword, advance to value
        p$.i8[p++] = 0 /* \x0 */;
        value = ptrTo(p$, p);
      } else if (p$.i8[p] === 38 /* '&' */ || p$.i8[p] === 0 /* \x0 */) {
        // If not at the end, cut off value and advance; leave p
        // pointing to start of the next parameter, if any.
        if (p$.i8[p] !== 0 /* \x0 */) {
          p$.i8[p++] = 0 /* \x0 */;
        }
        // Was there '=' at all?
        if (value === null) {
          libpq_append_error(errorMessage, "missing key/value separator \"=\" in URI query parameter: \"%s\"", keyword);
          return false;
        }
        // Got keyword and value, go process them.
        break;
      } else {
        ++p; // Advance over all other bytes.
      }
    }
    keyword = conninfo_uri_decode(keyword, errorMessage);
    if (keyword === null) {
      // conninfo_uri_decode already set an error message
      return false;
    }
    value = conninfo_uri_decode(value, errorMessage);
    if (value === null) {
      // conninfo_uri_decode already set an error message
      free(keyword);
      return false;
    }
    malloced = true;
    // Special keyword handling for improved JDBC compatibility.
    if (strcmp(keyword, $("ssl")) === 0 && strcmp(value, $("true")) === 0) {
      free(keyword);
      free(value);
      malloced = false;
      keyword = $("sslmode");
      value = $("require");
    }
    // Store the value if the corresponding option exists; ignore
    // otherwise.  At this point both keyword and value are not
    // URI-encoded.
    oldmsglen = errorMessage.len | 0;
    if (conninfo_storeval(connOptions, keyword, value, errorMessage, true, false) === null) {
      // Insert generic message if conninfo_storeval didn't give one.
      if (errorMessage.len === oldmsglen) {
        libpq_append_error(errorMessage, "invalid URI query parameter: \"%s\"", keyword);
      }
      // And fail.
      if (malloced) {
        free(keyword);
        free(value);
      }
      return false;
    }
    if (malloced) {
      free(keyword);
      free(value);
    }
    // Proceed to next key=value pair, if any
    params = ptrTo(p$, p);
  }
  return true;
}

/**
 * Connection URI decoder routine
 *
 * If successful, returns the malloc'd decoded string.
 * If not successful, returns NULL and fills errorMessage accordingly.
 *
 * The string is decoded by replacing any percent-encoded tokens with
 * corresponding characters, while preserving any non-encoded characters.  A
 * percent-encoded token is a character triplet: a percent sign, followed by a
 * pair of hexadecimal digits (0-9A-F), where lower- and upper-case letters are
 * treated identically.
 */
export function conninfo_uri_decode(str: Ptr, errorMessage: PQExpBufferData): Ptr {
  let buf: Ptr = null;
  let p$: Mem = null, p = 0;
  let q$: Mem = null, q = 0;
  end: { // result // output location
    q$ = memOf(str), q = offOf(str); // input location
    buf = malloc(strlen(str) + 1);
    if (buf === null) {
      libpq_append_error(errorMessage, "out of memory");
      return null;
    }
    p$ = memOf(buf), p = offOf(buf);
    // skip leading whitespaces
    for (let s$: Mem = q$, s = q; s$.i8[s] === 32 /* ' ' */; ptrTo(s$, s++)) {
      q++;
      continue;
    }
    for (;;) {
      if (q$.i8[q] !== 37 /* '%' */) {
        // if found a whitespace or NUL, the string ends
        if (q$.i8[q] === 32 /* ' ' */ || q$.i8[q] === 0 /* \x0 */) {
          break end;
        }
        // copy character
        p$.i8[p++] = q$.i8[q++];
      } else {
        const hi = [0];
        const lo = [0];
        let c: number = 0;
        ++q; // skip the percent sign itself
        // Possible EOL will be caught by the first call to
        // get_hexdigit(), so we never dereference an invalid q pointer.
        if (!(get_hexdigit(q$.i8[q++], hi) && get_hexdigit(q$.i8[q++], lo))) {
          libpq_append_error(errorMessage, "invalid percent-encoded token: \"%s\"", str);
          free(buf);
          return null;
        }
        c = hi[0] << 4 | lo[0];
        if (c === 0) {
          libpq_append_error(errorMessage, "forbidden value %%00 in percent-encoded value: \"%s\"", str);
          free(buf);
          return null;
        }
        p$.i8[p++] = toInt8(c);
      }
    }
  }
  // skip trailing whitespaces
  for (let s$: Mem = q$, s = q; s$.i8[s] === 32 /* ' ' */; ptrTo(s$, s++)) {
    q++;
    continue;
  }
  // Not at the end of the string yet?  Fail.
  if (q$.i8[q] !== 0 /* \x0 */) {
    libpq_append_error(errorMessage, "unexpected spaces found in \"%s\", use percent-encoded spaces (%%20) instead", str);
    free(buf);
    return null;
  }
  // Copy NUL terminator
  p$.i8[p] = 0 /* \x0 */;
  return buf;
}

/**
 * Convert hexadecimal digit character to its integer value.
 *
 * If successful, returns true and value is filled with digit's base 16 value.
 * If not successful, returns false.
 *
 * Lower- and upper-case letters in the range A-F are treated identically.
 */
export function get_hexdigit(digit: number, value: Arr<number>): boolean {
  if (48 /* '0' */ <= digit && digit <= 57 /* '9' */) {
    value[0] = digit - 48 /* '0' */;
  } else if (65 /* 'A' */ <= digit && digit <= 70 /* 'F' */) {
    value[0] = digit - 65 /* 'A' */ + 10;
  } else if (97 /* 'a' */ <= digit && digit <= 102 /* 'f' */) {
    value[0] = digit - 97 /* 'a' */ + 10;
  } else {
    return false;
  }
  return true;
}

/**
 * Find an option value corresponding to the keyword in the connOptions array.
 *
 * If successful, returns a pointer to the corresponding option's value.
 * If not successful, returns NULL.
 */
export function conninfo_getval(connOptions: PQconninfoOption, keyword: Ptr): Ptr {
  let option: PQconninfoOption = null;
  option = conninfo_find(connOptions, keyword);
  return option ? option.val : null;
}

/**
 * Store a (new) value for an option corresponding to the keyword in
 * connOptions array.
 *
 * If uri_decode is true, the value is URI-decoded.  The keyword is always
 * assumed to be non URI-encoded.
 *
 * If successful, returns a pointer to the corresponding PQconninfoOption,
 * which value is replaced with a strdup'd copy of the passed value string.
 * The existing value for the option is free'd before replacing, if any.
 *
 * If not successful, returns NULL and fills errorMessage accordingly.
 * However, if the reason of failure is an invalid keyword being passed and
 * ignoreMissing is true, errorMessage will be left untouched.
 */
export function conninfo_storeval(connOptions: PQconninfoOption, keyword: Ptr, value: Ptr, errorMessage: PQExpBufferData, ignoreMissing: boolean, uri_decode: boolean): PQconninfoOption {
  let option: PQconninfoOption = null;
  let value_copy: Ptr = null;
  // For backwards compatibility, requiressl=1 gets translated to
  // sslmode=require, and requiressl=0 gets translated to sslmode=prefer
  // (which is the default for sslmode).
  if (strcmp(keyword, $("requiressl")) === 0) {
    keyword = $("sslmode");
    if (value.$m.i8[value.$o] === 49 /* '1' */) {
      value = $("require");
    } else {
      value = $("prefer");
    }
  }
  option = conninfo_find(connOptions, keyword);
  if (option === null) {
    if (!ignoreMissing) {
      libpq_append_error(errorMessage, "invalid connection option \"%s\"", keyword);
    }
    return null;
  }
  if (uri_decode) {
    value_copy = conninfo_uri_decode(value, errorMessage);
    if (value_copy === null) {
      // conninfo_uri_decode already set an error message
      return null;
    }
  } else {
    value_copy = strdup(value);
    if (value_copy === null) {
      libpq_append_error(errorMessage, "out of memory");
      return null;
    }
  }
  free(option.val);
  option.val = value_copy;
  return option;
}

/**
 * Find a PQconninfoOption option corresponding to the keyword in the
 * connOptions array.
 *
 * If successful, returns a pointer to the corresponding PQconninfoOption
 * structure.
 * If not successful, returns NULL.
 */
export function conninfo_find(connOptions: PQconninfoOption, keyword: Ptr): PQconninfoOption {
  let option: PQconninfoOption = null;
  for (option = connOptions; option.keyword !== null; option = PQconninfoOption.at(option, 1)) {
    if (strcmp(option.keyword, keyword) === 0) {
      return option;
    }
  }
  return null;
}

/** Return the connection options used for the connection */
export function PQconninfo(conn: PGconn): PQconninfoOption {
  let connOptions: PQconninfoOption = null;
  if (conn === null) {
    return null;
  }
  const errorBuf = new PQExpBufferData();
  // We don't actually report any errors here, but callees want a buffer,
  // and we prefer not to trash the conn's errorMessage.
  initPQExpBuffer(errorBuf);
  if (errorBuf.maxlen === 0) {
    return null; // out of memory already :-(
  }
  connOptions = conninfo_init(errorBuf);
  if (connOptions !== null) {
    let option: internalPQconninfoOption = null;
    for (option = firstOf(PQconninfoOptions); option.keyword; option = internalPQconninfoOption.at(option, 1)) {
      let connmember: Arr<Ptr> = null;
      if (option.connofs < 0) {
        continue;
      }
      connmember = textFieldAt(conn, option.connofs);
      if (connmember[0]) {
        conninfo_storeval(connOptions, option.keyword, connmember[0], errorBuf, true, false);
      }
    }
  }
  termPQExpBuffer(errorBuf);
  return connOptions;
}

export function PQconninfoFree(connOptions: PQconninfoOption): void {
  if (connOptions === null) {
    return;
  }
  for (let option: PQconninfoOption = connOptions; option.keyword !== null; option = PQconninfoOption.at(option, 1)) {
    free(option.val);
  }
  free(connOptions);
}

/** =========== accessor functions for PGconn ========= */
export function PQdb(conn: PGconn): Ptr {
  if (conn === null) {
    return null;
  }
  return conn.dbName;
}

export function PQuser(conn: PGconn): Ptr {
  if (conn === null) {
    return null;
  }
  return conn.pguser;
}

export function PQpass(conn: PGconn): Ptr {
  let password: Ptr = null;
  if (conn === null) {
    return null;
  }
  if (conn.connhost !== null) {
    password = pg_conn_host.at(conn.connhost, conn.whichhost).password;
  }
  if (password === null) {
    password = conn.pgpass;
  }
  // Historically we've returned "" not NULL for no password specified
  if (password === null) {
    password = $("");
  }
  return password;
}

export function PQhost(conn: PGconn): Ptr {
  if (conn === null) {
    return null;
  }
  if (conn.connhost !== null) {
    // Return the verbatim host value provided by user, or hostaddr in its
    // lack.
    if (pg_conn_host.at(conn.connhost, conn.whichhost).host !== null && pg_conn_host.at(conn.connhost, conn.whichhost).host.$i8(0) !== 0 /* \x0 */) {
      return pg_conn_host.at(conn.connhost, conn.whichhost).host;
    } else if (pg_conn_host.at(conn.connhost, conn.whichhost).hostaddr !== null && pg_conn_host.at(conn.connhost, conn.whichhost).hostaddr.$i8(0) !== 0 /* \x0 */) {
      return pg_conn_host.at(conn.connhost, conn.whichhost).hostaddr;
    }
  }
  return $("");
}

export function PQhostaddr(conn: PGconn): Ptr {
  if (conn === null) {
    return null;
  }
  // Return the parsed IP address
  if (conn.connhost !== null && conn.connip !== null) {
    return conn.connip;
  }
  return $("");
}

export function PQport(conn: PGconn): Ptr {
  if (conn === null) {
    return null;
  }
  if (conn.connhost !== null && pg_conn_host.at(conn.connhost, conn.whichhost).port !== null && pg_conn_host.at(conn.connhost, conn.whichhost).port.$i8(0) !== 0 /* \x0 */) {
    return pg_conn_host.at(conn.connhost, conn.whichhost).port;
  }
  return $("5432");
}

/**
 * No longer does anything, but the function remains for API backwards
 * compatibility.
 */
export function PQtty(conn: PGconn): Ptr {
  if (conn === null) {
    return null;
  }
  return $("");
}

export function PQoptions(conn: PGconn): Ptr {
  if (conn === null) {
    return null;
  }
  return conn.pgoptions;
}

export function PQstatus(conn: PGconn): ConnStatusType {
  if (conn === null) {
    return CONNECTION_BAD;
  }
  return conn.status;
}

export function PQtransactionStatus(conn: PGconn): PGTransactionStatusType {
  if (conn === null || conn.status !== CONNECTION_OK) {
    return PQTRANS_UNKNOWN;
  }
  if (conn.asyncStatus !== PGASYNC_IDLE) {
    return PQTRANS_ACTIVE;
  }
  return conn.xactStatus;
}

export function PQparameterStatus(conn: PGconn, paramName: Ptr): Ptr {
  let pstatus: pgParameterStatus = null;
  if (conn === null || paramName === null) {
    return null;
  }
  for (pstatus = conn.pstatus; pstatus !== null; pstatus = pstatus.next) {
    if (strcmp(pstatus.name, paramName) === 0) {
      return pstatus.value;
    }
  }
  return null;
}

export function PQprotocolVersion(conn: PGconn): number {
  if (conn === null) {
    return 0;
  }
  if (conn.status === CONNECTION_BAD) {
    return 0;
  }
  return conn.pversion >>> 16 | 0;
}

export function PQfullProtocolVersion(conn: PGconn): number {
  if (conn === null) {
    return 0;
  }
  if (conn.status === CONNECTION_BAD) {
    return 0;
  }
  return ((Math.imul(conn.pversion >>> 16, 10000) >>> 0) + (conn.pversion & 0xffff)) >>> 0 | 0;
}

export function PQserverVersion(conn: PGconn): number {
  if (conn === null) {
    return 0;
  }
  if (conn.status === CONNECTION_BAD) {
    return 0;
  }
  return conn.sversion;
}

export function PQerrorMessage(conn: PGconn): Ptr {
  if (conn === null) {
    return $("connection pointer is NULL\n");
  }
  // The errorMessage buffer might be marked "broken" due to having
  // previously failed to allocate enough memory for the message.  In that
  // case, tell the application we ran out of memory.
  if (conn.errorMessage === null || conn.errorMessage.maxlen === 0) {
    return $("out of memory\n");
  }
  return conn.errorMessage.data;
}

/**
 * In Windows, socket values are unsigned, and an invalid socket value
 * (INVALID_SOCKET) is ~0, which equals -1 in comparisons (with no compiler
 * warning). Ideally we would return an unsigned value for PQsocket() on
 * Windows, but that would cause the function's return value to differ from
 * Unix, so we just return -1 for invalid sockets.
 * http://msdn.microsoft.com/en-us/library/windows/desktop/cc507522%28v=vs.85%29.aspx
 * http://stackoverflow.com/questions/10817252/why-is-invalid-socket-defined-as-0-in-winsock2-h-c
 */
export function PQsocket(conn: PGconn): number {
  if (conn === null) {
    return -1;
  }
  if (conn.altsock !== PGINVALID_SOCKET) {
    return conn.altsock;
  }
  return conn.sock !== PGINVALID_SOCKET ? conn.sock : -1;
}

export function PQbackendPID(conn: PGconn): number {
  if (conn === null || conn.status !== CONNECTION_OK) {
    return 0;
  }
  return conn.be_pid;
}

export function PQpipelineStatus(conn: PGconn): PGpipelineStatus {
  if (conn === null) {
    return PQ_PIPELINE_OFF;
  }
  return conn.pipelineStatus;
}

export function PQconnectionNeedsPassword(conn: PGconn): number {
  let password: Ptr = null;
  if (conn === null) {
    return 0;
  }
  password = PQpass(conn);
  if (conn.password_needed && (password === null || password.$m.i8[password.$o] === 0 /* \x0 */)) {
    return 1;
  } else {
    return 0;
  }
}

export function PQconnectionUsedPassword(conn: PGconn): number {
  if (conn === null) {
    return 0;
  }
  if (conn.password_needed) {
    return 1;
  } else {
    return 0;
  }
}

export function PQconnectionUsedGSSAPI(conn: PGconn): number {
  if (conn === null) {
    return 0;
  }
  if (conn.gssapi_used) {
    return 1;
  } else {
    return 0;
  }
}

export function PQclientEncoding(conn: PGconn): number {
  if (conn === null || conn.status !== CONNECTION_OK) {
    return -1;
  }
  return conn.client_encoding;
}

let PQsetClientEncoding$query: Ptr = charArray("set client_encoding to '%s'", 28);

export function PQsetClientEncoding(conn: PGconn, encoding: Ptr): number {
  let res: PGresult = null;
  let status: number = 0;
  if (conn === null || conn.status !== CONNECTION_OK) {
    return -1;
  }
  if (encoding === null) {
    return -1;
  }
  // Resolve special "auto" value from the locale
  if (strcmp(encoding, $("auto")) === 0) {
    encoding = pg_encoding_to_char_private(pg_get_encoding_from_locale(null, true));
  }
  // check query buffer overflow
  if (128 < 28 + strlen(encoding)) {
    return -1;
  }
  const qbuf = newBytes(128);
  // ok, now send a query
  pg_sprintf(qbuf, PQsetClientEncoding$query, encoding);
  res = PQexec(conn, qbuf);
  if (res === null) {
    return -1;
  }
  if (res.resultStatus !== PGRES_COMMAND_OK) {
    status = -1;
  } else {
    // We rely on the backend to report the parameter value, and we'll
    // change state at that time.
    status = 0; // everything is ok
  }
  PQclear(res);
  return status;
}

export function PQsetErrorVerbosity(conn: PGconn, verbosity: PGVerbosity): PGVerbosity {
  let old: PGVerbosity = 0;
  if (conn === null) {
    return PQERRORS_DEFAULT;
  }
  old = conn.verbosity;
  conn.verbosity = verbosity;
  return old;
}

export function PQsetErrorContextVisibility(conn: PGconn, show_context: PGContextVisibility): PGContextVisibility {
  let old: PGContextVisibility = 0;
  if (conn === null) {
    return PQSHOW_CONTEXT_ERRORS;
  }
  old = conn.show_context;
  conn.show_context = show_context;
  return old;
}

export function PQsetNoticeReceiver(conn: PGconn, proc: PQnoticeReceiver, arg: any): PQnoticeReceiver {
  let old: PQnoticeReceiver = null;
  if (conn === null) {
    return null;
  }
  old = conn.noticeHooks.noticeRec;
  if (proc) {
    conn.noticeHooks.noticeRec = proc;
    conn.noticeHooks.noticeRecArg = arg;
  }
  return old;
}

export function PQsetNoticeProcessor(conn: PGconn, proc: PQnoticeProcessor, arg: any): PQnoticeProcessor {
  let old: PQnoticeProcessor = null;
  if (conn === null) {
    return null;
  }
  old = conn.noticeHooks.noticeProc;
  if (proc) {
    conn.noticeHooks.noticeProc = proc;
    conn.noticeHooks.noticeProcArg = arg;
  }
  return old;
}

/**
 * The default notice message receiver just gets the standard notice text
 * and sends it to the notice processor.  This two-level setup exists
 * mostly for backwards compatibility; perhaps we should deprecate use of
 * PQsetNoticeProcessor?
 */
export function defaultNoticeReceiver(arg: any, res: PGresult): void {
  // not used
  if (res.noticeHooks.noticeProc !== null) {
    res.noticeHooks.noticeProc(res.noticeHooks.noticeProcArg, PQresultErrorMessage(res));
  }
}

/**
 * The default notice message processor just prints the
 * message on stderr.  Applications can override this if they
 * want the messages to go elsewhere (a window, for example).
 * Note that simply discarding notices is probably a bad idea.
 */
export function defaultNoticeProcessor(arg: any, message: Ptr): void {
  // not used
  // Note: we expect the supplied string to end with a newline already.
  pg_fprintf(stderr, "%s", message);
}

/**
 * returns a pointer to the next token or NULL if the current
 * token doesn't match
 */
export function pwdfMatchesString(buf: Ptr, token: Ptr): Ptr {
  let tbuf$: Mem = null, tbuf = 0;
  let ttok$: Mem = null, ttok = 0;
  let bslash: boolean = false;
  if (buf === null || token === null) {
    return null;
  }
  tbuf$ = memOf(buf), tbuf = offOf(buf);
  ttok$ = memOf(token), ttok = offOf(token);
  if (tbuf$.i8[tbuf] === 42 /* \x2a */ && tbuf$.i8[tbuf + 1] === 58 /* ':' */) {
    return ptrTo(tbuf$, tbuf + 2);
  }
  while (tbuf$.i8[tbuf] !== 0) {
    if (tbuf$.i8[tbuf] === 92 /* '\' */ && !bslash) {
      tbuf++;
      bslash = true;
    }
    if (tbuf$.i8[tbuf] === 58 /* ':' */ && ttok$.i8[ttok] === 0 && !bslash) {
      return ptrTo(tbuf$, tbuf + 1);
    }
    bslash = false;
    if (ttok$.i8[ttok] === 0) {
      return null;
    }
    if (tbuf$.i8[tbuf] === ttok$.i8[ttok]) {
      tbuf++;
      ttok++;
    } else {
      return null;
    }
  }
  return null;
}

/**
 * Get a password from the password file. Return value is malloc'd.
 *
 * On failure, *errmsg is set to an error to be returned.  It is
 * left NULL on success, or if no password could be found.
 */
export function passwordFromFile(hostname: Ptr, port: Ptr, dbname: Ptr, username: Ptr, pgpassfile: Ptr, errmsg: Arr<Ptr>): Ptr {
  let $tmp: Ptr;
  let fp: FILE = null;
  errmsg[0] = null;
  if (dbname === null || dbname.$m.i8[dbname.$o] === 0 /* \x0 */) {
    return null;
  }
  if (username === null || username.$m.i8[username.$o] === 0 /* \x0 */) {
    return null;
  }
  // 'localhost' matches pghost of '' or the default socket directory
  if (hostname === null || hostname.$m.i8[hostname.$o] === 0 /* \x0 */) {
    hostname = $("localhost");
  } else if (is_unixsock_path(hostname)) {
    // We should probably use canonicalize_path(), but then we have to
    // bring path.c into libpq, and it doesn't seem worth it.
    if (strcmp(hostname, $("/tmp")) === 0) {
      hostname = $("localhost");
    }
  }
  if (port === null || port.$m.i8[port.$o] === 0 /* \x0 */) {
    port = $("5432");
  }
  // If password file cannot be opened, ignore it.
  fp = fopen(pgpassfile, $("r"));
  if (fp === null) {
    return null;
  }
  const stat_buf = new stat_();
  if (fstat(fileno(fp), stat_buf) !== 0) {
    fclose(fp);
    return null;
  }
  if (!((stat_buf.st_mode & 61440) === 32768)) {
    pg_fprintf(stderr, "WARNING: password file \"%s\" is not a plain file\n", pgpassfile);
    fclose(fp);
    return null;
  }
  // If password file is insecure, alert the user and ignore it.
  if (stat_buf.st_mode & (S_IRWXG | S_IRWXO)) {
    pg_fprintf(stderr, "WARNING: password file \"%s\" has group or world access; permissions should be u=rw (0600) or less\n", pgpassfile);
    fclose(fp);
    return null;
  }
  const buf = new PQExpBufferData();
  // Use an expansible buffer to accommodate any reasonable line length
  initPQExpBuffer(buf);
  while (feof(fp) === 0 && ferror(fp) === 0) {
    // Make sure there's a reasonable amount of room in the buffer
    if (enlargePQExpBuffer(buf, 128) === 0) {
      errmsg[0] = $("out of memory");
      break;
    }
    // Read some data, appending it to what we already have
    if (fgets(buf.data.$add(buf.len), buf.maxlen - buf.len | 0, fp) === null) {
      break;
    }
    buf.len += strlen(buf.data.$add(buf.len));
    // If we don't yet have a whole line, loop around to read more
    if (!(buf.len > 0 && buf.data.$i8(buf.len - 1) === 10 /* \xa */) && feof(fp) === 0) {
      continue;
    }
    // ignore comments
    if (buf.data.$i8(0) !== 35 /* '#' */) {
      let t: Ptr = buf.data;
      let len: number = 0;
      // strip trailing newline and carriage return
      len = pg_strip_crlf(t);
      if (len > 0 && (t = pwdfMatchesString(t, hostname)) !== null && (t = pwdfMatchesString(t, port)) !== null && (t = pwdfMatchesString(t, dbname)) !== null && (t = pwdfMatchesString(t, username)) !== null) {
        // Found a match.
        let ret: Ptr = null;
        let p1$: Mem = null, p1 = 0;
        let p2$: Mem = null, p2 = 0;
        ret = strdup(t);
        fclose(fp);
        memset(buf.data, 0, buf.maxlen);
        termPQExpBuffer(buf);
        if (ret === null) {
          errmsg[0] = $("out of memory");
          return null;
        }
        // De-escape password.
        for (p1$ = memOf($tmp = (p2$ = memOf(ret), p2 = offOf(ret), ret)), p1 = offOf($tmp); p1$.i8[p1] !== 58 /* ':' */ && p1$.i8[p1] !== 0 /* \x0 */; ++p1, ++p2) {
          if (p1$.i8[p1] === 92 /* '\' */ && p1$.i8[p1 + 1] !== 0 /* \x0 */) {
            ++p1;
          }
          p2$.i8[p2] = p1$.i8[p1];
        }
        p2$.i8[p2] = 0 /* \x0 */;
        return ret;
      }
    }
    // No match, reset buffer to prepare for next line.
    buf.len = 0;
  }
  fclose(fp);
  memset(buf.data, 0, buf.maxlen);
  termPQExpBuffer(buf);
  return null;
}

/**
 * If the connection failed due to bad password, we should mention
 * if we got the password from the pgpassfile.
 */
export function pgpassfileWarning(conn: PGconn): void {
  // If it was 'invalid authorization', add pgpassfile mention
  // only works with >= 9.0 servers
  if (conn.password_needed && pg_conn_host.at(conn.connhost, conn.whichhost).password !== null && conn.result !== null) {
    const sqlstate: Ptr = PQresultErrorField(conn.result, PG_DIAG_SQLSTATE);
    if (sqlstate !== null && strcmp(sqlstate, $("28P01")) === 0) {
      libpq_append_conn_error(conn, "password retrieved from file \"%s\"", conn.pgpassfile);
    }
  }
}

/**
 * Check if the SSL protocol value given in input is valid or not.
 * This is used as a sanity check routine for the connection parameters
 * ssl_min_protocol_version and ssl_max_protocol_version.
 */
export function sslVerifyProtocolVersion(version: Ptr): boolean {
  // An empty string and a NULL value are considered valid as it is
  // equivalent to ignoring the parameter.
  if (version === null || strlen(version) === 0) {
    return true;
  }
  if (pg_strcasecmp(version, $("TLSv1")) === 0 || pg_strcasecmp(version, $("TLSv1.1")) === 0 || pg_strcasecmp(version, $("TLSv1.2")) === 0 || pg_strcasecmp(version, $("TLSv1.3")) === 0) {
    return true;
  }
  // anything else is wrong
  return false;
}

/**
 * Ensure that the SSL protocol range given in input is correct.  The check
 * is performed on the input string to keep it TLS backend agnostic.  Input
 * to this function is expected verified with sslVerifyProtocolVersion().
 */
export function sslVerifyProtocolRange(min: Ptr, max: Ptr): boolean {
  // If at least one of the bounds is not set, the range is valid
  if (min === null || max === null || strlen(min) === 0 || strlen(max) === 0) {
    return true;
  }
  // If the minimum version is the lowest one we accept, then all options
  // for the maximum are valid.
  if (pg_strcasecmp(min, $("TLSv1")) === 0) {
    return true;
  }
  // The minimum bound is valid, and cannot be TLSv1, so using TLSv1 for the
  // maximum is incorrect.
  if (pg_strcasecmp(max, $("TLSv1")) === 0) {
    return false;
  }
  // At this point we know that we have a mix of TLSv1.1 through 1.3
  // versions.
  if (pg_strcasecmp(min, max) > 0) {
    return false;
  }
  return true;
}

/**
 * Obtain user's home directory, return in given buffer
 *
 * On Unix, this actually returns the user's home directory.  On Windows
 * it returns the PostgreSQL-specific application data folder.
 *
 * This is essentially the same as get_home_path(), but we don't use that
 * because we don't want to pull path.c into libpq (it pollutes application
 * namespace).
 *
 * Returns true on success, false on failure to obtain the directory name.
 *
 * CAUTION: although in most situations failure is unexpected, there are users
 * who like to run applications in a home-directory-less environment.  On
 * failure, you almost certainly DO NOT want to report an error.  Just act as
 * though whatever file you were hoping to find in the home directory isn't
 * there (which it isn't).
 */
export function pqGetHomeDirectory(buf: Ptr, bufsize: number): boolean {
  let home: Ptr = null;
  home = getenv($("HOME"));
  if (home !== null && home.$m.i8[home.$o] !== 0) {
    strlcpy(buf, home, bufsize);
    return true;
  } else {
    const pw = [null] as Arr<passwd>;
    let rc: number = 0;
    const tmpbuf = newBytes(1024);
    const pwbuf = new passwd();
    rc = getpwuid_r(geteuid(), pwbuf, tmpbuf, 1024, pw);
    if (rc !== 0 || pw[0] === null) {
      return false;
    }
    strlcpy(buf, pw[0].pw_dir, bufsize);
    return true;
  }
}

/**
 * Parse and try to interpret "value" as an integer value, and if successful,
 * store it in *result, complaining if there is any trailing garbage or an
 * overflow.  This allows any number of leading and trailing whitespaces.
 */
export function pqParseIntParam(value: Ptr, result: Arr<number>, conn: PGconn, context: Ptr): boolean {
  let end = [null] as Arr<Ptr>;
  let numval: number = 0;
  error: {
    result[0] = 0;
    // strtol(3) skips leading whitespaces
    set_errno(0);
    numval = strtol(value, end, 10);
    // If no progress was done during the parsing or an error happened, fail.
    // This tests properly for overflows of the result.
    if (samePtr(value, end[0]) || errno !== 0 || numval !== (numval | 0)) {
      break error;
    }
    // Skip any trailing whitespace; if anything but whitespace remains before
    // the terminating character, fail
    while (end[0].$i8(0) !== 0 /* \x0 */ && (__ctype_b_loc()[0][end[0].$i8(0) & 0xff] & _ISspace) !== 0) {
      end[0] = end[0].$add(1);
    }
    if (end[0].$i8(0) !== 0 /* \x0 */) {
      break error;
    }
    result[0] = numval | 0;
    return true;
  }
  libpq_append_conn_error(conn, "invalid integer value \"%s\" for connection option \"%s\"", value, context);
  return false;
}

/**
 * Parse and try to interpret "value" as a ProtocolVersion value, and if
 * successful, store it in *result.
 */
export function pqParseProtocolVersion(value: Ptr, result: Arr<ProtocolVersion>, conn: PGconn, context: Ptr): boolean {
  if (strcmp(value, $("latest")) === 0) {
    result[0] = PG_PROTOCOL_LATEST;
    return true;
  }
  if (strcmp(value, $("3.0")) === 0) {
    result[0] = 196608;
    return true;
  }
  // 3.1 never existed, we went straight from 3.0 to 3.2
  if (strcmp(value, $("3.2")) === 0) {
    result[0] = 196610;
    return true;
  }
  libpq_append_conn_error(conn, "invalid %s value: \"%s\"", context, value);
  return false;
}

/**
 * To keep the API consistent, the locking stubs are always provided, even
 * if they are not required.
 *
 * Since we neglected to provide any error-return convention in the
 * pgthreadlock_t API, we can't do much except Assert upon failure of any
 * mutex primitive.  Fortunately, such failures appear to be nonexistent in
 * the field.
 */
let default_threadlock$singlethread_lock: pthread_mutex_t = struct(pthread_mutex_t, { __data: { __lock: 0, __count: 0, __owner: 0, __nusers: 0, __kind: PTHREAD_MUTEX_TIMED_NP, __spins: 0, __elision: 0, __list: { __prev: null, __next: null } } });

export function default_threadlock(acquire: number): void {
  if (acquire) {
    if (pthread_mutex_lock(default_threadlock$singlethread_lock)) {
    }
  } else {
    if (pthread_mutex_unlock(default_threadlock$singlethread_lock)) {
    }
  }
}

export function PQregisterThreadLock(newhandler: pgthreadlock_t): pgthreadlock_t {
  const prev: pgthreadlock_t = pg_g_threadlock;
  if (newhandler) {
    pg_g_threadlock = newhandler;
  } else {
    pg_g_threadlock = default_threadlock;
  }
  return prev;
}

export function PQgetThreadLock(): pgthreadlock_t {
  return pg_g_threadlock;
}

// auth.c
//   Routines to handle network authentication
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/libpq/auth.c
import { Password_encryption } from '../commands/user.ts';
import { pg_be_oauth_mech } from './auth-oauth.ts';
import { CheckSASLAuth } from './auth-sasl.ts';
import { pg_be_scram_mech } from './auth-scram.ts';
import { secure_loaded_verify_locations } from './be-secure.ts';
import { get_password_type, get_role_password, md5_crypt_verify, md5_password_warnings, plain_crypt_verify } from './crypt.ts';
import { check_usermap, hba_authname, hba_getauthmethod } from './hba.ts';
import { PqCommMethods, pq_getbyte, pq_getmessage, pq_startmsgread } from './pqcomm.ts';
import { pq_beginmessage, pq_endmessage, pq_sendbytes } from './pqformat.ts';
import { am_db_walsender, am_walsender } from '../replication/walsender.ts';
import { proc_exit } from '../storage/ipc/ipc.ts';
import { log_connections } from '../tcop/backend_startup.ts';
import { errcode, errcode_for_socket_access, errdetail_log, errmsg } from '../utils/error/elog.ts';
import { MyClientConnectionInfo } from '../utils/init/miscinit.ts';
import { StoreConnectionWarning } from '../utils/init/postinit.ts';
import { MemoryContextStrdup, TopMemoryContext, pstrdup } from '../utils/mmgr/mcxt.ts';
import { pg_freeaddrinfo_all, pg_getaddrinfo_all, pg_getnameinfo_all } from '../../common/ip.ts';
import { psprintf } from '../../common/psprintf.ts';
import { initStringInfo } from '../../common/stringinfo.ts';
import { STATUS_EOF, STATUS_ERROR, STATUS_OK } from '../../include/c.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { PG_MAX_AUTH_TOKEN_LENGTH } from '../../include/libpq/auth.ts';
import { PASSWORD_TYPE_MD5 } from '../../include/libpq/crypt.ts';
import { clientCertCN, clientCertDN, clientCertFull, clientCertOff, uaBSD, uaCert, uaGSS, uaIdent, uaImplicitReject, uaLDAP, uaMD5, uaOAuth, uaPAM, uaPassword, uaPeer, uaReject, uaSCRAM, uaSSPI, uaTrust } from '../../include/libpq/hba.ts';
import { SockAddr } from '../../include/libpq/pqcomm.ts';
import { pq_sendint32 } from '../../include/libpq/pqformat.inline.ts';
import { AUTH_REQ_MD5, AUTH_REQ_OK, AUTH_REQ_PASSWORD, AUTH_REQ_SASL_FIN, PqMsg_AuthenticationRequest, PqMsg_PasswordMessage } from '../../include/libpq/protocol.ts';
import { PGINVALID_SOCKET } from '../../include/port.ts';
import { AI_NUMERICHOST, EINTR, ENOSYS, NI_NUMERICHOST, NI_NUMERICSERV, SOCK_STREAM, __CONST_SOCKADDR_ARG, addrinfo, passwd } from '../../include/system.ts';
import { LOG_CONNECTION_AUTHENTICATION } from '../../include/tcop/backend_startup.ts';
import { FATAL, FATAL_CLIENT_ONLY } from '../../include/utils/elog.ts';
import { ERRCODE_INVALID_AUTHORIZATION_SPECIFICATION, ERRCODE_INVALID_PASSWORD } from '../../include/utils/errcodes.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Mem, Ptr, memOf, newBytes, offOf, setPlain, struct } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { bind, close, connect, getpeereid, recv, send, socket } from '../../runtime/io.ts';
import { errno, set_errno, strcmp, strlen } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, abort } from '../../runtime/process.ts';
import { gai_strerror, getpwuid_r, pg_strong_random } from '../../runtime/sys.ts';
import type { ClientAuthentication_hook_type } from '../../include/libpq/auth.ts';
import type { PasswordType } from '../../include/libpq/crypt.ts';
import type { Port } from '../../include/libpq/libpq-be.ts';
import type { AuthRequest } from '../../include/libpq/pqcomm.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { pgsocket } from '../../include/port.ts';

export const IDENT_USERNAME_MAX = 512;
export const IDENT_PORT = 113;

/** For error reports. */
const $c = 'auth.c';

// Global authentication functions
// Password-based authentication methods (password, md5, and scram-sha-256)
// Ident authentication
// Max size of username ident server can return (per RFC 1413)
// Standard TCP port number for Ident service.  Assigned by IANA
// Peer authentication
// PAM authentication
// USE_PAM
// BSD authentication
// USE_BSD_AUTH
// LDAP authentication
// USE_LDAP
// Cert authentication
// Kerberos and GSSAPI GUCs
export let pg_krb_server_keyfile: Ptr = null;
export function set_pg_krb_server_keyfile(v: Ptr): Ptr { return (pg_krb_server_keyfile = v); }

export let pg_krb_caseins_users: boolean = false;
export function set_pg_krb_caseins_users(v: boolean): boolean { return (pg_krb_caseins_users = v); }

export let pg_gss_accept_delegation: boolean = false;
export function set_pg_gss_accept_delegation(v: boolean): boolean { return (pg_gss_accept_delegation = v); }

// GSSAPI Authentication
// ENABLE_GSS
// SSPI Authentication
// Global authentication functions
// This hook allows plugins to get control following client authentication,
// but before the user has been informed about the results.  It could be used
// to record login events, insert a delay after failed authentication, etc.
export let ClientAuthentication_hook: ClientAuthentication_hook_type = null;
export function set_ClientAuthentication_hook(v: ClientAuthentication_hook_type): ClientAuthentication_hook_type { return (ClientAuthentication_hook = v); }

/**
 * Tell the user the authentication failed, but not (much about) why.
 *
 * There is a tradeoff here between security concerns and making life
 * unnecessarily difficult for legitimate users.  We would not, for example,
 * want to report the password we were expecting to receive...
 * But it seems useful to report the username and authorization method
 * in use, and these are items that must be presumed known to an attacker
 * anyway.
 * Note that many sorts of failure report additional information in the
 * postmaster log, which we hope is only readable by good guys.  In
 * particular, if logdetail isn't NULL, we send that string to the log
 * when the elevel allows.
 */
export function auth_failed(port: Port, elevel: number, status: number, logdetail: Ptr): void {
  let errstr: Ptr = null;
  let cdetail: Ptr = null;
  let errcode_return: number = ERRCODE_INVALID_AUTHORIZATION_SPECIFICATION; // we must exit here
  // If we failed due to EOF from client, just quit; there's no point in
  // trying to send a message to the client, and not much point in logging
  // the failure in the postmaster log.  (Logging the failure might be
  // desirable, were it not for the fact that libpq closes the connection
  // unceremoniously if challenged for a password when it hasn't got one to
  // send.  We'll get a useless log entry for every psql connection under
  // password auth, even if it's perfectly successful, if we log STATUS_EOF
  // events.)
  if (status === STATUS_EOF) {
    proc_exit(0);
  }
  switch (port.hba.auth_method) {
    case uaReject:
    case uaImplicitReject:
      errstr = $("authentication failed for user \"%s\": host rejected");
      break;
    case uaTrust:
      errstr = $("\"trust\" authentication failed for user \"%s\"");
      break;
    case uaIdent:
      errstr = $("Ident authentication failed for user \"%s\"");
      break;
    case uaPeer:
      errstr = $("Peer authentication failed for user \"%s\"");
      break;
    case uaPassword:
    case uaMD5:
    case uaSCRAM:
      errstr = $("password authentication failed for user \"%s\"");
      // We use it to indicate if a .pgpass password failed.
      errcode_return = ERRCODE_INVALID_PASSWORD;
      break;
    case uaGSS:
      errstr = $("GSSAPI authentication failed for user \"%s\"");
      break;
    case uaSSPI:
      errstr = $("SSPI authentication failed for user \"%s\"");
      break;
    case uaPAM:
      errstr = $("PAM authentication failed for user \"%s\"");
      break;
    case uaBSD:
      errstr = $("BSD authentication failed for user \"%s\"");
      break;
    case uaLDAP:
      errstr = $("LDAP authentication failed for user \"%s\"");
      break;
    case uaCert:
      errstr = $("certificate authentication failed for user \"%s\"");
      break;
    case uaOAuth:
      errstr = $("OAuth bearer authentication failed for user \"%s\"");
      break;
    default:
      errstr = $("authentication failed for user \"%s\": invalid authentication method");
      break;
  }
  cdetail = psprintf("Connection matched file \"%s\" line %d: \"%s\"", port.hba.sourcefile, port.hba.linenumber, port.hba.rawline);
  if (logdetail) {
    logdetail = psprintf("%s\n%s", logdetail, cdetail);
  } else {
    logdetail = cdetail;
  }
  ereport(elevel, $c, 313, 'auth_failed')?.(errcode(errcode_return), errmsg(errstr, port.user_name), logdetail ? errdetail_log("%s", logdetail) : 0);
  // doesn't return
  abort();
}

/**
 * Sets the authenticated identity for the current user.  The provided string
 * will be stored into MyClientConnectionInfo, alongside the current HBA
 * method in use.  The ID will be logged if log_connections has the
 * 'authentication' option specified.
 *
 * Auth methods should call this routine exactly once, as soon as the user is
 * successfully authenticated, even if they have reasons to know that
 * authorization will fail later.
 *
 * The provided string will be copied into TopMemoryContext, to match the
 * lifetime of MyClientConnectionInfo, so it is safe to pass a string that is
 * managed by an external library.
 */
export function set_authn_id(port: Port, id: Ptr): void {
  if (MyClientConnectionInfo.authn_id) {
    // An existing authn_id should never be overwritten; that means two
    // authentication providers are fighting (or one is fighting itself).
    // Don't leak any authn details to the client, but don't let the
    // connection continue, either.
    throw ereport(22, $c, 350, 'set_authn_id')(errmsg("authentication identifier set more than once"), errdetail_log("previous identifier: \"%s\"; new identifier: \"%s\"", MyClientConnectionInfo.authn_id, id));
  }
  MyClientConnectionInfo.authn_id = MemoryContextStrdup(TopMemoryContext, id);
  MyClientConnectionInfo.auth_method = port.hba.auth_method;
  if (log_connections & LOG_CONNECTION_AUTHENTICATION) {
    ereport(15, $c, 361, 'set_authn_id')?.(errmsg("connection authenticated: identity=\"%s\" method=%s (%s:%d)", MyClientConnectionInfo.authn_id, hba_authname(MyClientConnectionInfo.auth_method), port.hba.sourcefile, port.hba.linenumber));
  }
}

/**
 * Client authentication starts here.  If there is an error, this
 * function does not return and the backend process is terminated.
 */
export function ClientAuthentication(port: Port): void {
  let status: number = STATUS_ERROR;
  const logdetail = [null] as Arr<Ptr>;
  // "Abandoned" is a SASL-specific state similar to STATUS_EOF, in that we
  // don't want to generate any server logs. But it's caused by an in-band
  // client action that requires a server response, not an out-of-band
  // connection closure, so we can't just proc_exit() like we do with
  // STATUS_EOF.
  const abandoned = [false];
  // Get the authentication method to use for this frontend/database
  // combination.  Note: we do not parse the file at this point; this has
  // already been done elsewhere.  hba.c dropped an error message into the
  // server logfile if parsing the hba config file failed.
  hba_getauthmethod(port);
  CHECK_FOR_INTERRUPTS();
  // This is the first point where we have access to the hba record for the
  // current connection, so perform any verifications based on the hba
  // options field that should be done *before* the authentication here.
  if (port.hba.clientcert !== clientCertOff) {
    // If we haven't loaded a root certificate store, fail
    if (!secure_loaded_verify_locations()) {
      throw ereport(22, $c, 409, 'ClientAuthentication')(errcode(22), errmsg("client certificates can only be checked if a root certificate store is available"));
    }
    // If we loaded a root certificate store, and if a certificate is
    // present on the client, then it has been verified against our root
    // certificate store, and the connection would have been aborted
    // already if it didn't verify ok.
    if (!port.peer_cert_valid) {
      throw ereport(22, $c, 420, 'ClientAuthentication')(errcode(514), errmsg("connection requires a valid client certificate"));
    }
  }
  // Now proceed to do the actual authentication check
  switch (port.hba.auth_method) {
    case uaReject:
      {
        // An explicit "reject" entry in pg_hba.conf.  This report exposes
        // the fact that there's an explicit reject entry, which is
        // perhaps not so desirable from a security standpoint; but the
        // message for an implicit reject could confuse the DBA a lot when
        // the true situation is a match to an explicit reject.  And we
        // don't want to change the message for an implicit reject.  As
        // noted below, the additional information shown here doesn't
        // expose anything not known to an attacker.
        let encryption_state: Ptr = null;
        const hostinfo = newBytes(1025);
        pg_getnameinfo_all(port.raddr, port.raddr.salen | 0, hostinfo, 1025, null, 0, NI_NUMERICHOST);
        encryption_state = port.ssl_in_use ? $("SSL encryption") : $("no encryption");
        if (am_walsender && !am_db_walsender) {
          throw ereport(22, $c, 461, 'ClientAuthentication')(errcode(514), errmsg("pg_hba.conf rejects replication connection for host \"%s\", user \"%s\", %s", hostinfo, port.user_name, encryption_state));
        } else {
          // translator: last %s describes encryption state
          throw ereport(22, $c, 468, 'ClientAuthentication')(errcode(514), errmsg("pg_hba.conf rejects connection for host \"%s\", user \"%s\", database \"%s\", %s", hostinfo, port.user_name, port.database_name, encryption_state));
        }
        // translator: last %s describes encryption state
        break;
      }
    case uaImplicitReject:
      {
        // No matching entry, so tell the user we fell through.
        //
        // NOTE: the extra info reported here is not a security breach,
        // because all that info is known at the frontend and must be
        // assumed known to bad guys.  We're merely helping out the less
        // clueful good guys.
        let encryption_state: Ptr = null;
        const hostinfo = newBytes(1025);
        pg_getnameinfo_all(port.raddr, port.raddr.salen | 0, hostinfo, 1025, null, 0, NI_NUMERICHOST);
        encryption_state = port.ssl_in_use ? $("SSL encryption") : $("no encryption");
        if (am_walsender && !am_db_walsender) {
          throw ereport(22, $c, 528, 'ClientAuthentication')(errcode(514), errmsg("no pg_hba.conf entry for replication connection from host \"%s\", user \"%s\", %s", hostinfo, port.user_name, encryption_state), port.remote_hostname ? port.remote_hostname_resolv === 1 ? errdetail_log("Client IP address resolved to \"%s\", forward lookup matches.", port.remote_hostname) : port.remote_hostname_resolv === 0 ? errdetail_log("Client IP address resolved to \"%s\", forward lookup not checked.", port.remote_hostname) : port.remote_hostname_resolv === -1 ? errdetail_log("Client IP address resolved to \"%s\", forward lookup does not match.", port.remote_hostname) : port.remote_hostname_resolv === -2 ? errdetail_log("Could not translate client host name \"%s\" to IP address: %s.", port.remote_hostname, gai_strerror(port.remote_hostname_errcode)) : 0 : port.remote_hostname_resolv === -2 ? errdetail_log("Could not resolve client IP address to a host name: %s.", gai_strerror(port.remote_hostname_errcode)) : 0);
        } else {
          // translator: last %s describes encryption state
          throw ereport(22, $c, 536, 'ClientAuthentication')(errcode(514), errmsg("no pg_hba.conf entry for host \"%s\", user \"%s\", database \"%s\", %s", hostinfo, port.user_name, port.database_name, encryption_state), port.remote_hostname ? port.remote_hostname_resolv === 1 ? errdetail_log("Client IP address resolved to \"%s\", forward lookup matches.", port.remote_hostname) : port.remote_hostname_resolv === 0 ? errdetail_log("Client IP address resolved to \"%s\", forward lookup not checked.", port.remote_hostname) : port.remote_hostname_resolv === -1 ? errdetail_log("Client IP address resolved to \"%s\", forward lookup does not match.", port.remote_hostname) : port.remote_hostname_resolv === -2 ? errdetail_log("Could not translate client host name \"%s\" to IP address: %s.", port.remote_hostname, gai_strerror(port.remote_hostname_errcode)) : 0 : port.remote_hostname_resolv === -2 ? errdetail_log("Could not resolve client IP address to a host name: %s.", gai_strerror(port.remote_hostname_errcode)) : 0);
        }
        // translator: last %s describes encryption state
        break;
      }
    case uaGSS:
      break;
    case uaSSPI:
      break;
    case uaPeer:
      status = auth_peer(port);
      break;
    case uaIdent:
      status = ident_inet(port);
      break;
    case uaMD5:
    case uaSCRAM:
      status = CheckPWChallengeAuth(port, logdetail);
      break;
    case uaPassword:
      status = CheckPasswordAuth(port, logdetail);
      break;
    case uaPAM:
      // USE_PAM
      break;
    case uaBSD:
      // USE_BSD_AUTH
      break;
    case uaLDAP:
      break;
    case uaCert:
    // uaCert will be treated as if clientcert=verify-full (uaTrust)
    case uaTrust:
      status = STATUS_OK;
      break;
    case uaOAuth:
      status = CheckSASLAuth(pg_be_oauth_mech, port, null, logdetail, abandoned);
      break;
  }
  if (status === STATUS_OK && port.hba.clientcert === clientCertFull || port.hba.auth_method === uaCert) {
    // Make sure we only check the certificate if we use the cert method
    // or verify-full option.
    status = CheckCertAuth(port);
  }
  if ((log_connections & LOG_CONNECTION_AUTHENTICATION) !== 0 && status === STATUS_OK && MyClientConnectionInfo.authn_id === null) {
    // Normally, if log_connections is set, the call to set_authn_id()
    // will log the connection.  However, if that function is never
    // called, perhaps because the trust method is in use, then we handle
    // the logging here instead.
    ereport(15, $c, 660, 'ClientAuthentication')?.(errmsg("connection authenticated: user=\"%s\" method=%s (%s:%d)", port.user_name, hba_authname(port.hba.auth_method), port.hba.sourcefile, port.hba.linenumber));
  }
  if (ClientAuthentication_hook) {
    ClientAuthentication_hook(port, status);
  }
  if (status === STATUS_OK) {
    sendAuthRequest(port, AUTH_REQ_OK, null, 0);
  } else {
    auth_failed(port, abandoned[0] ? FATAL_CLIENT_ONLY : FATAL, status, logdetail[0]);
  }
}

/** Send an authentication request packet to the frontend. */
export function sendAuthRequest(port: Port, areq: AuthRequest, extradata: any, extralen: number): void {
  CHECK_FOR_INTERRUPTS();
  const buf = new StringInfoData();
  pq_beginmessage(buf, PqMsg_AuthenticationRequest);
  pq_sendint32(buf, (areq | 0) >>> 0);
  if (extralen > 0) {
    pq_sendbytes(buf, extradata, extralen);
  }
  pq_endmessage(buf);
  // Flush message so client will see it, except for AUTH_REQ_OK and
  // AUTH_REQ_SASL_FIN, which need not be sent until we are ready for
  // queries.
  if (areq !== AUTH_REQ_OK && areq !== AUTH_REQ_SASL_FIN) {
    PqCommMethods.flush();
  }
  CHECK_FOR_INTERRUPTS();
}

/**
 * Collect password response packet from frontend.
 *
 * Returns NULL if couldn't get password, else palloc'd string.
 */
export function recv_password_packet(port: Port): Ptr {
  let mtype: number = 0;
  pq_startmsgread();
  // Expect 'p' message type
  mtype = pq_getbyte();
  if (mtype !== PqMsg_PasswordMessage) {
    // If the client just disconnects without offering a password, don't
    // make a log entry.  This is legal per protocol spec and in fact
    // commonly done by psql, so complaining just clutters the log.
    if (mtype !== -1) {
      throw ereport(21, $c, 731, 'recv_password_packet')(errcode(16908800), errmsg("expected password response, got message type %d", mtype));
    }
    return null; // EOF or bad message type
  }
  const buf = new StringInfoData();
  initStringInfo(buf);
  if (pq_getmessage(buf, PG_MAX_AUTH_TOKEN_LENGTH)) { // receive password
    // EOF - pq_getmessage already logged a suitable message
    pfree(buf.data);
    return null;
  }
  // Apply sanity check: password packet length should agree with length of
  // contained string.  Note it is safe to use strlen here because
  // StringInfo is guaranteed to have an appended '\0'.
  if (strlen(buf.data) + 1 !== buf.len) {
    throw ereport(21, $c, 752, 'recv_password_packet')(errcode(16908800), errmsg("invalid password packet size"));
  }
  // Don't allow an empty password. Libpq treats an empty password the same
  // as no password at all, and won't even try to authenticate. But other
  // clients might, so allowing it would be confusing.
  //
  // Note that this only catches an empty password sent by the client in
  // plaintext. There's also a check in CREATE/ALTER USER that prevents an
  // empty string from being stored as a user's password in the first place.
  // We rely on that for MD5 and SCRAM authentication, but we still need
  // this check here, to prevent an empty password from being used with
  // authentication methods that check the password against an external
  // system, like PAM and LDAP.
  if (buf.len === 1) {
    throw ereport(21, $c, 770, 'recv_password_packet')(errcode(16908802), errmsg("empty password returned by client"));
  }
  // Do not echo password to logs, for security.
  elog(10, $c, 775, 'recv_password_packet')?.("received password packet");
  // Return the received string.  Note we do not attempt to do any
  // character-set conversion on it; since we don't yet know the client's
  // encoding, there wouldn't be much point.
  return buf.data;
}

// Password-based authentication mechanisms

/** Plaintext password authentication. */
export function CheckPasswordAuth(port: Port, logdetail: Arr<Ptr>): number {
  let passwd_: Ptr = null;
  let result: number = 0;
  let shadow_pass: Ptr = null;
  let md5_password: boolean = false;
  sendAuthRequest(port, AUTH_REQ_PASSWORD, null, 0);
  passwd_ = recv_password_packet(port);
  if (passwd_ === null) {
    return STATUS_EOF; // client wouldn't send password
  }
  shadow_pass = get_role_password(port.user_name, logdetail);
  if (shadow_pass) {
    result = plain_crypt_verify(port.user_name, shadow_pass, passwd_, logdetail);
    md5_password = get_password_type(shadow_pass) === PASSWORD_TYPE_MD5;
  } else {
    result = STATUS_ERROR;
  }
  if (shadow_pass) {
    pfree(shadow_pass);
  }
  pfree(passwd_);
  if (result === STATUS_OK) {
    if (md5_password) {
      queue_md5_password_warning();
    }
    set_authn_id(port, port.user_name);
  }
  return result;
}

/** MD5 and SCRAM authentication. */
export function CheckPWChallengeAuth(port: Port, logdetail: Arr<Ptr>): number {
  let auth_result: number = 0;
  let shadow_pass: Ptr = null;
  let pwtype: PasswordType = 0;
  // First look up the user's password.
  shadow_pass = get_role_password(port.user_name, logdetail);
  // If the user does not exist, or has no password or it's expired, we
  // still go through the motions of authentication, to avoid revealing to
  // the client that the user didn't exist.  If 'md5' is allowed, we choose
  // whether to use 'md5' or 'scram-sha-256' authentication based on current
  // password_encryption setting.  The idea is that most genuine users
  // probably have a password of that type, and if we pretend that this user
  // had a password of that type, too, it "blends in" best.
  if (shadow_pass === null) {
    pwtype = Password_encryption >>> 0;
  } else {
    pwtype = get_password_type(shadow_pass);
  }
  // If 'md5' authentication is allowed, decide whether to perform 'md5' or
  // 'scram-sha-256' authentication based on the type of password the user
  // has.  If it's an MD5 hash, we must do MD5 authentication, and if it's a
  // SCRAM secret, we must do SCRAM authentication.
  //
  // If MD5 authentication is not allowed, always use SCRAM.  If the user
  // had an MD5 password, CheckSASLAuth() with the SCRAM mechanism will
  // fail.
  if (port.hba.auth_method === uaMD5 && pwtype === PASSWORD_TYPE_MD5) {
    auth_result = CheckMD5Auth(port, shadow_pass, logdetail);
  } else {
    auth_result = CheckSASLAuth(pg_be_scram_mech, port, shadow_pass, logdetail, null); // can't abandon SCRAM
  }
  if (shadow_pass) {
    pfree(shadow_pass);
  } else {
    // If get_role_password() returned error, authentication better not
    // have succeeded.
  }
  if (auth_result === STATUS_OK) {
    set_authn_id(port, port.user_name);
  }
  return auth_result;
}

export function CheckMD5Auth(port: Port, shadow_pass: Ptr, logdetail: Arr<Ptr>): number {
  // Password salt
  let passwd_: Ptr = null;
  let result: number = 0;
  const md5Salt = newBytes(4);
  // include the salt to use for computing the response
  if (!pg_strong_random(md5Salt, 4)) {
    ereport(15, $c, 905, 'CheckMD5Auth')?.(errmsg("could not generate random MD5 salt"));
    return STATUS_ERROR;
  }
  sendAuthRequest(port, AUTH_REQ_MD5, md5Salt, 4);
  passwd_ = recv_password_packet(port);
  if (passwd_ === null) {
    return STATUS_EOF; // client wouldn't send password
  }
  if (shadow_pass) {
    result = md5_crypt_verify(port.user_name, shadow_pass, passwd_, md5Salt, 4, logdetail);
  } else {
    result = STATUS_ERROR;
  }
  pfree(passwd_);
  if (result === STATUS_OK) {
    queue_md5_password_warning();
  }
  return result;
}

export function md5_password_warning_enabled(): boolean {
  return md5_password_warnings;
}

export function queue_md5_password_warning(): void {
  let oldcontext: MemoryContextData = null;
  let warning: Ptr = null;
  let detail: Ptr = null;
  oldcontext = MemoryContextSwitchTo(TopMemoryContext);
  warning = pstrdup($("authenticated with an MD5-encrypted password"));
  detail = pstrdup($("MD5 password support is deprecated and will be removed in a future release of PostgreSQL."));
  StoreConnectionWarning(warning, detail, md5_password_warning_enabled);
  MemoryContextSwitchTo(oldcontext);
}

// GSSAPI authentication system

// ENABLE_GSS

// SSPI authentication system

// ENABLE_SSPI

// Ident authentication system

/** Per RFC 1413, space and tab are whitespace in ident messages. */
export function is_ident_whitespace(c: number): boolean {
  return c === 32 /* ' ' */ || c === 9 /* \x9 */;
}

/**
 * Parse the string "*ident_response" as a response from a query to an Ident
 * server.  If it's a normal response indicating a user name, return true
 * and store the user name at *ident_user. If it's anything else,
 * return false.
 */
export function interpret_ident_response(ident_response: Ptr, ident_user: Ptr): boolean {
  let cursor$: Mem = memOf(ident_response), cursor = offOf(ident_response); // Cursor into *ident_response
  // Ident's response, in the telnet tradition, should end in crlf (\r\n).
  if (strlen(ident_response) < 2) {
    return false;
  } else if (ident_response.$m.i8[ident_response.$o + (strlen(ident_response) - 2)] !== 13 /* \xd */) {
    return false;
  } else {
    while (cursor$.i8[cursor] !== 58 /* ':' */ && cursor$.i8[cursor] !== 13 /* \xd */) {
      cursor++; // skip port field
    }
    if (cursor$.i8[cursor] !== 58 /* ':' */) {
      return false;
    } else {
      // We're positioned to colon before response type field
      let i: number = 0; // Index into *response_type
      cursor++; // Go over colon
      while (is_ident_whitespace(cursor$.i8[cursor])) {
        cursor++; // skip blanks
      }
      i = 0;
      const response_type = newBytes(80);
      while (cursor$.i8[cursor] !== 58 /* ':' */ && cursor$.i8[cursor] !== 13 /* \xd */ && !is_ident_whitespace(cursor$.i8[cursor]) && i < 79) {
        response_type.$m.i8[response_type.$o + i++] = cursor$.i8[cursor++];
      }
      response_type.$m.i8[response_type.$o + i] = 0 /* \x0 */;
      while (is_ident_whitespace(cursor$.i8[cursor])) {
        cursor++; // skip blanks
      }
      if (strcmp(response_type, $("USERID")) !== 0) {
        return false;
      } else {
        // It's a USERID response.  Good.  "cursor" should be pointing
        // to the colon that precedes the operating system type.
        if (cursor$.i8[cursor] !== 58 /* ':' */) {
          return false;
        } else {
          cursor++; // Go over colon
          // Skip over operating system field.
          while (cursor$.i8[cursor] !== 58 /* ':' */ && cursor$.i8[cursor] !== 13 /* \xd */) {
            cursor++;
          }
          if (cursor$.i8[cursor] !== 58 /* ':' */) {
            return false;
          } else {
            cursor++; // Go over colon
            while (is_ident_whitespace(cursor$.i8[cursor])) {
              cursor++; // skip blanks
            }
            // Rest of line is user name.  Copy it over.
            i = 0;
            while (cursor$.i8[cursor] !== 13 /* \xd */ && i < IDENT_USERNAME_MAX) {
              ident_user.$m.i8[ident_user.$o + i++] = cursor$.i8[cursor++];
            }
            ident_user.$m.i8[ident_user.$o + i] = 0 /* \x0 */;
            return true;
          }
        }
      }
    }
  }
}

/**
 * Talk to the ident server on "remote_addr" and find out who
 * owns the tcp connection to "local_addr"
 * If the username is successfully retrieved, check the usermap.
 *
 * XXX: Using WaitLatchOrSocket() and doing a CHECK_FOR_INTERRUPTS() if the
 * latch was set would improve the responsiveness to timeouts/cancellations.
 */
export function ident_inet(port: Port): number {
  let remote_addr: SockAddr;
  let local_addr: SockAddr;
  let ident_user: Ptr;
  let sock_fd: pgsocket = 0;
  let rc: number = 0;
  let ident_return: boolean = false;
  let remote_addr_s: Ptr;
  let remote_port: Ptr;
  let local_addr_s: Ptr;
  let local_port: Ptr;
  let ident_port: Ptr;
  let ident_query: Ptr;
  let ident_response: Ptr;
  let ident_serv = [null] as Arr<addrinfo>;
  let la = [null] as Arr<addrinfo>;
  let hints: addrinfo;
  ident_inet_done: {
    remote_addr = setPlain(SockAddr.alloc(), port.raddr, 136);
    local_addr = setPlain(SockAddr.alloc(), port.laddr, 136);
    ident_user = newBytes(513);
    sock_fd = PGINVALID_SOCKET; // for talking to Ident server // Return code from a locally called function
    remote_addr_s = newBytes(1025);
    remote_port = newBytes(32);
    local_addr_s = newBytes(1025);
    local_port = newBytes(32);
    ident_port = newBytes(32);
    ident_query = newBytes(80);
    ident_response = newBytes(592);
    ident_serv[0] = null;
    la[0] = null;
    hints = new addrinfo();
    // Might look a little weird to first convert it to text and then back to
    // sockaddr, but it's protocol independent.
    pg_getnameinfo_all(remote_addr, remote_addr.salen | 0, remote_addr_s, 1025, remote_port, 32, NI_NUMERICHOST | NI_NUMERICSERV);
    pg_getnameinfo_all(local_addr, local_addr.salen | 0, local_addr_s, 1025, local_port, 32, NI_NUMERICHOST | NI_NUMERICSERV);
    pg_snprintf(ident_port, 32, "%d", IDENT_PORT);
    hints.ai_flags = AI_NUMERICHOST;
    hints.ai_family = remote_addr.$m.getU16(remote_addr.$o /* addr.ss_family */);
    hints.ai_socktype = SOCK_STREAM;
    hints.ai_protocol = 0;
    hints.ai_addrlen = 0;
    hints.ai_canonname = null;
    hints.ai_addr = null;
    hints.ai_next = null;
    rc = pg_getaddrinfo_all(remote_addr_s, ident_port, hints, ident_serv);
    if (rc !== 0 || ident_serv[0] === null) {
      // we don't expect this to happen
      ident_return = false;
      break ident_inet_done;
    }
    hints.ai_flags = AI_NUMERICHOST;
    hints.ai_family = local_addr.$m.getU16(local_addr.$o /* addr.ss_family */);
    hints.ai_socktype = SOCK_STREAM;
    hints.ai_protocol = 0;
    hints.ai_addrlen = 0;
    hints.ai_canonname = null;
    hints.ai_addr = null;
    hints.ai_next = null;
    rc = pg_getaddrinfo_all(local_addr_s, null, hints, la);
    if (rc !== 0 || la[0] === null) {
      // we don't expect this to happen
      ident_return = false;
      break ident_inet_done;
    }
    sock_fd = socket(ident_serv[0].ai_family, ident_serv[0].ai_socktype, ident_serv[0].ai_protocol);
    if (sock_fd === PGINVALID_SOCKET) {
      ereport(15, $c, 1787, 'ident_inet')?.(errcode_for_socket_access(), errmsg("could not create socket for Ident connection: %m"));
      ident_return = false;
      break ident_inet_done;
    }
    // Bind to the address which the client originally contacted, otherwise
    // the ident server won't be able to match up the right connection. This
    // is necessary if the PostgreSQL server is running on an IP alias.
    rc = bind(sock_fd, struct(__CONST_SOCKADDR_ARG, { __sockaddr__: la[0].ai_addr }), la[0].ai_addrlen);
    if (rc !== 0) {
      ereport(15, $c, 1802, 'ident_inet')?.(errcode_for_socket_access(), errmsg("could not bind to local address \"%s\": %m", local_addr_s));
      ident_return = false;
      break ident_inet_done;
    }
    rc = connect(sock_fd, struct(__CONST_SOCKADDR_ARG, { __sockaddr__: ident_serv[0].ai_addr }), ident_serv[0].ai_addrlen);
    if (rc !== 0) {
      ereport(15, $c, 1814, 'ident_inet')?.(errcode_for_socket_access(), errmsg("could not connect to Ident server at address \"%s\", port %s: %m", remote_addr_s, ident_port));
      ident_return = false;
      break ident_inet_done;
    }
    // The query we send to the Ident server
    pg_snprintf(ident_query, 80, "%s,%s\r\n", remote_port, local_port);
    // loop in case send is interrupted
    do {
      CHECK_FOR_INTERRUPTS();
      rc = send(sock_fd, ident_query, strlen(ident_query), 0) | 0;
    } while (rc < 0 && errno === EINTR);
    if (rc < 0) {
      ereport(15, $c, 1836, 'ident_inet')?.(errcode_for_socket_access(), errmsg("could not send query to Ident server at address \"%s\", port %s: %m", remote_addr_s, ident_port));
      ident_return = false;
      break ident_inet_done;
    }
    do {
      CHECK_FOR_INTERRUPTS();
      rc = recv(sock_fd, ident_response, 591, 0) | 0;
    } while (rc < 0 && errno === EINTR);
    if (rc < 0) {
      ereport(15, $c, 1853, 'ident_inet')?.(errcode_for_socket_access(), errmsg("could not receive response from Ident server at address \"%s\", port %s: %m", remote_addr_s, ident_port));
      ident_return = false;
      break ident_inet_done;
    }
    ident_response.$m.i8[ident_response.$o + rc] = 0 /* \x0 */;
    ident_return = interpret_ident_response(ident_response, ident_user);
    if (!ident_return) {
      ereport(15, $c, 1864, 'ident_inet')?.(errmsg("invalidly formatted response from Ident server: \"%s\"", ident_response));
    }
  }
  if (sock_fd !== PGINVALID_SOCKET) {
    close(sock_fd);
  }
  if (ident_serv[0]) {
    pg_freeaddrinfo_all(remote_addr.$m.getU16(remote_addr.$o /* addr.ss_family */), ident_serv[0]);
  }
  if (la[0]) {
    pg_freeaddrinfo_all(local_addr.$m.getU16(local_addr.$o /* addr.ss_family */), la[0]);
  }
  if (ident_return) {
    // Success!  Store the identity, then check the usermap. Note that
    // setting the authenticated identity is done before checking the
    // usermap, because at this point authentication has succeeded.
    set_authn_id(port, ident_user);
    return check_usermap(port.hba.usermap, port.user_name, ident_user, false);
  }
  return STATUS_ERROR;
}

// Peer authentication system

/**
 * Ask kernel about the credentials of the connecting process,
 * determine the symbolic name of the corresponding user, and check
 * if valid per the usermap.
 *
 * Iff authorized, return STATUS_OK, otherwise return STATUS_ERROR.
 */
export function auth_peer(port: Port): number {
  const uid = [0];
  const gid = [0];
  const pw = [null] as Arr<passwd>;
  let rc: number = 0;
  let ret: number = 0;
  if (getpeereid(port.sock, uid, gid) !== 0) {
    // Provide special error message if getpeereid is a stub
    if (errno === ENOSYS) {
      ereport(15, $c, 1919, 'auth_peer')?.(errcode(1088), errmsg("peer authentication is not supported on this platform"));
    } else {
      ereport(15, $c, 1923, 'auth_peer')?.(errcode_for_socket_access(), errmsg("could not get peer credentials: %m"));
    }
    return STATUS_ERROR;
  }
  const buf = newBytes(1024);
  const pwbuf = new passwd();
  rc = getpwuid_r(uid[0], pwbuf, buf, 1024, pw);
  if (rc !== 0) {
    set_errno(rc);
    ereport(15, $c, 1934, 'auth_peer')?.(errmsg("could not look up local user ID %ld: %m", uid[0]));
    return STATUS_ERROR;
  } else if (pw[0] === null) {
    ereport(15, $c, 1940, 'auth_peer')?.(errmsg("local user with ID %ld does not exist", uid[0]));
    return STATUS_ERROR;
  }
  // Make a copy of static getpw*() result area; this is our authenticated
  // identity.  Set it before calling check_usermap, because authentication
  // has already succeeded and we want the log file to reflect that.
  set_authn_id(port, pw[0].pw_name);
  ret = check_usermap(port.hba.usermap, port.user_name, MyClientConnectionInfo.authn_id, false);
  return ret;
}

// PAM authentication system

// USE_PAM

// BSD authentication system

// USE_BSD_AUTH

// LDAP authentication system

// USE_LDAP

/** SSL client certificate authentication */
export function CheckCertAuth(port: Port): number {
  let status_check_usermap: number = STATUS_ERROR;
  let peer_username: Ptr = null;
  // select the correct field to compare
  switch (port.hba.clientcertname) {
    case clientCertDN:
      peer_username = port.peer_dn;
      break;
    case clientCertCN:
      peer_username = port.peer_cn;
  }
  // Make sure we have received a username in the certificate
  if (peer_username === null || strlen(peer_username) <= 0) {
    ereport(15, $c, 2755, 'CheckCertAuth')?.(errmsg("certificate authentication failed for user \"%s\": client certificate contains no user name", port.user_name));
    return STATUS_ERROR;
  }
  if (port.hba.auth_method === uaCert) {
    // For cert auth, the client's Subject DN is always our authenticated
    // identity, even if we're only using its CN for authorization.  Set
    // it now, rather than waiting for check_usermap() below, because
    // authentication has already succeeded and we want the log file to
    // reflect that.
    if (port.peer_dn === null) {
      // This should not happen as both peer_dn and peer_cn should be
      // set in this context.
      ereport(15, $c, 2776, 'CheckCertAuth')?.(errmsg("certificate authentication failed for user \"%s\": unable to retrieve subject DN", port.user_name));
      return STATUS_ERROR;
    }
    set_authn_id(port, port.peer_dn);
  }
  // Just pass the certificate cn/dn to the usermap check
  status_check_usermap = check_usermap(port.hba.usermap, port.user_name, peer_username, false);
  if (status_check_usermap !== STATUS_OK) {
    // If clientcert=verify-full was specified and the authentication
    // method is other than uaCert, log the reason for rejecting the
    // authentication.
    if (port.hba.clientcert === clientCertFull && port.hba.auth_method !== uaCert) {
      switch (port.hba.clientcertname) {
        case clientCertDN:
          ereport(15, $c, 2799, 'CheckCertAuth')?.(errmsg("certificate validation (clientcert=verify-full) failed for user \"%s\": DN mismatch", port.user_name));
          break;
        case clientCertCN:
          ereport(15, $c, 2804, 'CheckCertAuth')?.(errmsg("certificate validation (clientcert=verify-full) failed for user \"%s\": CN mismatch", port.user_name));
      }
    }
  }
  return status_check_usermap;
}

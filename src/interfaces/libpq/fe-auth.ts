// fe-auth.c
//    The front-end (client) authorization routines
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/interfaces/libpq/fe-auth.c
import { pg_md5_encrypt } from '../../common/md5_common.ts';
import { STATUS_ERROR, STATUS_OK } from '../../include/c.ts';
import { MD5_PASSWD_LEN } from '../../include/common/md5.ts';
import { PQExpBufferData } from '../../include/interfaces/libpq/pqexpbuffer.ts';
import { AUTH_REQ_CRYPT, AUTH_REQ_GSS, AUTH_REQ_GSS_CONT, AUTH_REQ_KRB4, AUTH_REQ_KRB5, AUTH_REQ_MD5, AUTH_REQ_OK, AUTH_REQ_PASSWORD, AUTH_REQ_SASL, AUTH_REQ_SASL_CONT, AUTH_REQ_SASL_FIN, AUTH_REQ_SSPI, PqMsg_PasswordMessage, PqMsg_SASLInitialResponse, PqMsg_SASLResponse } from '../../include/libpq/protocol.ts';
import { passwd } from '../../include/system.ts';
import { pg_oauth_mech } from './fe-auth-oauth.ts';
import { SASL_ASYNC, SASL_CONTINUE, SASL_FAILED } from './fe-auth-sasl.ts';
import { pg_fe_scram_build_secret, pg_scram_mech } from './fe-auth-scram.ts';
import { pqPacketSend } from './fe-connect.ts';
import { PQclear, PQescapeIdentifier, PQescapeLiteral, PQexec, PQfreemem, PQgetvalue, PQnfields, PQntuples, PQresultStatus } from './fe-exec.ts';
import { libpq_append_conn_error, libpq_append_error, pqFlush, pqGetnchar, pqGets, pqPutInt, pqPutMsgEnd, pqPutMsgStart, pqPutnchar, pqPuts } from './fe-misc.ts';
import { pqTraceOutputMessage } from './fe-trace.ts';
import { PGRES_TUPLES_OK } from './libpq-fe.ts';
import { AUTH_RESPONSE_PASSWORD, AUTH_RESPONSE_SASL, AUTH_RESPONSE_SASL_INITIAL, pg_conn_host } from './libpq-int.ts';
import { appendPQExpBufferStr, initPQExpBuffer, printfPQExpBuffer, resetPQExpBuffer, termPQExpBuffer } from './pqexpbuffer.ts';
import { $, Arr, Ptr, newBytes } from '../../runtime/c.ts';
import { free, malloc, set_errno, strcmp, strcpy, strdup, strlen } from '../../runtime/libc.ts';
import { geteuid, getpwuid_r } from '../../runtime/sys.ts';
import type { AuthRequest } from '../../include/libpq/pqcomm.ts';
import type { SASLStatus } from './fe-auth-sasl.ts';
import type { PGauthData, PQauthDataHook_type } from './libpq-fe.ts';
import type { PGconn, PGresult } from './libpq-int.ts';

export const MAX_ALGORITHM_NAME_LEN = 50;

// INTERFACE ROUTINES
//    frontend (client) routines:
//   pg_fe_sendauth      send authentication information
//   pg_fe_getauthname    get user's name according to the client side
//               of the authentication system

// for MAXHOSTNAMELEN on most

// ENABLE_GSS

// ENABLE_SSPI

/** Initialize SASL authentication exchange. */
export function pg_SASL_init(conn: PGconn, payloadlen: number, async: Arr<boolean>): number {
  let initialresponse = [null] as Arr<Ptr>;
  let initialresponselen = [0];
  let selected_mechanism: Ptr = null;
  let mechanism_buf: PQExpBufferData;
  let password: Ptr = null;
  let status: SASLStatus = 0;
  oom_error: {
    error: {
      initialresponse[0] = null;
      mechanism_buf = new PQExpBufferData();
      password = null;
      initPQExpBuffer(mechanism_buf);
      if (conn.channel_binding.$i8(0) === 114 /* 'r' */ && !conn.ssl_in_use) {
        // require
        libpq_append_conn_error(conn, "channel binding required, but SSL not in use");
        break error;
      }
      if (conn.sasl_state !== null && conn.async_auth === null) {
        libpq_append_conn_error(conn, "duplicate SASL authentication request");
        break error;
      }
      // Parse the list of SASL authentication mechanisms in the
      // AuthenticationSASL message, and select the best mechanism that we
      // support. Mechanisms are listed by order of decreasing importance.
      selected_mechanism = null;
      for (;;) {
        if (pqGets(mechanism_buf, conn)) {
          appendPQExpBufferStr(conn.errorMessage, $("fe_sendauth: invalid authentication request from server: invalid list of authentication mechanisms\n"));
          break error;
        }
        if (mechanism_buf.maxlen === 0) {
          break oom_error;
        }
        // An empty string indicates end of list
        if (mechanism_buf.data.$i8(0) === 0 /* \x0 */) {
          break;
        }
        // Select the mechanism to use.  Pick SCRAM-SHA-256-PLUS over anything
        // else if a channel binding type is set and if the client supports it
        // (and did not set channel_binding=disable). Pick SCRAM-SHA-256 if
        // nothing else has already been picked.  If we add more mechanisms, a
        // more refined priority mechanism might become necessary.
        if (strcmp(mechanism_buf.data, $("SCRAM-SHA-256-PLUS")) === 0) {
          if (conn.ssl_in_use) {
            // The server has offered SCRAM-SHA-256-PLUS.
            // The client supports channel binding, which is chosen if
            // channel_binding is not disabled.
            if (conn.channel_binding.$i8(0) !== 100 /* 'd' */) {
              // disable
              selected_mechanism = $("SCRAM-SHA-256-PLUS");
              conn.sasl = pg_scram_mech;
              conn.password_needed = true;
            }
          } else {
            // The server offered SCRAM-SHA-256-PLUS, but the connection
            // is not SSL-encrypted. That's not sane. Perhaps SSL was
            // stripped by a proxy? There's no point in continuing,
            // because the server will reject the connection anyway if we
            // try authenticate without channel binding even though both
            // the client and server supported it. The SCRAM exchange
            // checks for that, to prevent downgrade attacks.
            libpq_append_conn_error(conn, "server offered SCRAM-SHA-256-PLUS authentication over a non-SSL connection");
            break error;
          }
        } else if (strcmp(mechanism_buf.data, $("SCRAM-SHA-256")) === 0 && selected_mechanism === null) {
          selected_mechanism = $("SCRAM-SHA-256");
          conn.sasl = pg_scram_mech;
          conn.password_needed = true;
        } else if (strcmp(mechanism_buf.data, $("OAUTHBEARER")) === 0 && selected_mechanism === null) {
          selected_mechanism = $("OAUTHBEARER");
          conn.sasl = pg_oauth_mech;
          conn.password_needed = false;
        }
      }
      if (selected_mechanism === null) {
        libpq_append_conn_error(conn, "none of the server's SASL authentication mechanisms are supported");
        break error;
      }
      // Make sure require_auth is satisfied.
      if (conn.require_auth) {
        let allowed: boolean = false;
        for (let i: number = 0; i < 2; i++) {
          if (conn.sasl === conn.allowed_sasl_mechs[i]) {
            allowed = true;
            break;
          }
        }
        if (!allowed) {
          libpq_append_conn_error(conn, "authentication method requirement \"%s\" failed: server requested %s authentication", conn.require_auth, selected_mechanism);
          break error;
        }
      }
      if (conn.channel_binding.$i8(0) === 114 /* 'r' */ && strcmp(selected_mechanism, $("SCRAM-SHA-256-PLUS")) !== 0) {
        // require
        libpq_append_conn_error(conn, "channel binding is required, but server did not offer an authentication method that supports channel binding");
        break error;
      }
      // Now that the SASL mechanism has been chosen for the exchange,
      // initialize its state information.
      // First, select the password to use for the exchange, complaining if
      // there isn't one and the selected SASL mechanism needs it.
      if (conn.password_needed && conn.scram_client_key_binary === null) {
        password = pg_conn_host.at(conn.connhost, conn.whichhost).password;
        if (password === null) {
          password = conn.pgpass;
        }
        if (password === null || password.$m.i8[password.$o] === 0 /* \x0 */) {
          appendPQExpBufferStr(conn.errorMessage, $("fe_sendauth: no password supplied\n"));
          break error;
        }
      }
      // finished parsing, trace server-to-client message
      if (conn.Pfdebug) {
        pqTraceOutputMessage(conn, conn.inBuffer.$add(conn.inStart), false);
      }
      if (conn.sasl_state === null) {
        // Initialize the SASL state information with all the information
        // gathered during the initial exchange.
        //
        // Note: Only tls-unique is supported for the moment.
        conn.sasl_state = conn.sasl.init(conn, password, selected_mechanism);
        if (conn.sasl_state === null) {
          break oom_error;
        }
      } else {
        // This is only possible if we're returning from an async loop.
        // Disconnect it now.
        conn.async_auth = null;
      }
      // Get the mechanism-specific Initial Client Response, if any
      status = conn.sasl.exchange(conn.sasl_state, false, null, -1, initialresponse, initialresponselen);
      if (status === SASL_FAILED) {
        break error;
      }
      if (status === SASL_ASYNC) {
        // The mechanism should have set up the necessary callbacks; all we
        // need to do is signal the caller.
        //
        // In non-assertion builds, this postcondition is enforced at time of
        // use in PQconnectPoll().
        async[0] = true;
        return STATUS_OK;
      }
      // Build a SASLInitialResponse message, and send it.
      if (pqPutMsgStart(PqMsg_SASLInitialResponse, conn)) {
        break error;
      }
      if (pqPuts(selected_mechanism, conn)) {
        break error;
      }
      if (initialresponse[0]) {
        if (pqPutInt(initialresponselen[0], 4, conn)) {
          break error;
        }
        if (pqPutnchar(initialresponse[0], initialresponselen[0], conn)) {
          break error;
        }
      }
      conn.current_auth_response = AUTH_RESPONSE_SASL_INITIAL;
      if (pqPutMsgEnd(conn)) {
        break error;
      }
      if (pqFlush(conn)) {
        break error;
      }
      termPQExpBuffer(mechanism_buf);
      free(initialresponse[0]);
      return STATUS_OK;
    }
    termPQExpBuffer(mechanism_buf);
    free(initialresponse[0]);
    return STATUS_ERROR;
  }
  termPQExpBuffer(mechanism_buf);
  free(initialresponse[0]);
  libpq_append_conn_error(conn, "out of memory");
  return STATUS_ERROR;
}

/**
 * Exchange a message for SASL communication protocol with the backend.
 * This should be used after calling pg_SASL_init to set up the status of
 * the protocol.
 */
export function pg_SASL_continue(conn: PGconn, payloadlen: number, final: boolean, async: Arr<boolean>): number {
  const output = [null] as Arr<Ptr>;
  const outputlen = [0];
  let res: number = 0;
  let challenge: Ptr = null;
  let status: SASLStatus = 0;
  // Read the SASL challenge from the AuthenticationSASLContinue message.
  challenge = malloc(payloadlen + 1);
  if (challenge === null) {
    libpq_append_conn_error(conn, "out of memory allocating SASL buffer (%d)", payloadlen);
    return STATUS_ERROR;
  }
  if (pqGetnchar(challenge, payloadlen, conn)) {
    free(challenge);
    return STATUS_ERROR;
  }
  // finished parsing, trace server-to-client message
  if (conn.Pfdebug) {
    pqTraceOutputMessage(conn, conn.inBuffer.$add(conn.inStart), false);
  }
  // For safety and convenience, ensure the buffer is NULL-terminated.
  challenge.$m.i8[challenge.$o + payloadlen] = 0 /* \x0 */;
  status = conn.sasl.exchange(conn.sasl_state, final, challenge, payloadlen, output, outputlen);
  free(challenge); // don't need the input anymore
  if (status === SASL_ASYNC) {
    // The mechanism should have set up the necessary callbacks; all we
    // need to do is signal the caller.
    async[0] = true;
    // The mechanism may optionally generate some output to send before
    // switching over to async auth, so continue onwards.
  }
  if (final && status === SASL_CONTINUE) {
    if (outputlen[0] !== 0) {
      free(output[0]);
    }
    libpq_append_conn_error(conn, "AuthenticationSASLFinal received from server, but SASL authentication was not completed");
    return STATUS_ERROR;
  }
  // If the exchange is not completed yet, we need to make sure that the
  // SASL mechanism has generated a message to send back.
  if (output[0] === null && status === SASL_CONTINUE) {
    libpq_append_conn_error(conn, "no client response found after SASL exchange success");
    return STATUS_ERROR;
  }
  // SASL allows zero-length responses, so this check uses "output" and not
  // "outputlen" to allow the case of an empty message.
  if (output[0]) {
    // Send the SASL response to the server.
    conn.current_auth_response = AUTH_RESPONSE_SASL;
    res = pqPacketSend(conn, PqMsg_SASLResponse, output[0], outputlen[0]);
    free(output[0]);
    if (res !== STATUS_OK) {
      return STATUS_ERROR;
    }
  }
  if (status === SASL_FAILED) {
    return STATUS_ERROR;
  }
  return STATUS_OK;
}

export function pg_password_sendauth(conn: PGconn, password: Ptr, areq: AuthRequest): number {
  let ret: number = 0;
  let crypt_pwd: Ptr = null;
  let pwd_to_send: Ptr = null;
  const md5Salt = newBytes(4);
  // Read the salt from the AuthenticationMD5Password message.
  if (areq === AUTH_REQ_MD5) {
    if (pqGetnchar(md5Salt, 4, conn)) {
      return STATUS_ERROR; // shouldn't happen
    }
  }
  // finished parsing, trace server-to-client message
  if (conn.Pfdebug) {
    pqTraceOutputMessage(conn, conn.inBuffer.$add(conn.inStart), false);
  }
  // Encrypt the password if needed.
  switch (areq) {
    case AUTH_REQ_MD5:
      {
        let crypt_pwd2: Ptr = null;
        const errstr = [null] as Arr<Ptr>;
        // Allocate enough space for two MD5 hashes
        crypt_pwd = malloc(72);
        if (crypt_pwd === null) {
          libpq_append_conn_error(conn, "out of memory");
          return STATUS_ERROR;
        }
        crypt_pwd2 = crypt_pwd.$add(MD5_PASSWD_LEN + 1);
        if (!pg_md5_encrypt(password, conn.pguser, strlen(conn.pguser), crypt_pwd2, errstr)) {
          libpq_append_conn_error(conn, "could not encrypt password: %s", errstr[0]);
          free(crypt_pwd);
          return STATUS_ERROR;
        }
        if (!pg_md5_encrypt(crypt_pwd2.$add(strlen($("md5"))), md5Salt, 4, crypt_pwd, errstr)) {
          libpq_append_conn_error(conn, "could not encrypt password: %s", errstr[0]);
          free(crypt_pwd);
          return STATUS_ERROR;
        }
        pwd_to_send = crypt_pwd;
        break;
      }
    case AUTH_REQ_PASSWORD:
      pwd_to_send = password;
      break;
    default:
      return STATUS_ERROR;
  }
  conn.current_auth_response = AUTH_RESPONSE_PASSWORD;
  ret = pqPacketSend(conn, PqMsg_PasswordMessage, pwd_to_send, strlen(pwd_to_send) + 1);
  free(crypt_pwd);
  return ret;
}

/** Translate a disallowed AuthRequest code into an error message. */
export function auth_method_description(areq: AuthRequest): Ptr {
  switch (areq) {
    case AUTH_REQ_PASSWORD:
      return $("server requested a cleartext password");
    case AUTH_REQ_MD5:
      return $("server requested a hashed password");
    case AUTH_REQ_GSS:
    case AUTH_REQ_GSS_CONT:
      return $("server requested GSSAPI authentication");
    case AUTH_REQ_SSPI:
      return $("server requested SSPI authentication");
    case AUTH_REQ_SASL:
    case AUTH_REQ_SASL_CONT:
    case AUTH_REQ_SASL_FIN:
      return $("server requested SASL authentication");
  }
  return $("server requested an unknown authentication type");
}

// Convenience macro for checking the allowed_auth_methods bitmask.  Caller
// must ensure that type is not greater than 31 (high bit of the bitmask).

/**
 * Verify that the authentication request is expected, given the connection
 * parameters. This is especially important when the client wishes to
 * authenticate the server before any sensitive information is exchanged.
 */
export function check_expected_areq(areq: AuthRequest, conn: PGconn): boolean {
  let result: boolean = true;
  let reason: Ptr = null;
  if (conn.sslcertmode.$i8(0) === 114 /* 'r' */ && areq === AUTH_REQ_OK) {
    // require
    // Trade off a little bit of complexity to try to get these error
    // messages as precise as possible.
    if (!conn.ssl_cert_requested) {
      libpq_append_conn_error(conn, "server did not request an SSL certificate");
      return false;
    } else if (!conn.ssl_cert_sent) {
      libpq_append_conn_error(conn, "server accepted connection without a valid SSL certificate");
      return false;
    }
  }
  // If the user required a specific auth method, or specified an allowed
  // set, then reject all others here, and make sure the server actually
  // completes an authentication exchange.
  if (conn.require_auth) {
    switch (areq) {
      case AUTH_REQ_OK:
        // Check to make sure we've actually finished our exchange (or
        // else that the user has allowed an authentication-less
        // connection).
        //
        // If the user has allowed both SCRAM and unauthenticated
        // (trust) connections, then this check will silently accept
        // partial SCRAM exchanges, where a misbehaving server does
        // not provide its verifier before sending an OK.  This is
        // consistent with historical behavior, but it may be a point
        // to revisit in the future, since it could allow a server
        // that doesn't know the user's password to silently harvest
        // material for a brute force attack.
        if (!conn.auth_required || conn.client_finished_auth) {
          break;
        }
        {
          // No explicit authentication request was made by the server
          // -- or perhaps it was made and not completed, in the case of
          // SCRAM -- but there is one special case to check.  If the
          // user allowed "gss", then a GSS-encrypted channel also
          // satisfies the check.
          reason = $("server did not complete authentication");
          result = false;
        }
        break;
      case AUTH_REQ_PASSWORD:
      case AUTH_REQ_MD5:
      case AUTH_REQ_GSS:
      case AUTH_REQ_GSS_CONT:
      case AUTH_REQ_SSPI:
      case AUTH_REQ_SASL:
      case AUTH_REQ_SASL_CONT:
      case AUTH_REQ_SASL_FIN:
        // We don't handle these with the default case, to avoid
        // bit-shifting past the end of the allowed_auth_methods mask
        // if the server sends an unexpected AuthRequest.
        result = (conn.allowed_auth_methods & 1 << areq >>> 0) >>> 0 !== 0;
        break;
      default:
        result = false;
        break;
    }
  }
  if (!result) {
    if (reason === null) {
      reason = auth_method_description(areq);
    }
    libpq_append_conn_error(conn, "authentication method requirement \"%s\" failed: %s", conn.require_auth, reason);
    return result;
  }
  // When channel_binding=require, we must protect against two cases: (1) we
  // must not respond to non-SASL authentication requests, which might leak
  // information such as the client's password; and (2) even if we receive
  // AUTH_REQ_OK, we still must ensure that channel binding has happened in
  // order to authenticate the server.
  if (conn.channel_binding.$i8(0) === 114 /* 'r' */) {
    // require
    switch (areq) {
      case AUTH_REQ_SASL:
      case AUTH_REQ_SASL_CONT:
      case AUTH_REQ_SASL_FIN:
        break;
      case AUTH_REQ_OK:
        if (conn.sasl === null || !conn.sasl.channel_bound(conn.sasl_state)) {
          libpq_append_conn_error(conn, "channel binding required, but server authenticated client without channel binding");
          result = false;
        }
        break;
      default:
        libpq_append_conn_error(conn, "channel binding required but not supported by server's authentication request");
        result = false;
        break;
    }
  }
  return result;
}

/**
 * pg_fe_sendauth
 *   client demux routine for processing an authentication request
 *
 * The server has sent us an authentication challenge (or OK). Send an
 * appropriate response. The caller has ensured that the whole message is
 * now in the input buffer, and has already read the type and length of
 * it. We are responsible for reading any remaining extra data, specific
 * to the authentication method. 'payloadlen' is the remaining length in
 * the message.
 *
 * If *async is set to true on return, the client doesn't yet have enough
 * information to respond, and the caller must temporarily switch to
 * conn->async_auth() to continue driving the exchange.
 */
export function pg_fe_sendauth(areq: AuthRequest, payloadlen: number, conn: PGconn, async: Arr<boolean>): number {
  let oldmsglen: number = 0;
  async[0] = false;
  if (!check_expected_areq(areq, conn)) {
    return STATUS_ERROR;
  }
  switch (areq) {
    case AUTH_REQ_OK:
      break;
    case AUTH_REQ_KRB4:
      libpq_append_conn_error(conn, "Kerberos 4 authentication not supported");
      return STATUS_ERROR;
    case AUTH_REQ_KRB5:
      libpq_append_conn_error(conn, "Kerberos 5 authentication not supported");
      return STATUS_ERROR;
    // defined(ENABLE_GSS) || defined(ENABLE_SSPI)
    // No GSSAPI *or* SSPI support
    case AUTH_REQ_GSS:
    case AUTH_REQ_GSS_CONT:
      libpq_append_conn_error(conn, "GSSAPI authentication not supported");
      return STATUS_ERROR;
    // defined(ENABLE_GSS) || defined(ENABLE_SSPI)
    // No SSPI support. However, if we have GSSAPI but not SSPI
    // support, AUTH_REQ_SSPI will have been handled in the codepath
    // for AUTH_REQ_GSS above, so don't duplicate the case label in
    // that case.
    case AUTH_REQ_SSPI:
      libpq_append_conn_error(conn, "SSPI authentication not supported");
      return STATUS_ERROR;
    // !define(ENABLE_GSS)
    // ENABLE_SSPI
    case AUTH_REQ_CRYPT:
      libpq_append_conn_error(conn, "Crypt authentication not supported");
      return STATUS_ERROR;
    case AUTH_REQ_MD5:
    case AUTH_REQ_PASSWORD:
      {
        let password: Ptr = null;
        conn.password_needed = true;
        password = pg_conn_host.at(conn.connhost, conn.whichhost).password;
        if (password === null) {
          password = conn.pgpass;
        }
        if (password === null || password.$m.i8[password.$o] === 0 /* \x0 */) {
          appendPQExpBufferStr(conn.errorMessage, $("fe_sendauth: no password supplied\n"));
          return STATUS_ERROR;
        }
        if (pg_password_sendauth(conn, password, areq) !== STATUS_OK) {
          appendPQExpBufferStr(conn.errorMessage, $("fe_sendauth: error sending password authentication\n"));
          return STATUS_ERROR;
        }
        // We expect no further authentication requests.
        conn.client_finished_auth = true;
        break;
      }
    case AUTH_REQ_SASL:
      // The request contains the name (as assigned by IANA) of the
      // authentication mechanism.
      if (pg_SASL_init(conn, payloadlen, async) !== STATUS_OK) {
        // pg_SASL_init already set the error message
        return STATUS_ERROR;
      }
      break;
    case AUTH_REQ_SASL_CONT:
    case AUTH_REQ_SASL_FIN:
      {
        let final: boolean = false;
        if (conn.sasl_state === null) {
          appendPQExpBufferStr(conn.errorMessage, $("fe_sendauth: invalid authentication request from server: AUTH_REQ_SASL_CONT without AUTH_REQ_SASL\n"));
          return STATUS_ERROR;
        }
        oldmsglen = conn.errorMessage.len | 0;
        if (areq === AUTH_REQ_SASL_FIN) {
          final = true;
        }
        if (pg_SASL_continue(conn, payloadlen, final, async) !== STATUS_OK) {
          // Append a generic error message unless pg_SASL_continue
          // did set a more specific one already.
          if (conn.errorMessage.len === oldmsglen) {
            appendPQExpBufferStr(conn.errorMessage, $("fe_sendauth: error in SASL authentication\n"));
          }
          return STATUS_ERROR;
        }
        break;
      }
    default:
      libpq_append_conn_error(conn, "authentication method %u not supported", areq);
      return STATUS_ERROR;
  }
  return STATUS_OK;
}

/**
 * pg_fe_getusername
 *
 * Returns a pointer to malloc'd space containing the name of the
 * specified user_id.  If there is an error, return NULL, and append
 * a suitable error message to *errorMessage if that's not NULL.
 *
 * Caution: on Windows, the user_id argument is ignored, and we always
 * fetch the current user's name.
 */
export function pg_fe_getusername(user_id: number, errorMessage: PQExpBufferData): Ptr {
  let result: Ptr = null;
  let name: Ptr = null;
  const pw = [null] as Arr<passwd>;
  let rc: number = 0;
  const buf = newBytes(1024);
  const pwbuf = new passwd();
  rc = getpwuid_r(user_id, pwbuf, buf, 1024, pw);
  if (rc !== 0) {
    set_errno(rc);
    if (errorMessage) {
      libpq_append_error(errorMessage, "could not look up local user ID %ld: %m", user_id);
    }
  } else if (pw[0] === null) {
    if (errorMessage) {
      libpq_append_error(errorMessage, "local user with ID %ld does not exist", user_id);
    }
  } else {
    name = pw[0].pw_name;
  }
  if (name) {
    result = strdup(name);
    if (result === null && errorMessage !== null) {
      libpq_append_error(errorMessage, "out of memory");
    }
  }
  return result;
}

/**
 * pg_fe_getauthname
 *
 * Returns a pointer to malloc'd space containing whatever name the user
 * has authenticated to the system.  If there is an error, return NULL,
 * and append a suitable error message to *errorMessage if that's not NULL.
 */
export function pg_fe_getauthname(errorMessage: PQExpBufferData): Ptr {
  return pg_fe_getusername(geteuid(), errorMessage);
}

/**
 * PQencryptPassword -- exported routine to encrypt a password with MD5
 *
 * This function is equivalent to calling PQencryptPasswordConn with
 * "md5" as the encryption method, except that this doesn't require
 * a connection object.  This function is deprecated, use
 * PQencryptPasswordConn instead.
 */
export function PQencryptPassword(passwd_: Ptr, user: Ptr): Ptr {
  let crypt_pwd: Ptr = null;
  const errstr = [null] as Arr<Ptr>;
  crypt_pwd = malloc(MD5_PASSWD_LEN + 1);
  if (crypt_pwd === null) {
    return null;
  }
  if (!pg_md5_encrypt(passwd_, user, strlen(user), crypt_pwd, errstr)) {
    free(crypt_pwd);
    return null;
  }
  return crypt_pwd;
}

/**
 * PQencryptPasswordConn -- exported routine to encrypt a password
 *
 * This is intended to be used by client applications that wish to send
 * commands like ALTER USER joe PASSWORD 'pwd'.  The password need not
 * be sent in cleartext if it is encrypted on the client side.  This is
 * good because it ensures the cleartext password won't end up in logs,
 * pg_stat displays, etc.  We export the function so that clients won't
 * be dependent on low-level details like whether the encryption is MD5
 * or something else.
 *
 * Arguments are a connection object, the cleartext password, the SQL
 * name of the user it is for, and a string indicating the algorithm to
 * use for encrypting the password.  If algorithm is NULL, this queries
 * the server for the current 'password_encryption' value.  If you wish
 * to avoid that, e.g. to avoid blocking, you can execute
 * 'show password_encryption' yourself before calling this function, and
 * pass it as the algorithm.
 *
 * Return value is a malloc'd string.  The client may assume the string
 * doesn't contain any special characters that would require escaping.
 * On error, an error message is stored in the connection object, and
 * returns NULL.
 */
export function PQencryptPasswordConn(conn: PGconn, passwd_: Ptr, user: Ptr, algorithm: Ptr): Ptr {
  let crypt_pwd: Ptr = null;
  if (conn === null) {
    return null;
  }
  resetPQExpBuffer(conn.errorMessage), conn.errorReported = 0;
  // If no algorithm was given, ask the server.
  if (algorithm === null) {
    let res: PGresult = null;
    let val: Ptr = null;
    res = PQexec(conn, $("show password_encryption"));
    if (res === null) {
      // PQexec() should've set conn->errorMessage already
      return null;
    }
    if (PQresultStatus(res) !== PGRES_TUPLES_OK) {
      // PQexec() should've set conn->errorMessage already
      PQclear(res);
      return null;
    }
    if (PQntuples(res) !== 1 || PQnfields(res) !== 1) {
      PQclear(res);
      libpq_append_conn_error(conn, "unexpected shape of result set returned for SHOW");
      return null;
    }
    val = PQgetvalue(res, 0, 0);
    if (strlen(val) > MAX_ALGORITHM_NAME_LEN) {
      PQclear(res);
      libpq_append_conn_error(conn, "\"password_encryption\" value too long");
      return null;
    }
    const algobuf = newBytes(51);
    strcpy(algobuf, val);
    PQclear(res);
    algorithm = algobuf;
  }
  // Also accept "on" and "off" as aliases for "md5", because
  // password_encryption was a boolean before PostgreSQL 10.  We refuse to
  // send the password in plaintext even if it was "off".
  if (strcmp(algorithm, $("on")) === 0 || strcmp(algorithm, $("off")) === 0) {
    algorithm = $("md5");
  }
  // Ok, now we know what algorithm to use
  if (strcmp(algorithm, $("scram-sha-256")) === 0) {
    const errstr = [null] as Arr<Ptr>;
    crypt_pwd = pg_fe_scram_build_secret(passwd_, conn.scram_sha_256_iterations, errstr);
    if (crypt_pwd === null) {
      libpq_append_conn_error(conn, "could not encrypt password: %s", errstr[0]);
    }
  } else if (strcmp(algorithm, $("md5")) === 0) {
    crypt_pwd = malloc(MD5_PASSWD_LEN + 1);
    if (crypt_pwd) {
      const errstr = [null] as Arr<Ptr>;
      if (!pg_md5_encrypt(passwd_, user, strlen(user), crypt_pwd, errstr)) {
        libpq_append_conn_error(conn, "could not encrypt password: %s", errstr[0]);
        free(crypt_pwd);
        crypt_pwd = null;
      }
    } else {
      libpq_append_conn_error(conn, "out of memory");
    }
  } else {
    libpq_append_conn_error(conn, "unrecognized password encryption algorithm \"%s\"", algorithm);
    return null;
  }
  return crypt_pwd;
}

/**
 * PQchangePassword -- exported routine to change a password
 *
 * This is intended to be used by client applications that wish to
 * change the password for a user. The password is not sent in
 * cleartext because it is encrypted on the client side. This is
 * good because it ensures the cleartext password is never known by
 * the server, and therefore won't end up in logs, pg_stat displays,
 * etc. The password encryption is performed by PQencryptPasswordConn(),
 * which is passed a NULL for the algorithm argument. Hence encryption
 * is done according to the server's password_encryption
 * setting. We export the function so that clients won't be dependent
 * on the implementation specific details with respect to how the
 * server changes passwords.
 *
 * Arguments are a connection object, the SQL name of the target user,
 * and the cleartext password.
 *
 * Return value is the PGresult of the executed ALTER USER statement
 * or NULL if we never get there. The caller is responsible to PQclear()
 * the returned PGresult.
 *
 * PQresultStatus() should be called to check the return value for errors,
 * and PQerrorMessage() used to get more information about such errors.
 */
export function PQchangePassword(conn: PGconn, user: Ptr, passwd_: Ptr): PGresult {
  const encrypted_password: Ptr = PQencryptPasswordConn(conn, passwd_, user, null);
  if (encrypted_password === null) {
    // PQencryptPasswordConn() already registered the error
    return null;
  } else {
    const fmtpw: Ptr = PQescapeLiteral(conn, encrypted_password, strlen(encrypted_password));
    // no longer needed, so clean up now
    PQfreemem(encrypted_password);
    if (fmtpw === null) {
      // PQescapeLiteral() already registered the error
      return null;
    } else {
      const fmtuser: Ptr = PQescapeIdentifier(conn, user, strlen(user));
      if (fmtuser === null) {
        // PQescapeIdentifier() already registered the error
        PQfreemem(fmtpw);
        return null;
      } else {
        let res: PGresult = null;
        const buf = new PQExpBufferData();
        initPQExpBuffer(buf);
        printfPQExpBuffer(buf, "ALTER USER %s PASSWORD %s", fmtuser, fmtpw);
        res = PQexec(conn, buf.data);
        // clean up
        termPQExpBuffer(buf);
        PQfreemem(fmtuser);
        PQfreemem(fmtpw);
        return res;
      }
    }
  }
}

export let PQauthDataHook: PQauthDataHook_type = PQdefaultAuthDataHook;
export function set_PQauthDataHook(v: PQauthDataHook_type): PQauthDataHook_type { return (PQauthDataHook = v); }

export function PQgetAuthDataHook(): PQauthDataHook_type {
  return PQauthDataHook;
}

export function PQsetAuthDataHook(hook: PQauthDataHook_type): void {
  PQauthDataHook = hook ? hook : PQdefaultAuthDataHook;
}

export function PQdefaultAuthDataHook(type: PGauthData, conn: PGconn, data: any): number {
  return 0; // handle nothing
}

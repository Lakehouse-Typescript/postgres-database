// auth-scram.c
//   Server-side implementation of the SASL SCRAM-SHA-256 mechanism.
//
// See the following RFCs for more details:
// - RFC 5802: https://tools.ietf.org/html/rfc5802
// - RFC 5803: https://tools.ietf.org/html/rfc5803
// - RFC 7677: https://tools.ietf.org/html/rfc7677
//
// Here are some differences:
//
// - Username from the authentication exchange is not used. The client
//  should send an empty string as the username.
//
// - If the password isn't valid UTF-8, or contains characters prohibited
//  by the SASLprep profile, we skip the SASLprep pre-processing and use
//  the raw bytes in calculating the hash.
//
// - If channel binding is used, the channel binding type is always
//  "tls-server-end-point".  The spec says the default is "tls-unique"
//  (RFC 5802, section 6.1. Default Channel Binding), but there are some
//  problems with that.  Firstly, not all SSL libraries provide an API to
//  get the TLS Finished message, required to use "tls-unique".  Secondly,
//  "tls-unique" is not specified for TLS v1.3, and as of this writing,
//  it's not clear if there will be a replacement.  We could support both
//  "tls-server-end-point" and "tls-unique", but for our use case,
//  "tls-unique" doesn't really have any advantages.  The main advantage
//  of "tls-unique" would be that it works even if the server doesn't
//  have a certificate, but PostgreSQL requires a server certificate
//  whenever SSL is used, anyway.
//
//
// The password stored in pg_authid consists of the iteration count, salt,
// StoredKey and ServerKey.
//
// SASLprep usage
//
// One notable difference to the SCRAM specification is that while the
// specification dictates that the password is in UTF-8, and prohibits
// certain characters, we are more lenient.  If the password isn't a valid
// UTF-8 string, or contains prohibited characters, the raw bytes are used
// to calculate the hash instead, without SASLprep processing.  This is
// because PostgreSQL supports other encodings too, and the encoding being
// used during authentication is undefined (client_encoding isn't set until
// after authentication).  In effect, we try to interpret the password as
// UTF-8 and apply SASLprep processing, but if it looks invalid, we assume
// that it's in some other encoding.
//
// In the worst case, we misinterpret a password that's in a different
// encoding as being Unicode, because it happens to consists entirely of
// valid UTF-8 bytes, and we apply Unicode normalization to it.  As long
// as we do that consistently, that will not lead to failed logins.
// Fortunately, the UTF-8 byte sequences that are ignored by SASLprep
// don't correspond to any commonly used characters in any of the other
// supported encodings, so it should not lead to any significant loss in
// entropy, even if the normalization is incorrectly applied to a
// non-UTF-8 password.
//
// Error handling
//
// Don't reveal user information to an unauthenticated client.  We don't
// want an attacker to be able to probe whether a particular username is
// valid.  In SCRAM, the server has to read the salt and iteration count
// from the user's stored secret, and send it to the client.  To avoid
// revealing whether a user exists, when the client tries to authenticate
// with a username that doesn't exist, or doesn't have a valid SCRAM
// secret in pg_authid, we create a fake salt and iteration count
// on-the-fly, and proceed with the authentication with that.  In the end,
// we'll reject the attempt, as if an incorrect password was given.  When
// we are performing a "mock" authentication, the 'doomed' flag in
// scram_state is set.
//
// In the error messages, avoid printing strings from the client, unless
// you check that they are pure ASCII.  We don't want an unauthenticated
// attacker to be able to spam the logs with characters that are not valid
// to the encoding being used, whatever that is.  We cannot avoid that in
// general, after logging in, but let's do what we can here.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/libpq/auth-scram.c
import { GetMockAuthenticationNonce } from '../access/transam/xlog.ts';
import { be_tls_get_certificate_hash } from './be-secure-openssl.ts';
import { get_password_type } from './crypt.ts';
import { errcode, errdetail, errmsg } from '../utils/error/elog.ts';
import { MyProcPort } from '../utils/init/globals.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { pg_b64_dec_len, pg_b64_decode, pg_b64_enc_len, pg_b64_encode } from '../../common/base64.ts';
import { pg_cryptohash_create, pg_cryptohash_final, pg_cryptohash_free, pg_cryptohash_init, pg_cryptohash_update } from '../../common/cryptohash.ts';
import { pg_hmac_create, pg_hmac_error, pg_hmac_final, pg_hmac_free, pg_hmac_init, pg_hmac_update } from '../../common/hmac.ts';
import { psprintf } from '../../common/psprintf.ts';
import { pg_saslprep } from '../../common/saslprep.ts';
import { scram_H, scram_SaltedPassword, scram_ServerKey, scram_build_secret } from '../../common/scram-common.ts';
import { appendStringInfoChar, appendStringInfoString } from '../../common/stringinfo.ts';
import { MOCK_AUTH_NONCE_LEN } from '../../include/catalog/pg_control.ts';
import { PG_SHA256 } from '../../include/common/cryptohash.ts';
import { SASLPREP_SUCCESS } from '../../include/common/saslprep.ts';
import { SCRAM_DEFAULT_SALT_LEN, SCRAM_MAX_KEY_LEN, SCRAM_RAW_NONCE_LEN, SCRAM_SHA_256_DEFAULT_ITERATIONS, SCRAM_SHA_256_KEY_LEN } from '../../include/common/scram-common.ts';
import { PASSWORD_TYPE_SCRAM_SHA_256 } from '../../include/libpq/crypt.ts';
import { PG_MAX_SASL_MESSAGE_LENGTH, PG_SASL_EXCHANGE_CONTINUE, PG_SASL_EXCHANGE_FAILURE, PG_SASL_EXCHANGE_SUCCESS, pg_be_sasl_mech } from '../../include/libpq/sasl.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, byteBox, elemAt, fieldBox, memOf, memcpy, memset, newBytes, offOf, ptrTo, setArr, struct, zeroArr } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { errno, set_errno, strcmp, strlen, strsep, strtol, timingsafe_bcmp } from '../../runtime/libc.ts';
import { palloc, pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { pg_strong_random } from '../../runtime/sys.ts';
import type { pg_cryptohash_ctx } from '../../common/cryptohash.ts';
import type { pg_hmac_ctx } from '../../common/hmac.ts';
import type { pg_cryptohash_type } from '../../include/common/cryptohash.ts';
import type { pg_saslprep_rc } from '../../include/common/saslprep.ts';
import type { StringInfoData } from '../../include/lib/stringinfo.ts';
import type { Port } from '../../include/libpq/libpq-be.ts';

/**
 * Status data for a SCRAM authentication exchange.  This should be kept
 * internal to this file.
 */

export const SCRAM_AUTH_INIT: number = 0;
export const SCRAM_AUTH_SALT_SENT: number = 1;
export const SCRAM_AUTH_FINISHED: number = 2;

export type scram_state_enum = number;

export class scram_state extends Struct {
  state: number = 0;
  port: Port = null;
  channel_binding_in_use: boolean = false;
  hash_type$v: pg_cryptohash_type = 0;
  hash_type$p: Arr<pg_cryptohash_type> = null;
  get hash_type(): pg_cryptohash_type { const p = this.hash_type$p; return p === null ? this.hash_type$v : p[0]; }
  set hash_type(v: pg_cryptohash_type) { const p = this.hash_type$p; if (p === null) this.hash_type$v = v; else p[0] = v; }
  get hash_type$(): Arr<pg_cryptohash_type> { return (this.hash_type$p ??= fieldBox(this.hash_type$v, "e32")); }
  key_length$v: number = 0;
  key_length$p: Arr<number> = null;
  get key_length(): number { const p = this.key_length$p; return p === null ? this.key_length$v : p[0]; }
  set key_length(v: number) { const p = this.key_length$p; if (p === null) this.key_length$v = v; else p[0] = v; }
  get key_length$(): Arr<number> { return (this.key_length$p ??= fieldBox(this.key_length$v, "i32")); }
  iterations$v: number = 0;
  iterations$p: Arr<number> = null;
  get iterations(): number { const p = this.iterations$p; return p === null ? this.iterations$v : p[0]; }
  set iterations(v: number) { const p = this.iterations$p; if (p === null) this.iterations$v = v; else p[0] = v; }
  get iterations$(): Arr<number> { return (this.iterations$p ??= fieldBox(this.iterations$v, "i32")); }
  /** base64-encoded */
  salt$v: Ptr = null;
  salt$p: Arr<Ptr> = null;
  get salt(): Ptr { const p = this.salt$p; return p === null ? this.salt$v : p[0]; }
  set salt(v: Ptr) { const p = this.salt$p; if (p === null) this.salt$v = v; else p[0] = v; }
  get salt$(): Arr<Ptr> { return (this.salt$p ??= fieldBox(this.salt$v, "ptr")); }
  ClientKey: Ptr = newBytes(32);
  StoredKey: Ptr = newBytes(32);
  ServerKey: Ptr = newBytes(32);
  cbind_flag: number = 0;
  client_first_message_bare: Ptr = null;
  client_username: Ptr = null;
  client_nonce: Ptr = null;
  client_final_message_without_proof: Ptr = null;
  client_final_nonce: Ptr = null;
  ClientProof: Ptr = newBytes(32);
  server_first_message: Ptr = null;
  server_nonce: Ptr = null;
  doomed: boolean = false;
  logdetail: Ptr = null;
  $copy(s: any): void { this.state = s.state; this.port = s.port; this.channel_binding_in_use = s.channel_binding_in_use; this.hash_type = s.hash_type; this.key_length = s.key_length; this.iterations = s.iterations; this.salt = s.salt; setArr(this.ClientKey, s.ClientKey, 32); setArr(this.StoredKey, s.StoredKey, 32); setArr(this.ServerKey, s.ServerKey, 32); this.cbind_flag = s.cbind_flag; this.client_first_message_bare = s.client_first_message_bare; this.client_username = s.client_username; this.client_nonce = s.client_nonce; this.client_final_message_without_proof = s.client_final_message_without_proof; this.client_final_nonce = s.client_final_nonce; setArr(this.ClientProof, s.ClientProof, 32); this.server_first_message = s.server_first_message; this.server_nonce = s.server_nonce; this.doomed = s.doomed; this.logdetail = s.logdetail; }
  $clear(): void { this.state = 0; this.port = null; this.channel_binding_in_use = false; this.hash_type = 0; this.key_length = 0; this.iterations = 0; this.salt = null; zeroArr(this.ClientKey, "mem", 32, null); zeroArr(this.StoredKey, "mem", 32, null); zeroArr(this.ServerKey, "mem", 32, null); this.cbind_flag = 0; this.client_first_message_bare = null; this.client_username = null; this.client_nonce = null; this.client_final_message_without_proof = null; this.client_final_nonce = null; zeroArr(this.ClientProof, "mem", 32, null); this.server_first_message = null; this.server_nonce = null; this.doomed = false; this.logdetail = null; }
  static at(p: scram_state, i: number): scram_state { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 248;
  static $layout: Layout = [["state", 0, "e32", 0], ["port", 8, "ptr", 0], ["channel_binding_in_use", 16, "bool", 0], ["hash_type", 20, "e32", 0], ["key_length", 24, "i32", 0], ["iterations", 28, "i32", 0], ["salt", 32, "ptr", 0], ["ClientKey", 40, "mem[]", 32], ["StoredKey", 72, "mem[]", 32], ["ServerKey", 104, "mem[]", 32], ["cbind_flag", 136, "i8", 0], ["client_first_message_bare", 144, "ptr", 0], ["client_username", 152, "ptr", 0], ["client_nonce", 160, "ptr", 0], ["client_final_message_without_proof", 168, "ptr", 0], ["client_final_nonce", 176, "ptr", 0], ["ClientProof", 184, "mem[]", 32], ["server_first_message", 216, "ptr", 0], ["server_nonce", 224, "ptr", 0], ["doomed", 232, "bool", 0], ["logdetail", 240, "ptr", 0]];
}

/** For error reports. */
const $c = 'auth-scram.c';

// Mechanism declaration
export const pg_be_scram_mech: pg_be_sasl_mech = struct(pg_be_sasl_mech, { get_mechanisms: scram_get_mechanisms, init: scram_init, exchange: scram_exchange, max_message_length: PG_MAX_SASL_MESSAGE_LENGTH });

// Status data for a SCRAM authentication exchange.  This should be kept
// internal to this file.
// State data depending on the hash type
// base64-encoded
// Fields of the first message from client
// Fields from the last message from client
// Fields generated in the server
// If something goes wrong during the authentication, or we are performing
// a "mock" authentication (see comments at top of file), the 'doomed'
// flag is set.  A reason for the failure, for the server log, is put in
// 'logdetail'.
// The number of iterations to use when generating new secrets.
export let scram_sha_256_iterations: number = SCRAM_SHA_256_DEFAULT_ITERATIONS;
export function set_scram_sha_256_iterations(v: number): number { return (scram_sha_256_iterations = v); }

/**
 * Get a list of SASL mechanisms that this module supports.
 *
 * For the convenience of building the FE/BE packet that lists the
 * mechanisms, the names are appended to the given StringInfo buffer,
 * separated by '\0' bytes.
 */
export function scram_get_mechanisms(port: Port, buf: StringInfoData): void {
  // Advertise the mechanisms in decreasing order of importance.  So the
  // channel-binding variants go first, if they are supported.  Channel
  // binding is only supported with SSL.
  if (port.ssl_in_use) {
    appendStringInfoString(buf, $("SCRAM-SHA-256-PLUS"));
    appendStringInfoChar(buf, 0 /* \x0 */);
  }
  appendStringInfoString(buf, $("SCRAM-SHA-256"));
  appendStringInfoChar(buf, 0 /* \x0 */);
}

/**
 * Initialize a new SCRAM authentication exchange status tracker.  This
 * needs to be called before doing any exchange.  It will be filled later
 * after the beginning of the exchange with authentication information.
 *
 * 'selected_mech' identifies the SASL mechanism that the client selected.
 * It should be one of the mechanisms that we support, as returned by
 * scram_get_mechanisms().
 *
 * 'shadow_pass' is the role's stored secret, from pg_authid.rolpassword.
 * The username was provided by the client in the startup message, and is
 * available in port->user_name.  If 'shadow_pass' is NULL, we still perform
 * an authentication exchange, but it will fail, as if an incorrect password
 * was given.
 */
export function scram_init(port: Port, selected_mech: Ptr, shadow_pass: Ptr): any {
  let state_: scram_state = null;
  let got_secret: boolean = false;
  state_ = new scram_state();
  state_.port = port;
  state_.state = SCRAM_AUTH_INIT;
  // Parse the selected mechanism.
  //
  // Note that if we don't support channel binding, or if we're not using
  // SSL at all, we would not have advertised the PLUS variant in the first
  // place.  If the client nevertheless tries to select it, it's a protocol
  // violation like selecting any other SASL mechanism we don't support.
  if (strcmp(selected_mech, $("SCRAM-SHA-256-PLUS")) === 0 && port.ssl_in_use) {
    state_.channel_binding_in_use = true;
  } else if (strcmp(selected_mech, $("SCRAM-SHA-256")) === 0) {
    state_.channel_binding_in_use = false;
  } else {
    throw ereport(21, $c, 263, 'scram_init')(errcode(16908800), errmsg("client selected an invalid SASL authentication mechanism"));
  }
  // Parse the stored secret.
  if (shadow_pass) {
    const password_type: number = get_password_type(shadow_pass) | 0;
    if (password_type === PASSWORD_TYPE_SCRAM_SHA_256) {
      if (parse_scram_secret(shadow_pass, state_.iterations$, state_.hash_type$, state_.key_length$, state_.salt$, state_.StoredKey, state_.ServerKey)) {
        got_secret = true;
      } else {
        // The password looked like a SCRAM secret, but could not be
        // parsed.
        ereport(15, $c, 288, 'scram_init')?.(errmsg("invalid SCRAM secret for user \"%s\"", state_.port.user_name));
        got_secret = false;
      }
    } else {
      // The user doesn't have SCRAM secret. (You cannot do SCRAM
      // authentication with an MD5 hash.)
      state_.logdetail = psprintf("User \"%s\" does not have a valid SCRAM secret.", state_.port.user_name);
      got_secret = false;
    }
  } else {
    // The caller requested us to perform a dummy authentication.  This is
    // considered normal, since the caller requested it, so don't set log
    // detail.
    got_secret = false;
  }
  // If the user did not have a valid SCRAM secret, we still go through the
  // motions with a mock one, and fail as if the client supplied an
  // incorrect password.  This is to avoid revealing information to an
  // attacker.
  if (!got_secret) {
    mock_scram_secret(state_.port.user_name, state_.hash_type$, state_.iterations$, state_.key_length$, state_.salt$, state_.StoredKey, state_.ServerKey);
    state_.doomed = true;
  }
  return state_;
}

/**
 * Continue a SCRAM authentication exchange.
 *
 * 'input' is the SCRAM payload sent by the client.  On the first call,
 * 'input' contains the "Initial Client Response" that the client sent as
 * part of the SASLInitialResponse message, or NULL if no Initial Client
 * Response was given.  (The SASL specification distinguishes between an
 * empty response and non-existing one.)  On subsequent calls, 'input'
 * cannot be NULL.  For convenience in this function, the caller must
 * ensure that there is a null terminator at input[inputlen].
 *
 * The next message to send to client is saved in 'output', for a length
 * of 'outputlen'.  In the case of an error, optionally store a palloc'd
 * string at *logdetail that will be sent to the postmaster log (but not
 * the client).
 */
export function scram_exchange(opaq: any, input: Ptr, inputlen: number, output: Arr<Ptr>, outputlen: Arr<number>, logdetail: Arr<Ptr>): number {
  const state_: scram_state = opaq;
  let result: number = 0;
  output[0] = null;
  // If the client didn't include an "Initial Client Response" in the
  // SASLInitialResponse message, send an empty challenge, to which the
  // client will respond with the same data that usually comes in the
  // Initial Client Response.
  if (input === null) {
    output[0] = pstrdup($(""));
    outputlen[0] = 0;
    return PG_SASL_EXCHANGE_CONTINUE;
  }
  // Check that the input length agrees with the string length of the input.
  // We can ignore inputlen after this.
  if (inputlen === 0) {
    throw ereport(21, $c, 378, 'scram_exchange')(errcode(16908800), errmsg("malformed SCRAM message"), errdetail("The message is empty."));
  }
  if (inputlen !== strlen(input)) {
    throw ereport(21, $c, 383, 'scram_exchange')(errcode(16908800), errmsg("malformed SCRAM message"), errdetail("Message length does not match input length."));
  }
  switch (state_.state) {
    case SCRAM_AUTH_INIT:
      // Initialization phase.  Receive the first message from client
      // and be sure that it parsed correctly.  Then send the challenge
      // to the client.
      read_client_first_message(state_, input);
      // prepare message to send challenge
      output[0] = build_server_first_message(state_);
      state_.state = SCRAM_AUTH_SALT_SENT;
      result = PG_SASL_EXCHANGE_CONTINUE;
      break;
    case SCRAM_AUTH_SALT_SENT:
      // Final phase for the server.  Receive the response to the
      // challenge previously sent, verify, and let the client know that
      // everything went well (or not).
      read_client_final_message(state_, input);
      if (!verify_final_nonce(state_)) {
        throw ereport(21, $c, 416, 'scram_exchange')(errcode(16908800), errmsg("invalid SCRAM response"), errdetail("Nonce does not match."));
      }
      // Now check the final nonce and the client proof.
      //
      // If we performed a "mock" authentication that we knew would fail
      // from the get go, this is where we fail.
      //
      // The SCRAM specification includes an error code,
      // "invalid-proof", for authentication failure, but it also allows
      // erroring out in an application-specific way.  We choose to do
      // the latter, so that the error message for invalid password is
      // the same for all authentication methods.  The caller will call
      // ereport(), when we return PG_SASL_EXCHANGE_FAILURE with no
      // output.
      //
      // NB: the order of these checks is intentional.  We calculate the
      // client proof even in a mock authentication, even though it's
      // bound to fail, to thwart timing attacks to determine if a role
      // with the given name exists or not.
      if (!verify_client_proof(state_) || state_.doomed) {
        result = PG_SASL_EXCHANGE_FAILURE;
        break;
      }
      // Build final message for client
      output[0] = build_server_final_message(state_);
      // Success!
      result = PG_SASL_EXCHANGE_SUCCESS;
      state_.state = SCRAM_AUTH_FINISHED;
      break;
    default:
      throw elog(21, $c, 455, 'scram_exchange')("invalid SCRAM exchange state");
      result = PG_SASL_EXCHANGE_FAILURE;
  }
  if (result === PG_SASL_EXCHANGE_FAILURE && state_.logdetail !== null && logdetail !== null) {
    logdetail[0] = state_.logdetail;
  }
  if (output[0]) {
    outputlen[0] = strlen(output[0]) | 0;
  }
  if (result === PG_SASL_EXCHANGE_SUCCESS && state_.state === SCRAM_AUTH_FINISHED) {
    memcpy(MyProcPort.scram_ClientKey, state_.ClientKey, 32);
    memcpy(MyProcPort.scram_ServerKey, state_.ServerKey, 32);
    MyProcPort.has_scram_keys = true;
  }
  return result;
}

/**
 * Construct a SCRAM secret, for storing in pg_authid.rolpassword.
 *
 * The result is palloc'd, so caller is responsible for freeing it.
 */
export function pg_be_scram_build_secret(password: Ptr): Ptr {
  const prep_password = [null] as Arr<Ptr>;
  let rc: pg_saslprep_rc = 0;
  let result: Ptr = null;
  const errstr = [null] as Arr<Ptr>;
  // Normalize the password with SASLprep.  If that doesn't work, because
  // the password isn't valid UTF-8 or contains prohibited characters, just
  // proceed with the original password.  (See comments at top of file.)
  rc = pg_saslprep(password, prep_password);
  if ((rc | 0) === SASLPREP_SUCCESS) {
    password = prep_password[0];
  }
  const saltbuf = newBytes(16);
  // Generate random salt
  if (!pg_strong_random(saltbuf, SCRAM_DEFAULT_SALT_LEN)) {
    throw ereport(21, $c, 500, 'pg_be_scram_build_secret')(errcode(2600), errmsg("could not generate random salt"));
  }
  result = scram_build_secret(PG_SHA256, SCRAM_SHA_256_KEY_LEN, saltbuf, SCRAM_DEFAULT_SALT_LEN, scram_sha_256_iterations, password, errstr);
  if (prep_password[0]) {
    pfree(prep_password[0]);
  }
  return result;
}

/**
 * Verify a plaintext password against a SCRAM secret.  This is used when
 * performing plaintext password authentication for a user that has a SCRAM
 * secret stored in pg_authid.
 */
export function scram_verify_plain_password(username: Ptr, password: Ptr, secret: Ptr): boolean {
  const encoded_salt = [null] as Arr<Ptr>;
  let salt: Ptr = null;
  let saltlen: number = 0;
  const iterations = [0];
  const key_length = [0];
  const hash_type = [0];
  const prep_password = [null] as Arr<Ptr>;
  let rc: pg_saslprep_rc = 0;
  const errstr = [null] as Arr<Ptr>;
  const server_key = newBytes(32);
  const stored_key = newBytes(32);
  if (!parse_scram_secret(secret, iterations, hash_type, key_length, encoded_salt, stored_key, server_key)) {
    // The password looked like a SCRAM secret, but could not be parsed.
    ereport(15, $c, 544, 'scram_verify_plain_password')?.(errmsg("invalid SCRAM secret for user \"%s\"", username));
    return false;
  }
  saltlen = pg_b64_dec_len(strlen(encoded_salt[0]) | 0);
  salt = palloc(saltlen);
  saltlen = pg_b64_decode(encoded_salt[0], strlen(encoded_salt[0]) | 0, salt, saltlen);
  if (saltlen < 0) {
    ereport(15, $c, 555, 'scram_verify_plain_password')?.(errmsg("invalid SCRAM secret for user \"%s\"", username));
    return false;
  }
  // Normalize the password
  rc = pg_saslprep(password, prep_password);
  if ((rc | 0) === SASLPREP_SUCCESS) {
    password = prep_password[0];
  }
  const computed_key = newBytes(32);
  const salted_password = newBytes(32);
  // Compute Server Key based on the user-supplied plaintext password
  if (scram_SaltedPassword(password, hash_type[0], key_length[0], salt, saltlen, iterations[0], salted_password, errstr) < 0 || scram_ServerKey(salted_password, hash_type[0], key_length[0], computed_key, errstr) < 0) {
    throw elog(21, $c, 572, 'scram_verify_plain_password')("could not compute server key: %s", errstr[0]);
  }
  if (prep_password[0]) {
    pfree(prep_password[0]);
  }
  // Compare the secret's Server Key with the one computed from the
  // user-supplied password.
  return timingsafe_bcmp(computed_key, server_key, key_length[0]) === 0;
}

/**
 * Parse and validate format of given SCRAM secret.
 *
 * On success, the iteration count, salt, stored key, and server key are
 * extracted from the secret, and returned to the caller.  For 'stored_key'
 * and 'server_key', the caller must pass pre-allocated buffers of size
 * SCRAM_MAX_KEY_LEN.  Salt is returned as a base64-encoded, null-terminated
 * string.  The buffer for the salt is palloc'd by this function.
 *
 * Returns true if the SCRAM secret has been parsed, and false otherwise.
 */
export function parse_scram_secret(secret: Ptr, iterations: Arr<number>, hash_type: Arr<pg_cryptohash_type>, key_length: Arr<number>, salt: Arr<Ptr>, stored_key: Ptr, server_key: Ptr): boolean {
  let v = [null] as Arr<Ptr>;
  let p = [null] as Arr<Ptr>;
  let scheme_str: Ptr = null;
  let salt_str: Ptr = null;
  let iterations_str: Ptr = null;
  let storedkey_str: Ptr = null;
  let serverkey_str: Ptr = null;
  let decoded_len: number = 0;
  let decoded_salt_buf: Ptr = null;
  let decoded_stored_buf: Ptr = null;
  let decoded_server_buf: Ptr = null;
  invalid_secret: {
    // The secret is of form:
    //
    // SCRAM-SHA-256$<iterations>:<salt>$<storedkey>:<serverkey>
    v[0] = pstrdup(secret);
    scheme_str = strsep(v, $("$"));
    if (v[0] === null) {
      break invalid_secret;
    }
    iterations_str = strsep(v, $(":"));
    if (v[0] === null) {
      break invalid_secret;
    }
    salt_str = strsep(v, $("$"));
    if (v[0] === null) {
      break invalid_secret;
    }
    storedkey_str = strsep(v, $(":"));
    if (v[0] === null) {
      break invalid_secret;
    }
    serverkey_str = v[0];
    // Parse the fields
    if (strcmp(scheme_str, $("SCRAM-SHA-256")) !== 0) {
      break invalid_secret;
    }
    hash_type[0] = PG_SHA256;
    key_length[0] = SCRAM_SHA_256_KEY_LEN;
    set_errno(0);
    iterations[0] = strtol(iterations_str, p, 10) | 0;
    if (p[0].$i8(0) !== 0 || errno !== 0) {
      break invalid_secret;
    }
    // Verify that the salt is in Base64-encoded format, by decoding it,
    // although we return the encoded version to the caller.
    decoded_len = pg_b64_dec_len(strlen(salt_str) | 0);
    decoded_salt_buf = palloc(decoded_len);
    decoded_len = pg_b64_decode(salt_str, strlen(salt_str) | 0, decoded_salt_buf, decoded_len);
    if (decoded_len < 0) {
      break invalid_secret;
    }
    salt[0] = pstrdup(salt_str);
    // Decode StoredKey and ServerKey.
    decoded_len = pg_b64_dec_len(strlen(storedkey_str) | 0);
    decoded_stored_buf = palloc(decoded_len);
    decoded_len = pg_b64_decode(storedkey_str, strlen(storedkey_str) | 0, decoded_stored_buf, decoded_len);
    if (decoded_len !== key_length[0]) {
      break invalid_secret;
    }
    memcpy(stored_key, decoded_stored_buf, key_length[0]);
    decoded_len = pg_b64_dec_len(strlen(serverkey_str) | 0);
    decoded_server_buf = palloc(decoded_len);
    decoded_len = pg_b64_decode(serverkey_str, strlen(serverkey_str) | 0, decoded_server_buf, decoded_len);
    if (decoded_len !== key_length[0]) {
      break invalid_secret;
    }
    memcpy(server_key, decoded_server_buf, key_length[0]);
    return true;
  }
  salt[0] = null;
  return false;
}

/**
 * Generate plausible SCRAM secret parameters for mock authentication.
 *
 * In a normal authentication, these are extracted from the secret
 * stored in the server.  This function generates values that look
 * realistic, for when there is no stored secret, using SCRAM-SHA-256.
 *
 * Like in parse_scram_secret(), for 'stored_key' and 'server_key', the
 * caller must pass pre-allocated buffers of size SCRAM_MAX_KEY_LEN, and
 * the buffer for the salt is palloc'd by this function.
 */
export function mock_scram_secret(username: Ptr, hash_type: Arr<pg_cryptohash_type>, iterations: Arr<number>, key_length: Arr<number>, salt: Arr<Ptr>, stored_key: Ptr, server_key: Ptr): void {
  let raw_salt: Ptr = null;
  let encoded_salt: Ptr = null;
  let encoded_len: number = 0;
  // Enforce the use of SHA-256, which would be realistic enough
  hash_type[0] = PG_SHA256;
  key_length[0] = SCRAM_SHA_256_KEY_LEN;
  // Generate deterministic salt.
  //
  // Note that we cannot reveal any information to an attacker here so the
  // error messages need to remain generic.  This should never fail anyway
  // as the salt generated for mock authentication uses the cluster's nonce
  // value.
  raw_salt = scram_mock_salt(username, hash_type[0], key_length[0]);
  if (raw_salt === null) {
    throw elog(21, $c, 717, 'mock_scram_secret')("could not encode salt");
  }
  encoded_len = pg_b64_enc_len(SCRAM_DEFAULT_SALT_LEN);
  // don't forget the zero-terminator
  encoded_salt = palloc(encoded_len + 1);
  encoded_len = pg_b64_encode(raw_salt, SCRAM_DEFAULT_SALT_LEN, encoded_salt, encoded_len);
  if (encoded_len < 0) {
    throw elog(21, $c, 726, 'mock_scram_secret')("could not encode salt");
  }
  encoded_salt.$m.i8[encoded_salt.$o + encoded_len] = 0 /* \x0 */;
  salt[0] = encoded_salt;
  iterations[0] = scram_sha_256_iterations;
  // StoredKey and ServerKey are not used in a doomed authentication
  memset(stored_key, 0, SCRAM_MAX_KEY_LEN);
  memset(server_key, 0, SCRAM_MAX_KEY_LEN);
}

/** Read the value in a given SCRAM exchange message for given attribute. */
export function read_attr_value(input: Arr<Ptr>, attr: number): Ptr {
  let $tmp: Ptr;
  let begin$: Mem = memOf($tmp = input[0]), begin = offOf($tmp);
  let end$: Mem = null, end = 0;
  if (begin$.i8[begin] !== attr) {
    throw ereport(21, $c, 747, 'read_attr_value')(errcode(16908800), errmsg("malformed SCRAM message"), errdetail("Expected attribute \"%c\" but found \"%s\".", attr, sanitize_char(begin$.i8[begin])));
  }
  begin++;
  if (begin$.i8[begin] !== 61 /* '=' */) {
    throw ereport(21, $c, 755, 'read_attr_value')(errcode(16908800), errmsg("malformed SCRAM message"), errdetail("Expected character \"=\" for attribute \"%c\".", attr));
  }
  begin++;
  end$ = begin$, end = begin;
  while (end$.i8[end] !== 0 && end$.i8[end] !== 44 /* ',' */) {
    end++;
  }
  if (end$.i8[end]) {
    end$.i8[end] = 0 /* \x0 */;
    input[0] = ptrTo(end$, end + 1);
  } else {
    input[0] = ptrTo(end$, end);
  }
  return ptrTo(begin$, begin);
}

export function is_scram_printable(p_in: Ptr): boolean {
  let p$ = memOf(p_in), p = offOf(p_in);
  // Printable characters, as defined by SCRAM spec: (RFC 5802)
  //
  // printable    = %x21-2B / %x2D-7E
  //           ;; Printable ASCII except ",".
  //           ;; Note that any "printable" is also
  //           ;; a valid "value".
  for (; p$.i8[p]; ptrTo(p$, p++)) {
    if (p$.i8[p] < 0x21 || p$.i8[p] > 0x7e || p$.i8[p] === 0x2c) {
      // comma
      return false;
    }
  }
  return true;
}

/**
 * Convert an arbitrary byte to printable form.  For error messages.
 *
 * If it's a printable ASCII character, print it as a single character.
 * otherwise, print it in hex.
 *
 * The returned pointer points to a static buffer.
 */
let sanitize_char$buf: Ptr = newBytes(5);

export function sanitize_char(c: number): Ptr {
  if (c >= 0x21 && c <= 0x7e) {
    pg_snprintf(sanitize_char$buf, 5, "'%c'", c);
  } else {
    pg_snprintf(sanitize_char$buf, 5, "0x%02x", c & 0xff);
  }
  return sanitize_char$buf;
}

/**
 * Convert an arbitrary string to printable form, for error messages.
 *
 * Anything that's not a printable ASCII character is replaced with
 * '?', and the string is truncated at 30 characters.
 *
 * The returned pointer points to a static buffer.
 */
let sanitize_str$buf: Ptr = newBytes(31);

export function sanitize_str(s: Ptr): Ptr {
  let i: number = 0;
  for (i = 0; i < 30; i++) {
    const c: number = s.$m.i8[s.$o + i];
    if (c === 0 /* \x0 */) {
      break;
    }
    if (c >= 0x21 && c <= 0x7e) {
      sanitize_str$buf.$m.i8[sanitize_str$buf.$o + i] = c;
    } else {
      sanitize_str$buf.$m.i8[sanitize_str$buf.$o + i] = 63 /* '?' */;
    }
  }
  sanitize_str$buf.$m.i8[sanitize_str$buf.$o + i] = 0 /* \x0 */;
  return sanitize_str$buf;
}

/**
 * Read the next attribute and value in a SCRAM exchange message.
 *
 * The attribute character is set in *attr_p, the attribute value is the
 * return value.
 */
export function read_any_attr(input: Arr<Ptr>, attr_p: Ptr): Ptr {
  let $tmp: Ptr;
  let begin$: Mem = memOf($tmp = input[0]), begin = offOf($tmp);
  let end$: Mem = null, end = 0;
  const attr: number = begin$.i8[begin];
  if (attr === 0 /* \x0 */) {
    throw ereport(21, $c, 860, 'read_any_attr')(errcode(16908800), errmsg("malformed SCRAM message"), errdetail("Attribute expected, but found end of string."));
  }
  // attr-val       = ALPHA "=" value
  //          ;; Generic syntax of any attribute sent
  //          ;; by server or client
  if (!(attr >= 65 /* 'A' */ && attr <= 90 /* 'Z' */ || attr >= 97 /* 'a' */ && attr <= 122 /* 'z' */)) {
    throw ereport(21, $c, 873, 'read_any_attr')(errcode(16908800), errmsg("malformed SCRAM message"), errdetail("Attribute expected, but found invalid character \"%s\".", sanitize_char(attr)));
  }
  if (attr_p) {
    attr_p.$m.i8[attr_p.$o] = attr;
  }
  begin++;
  if (begin$.i8[begin] !== 61 /* '=' */) {
    throw ereport(21, $c, 883, 'read_any_attr')(errcode(16908800), errmsg("malformed SCRAM message"), errdetail("Expected character \"=\" for attribute \"%c\".", attr));
  }
  begin++;
  end$ = begin$, end = begin;
  while (end$.i8[end] !== 0 && end$.i8[end] !== 44 /* ',' */) {
    end++;
  }
  if (end$.i8[end]) {
    end$.i8[end] = 0 /* \x0 */;
    input[0] = ptrTo(end$, end + 1);
  } else {
    input[0] = ptrTo(end$, end);
  }
  return ptrTo(begin$, begin);
}

/**
 * Read and parse the first message from client in the context of a SCRAM
 * authentication exchange message.
 *
 * At this stage, any errors will be reported directly with ereport(ERROR).
 */
export function read_client_first_message(state_: scram_state, input: Ptr): void {
  const p = [pstrdup(input)];
  let channel_binding_type: Ptr = null;
  // The syntax for the client-first-message is: (RFC 5802)
  //
  // saslname       = 1*(value-safe-char / "=2C" / "=3D")
  //          ;; Conforms to <value>.
  //
  // authzid       = "a=" saslname
  //          ;; Protocol specific.
  //
  // cb-name       = 1*(ALPHA / DIGIT / "." / "-")
  //           ;; See RFC 5056, Section 7.
  //           ;; E.g., "tls-server-end-point" or
  //           ;; "tls-unique".
  //
  // gs2-cbind-flag  = ("p=" cb-name) / "n" / "y"
  //          ;; "n" -> client doesn't support channel binding.
  //          ;; "y" -> client does support channel binding
  //          ;;       but thinks the server does not.
  //          ;; "p" -> client requires channel binding.
  //          ;; The selected channel binding follows "p=".
  //
  // gs2-header     = gs2-cbind-flag "," [ authzid ] ","
  //          ;; GS2 header for SCRAM
  //          ;; (the actual GS2 header includes an optional
  //          ;; flag to indicate that the GSS mechanism is not
  //          ;; "standard", but since SCRAM is "standard", we
  //          ;; don't include that flag).
  //
  // username       = "n=" saslname
  //          ;; Usernames are prepared using SASLprep.
  //
  // reserved-mext  = "m=" 1*(value-char)
  //          ;; Reserved for signaling mandatory extensions.
  //          ;; The exact syntax will be defined in
  //          ;; the future.
  //
  // nonce       = "r=" c-nonce [s-nonce]
  //          ;; Second part provided by server.
  //
  // c-nonce       = printable
  //
  // client-first-message-bare =
  //          [reserved-mext ","]
  //          username "," nonce ["," extensions]
  //
  // client-first-message =
  //          gs2-header client-first-message-bare
  //
  // For example:
  // n,,n=user,r=fyko+d2lbbFgONRv9qkxdawL
  //
  // The "n,," in the beginning means that the client doesn't support
  // channel binding, and no authzid is given.  "n=user" is the username.
  // However, in PostgreSQL the username is sent in the startup packet, and
  // the username in the SCRAM exchange is ignored.  libpq always sends it
  // as an empty string.  The last part, "r=fyko+d2lbbFgONRv9qkxdawL" is
  // the client nonce.
  // Read gs2-cbind-flag.  (For details see also RFC 5802 Section 6 "Channel
  // Binding".)
  state_.cbind_flag = p[0].$i8(0);
  switch (p[0].$i8(0)) {
    case 110 /* 'n' */:
      // The client does not support channel binding or has simply
      // decided to not use it.  In that case just let it go.
      if (state_.channel_binding_in_use) {
        throw ereport(21, $c, 991, 'read_client_first_message')(errcode(16908800), errmsg("malformed SCRAM message"), errdetail("The client selected SCRAM-SHA-256-PLUS, but the SCRAM message does not include channel binding data."));
      }
      p[0] = p[0].$add(1);
      if (p[0].$i8(0) !== 44 /* ',' */) {
        throw ereport(21, $c, 998, 'read_client_first_message')(errcode(16908800), errmsg("malformed SCRAM message"), errdetail("Comma expected, but found character \"%s\".", sanitize_char(p[0].$i8(0))));
      }
      p[0] = p[0].$add(1);
      break;
    case 121 /* 'y' */:
      // The client supports channel binding and thinks that the server
      // does not.  In this case, the server must fail authentication if
      // it supports channel binding.
      if (state_.channel_binding_in_use) {
        throw ereport(21, $c, 1013, 'read_client_first_message')(errcode(16908800), errmsg("malformed SCRAM message"), errdetail("The client selected SCRAM-SHA-256-PLUS, but the SCRAM message does not include channel binding data."));
      }
      if (state_.port.ssl_in_use) {
        throw ereport(21, $c, 1020, 'read_client_first_message')(errcode(514), errmsg("SCRAM channel binding negotiation error"), errdetail("The client supports SCRAM channel binding but thinks the server does not.  However, this server does support channel binding."));
      }
      p[0] = p[0].$add(1);
      if (p[0].$i8(0) !== 44 /* ',' */) {
        throw ereport(21, $c, 1028, 'read_client_first_message')(errcode(16908800), errmsg("malformed SCRAM message"), errdetail("Comma expected, but found character \"%s\".", sanitize_char(p[0].$i8(0))));
      }
      p[0] = p[0].$add(1);
      break;
    case 112 /* 'p' */:
      // The client requires channel binding.  Channel binding type
      // follows, e.g., "p=tls-server-end-point".
      if (!state_.channel_binding_in_use) {
        throw ereport(21, $c, 1042, 'read_client_first_message')(errcode(16908800), errmsg("malformed SCRAM message"), errdetail("The client selected SCRAM-SHA-256 without channel binding, but the SCRAM message includes channel binding data."));
      }
      channel_binding_type = read_attr_value(p, 112 /* 'p' */);
      // The only channel binding type we support is
      // tls-server-end-point.
      if (strcmp(channel_binding_type, $("tls-server-end-point")) !== 0) {
        throw ereport(21, $c, 1054, 'read_client_first_message')(errcode(16908800), errmsg("unsupported SCRAM channel-binding type \"%s\"", sanitize_str(channel_binding_type)));
      }
      break;
    default:
      throw ereport(21, $c, 1060, 'read_client_first_message')(errcode(16908800), errmsg("malformed SCRAM message"), errdetail("Unexpected channel-binding flag \"%s\".", sanitize_char(p[0].$i8(0))));
  }
  // Forbid optional authzid (authorization identity).  We don't support it.
  if (p[0].$i8(0) === 97 /* 'a' */) {
    throw ereport(21, $c, 1071, 'read_client_first_message')(errcode(1088), errmsg("client uses authorization identity, but it is not supported"));
  }
  if (p[0].$i8(0) !== 44 /* ',' */) {
    throw ereport(21, $c, 1075, 'read_client_first_message')(errcode(16908800), errmsg("malformed SCRAM message"), errdetail("Unexpected attribute \"%s\" in client-first-message.", sanitize_char(p[0].$i8(0))));
  }
  p[0] = p[0].$add(1);
  state_.client_first_message_bare = pstrdup(p[0]);
  // Any mandatory extensions would go here.  We don't support any.
  //
  // RFC 5802 specifies error code "e=extensions-not-supported" for this,
  // but it can only be sent in the server-final message.  We prefer to fail
  // immediately (which the RFC also allows).
  if (p[0].$i8(0) === 109 /* 'm' */) {
    throw ereport(21, $c, 1092, 'read_client_first_message')(errcode(1088), errmsg("client requires an unsupported SCRAM extension"));
  }
  // Read username.  Note: this is ignored.  We use the username from the
  // startup message instead, still it is kept around if provided as it
  // proves to be useful for debugging purposes.
  state_.client_username = read_attr_value(p, 110 /* 'n' */);
  // read nonce and check that it is made of only printable characters
  state_.client_nonce = read_attr_value(p, 114 /* 'r' */);
  if (!is_scram_printable(state_.client_nonce)) {
    throw ereport(21, $c, 1106, 'read_client_first_message')(errcode(16908800), errmsg("non-printable characters in SCRAM nonce"));
  }
  // There can be any number of optional extensions after this.  We don't
  // support any extensions, so ignore them.
  while (p[0].$i8(0) !== 0 /* \x0 */) {
    read_any_attr(p, null);
  }
  // success!
}

/**
 * Verify the final nonce contained in the last message received from
 * client in an exchange.
 */
export function verify_final_nonce(state_: scram_state): boolean {
  const client_nonce_len: number = strlen(state_.client_nonce) | 0;
  const server_nonce_len: number = strlen(state_.server_nonce) | 0;
  const final_nonce_len: number = strlen(state_.client_final_nonce) | 0;
  if (final_nonce_len !== client_nonce_len + server_nonce_len) {
    return false;
  }
  if (timingsafe_bcmp(state_.client_final_nonce, state_.client_nonce, client_nonce_len) !== 0) {
    return false;
  }
  if (timingsafe_bcmp(state_.client_final_nonce.$add(client_nonce_len), state_.server_nonce, server_nonce_len) !== 0) {
    return false;
  }
  return true;
}

/**
 * Verify the client proof contained in the last message received from
 * client in an exchange.  Returns true if the verification is a success,
 * or false for a failure.
 */
export function verify_client_proof(state_: scram_state): boolean {
  const ctx: pg_hmac_ctx = pg_hmac_create(state_.hash_type);
  let i: number = 0;
  const errstr = [null] as Arr<Ptr>;
  const ClientSignature = newBytes(32);
  // Calculate ClientSignature.  Note that we don't log directly a failure
  // here even when processing the calculations as this could involve a mock
  // authentication.
  if (pg_hmac_init(ctx, state_.StoredKey, state_.key_length) < 0 || pg_hmac_update(ctx, state_.client_first_message_bare, strlen(state_.client_first_message_bare)) < 0 || pg_hmac_update(ctx, $(","), 1) < 0 || pg_hmac_update(ctx, state_.server_first_message, strlen(state_.server_first_message)) < 0 || pg_hmac_update(ctx, $(","), 1) < 0 || pg_hmac_update(ctx, state_.client_final_message_without_proof, strlen(state_.client_final_message_without_proof)) < 0 || pg_hmac_final(ctx, ClientSignature, state_.key_length) < 0) {
    throw elog(21, $c, 1174, 'verify_client_proof')("could not calculate client signature: %s", pg_hmac_error(ctx));
  }
  pg_hmac_free(ctx);
  // Extract the ClientKey that the client calculated from the proof
  for (i = 0; i < state_.key_length; i++) {
    state_.ClientKey.$put(i, (state_.ClientProof.$u8(i) ^ ClientSignature.$m.u8[ClientSignature.$o + i]) & 0xff);
  }
  const client_StoredKey = newBytes(32);
  // Hash it one more time, and compare with StoredKey
  if (scram_H(state_.ClientKey, state_.hash_type, state_.key_length, client_StoredKey, errstr) < 0) {
    throw elog(21, $c, 1187, 'verify_client_proof')("could not hash stored key: %s", errstr[0]);
  }
  if (timingsafe_bcmp(client_StoredKey, state_.StoredKey, state_.key_length) !== 0) {
    return false;
  }
  return true;
}

/**
 * Build the first server-side message sent to the client in a SCRAM
 * communication exchange.
 */
export function build_server_first_message(state_: scram_state): Ptr {
  // The syntax for the server-first-message is: (RFC 5802)
  //
  // server-first-message =
  //          [reserved-mext ","] nonce "," salt ","
  //          iteration-count ["," extensions]
  //
  // nonce       = "r=" c-nonce [s-nonce]
  //          ;; Second part provided by server.
  //
  // c-nonce       = printable
  //
  // s-nonce       = printable
  //
  // salt         = "s=" base64
  //
  // iteration-count = "i=" posit-number
  //          ;; A positive number.
  //
  // Example:
  //
  // r=fyko+d2lbbFgONRv9qkxdawL3rfcNHYJY1ZVvWVs7j,s=QSXCR+Q6sek8bf92,i=4096
  // Per the spec, the nonce may consist of any printable ASCII characters.
  // For convenience, however, we don't use the whole range available,
  // rather, we generate some random bytes, and base64 encode them.
  let encoded_len: number = 0;
  const raw_nonce = newBytes(18);
  if (!pg_strong_random(raw_nonce, SCRAM_RAW_NONCE_LEN)) {
    throw ereport(21, $c, 1236, 'build_server_first_message')(errcode(2600), errmsg("could not generate random nonce"));
  }
  encoded_len = pg_b64_enc_len(SCRAM_RAW_NONCE_LEN);
  // don't forget the zero-terminator
  state_.server_nonce = palloc(encoded_len + 1);
  encoded_len = pg_b64_encode(raw_nonce, SCRAM_RAW_NONCE_LEN, state_.server_nonce, encoded_len);
  if (encoded_len < 0) {
    throw ereport(21, $c, 1246, 'build_server_first_message')(errcode(2600), errmsg("could not encode random nonce"));
  }
  state_.server_nonce.$put(encoded_len, 0 /* \x0 */);
  state_.server_first_message = psprintf("r=%s%s,s=%s,i=%d", state_.client_nonce, state_.server_nonce, state_.salt, state_.iterations);
  return pstrdup(state_.server_first_message);
}

/** Read and parse the final message received from client. */
export function read_client_final_message(state_: scram_state, input: Ptr): void {
  const attr = byteBox(0);
  let channel_binding: Ptr = null;
  let value: Ptr = null;
  let begin: Ptr = null;
  let proof: Ptr = null;
  const p = [null] as Arr<Ptr>;
  let client_proof: Ptr = null;
  let client_proof_len: number = 0;
  begin = p[0] = pstrdup(input);
  // The syntax for the server-first-message is: (RFC 5802)
  //
  // gs2-header     = gs2-cbind-flag "," [ authzid ] ","
  //          ;; GS2 header for SCRAM
  //          ;; (the actual GS2 header includes an optional
  //          ;; flag to indicate that the GSS mechanism is not
  //          ;; "standard", but since SCRAM is "standard", we
  //          ;; don't include that flag).
  //
  // cbind-input   = gs2-header [ cbind-data ]
  //          ;; cbind-data MUST be present for
  //          ;; gs2-cbind-flag of "p" and MUST be absent
  //          ;; for "y" or "n".
  //
  // channel-binding = "c=" base64
  //          ;; base64 encoding of cbind-input.
  //
  // proof       = "p=" base64
  //
  // client-final-message-without-proof =
  //          channel-binding "," nonce [","
  //          extensions]
  //
  // client-final-message =
  //          client-final-message-without-proof "," proof
  // Read channel binding.  This repeats the channel-binding flags and is
  // then followed by the actual binding data depending on the type.
  channel_binding = read_attr_value(p, 99 /* 'c' */);
  if (state_.channel_binding_in_use) {
    let cbind_data: Ptr = null;
    const cbind_data_len = [0];
    let cbind_header_len: number = 0;
    let cbind_input: Ptr = null;
    let cbind_input_len: number = 0;
    let b64_message: Ptr = null;
    let b64_message_len: number = 0;
    // Fetch hash data of server's SSL certificate
    cbind_data = be_tls_get_certificate_hash(state_.port, cbind_data_len);
    // should not happen
    if (cbind_data === null || cbind_data_len[0] === 0) {
      throw elog(21, $c, 1330, 'read_client_final_message')("could not get server certificate hash");
    }
    cbind_header_len = strlen($("p=tls-server-end-point,,")); // p=type,,
    cbind_input_len = cbind_header_len + cbind_data_len[0];
    cbind_input = palloc(cbind_input_len);
    pg_snprintf(cbind_input, cbind_input_len, "p=tls-server-end-point,,");
    memcpy(cbind_input.$add(cbind_header_len), cbind_data, cbind_data_len[0]);
    b64_message_len = pg_b64_enc_len(cbind_input_len | 0);
    // don't forget the zero-terminator
    b64_message = palloc(b64_message_len + 1);
    b64_message_len = pg_b64_encode(cbind_input, cbind_input_len | 0, b64_message, b64_message_len);
    if (b64_message_len < 0) {
      throw elog(21, $c, 1344, 'read_client_final_message')("could not encode channel binding data");
    }
    b64_message.$m.i8[b64_message.$o + b64_message_len] = 0 /* \x0 */;
    // Compare the value sent by the client with the value expected by the
    // server.
    if (strcmp(channel_binding, b64_message) !== 0) {
      throw ereport(21, $c, 1352, 'read_client_final_message')(errcode(514), errmsg("SCRAM channel binding check failed"));
    }
  } else {
    // If we are not using channel binding, the binding data is expected
    // to always be "biws", which is "n,," base64-encoded, or "eSws",
    // which is "y,,".  We also have to check whether the flag is the same
    // one that the client originally sent.
    if (!(strcmp(channel_binding, $("biws")) === 0 && state_.cbind_flag === 110 /* 'n' */) && !(strcmp(channel_binding, $("eSws")) === 0 && state_.cbind_flag === 121 /* 'y' */)) {
      throw ereport(21, $c, 1370, 'read_client_final_message')(errcode(16908800), errmsg("unexpected SCRAM channel-binding attribute in client-final-message"));
    }
  }
  state_.client_final_nonce = read_attr_value(p, 114 /* 'r' */);
  // ignore optional extensions, read until we find "p" attribute
  do {
    proof = p[0].$add(-1);
    value = read_any_attr(p, attr);
  } while (attr.$m.i8[attr.$o] !== 112 /* 'p' */);
  client_proof_len = pg_b64_dec_len(strlen(value) | 0);
  client_proof = palloc(client_proof_len);
  if (pg_b64_decode(value, strlen(value) | 0, client_proof, client_proof_len) !== state_.key_length) {
    throw ereport(21, $c, 1388, 'read_client_final_message')(errcode(16908800), errmsg("malformed SCRAM message"), errdetail("Malformed proof in client-final-message."));
  }
  memcpy(state_.ClientProof, client_proof, state_.key_length);
  pfree(client_proof);
  if (p[0].$i8(0) !== 0 /* \x0 */) {
    throw ereport(21, $c, 1396, 'read_client_final_message')(errcode(16908800), errmsg("malformed SCRAM message"), errdetail("Garbage found at the end of client-final-message."));
  }
  state_.client_final_message_without_proof = palloc(proof.$o - begin.$o + 1);
  memcpy(state_.client_final_message_without_proof, input, proof.$o - begin.$o);
  state_.client_final_message_without_proof.$put(proof.$o - begin.$o, 0 /* \x0 */);
}

/** Build the final server-side message of an exchange. */
export function build_server_final_message(state_: scram_state): Ptr {
  let server_signature_base64: Ptr = null;
  let siglen: number = 0;
  const ctx: pg_hmac_ctx = pg_hmac_create(state_.hash_type);
  const ServerSignature = newBytes(32);
  // calculate ServerSignature
  if (pg_hmac_init(ctx, state_.ServerKey, state_.key_length) < 0 || pg_hmac_update(ctx, state_.client_first_message_bare, strlen(state_.client_first_message_bare)) < 0 || pg_hmac_update(ctx, $(","), 1) < 0 || pg_hmac_update(ctx, state_.server_first_message, strlen(state_.server_first_message)) < 0 || pg_hmac_update(ctx, $(","), 1) < 0 || pg_hmac_update(ctx, state_.client_final_message_without_proof, strlen(state_.client_final_message_without_proof)) < 0 || pg_hmac_final(ctx, ServerSignature, state_.key_length) < 0) {
    throw elog(21, $c, 1432, 'build_server_final_message')("could not calculate server signature: %s", pg_hmac_error(ctx));
  }
  pg_hmac_free(ctx);
  siglen = pg_b64_enc_len(state_.key_length);
  // don't forget the zero-terminator
  server_signature_base64 = palloc(siglen + 1);
  siglen = pg_b64_encode(ServerSignature, state_.key_length, server_signature_base64, siglen);
  if (siglen < 0) {
    throw elog(21, $c, 1445, 'build_server_final_message')("could not encode server signature");
  }
  server_signature_base64.$m.i8[server_signature_base64.$o + siglen] = 0 /* \x0 */;
  // The syntax for the server-final-message is: (RFC 5802)
  //
  // verifier       = "v=" base64
  //          ;; base-64 encoded ServerSignature.
  //
  // server-final-message = (server-error / verifier)
  //          ["," extensions]
  return psprintf("v=%s", server_signature_base64);
}

/**
 * Deterministically generate salt for mock authentication, using a SHA256
 * hash based on the username and a cluster-level secret key.  Returns a
 * pointer to a static buffer of size SCRAM_DEFAULT_SALT_LEN, or NULL.
 */
let scram_mock_salt$sha_digest: Ptr = newBytes(32);

export function scram_mock_salt(username: Ptr, hash_type: pg_cryptohash_type, key_length: number): Ptr {
  let ctx: pg_cryptohash_ctx = null;
  const mock_auth_nonce: Ptr = GetMockAuthenticationNonce();
  // Generate salt using a SHA256 hash of the username and the cluster's
  // mock authentication nonce.  (This works as long as the salt length is
  // not larger than the SHA256 digest length.  If the salt is smaller, the
  // caller will just ignore the extra data.)
  // This may be worth refreshing if support for more hash methods is\
  // added.
  ctx = pg_cryptohash_create(hash_type);
  if (pg_cryptohash_init(ctx) < 0 || pg_cryptohash_update(ctx, username, strlen(username)) < 0 || pg_cryptohash_update(ctx, mock_auth_nonce, MOCK_AUTH_NONCE_LEN) < 0 || pg_cryptohash_final(ctx, scram_mock_salt$sha_digest, key_length) < 0) {
    pg_cryptohash_free(ctx);
    return null;
  }
  pg_cryptohash_free(ctx);
  return scram_mock_salt$sha_digest;
}

// fe-auth-scram.c
//    The front-end (client) implementation of SCRAM authentication.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/interfaces/libpq/fe-auth-scram.c
import { pg_b64_dec_len, pg_b64_decode, pg_b64_enc_len, pg_b64_encode } from '../../common/base64.ts';
import { pg_hmac_create, pg_hmac_error, pg_hmac_final, pg_hmac_free, pg_hmac_init, pg_hmac_update } from '../../common/hmac.ts';
import { pg_saslprep } from '../../common/saslprep.ts';
import { scram_ClientKey, scram_H, scram_SaltedPassword, scram_ServerKey, scram_build_secret } from '../../common/scram-common.ts';
import { PG_SHA256 } from '../../include/common/cryptohash.ts';
import { SASLPREP_OOM, SASLPREP_SUCCESS } from '../../include/common/saslprep.ts';
import { SCRAM_DEFAULT_SALT_LEN, SCRAM_MAX_KEY_LEN, SCRAM_RAW_NONCE_LEN, SCRAM_SHA_256_KEY_LEN } from '../../include/common/scram-common.ts';
import { PQExpBufferData } from '../../include/interfaces/libpq/pqexpbuffer.ts';
import { SASL_COMPLETE, SASL_CONTINUE, SASL_FAILED, pg_fe_sasl_mech } from './fe-auth-sasl.ts';
import { libpq_append_conn_error, libpq_append_error } from './fe-misc.ts';
import { pgtls_get_peer_certificate_hash } from './fe-secure-openssl.ts';
import { appendPQExpBuffer, appendPQExpBufferChar, appendPQExpBufferStr, enlargePQExpBuffer, initPQExpBuffer, termPQExpBuffer } from './pqexpbuffer.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, elemAt, memOf, memcpy, newBytes, offOf, ptrTo, setArr, struct, zeroArr } from '../../runtime/c.ts';
import { free, malloc, strcmp, strdup, strlen, strtol, timingsafe_bcmp } from '../../runtime/libc.ts';
import { pg_strong_random } from '../../runtime/sys.ts';
import type { pg_hmac_ctx } from '../../common/hmac.ts';
import type { pg_cryptohash_type } from '../../include/common/cryptohash.ts';
import type { pg_saslprep_rc } from '../../include/common/saslprep.ts';
import type { SASLStatus } from './fe-auth-sasl.ts';
import type { PGconn } from './libpq-int.ts';

/**
 * Status of exchange messages used for SCRAM authentication via the
 * SASL protocol.
 */

export const FE_SCRAM_INIT: number = 0;
export const FE_SCRAM_NONCE_SENT: number = 1;
export const FE_SCRAM_PROOF_SENT: number = 2;
export const FE_SCRAM_FINISHED: number = 3;

export type fe_scram_state_enum = number;

export class fe_scram_state extends Struct {
  state: number = 0;
  conn: PGconn = null;
  password: Ptr = null;
  sasl_mechanism: Ptr = null;
  hash_type: pg_cryptohash_type = 0;
  key_length: number = 0;
  SaltedPassword: Ptr = newBytes(32);
  client_nonce: Ptr = null;
  client_first_message_bare: Ptr = null;
  client_final_message_without_proof: Ptr = null;
  server_first_message: Ptr = null;
  salt: Ptr = null;
  saltlen: number = 0;
  iterations: number = 0;
  nonce: Ptr = null;
  server_final_message: Ptr = null;
  ServerSignature: Ptr = newBytes(32);
  $copy(s: any): void { this.state = s.state; this.conn = s.conn; this.password = s.password; this.sasl_mechanism = s.sasl_mechanism; this.hash_type = s.hash_type; this.key_length = s.key_length; setArr(this.SaltedPassword, s.SaltedPassword, 32); this.client_nonce = s.client_nonce; this.client_first_message_bare = s.client_first_message_bare; this.client_final_message_without_proof = s.client_final_message_without_proof; this.server_first_message = s.server_first_message; this.salt = s.salt; this.saltlen = s.saltlen; this.iterations = s.iterations; this.nonce = s.nonce; this.server_final_message = s.server_final_message; setArr(this.ServerSignature, s.ServerSignature, 32); }
  $clear(): void { this.state = 0; this.conn = null; this.password = null; this.sasl_mechanism = null; this.hash_type = 0; this.key_length = 0; zeroArr(this.SaltedPassword, "mem", 32, null); this.client_nonce = null; this.client_first_message_bare = null; this.client_final_message_without_proof = null; this.server_first_message = null; this.salt = null; this.saltlen = 0; this.iterations = 0; this.nonce = null; this.server_final_message = null; zeroArr(this.ServerSignature, "mem", 32, null); }
  static at(p: fe_scram_state, i: number): fe_scram_state { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 168;
  static $layout: Layout = [["state", 0, "e32", 0], ["conn", 8, "ptr", 0], ["password", 16, "ptr", 0], ["sasl_mechanism", 24, "ptr", 0], ["hash_type", 32, "e32", 0], ["key_length", 36, "i32", 0], ["SaltedPassword", 40, "mem[]", 32], ["client_nonce", 72, "ptr", 0], ["client_first_message_bare", 80, "ptr", 0], ["client_final_message_without_proof", 88, "ptr", 0], ["server_first_message", 96, "ptr", 0], ["salt", 104, "ptr", 0], ["saltlen", 112, "i32", 0], ["iterations", 116, "i32", 0], ["nonce", 120, "ptr", 0], ["server_final_message", 128, "ptr", 0], ["ServerSignature", 136, "mem[]", 32]];
}

// The exported SCRAM callback mechanism.
export const pg_scram_mech: pg_fe_sasl_mech = struct(pg_fe_sasl_mech, { init: scram_init, exchange: scram_exchange, channel_bound: scram_channel_bound, free: scram_free });

// Status of exchange messages used for SCRAM authentication via the
// SASL protocol.

// These are supplied by the user

// State data depending on the hash type

// We construct these

// These come from the server-first message

// These come from the server-final message

/** Initialize SCRAM exchange status. */
export function scram_init(conn: PGconn, password: Ptr, sasl_mechanism: Ptr): any {
  let state_: fe_scram_state = null;
  const prep_password = [null] as Arr<Ptr>;
  let rc: pg_saslprep_rc = 0;
  state_ = new fe_scram_state();
  if (state_ === null) {
    return null;
  }
  state_.$zero();
  state_.conn = conn;
  state_.state = FE_SCRAM_INIT;
  state_.key_length = SCRAM_SHA_256_KEY_LEN;
  state_.hash_type = PG_SHA256;
  state_.sasl_mechanism = strdup(sasl_mechanism);
  if (state_.sasl_mechanism === null) {
    free(state_);
    return null;
  }
  if (password) {
    // Normalize the password with SASLprep, if possible
    rc = pg_saslprep(password, prep_password);
    if ((rc | 0) === SASLPREP_OOM) {
      free(state_.sasl_mechanism);
      free(state_);
      return null;
    }
    if ((rc | 0) !== SASLPREP_SUCCESS) {
      prep_password[0] = strdup(password);
      if (prep_password[0] === null) {
        free(state_.sasl_mechanism);
        free(state_);
        return null;
      }
    }
    state_.password = prep_password[0];
  }
  return state_;
}

/**
 * Return true if channel binding was employed and the SCRAM exchange
 * completed. This should be used after a successful exchange to determine
 * whether the server authenticated itself to the client.
 *
 * Note that the caller must also ensure that the exchange was actually
 * successful.
 */
export function scram_channel_bound(opaq: any): boolean {
  const state_: fe_scram_state = opaq;
  // no SCRAM exchange done
  if (state_ === null) {
    return false;
  }
  // SCRAM exchange not completed
  if (state_.state !== FE_SCRAM_FINISHED) {
    return false;
  }
  // channel binding mechanism not used
  if (strcmp(state_.sasl_mechanism, $("SCRAM-SHA-256-PLUS")) !== 0) {
    return false;
  }
  // all clear!
  return true;
}

/** Free SCRAM exchange status */
export function scram_free(opaq: any): void {
  const state_: fe_scram_state = opaq;
  free(state_.password);
  free(state_.sasl_mechanism);
  // client messages
  free(state_.client_nonce);
  free(state_.client_first_message_bare);
  free(state_.client_final_message_without_proof);
  // first message from server
  free(state_.server_first_message);
  free(state_.salt);
  free(state_.nonce);
  // final message from server
  free(state_.server_final_message);
  free(state_);
}

/** Exchange a SCRAM message with backend. */
export function scram_exchange(opaq: any, final: boolean, input: Ptr, inputlen: number, output: Arr<Ptr>, outputlen: Arr<number>): SASLStatus {
  const state_: fe_scram_state = opaq;
  const conn: PGconn = state_.conn;
  const errstr = [null] as Arr<Ptr>;
  output[0] = null;
  outputlen[0] = 0;
  // Check that the input length agrees with the string length of the input.
  // We can ignore inputlen after this.
  if (state_.state !== FE_SCRAM_INIT) {
    if (inputlen === 0) {
      libpq_append_conn_error(conn, "malformed SCRAM message (empty message)");
      return SASL_FAILED;
    }
    if (inputlen !== strlen(input)) {
      libpq_append_conn_error(conn, "malformed SCRAM message (length mismatch)");
      return SASL_FAILED;
    }
  }
  switch (state_.state) {
    case FE_SCRAM_INIT:
      // Begin the SCRAM handshake, by sending client nonce
      output[0] = build_client_first_message(state_);
      if (output[0] === null) {
        return SASL_FAILED;
      }
      outputlen[0] = strlen(output[0]) | 0;
      state_.state = FE_SCRAM_NONCE_SENT;
      return SASL_CONTINUE;
    case FE_SCRAM_NONCE_SENT:
      // Receive salt and server nonce, send response.
      if (!read_server_first_message(state_, input)) {
        return SASL_FAILED;
      }
      output[0] = build_client_final_message(state_);
      if (output[0] === null) {
        return SASL_FAILED;
      }
      outputlen[0] = strlen(output[0]) | 0;
      state_.state = FE_SCRAM_PROOF_SENT;
      return SASL_CONTINUE;
    case FE_SCRAM_PROOF_SENT:
      {
        const match = [false];
        // Receive server signature
        if (!read_server_final_message(state_, input)) {
          return SASL_FAILED;
        }
        // Verify server signature, to make sure we're talking to the
        // genuine server.
        if (!verify_server_signature(state_, match, errstr)) {
          libpq_append_conn_error(conn, "could not verify server signature: %s", errstr[0]);
          return SASL_FAILED;
        }
        if (!match[0]) {
          libpq_append_conn_error(conn, "incorrect server signature");
        }
        state_.state = FE_SCRAM_FINISHED;
        state_.conn.client_finished_auth = true;
        return (match[0] ? SASL_COMPLETE : SASL_FAILED) >>> 0;
      }
    default:
      // shouldn't happen
      libpq_append_conn_error(conn, "invalid SCRAM exchange state");
      break;
  }
  return SASL_FAILED;
}

/**
 * Read value for an attribute part of a SCRAM message.
 *
 * The buffer at **input is destructively modified, and *input is
 * advanced over the "attr=value" string and any following comma.
 *
 * On failure, append an error message to *errorMessage and return NULL.
 */
export function read_attr_value(input: Arr<Ptr>, attr: number, errorMessage: PQExpBufferData): Ptr {
  let $tmp: Ptr;
  let begin$: Mem = memOf($tmp = input[0]), begin = offOf($tmp);
  let end$: Mem = null, end = 0;
  if (begin$.i8[begin] !== attr) {
    libpq_append_error(errorMessage, "malformed SCRAM message (attribute \"%c\" expected)", attr);
    return null;
  }
  begin++;
  if (begin$.i8[begin] !== 61 /* '=' */) {
    libpq_append_error(errorMessage, "malformed SCRAM message (expected character \"=\" for attribute \"%c\")", attr);
    return null;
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

/** Build the first exchange message sent by the client. */
export function build_client_first_message(state_: fe_scram_state): Ptr {
  let conn: PGconn = null;
  let raw_nonce: Ptr;
  let result: Ptr = null;
  let channel_info_len: number = 0;
  let encoded_len: number = 0;
  let buf: PQExpBufferData;
  oom_error: {
    conn = state_.conn;
    raw_nonce = newBytes(19);
    buf = new PQExpBufferData();
    // Generate a "raw" nonce.  This is converted to ASCII-printable form by
    // base64-encoding it.
    if (!pg_strong_random(raw_nonce, SCRAM_RAW_NONCE_LEN)) {
      libpq_append_conn_error(conn, "could not generate nonce");
      return null;
    }
    encoded_len = pg_b64_enc_len(SCRAM_RAW_NONCE_LEN);
    // don't forget the zero-terminator
    state_.client_nonce = malloc(encoded_len + 1);
    if (state_.client_nonce === null) {
      libpq_append_conn_error(conn, "out of memory");
      return null;
    }
    encoded_len = pg_b64_encode(raw_nonce, SCRAM_RAW_NONCE_LEN, state_.client_nonce, encoded_len);
    if (encoded_len < 0) {
      libpq_append_conn_error(conn, "could not encode nonce");
      return null;
    }
    state_.client_nonce.$put(encoded_len, 0 /* \x0 */);
    // Generate message.  The username is left empty as the backend uses the
    // value provided by the startup packet.  Also, as this username is not
    // prepared with SASLprep, the message parsing would fail if it includes
    // '=' or ',' characters.
    initPQExpBuffer(buf);
    // First build the gs2-header with channel binding information.
    if (strcmp(state_.sasl_mechanism, $("SCRAM-SHA-256-PLUS")) === 0) {
      appendPQExpBufferStr(buf, $("p=tls-server-end-point"));
    } else if (conn.channel_binding.$i8(0) !== 100 /* 'd' */ && conn.ssl_in_use) {
      // disable
      // Client supports channel binding, but thinks the server does not.
      appendPQExpBufferChar(buf, 121 /* 'y' */);
    } else {
      // Client does not support channel binding, or has disabled it.
      appendPQExpBufferChar(buf, 110 /* 'n' */);
    }
    if (buf.maxlen === 0) {
      break oom_error;
    }
    channel_info_len = buf.len | 0;
    appendPQExpBuffer(buf, ",,n=,r=%s", state_.client_nonce);
    if (buf.maxlen === 0) {
      break oom_error;
    }
    // The first message content needs to be saved without channel binding
    // information.
    state_.client_first_message_bare = strdup(buf.data.$add(channel_info_len + 2));
    if (state_.client_first_message_bare === null) {
      break oom_error;
    }
    result = strdup(buf.data);
    if (result === null) {
      break oom_error;
    }
    termPQExpBuffer(buf);
    return result;
  }
  termPQExpBuffer(buf);
  libpq_append_conn_error(conn, "out of memory");
  return null;
}

/** Build the final exchange message sent from the client. */
export function build_client_final_message(state_: fe_scram_state): Ptr {
  let buf: PQExpBufferData;
  let conn: PGconn = null;
  let client_proof: Ptr;
  let result: Ptr = null;
  let encoded_len: number = 0;
  let errstr = [null] as Arr<Ptr>;
  oom_error: {
    buf = new PQExpBufferData();
    conn = state_.conn;
    client_proof = newBytes(32);
    errstr[0] = null;
    initPQExpBuffer(buf);
    // Construct client-final-message-without-proof.  We need to remember it
    // for verifying the server proof in the final step of authentication.
    //
    // The channel binding flag handling (p/y/n) must be consistent with
    // build_client_first_message(), because the server will check that it's
    // the same flag both times.
    if (strcmp(state_.sasl_mechanism, $("SCRAM-SHA-256-PLUS")) === 0) {
      let cbind_data: Ptr = null;
      const cbind_data_len = [0];
      let cbind_header_len: number = 0;
      let cbind_input: Ptr = null;
      let cbind_input_len: number = 0;
      let encoded_cbind_len: number = 0;
      // Fetch hash data of server's SSL certificate
      cbind_data = pgtls_get_peer_certificate_hash(state_.conn, cbind_data_len);
      if (cbind_data === null) {
        // error message is already set on error
        termPQExpBuffer(buf);
        return null;
      }
      appendPQExpBufferStr(buf, $("c="));
      // p=type,,
      cbind_header_len = strlen($("p=tls-server-end-point,,"));
      cbind_input_len = cbind_header_len + cbind_data_len[0];
      cbind_input = malloc(cbind_input_len);
      if (cbind_input === null) {
        free(cbind_data);
        break oom_error;
      }
      memcpy(cbind_input, $("p=tls-server-end-point,,"), cbind_header_len);
      memcpy(cbind_input.$add(cbind_header_len), cbind_data, cbind_data_len[0]);
      encoded_cbind_len = pg_b64_enc_len(cbind_input_len | 0);
      if (enlargePQExpBuffer(buf, encoded_cbind_len) === 0) {
        free(cbind_data);
        free(cbind_input);
        break oom_error;
      }
      encoded_cbind_len = pg_b64_encode(cbind_input, cbind_input_len | 0, buf.data.$add(buf.len), encoded_cbind_len);
      if (encoded_cbind_len < 0) {
        free(cbind_data);
        free(cbind_input);
        termPQExpBuffer(buf);
        appendPQExpBufferStr(conn.errorMessage, $("could not encode cbind data for channel binding\n"));
        return null;
      }
      buf.len += encoded_cbind_len;
      buf.data.$put(buf.len, 0 /* \x0 */);
      free(cbind_data);
      free(cbind_input);
      // USE_SSL
    } else if (conn.channel_binding.$i8(0) !== 100 /* 'd' */ && conn.ssl_in_use) {
      // disable
      appendPQExpBufferStr(buf, $("c=eSws")); // base64 of "y,,"
    } else {
      appendPQExpBufferStr(buf, $("c=biws")); // base64 of "n,,"
    }
    if (buf.maxlen === 0) {
      break oom_error;
    }
    appendPQExpBuffer(buf, ",r=%s", state_.nonce);
    if (buf.maxlen === 0) {
      break oom_error;
    }
    state_.client_final_message_without_proof = strdup(buf.data);
    if (state_.client_final_message_without_proof === null) {
      break oom_error;
    }
    // Append proof to it, to form client-final-message.
    if (!calculate_client_proof(state_, state_.client_final_message_without_proof, client_proof, errstr)) {
      termPQExpBuffer(buf);
      libpq_append_conn_error(conn, "could not calculate client proof: %s", errstr[0]);
      return null;
    }
    appendPQExpBufferStr(buf, $(",p="));
    encoded_len = pg_b64_enc_len(state_.key_length);
    if (enlargePQExpBuffer(buf, encoded_len) === 0) {
      break oom_error;
    }
    encoded_len = pg_b64_encode(client_proof, state_.key_length, buf.data.$add(buf.len), encoded_len);
    if (encoded_len < 0) {
      termPQExpBuffer(buf);
      libpq_append_conn_error(conn, "could not encode client proof");
      return null;
    }
    buf.len += encoded_len;
    buf.data.$put(buf.len, 0 /* \x0 */);
    result = strdup(buf.data);
    if (result === null) {
      break oom_error;
    }
    termPQExpBuffer(buf);
    return result;
  }
  termPQExpBuffer(buf);
  libpq_append_conn_error(conn, "out of memory");
  return null;
}

/** Read the first exchange message coming from the server. */
export function read_server_first_message(state_: fe_scram_state, input_in: Ptr): boolean {
  const input = [input_in];
  const conn: PGconn = state_.conn;
  let iterations_str: Ptr = null;
  const endptr = [null] as Arr<Ptr>;
  let encoded_salt: Ptr = null;
  let nonce: Ptr = null;
  let decoded_salt_len: number = 0;
  state_.server_first_message = strdup(input[0]);
  if (state_.server_first_message === null) {
    libpq_append_conn_error(conn, "out of memory");
    return false;
  }
  // parse the message
  nonce = read_attr_value(input, 114 /* 'r' */, conn.errorMessage);
  if (nonce === null) {
    // read_attr_value() has appended an error string
    return false;
  }
  // Verify immediately that the server used our part of the nonce
  if (strlen(nonce) < strlen(state_.client_nonce) || timingsafe_bcmp(nonce, state_.client_nonce, strlen(state_.client_nonce)) !== 0) {
    libpq_append_conn_error(conn, "invalid SCRAM response (nonce mismatch)");
    return false;
  }
  state_.nonce = strdup(nonce);
  if (state_.nonce === null) {
    libpq_append_conn_error(conn, "out of memory");
    return false;
  }
  encoded_salt = read_attr_value(input, 115 /* 's' */, conn.errorMessage);
  if (encoded_salt === null) {
    // read_attr_value() has appended an error string
    return false;
  }
  decoded_salt_len = pg_b64_dec_len(strlen(encoded_salt) | 0);
  state_.salt = malloc(decoded_salt_len);
  if (state_.salt === null) {
    libpq_append_conn_error(conn, "out of memory");
    return false;
  }
  state_.saltlen = pg_b64_decode(encoded_salt, strlen(encoded_salt) | 0, state_.salt, decoded_salt_len);
  if (state_.saltlen < 0) {
    libpq_append_conn_error(conn, "malformed SCRAM message (invalid salt)");
    return false;
  }
  iterations_str = read_attr_value(input, 105 /* 'i' */, conn.errorMessage);
  if (iterations_str === null) {
    // read_attr_value() has appended an error string
    return false;
  }
  state_.iterations = strtol(iterations_str, endptr, 10) | 0;
  if (endptr[0].$i8(0) !== 0 /* \x0 */ || state_.iterations < 1) {
    libpq_append_conn_error(conn, "malformed SCRAM message (invalid iteration count)");
    return false;
  }
  if (input[0].$i8(0) !== 0 /* \x0 */) {
    libpq_append_conn_error(conn, "malformed SCRAM message (garbage at end of server-first-message)");
  }
  return true;
}

/** Read the final exchange message coming from the server. */
export function read_server_final_message(state_: fe_scram_state, input_in: Ptr): boolean {
  const input = [input_in];
  const conn: PGconn = state_.conn;
  let encoded_server_signature: Ptr = null;
  let decoded_server_signature: Ptr = null;
  let server_signature_len: number = 0;
  state_.server_final_message = strdup(input[0]);
  if (state_.server_final_message === null) {
    libpq_append_conn_error(conn, "out of memory");
    return false;
  }
  // Check for error result.
  if (input[0].$i8(0) === 101 /* 'e' */) {
    const errmsg: Ptr = read_attr_value(input, 101 /* 'e' */, conn.errorMessage);
    if (errmsg === null) {
      // read_attr_value() has appended an error message
      return false;
    }
    libpq_append_conn_error(conn, "error received from server in SCRAM exchange: %s", errmsg);
    return false;
  }
  // Parse the message.
  encoded_server_signature = read_attr_value(input, 118 /* 'v' */, conn.errorMessage);
  if (encoded_server_signature === null) {
    // read_attr_value() has appended an error message
    return false;
  }
  if (input[0].$i8(0) !== 0 /* \x0 */) {
    libpq_append_conn_error(conn, "malformed SCRAM message (garbage at end of server-final-message)");
  }
  server_signature_len = pg_b64_dec_len(strlen(encoded_server_signature) | 0);
  decoded_server_signature = malloc(server_signature_len);
  if (decoded_server_signature === null) {
    libpq_append_conn_error(conn, "out of memory");
    return false;
  }
  server_signature_len = pg_b64_decode(encoded_server_signature, strlen(encoded_server_signature) | 0, decoded_server_signature, server_signature_len);
  if (server_signature_len !== state_.key_length) {
    free(decoded_server_signature);
    libpq_append_conn_error(conn, "malformed SCRAM message (invalid server signature)");
    return false;
  }
  memcpy(state_.ServerSignature, decoded_server_signature, state_.key_length);
  free(decoded_server_signature);
  return true;
}

/**
 * Calculate the client proof, part of the final exchange message sent
 * by the client.  Returns true on success, false on failure with *errstr
 * pointing to a message about the error details.
 */
export function calculate_client_proof(state_: fe_scram_state, client_final_message_without_proof: Ptr, result: Ptr, errstr: Arr<Ptr>): boolean {
  let i: number = 0;
  let ctx: pg_hmac_ctx = null;
  ctx = pg_hmac_create(state_.hash_type);
  if (ctx === null) {
    errstr[0] = pg_hmac_error(null); // returns OOM
    return false;
  }
  const ClientKey = newBytes(32);
  if (state_.conn.scram_client_key_binary) {
    memcpy(ClientKey, state_.conn.scram_client_key_binary, SCRAM_MAX_KEY_LEN);
  } else {
    // Calculate SaltedPassword, and store it in 'state' so that we can
    // reuse it later in verify_server_signature.
    if (scram_SaltedPassword(state_.password, state_.hash_type, state_.key_length, state_.salt, state_.saltlen, state_.iterations, state_.SaltedPassword, errstr) < 0 || scram_ClientKey(state_.SaltedPassword, state_.hash_type, state_.key_length, ClientKey, errstr) < 0) {
      // errstr is already filled here
      pg_hmac_free(ctx);
      return false;
    }
  }
  const StoredKey = newBytes(32);
  if (scram_H(ClientKey, state_.hash_type, state_.key_length, StoredKey, errstr) < 0) {
    pg_hmac_free(ctx);
    return false;
  }
  const ClientSignature = newBytes(32);
  if (pg_hmac_init(ctx, StoredKey, state_.key_length) < 0 || pg_hmac_update(ctx, state_.client_first_message_bare, strlen(state_.client_first_message_bare)) < 0 || pg_hmac_update(ctx, $(","), 1) < 0 || pg_hmac_update(ctx, state_.server_first_message, strlen(state_.server_first_message)) < 0 || pg_hmac_update(ctx, $(","), 1) < 0 || pg_hmac_update(ctx, client_final_message_without_proof, strlen(client_final_message_without_proof)) < 0 || pg_hmac_final(ctx, ClientSignature, state_.key_length) < 0) {
    errstr[0] = pg_hmac_error(ctx);
    pg_hmac_free(ctx);
    return false;
  }
  for (i = 0; i < state_.key_length; i++) {
    result.$m.u8[result.$o + i] = (ClientKey.$m.u8[ClientKey.$o + i] ^ ClientSignature.$m.u8[ClientSignature.$o + i]) & 0xff;
  }
  pg_hmac_free(ctx);
  return true;
}

/**
 * Validate the server signature, received as part of the final exchange
 * message received from the server.  *match tracks if the server signature
 * matched or not. Returns true if the server signature got verified, and
 * false for a processing error with *errstr pointing to a message about the
 * error details.
 */
export function verify_server_signature(state_: fe_scram_state, match: Arr<boolean>, errstr: Arr<Ptr>): boolean {
  let ctx: pg_hmac_ctx = null;
  ctx = pg_hmac_create(state_.hash_type);
  if (ctx === null) {
    errstr[0] = pg_hmac_error(null); // returns OOM
    return false;
  }
  const ServerKey = newBytes(32);
  if (state_.conn.scram_server_key_binary) {
    memcpy(ServerKey, state_.conn.scram_server_key_binary, SCRAM_MAX_KEY_LEN);
  } else {
    if (scram_ServerKey(state_.SaltedPassword, state_.hash_type, state_.key_length, ServerKey, errstr) < 0) {
      // errstr is filled already
      pg_hmac_free(ctx);
      return false;
    }
  }
  const expected_ServerSignature = newBytes(32);
  // calculate ServerSignature
  if (pg_hmac_init(ctx, ServerKey, state_.key_length) < 0 || pg_hmac_update(ctx, state_.client_first_message_bare, strlen(state_.client_first_message_bare)) < 0 || pg_hmac_update(ctx, $(","), 1) < 0 || pg_hmac_update(ctx, state_.server_first_message, strlen(state_.server_first_message)) < 0 || pg_hmac_update(ctx, $(","), 1) < 0 || pg_hmac_update(ctx, state_.client_final_message_without_proof, strlen(state_.client_final_message_without_proof)) < 0 || pg_hmac_final(ctx, expected_ServerSignature, state_.key_length) < 0) {
    errstr[0] = pg_hmac_error(ctx);
    pg_hmac_free(ctx);
    return false;
  }
  pg_hmac_free(ctx);
  // signature processed, so now check after it
  if (timingsafe_bcmp(expected_ServerSignature, state_.ServerSignature, state_.key_length) !== 0) {
    match[0] = false;
  } else {
    match[0] = true;
  }
  return true;
}

/**
 * Build a new SCRAM secret.
 *
 * On error, returns NULL and sets *errstr to point to a message about the
 * error details.
 */
export function pg_fe_scram_build_secret(password: Ptr, iterations: number, errstr: Arr<Ptr>): Ptr {
  const prep_password = [null] as Arr<Ptr>;
  let rc: pg_saslprep_rc = 0;
  let result: Ptr = null;
  // Normalize the password with SASLprep.  If that doesn't work, because
  // the password isn't valid UTF-8 or contains prohibited characters, just
  // proceed with the original password.  (See comments at the top of
  // auth-scram.c.)
  rc = pg_saslprep(password, prep_password);
  if ((rc | 0) === SASLPREP_OOM) {
    errstr[0] = $("out of memory");
    return null;
  }
  if ((rc | 0) === SASLPREP_SUCCESS) {
    password = prep_password[0];
  }
  const saltbuf = newBytes(16);
  // Generate a random salt
  if (!pg_strong_random(saltbuf, SCRAM_DEFAULT_SALT_LEN)) {
    errstr[0] = $("could not generate random salt");
    free(prep_password[0]);
    return null;
  }
  result = scram_build_secret(PG_SHA256, SCRAM_SHA_256_KEY_LEN, saltbuf, SCRAM_DEFAULT_SALT_LEN, iterations, password, errstr);
  free(prep_password[0]);
  return result;
}

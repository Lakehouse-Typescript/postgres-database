// scram-common.c
//   Shared frontend/backend code for SCRAM authentication
//
// This contains the common low-level functions needed in both frontend and
// backend, for implement the Salted Challenge Response Authentication
// Mechanism (SCRAM), per IETF's RFC 5802.
//
// Portions Copyright (c) 2017-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/common/scram-common.c
import { pg_b64_enc_len, pg_b64_encode } from './base64.ts';
import { pg_cryptohash_create, pg_cryptohash_error, pg_cryptohash_final, pg_cryptohash_free, pg_cryptohash_init, pg_cryptohash_update } from './cryptohash.ts';
import { pg_hmac_create, pg_hmac_error, pg_hmac_final, pg_hmac_free, pg_hmac_init, pg_hmac_update } from './hmac.ts';
import { pg_bswap32 } from '../include/port/pg_bswap.inline.ts';
import { $, Arr, Mem, Ptr, bytesOf, memOf, memcpy, newBytes, offOf, ptrTo, scalarBox } from '../runtime/c.ts';
import { elog } from '../runtime/error.ts';
import { strlen } from '../runtime/libc.ts';
import { palloc } from '../runtime/memory.ts';
import { pg_sprintf } from '../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS } from '../runtime/process.ts';
import type { pg_cryptohash_ctx } from './cryptohash.ts';
import type { pg_hmac_ctx } from './hmac.ts';
import type { pg_cryptohash_type } from '../include/common/cryptohash.ts';

/** For error reports. */
const $c = 'scram-common.c';

/**
 * Calculate SaltedPassword.
 *
 * The password should already be normalized by SASLprep.  Returns 0 on
 * success, -1 on failure with *errstr pointing to a message about the
 * error details.
 */
export function scram_SaltedPassword(password: Ptr, hash_type: pg_cryptohash_type, key_length: number, salt: Ptr, saltlen: number, iterations: number, result: Ptr, errstr: Arr<Ptr>): number {
  const password_len: number = strlen(password) | 0;
  const one = scalarBox("u32", pg_bswap32(1));
  let i: number = 0;
  let j: number = 0;
  const hmac_ctx: pg_hmac_ctx = pg_hmac_create(hash_type);
  if (hmac_ctx === null) {
    errstr[0] = pg_hmac_error(null); // returns OOM
    return -1;
  }
  const Ui_prev = newBytes(32);
  // Iterate hash calculation of HMAC entry using given salt.  This is
  // essentially PBKDF2 (see RFC2898) with HMAC() as the pseudorandom
  // function.
  // First iteration
  if (pg_hmac_init(hmac_ctx, password, password_len) < 0 || pg_hmac_update(hmac_ctx, salt, saltlen) < 0 || pg_hmac_update(hmac_ctx, bytesOf(one, "u32"), 4) < 0 || pg_hmac_final(hmac_ctx, Ui_prev, key_length) < 0) {
    errstr[0] = pg_hmac_error(hmac_ctx);
    pg_hmac_free(hmac_ctx);
    return -1;
  }
  memcpy(result, Ui_prev, key_length);
  const Ui = newBytes(32);
  // Subsequent iterations
  for (i = 1; i < iterations; i++) {
    // Make sure that this is interruptible as scram_iterations could be
    // set to a large value.
    CHECK_FOR_INTERRUPTS();
    if (pg_hmac_init(hmac_ctx, password, password_len) < 0 || pg_hmac_update(hmac_ctx, Ui_prev, key_length) < 0 || pg_hmac_final(hmac_ctx, Ui, key_length) < 0) {
      errstr[0] = pg_hmac_error(hmac_ctx);
      pg_hmac_free(hmac_ctx);
      return -1;
    }
    for (j = 0; j < key_length; j++) {
      result.$m.u8[result.$o + j] ^= Ui.$m.u8[Ui.$o + j];
    }
    memcpy(Ui_prev, Ui, key_length);
  }
  pg_hmac_free(hmac_ctx);
  return 0;
}

/**
 * Calculate hash for a NULL-terminated string. (The NULL terminator is
 * not included in the hash).  Returns 0 on success, -1 on failure with *errstr
 * pointing to a message about the error details.
 */
export function scram_H(input: Ptr, hash_type: pg_cryptohash_type, key_length: number, result: Ptr, errstr: Arr<Ptr>): number {
  let ctx: pg_cryptohash_ctx = null;
  ctx = pg_cryptohash_create(hash_type);
  if (ctx === null) {
    errstr[0] = pg_cryptohash_error(null); // returns OOM
    return -1;
  }
  if (pg_cryptohash_init(ctx) < 0 || pg_cryptohash_update(ctx, input, key_length) < 0 || pg_cryptohash_final(ctx, result, key_length) < 0) {
    errstr[0] = pg_cryptohash_error(ctx);
    pg_cryptohash_free(ctx);
    return -1;
  }
  pg_cryptohash_free(ctx);
  return 0;
}

/**
 * Calculate ClientKey.  Returns 0 on success, -1 on failure with *errstr
 * pointing to a message about the error details.
 */
export function scram_ClientKey(salted_password: Ptr, hash_type: pg_cryptohash_type, key_length: number, result: Ptr, errstr: Arr<Ptr>): number {
  const ctx: pg_hmac_ctx = pg_hmac_create(hash_type);
  if (ctx === null) {
    errstr[0] = pg_hmac_error(null); // returns OOM
    return -1;
  }
  if (pg_hmac_init(ctx, salted_password, key_length) < 0 || pg_hmac_update(ctx, $("Client Key"), strlen($("Client Key"))) < 0 || pg_hmac_final(ctx, result, key_length) < 0) {
    errstr[0] = pg_hmac_error(ctx);
    pg_hmac_free(ctx);
    return -1;
  }
  pg_hmac_free(ctx);
  return 0;
}

/**
 * Calculate ServerKey.  Returns 0 on success, -1 on failure with *errstr
 * pointing to a message about the error details.
 */
export function scram_ServerKey(salted_password: Ptr, hash_type: pg_cryptohash_type, key_length: number, result: Ptr, errstr: Arr<Ptr>): number {
  const ctx: pg_hmac_ctx = pg_hmac_create(hash_type);
  if (ctx === null) {
    errstr[0] = pg_hmac_error(null); // returns OOM
    return -1;
  }
  if (pg_hmac_init(ctx, salted_password, key_length) < 0 || pg_hmac_update(ctx, $("Server Key"), strlen($("Server Key"))) < 0 || pg_hmac_final(ctx, result, key_length) < 0) {
    errstr[0] = pg_hmac_error(ctx);
    pg_hmac_free(ctx);
    return -1;
  }
  pg_hmac_free(ctx);
  return 0;
}

/**
 * Construct a SCRAM secret, for storing in pg_authid.rolpassword.
 *
 * The password should already have been processed with SASLprep, if necessary!
 *
 * The result is palloc'd or malloc'd, so caller is responsible for freeing it.
 *
 * On error, returns NULL and sets *errstr to point to a message about the
 * error details.
 */
export function scram_build_secret(hash_type: pg_cryptohash_type, key_length: number, salt: Ptr, saltlen: number, iterations: number, password: Ptr, errstr: Arr<Ptr>): Ptr {
  let $tmp: Ptr;
  let result: Ptr = null;
  let p$: Mem = null, p = 0;
  let maxlen: number = 0;
  let encoded_salt_len: number = 0;
  let encoded_stored_len: number = 0;
  let encoded_server_len: number = 0;
  let encoded_result: number = 0;
  // Only this hash method is supported currently
  const server_key = newBytes(32);
  const stored_key = newBytes(32);
  const salted_password = newBytes(32);
  // Calculate StoredKey and ServerKey
  if (scram_SaltedPassword(password, hash_type, key_length, salt, saltlen, iterations, salted_password, errstr) < 0 || scram_ClientKey(salted_password, hash_type, key_length, stored_key, errstr) < 0 || scram_H(stored_key, hash_type, key_length, stored_key, errstr) < 0 || scram_ServerKey(salted_password, hash_type, key_length, server_key, errstr) < 0) {
    // errstr is filled already here
    throw elog(21, $c, 244, 'scram_build_secret')("could not calculate stored key and server key: %s", errstr[0]);
  }
  // The format is:
  // SCRAM-SHA-256$<iteration count>:<salt>$<StoredKey>:<ServerKey>
  encoded_salt_len = pg_b64_enc_len(saltlen);
  encoded_stored_len = pg_b64_enc_len(key_length);
  encoded_server_len = pg_b64_enc_len(key_length);
  maxlen = strlen($("SCRAM-SHA-256")) + 1 + 10 + 1 + encoded_salt_len + 1 + encoded_stored_len + 1 + encoded_server_len + 1 | 0;
  // iteration count
  // Base64-encoded salt
  // Base64-encoded StoredKey
  // Base64-encoded ServerKey
  result = palloc(maxlen);
  p$ = memOf($tmp = result.$add(pg_sprintf(result, "SCRAM-SHA-256$%d:", iterations))), p = offOf($tmp);
  // salt
  encoded_result = pg_b64_encode(salt, saltlen, ptrTo(p$, p), encoded_salt_len);
  if (encoded_result < 0) {
    errstr[0] = $("could not encode salt");
    throw elog(21, $c, 286, 'scram_build_secret')("%s", errstr[0]);
  }
  p += encoded_result;
  p$.i8[p++] = 36 /* '$' */;
  // stored key
  encoded_result = pg_b64_encode(stored_key, key_length, ptrTo(p$, p), encoded_stored_len);
  if (encoded_result < 0) {
    errstr[0] = $("could not encode stored key");
    throw elog(21, $c, 302, 'scram_build_secret')("%s", errstr[0]);
  }
  p += encoded_result;
  p$.i8[p++] = 58 /* ':' */;
  // server key
  encoded_result = pg_b64_encode(server_key, key_length, ptrTo(p$, p), encoded_server_len);
  if (encoded_result < 0) {
    errstr[0] = $("could not encode server key");
    throw elog(21, $c, 319, 'scram_build_secret')("%s", errstr[0]);
  }
  p += encoded_result;
  p$.i8[p++] = 0 /* \x0 */;
  return result;
}

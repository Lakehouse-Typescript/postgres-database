// crypt.c
//   Functions for dealing with encrypted passwords stored in
//   pg_authid.rolpassword.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/libpq/crypt.c
import { parse_scram_secret, pg_be_scram_build_secret, scram_verify_plain_password } from './auth-scram.ts';
import { GetCurrentTimestamp } from '../utils/adt/timestamp.ts';
import { text_to_cstring } from '../utils/adt/varlena.ts';
import { ReleaseSysCache, SearchSysCache1, SysCacheGetAttr } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { StoreConnectionWarning } from '../utils/init/postinit.ts';
import { TopMemoryContext, pstrdup } from '../utils/mmgr/mcxt.ts';
import { pg_md5_encrypt } from '../../common/md5_common.ts';
import { psprintf } from '../../common/psprintf.ts';
import { STATUS_ERROR, STATUS_OK } from '../../include/c.ts';
import { Anum_pg_authid_rolpassword, Anum_pg_authid_rolvaliduntil } from '../../include/catalog/pg_authid_d.ts';
import { AUTHNAME } from '../../include/catalog/syscache_ids.ts';
import { MD5_PASSWD_LEN } from '../../include/common/md5.ts';
import { USECS_PER_DAY, USECS_PER_HOUR, USECS_PER_MINUTE, USECS_PER_SEC } from '../../include/datatype/timestamp.ts';
import { MAX_ENCRYPTED_PASSWORD_LEN, PASSWORD_TYPE_MD5, PASSWORD_TYPE_PLAINTEXT, PASSWORD_TYPE_SCRAM_SHA_256 } from '../../include/libpq/crypt.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { DatumGetTimestampTz, TimestampDifferenceMicroseconds } from '../../include/utils/timestamp.inline.ts';
import { $, Arr, Datum, Ptr, newBytes } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strlen, strncmp, strspn, timingsafe_bcmp } from '../../runtime/libc.ts';
import { palloc } from '../../runtime/memory.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { pg_cryptohash_type } from '../../include/common/cryptohash.ts';
import type { TimestampTz } from '../../include/datatype/timestamp.ts';
import type { PasswordType } from '../../include/libpq/crypt.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';

/** For error reports. */
const $c = 'crypt.c';

// Threshold for password expiration warnings.
export let password_expiration_warning_threshold: number = 604800;
export function set_password_expiration_warning_threshold(v: number): number { return (password_expiration_warning_threshold = v); }

// Enables deprecation warnings for MD5 passwords.
export let md5_password_warnings: boolean = true;
export function set_md5_password_warnings(v: boolean): boolean { return (md5_password_warnings = v); }

/**
 * Fetch stored password for a user, for authentication.
 *
 * On error, returns NULL, and stores a palloc'd string describing the reason,
 * for the postmaster log, in *logdetail.  The error reason should *not* be
 * sent to the client, to avoid giving away user information!
 */
export function get_role_password(role: Ptr, logdetail: Arr<Ptr>): Ptr {
  let vuntil: TimestampTz = 0n;
  let roleTup: HeapTupleData = null;
  let datum: Datum = 0;
  const isnull = [false];
  let shadow_pass: Ptr = null;
  // Get role info from pg_authid
  roleTup = SearchSysCache1(AUTHNAME, role ?? 0);
  if (roleTup === null) {
    logdetail[0] = psprintf("Role \"%s\" does not exist.", role);
    return null; // no such user
  }
  datum = SysCacheGetAttr(AUTHNAME, roleTup, Anum_pg_authid_rolpassword, isnull);
  if (isnull[0]) {
    ReleaseSysCache(roleTup);
    logdetail[0] = psprintf("User \"%s\" has no password assigned.", role);
    return null; // user has no password
  }
  shadow_pass = text_to_cstring(DatumGetPointer(datum));
  datum = SysCacheGetAttr(AUTHNAME, roleTup, Anum_pg_authid_rolvaliduntil, isnull);
  if (!isnull[0]) {
    vuntil = DatumGetTimestampTz(datum);
  }
  ReleaseSysCache(roleTup);
  // Password OK, but check to be sure we are not past rolvaliduntil or
  // password_expiration_warning_threshold.
  if (!isnull[0]) {
    const now: TimestampTz = GetCurrentTimestamp();
    const expire_time: bigint = TimestampDifferenceMicroseconds(now, vuntil);
    // If we're past rolvaliduntil, the connection attempt should fail, so
    // update logdetail and return NULL.
    if (vuntil < now) {
      logdetail[0] = psprintf("User \"%s\" has an expired password.", role);
      return null;
    }
    // If we're past the warning threshold, the connection attempt should
    // succeed, but we still want to emit a warning.  To do so, we queue
    // the warning message using StoreConnectionWarning() so that it will
    // be emitted at the end of InitPostgres(), and we return normally.
    if (expire_time / 1000000n < BigInt.asUintN(64, BigInt(password_expiration_warning_threshold))) {
      let oldcontext: MemoryContextData = null;
      let days: number = 0;
      let hours: number = 0;
      let minutes: number = 0;
      let warning: Ptr = null;
      let detail: Ptr = null;
      oldcontext = MemoryContextSwitchTo(TopMemoryContext);
      days = Number(BigInt.asIntN(32, expire_time / 86400000000n));
      hours = Number(BigInt.asIntN(32, expire_time % 86400000000n / 3600000000n));
      minutes = Number(BigInt.asIntN(32, expire_time % 3600000000n / 60000000n));
      warning = pstrdup($("role password will expire soon"));
      if (days > 0) {
        detail = psprintf(days === 1 ? "The password for role \"%s\" will expire in %d day." : "The password for role \"%s\" will expire in %d days.", role, days);
      } else if (hours > 0) {
        detail = psprintf(hours === 1 ? "The password for role \"%s\" will expire in %d hour." : "The password for role \"%s\" will expire in %d hours.", role, hours);
      } else if (minutes > 0) {
        detail = psprintf(minutes === 1 ? "The password for role \"%s\" will expire in %d minute." : "The password for role \"%s\" will expire in %d minutes.", role, minutes);
      } else {
        detail = psprintf("The password for role \"%s\" will expire in less than 1 minute.", role);
      }
      StoreConnectionWarning(warning, detail, null);
      MemoryContextSwitchTo(oldcontext);
    }
  }
  return shadow_pass;
}

/** What kind of a password type is 'shadow_pass'? */
export function get_password_type(shadow_pass: Ptr): PasswordType {
  const encoded_salt = [null] as Arr<Ptr>;
  const iterations = [0];
  const key_length = [0];
  const hash_type = [0];
  if (strncmp(shadow_pass, $("md5"), 3) === 0 && strlen(shadow_pass) === MD5_PASSWD_LEN && strspn(shadow_pass.$add(3), $("0123456789abcdef")) === MD5_PASSWD_LEN - 3) {
    return PASSWORD_TYPE_MD5;
  }
  const server_key = newBytes(32);
  const stored_key = newBytes(32);
  if (parse_scram_secret(shadow_pass, iterations, hash_type, key_length, encoded_salt, stored_key, server_key)) {
    return PASSWORD_TYPE_SCRAM_SHA_256;
  }
  return PASSWORD_TYPE_PLAINTEXT;
}

/**
 * Given a user-supplied password, convert it into a secret of
 * 'target_type' kind.
 *
 * If the password is already in encrypted form, we cannot reverse the
 * hash, so it is stored as it is regardless of the requested type.
 */
export function encrypt_password(target_type: PasswordType, role: Ptr, password: Ptr): Ptr {
  const guessed_type: PasswordType = get_password_type(password);
  let encrypted_password: Ptr = null;
  const errstr = [null] as Arr<Ptr>;
  if (guessed_type !== PASSWORD_TYPE_PLAINTEXT) {
    // Cannot convert an already-encrypted password from one format to
    // another, so return it as it is.
    encrypted_password = pstrdup(password);
  } else {
    switch (target_type) {
      case PASSWORD_TYPE_MD5:
        encrypted_password = palloc(MD5_PASSWD_LEN + 1);
        if (!pg_md5_encrypt(password, role, strlen(role), encrypted_password, errstr)) {
          throw elog(21, $c, 204, 'encrypt_password')("password encryption failed: %s", errstr[0]);
        }
        break;
      case PASSWORD_TYPE_SCRAM_SHA_256:
        encrypted_password = pg_be_scram_build_secret(password);
        break;
      case PASSWORD_TYPE_PLAINTEXT:
        throw elog(21, $c, 212, 'encrypt_password')("cannot encrypt password with 'plaintext'");
        break;
    }
  }
  // Valid password hashes may be very long, but we don't want to store
  // anything that might need out-of-line storage, since de-TOASTing won't
  // work during authentication because we haven't selected a database yet
  // and cannot read pg_class. 512 bytes should be more than enough for all
  // practical use, so fail for anything longer.
  if (encrypted_password !== null && strlen(encrypted_password) > MAX_ENCRYPTED_PASSWORD_LEN) {
    // keep compiler quiet
    // We don't expect any of our own hashing routines to produce hashes
    // that are too long.
    throw ereport(21, $c, 235, 'encrypt_password')(errcode(261), errmsg("encrypted password is too long"), errdetail("Encrypted passwords must be no longer than %d bytes.", 512));
  }
  if (md5_password_warnings && get_password_type(encrypted_password) === PASSWORD_TYPE_MD5) {
    ereport(19, $c, 244, 'encrypt_password')?.(errcode(16908352), errmsg("setting an MD5-encrypted password"), errdetail("MD5 password support is deprecated and will be removed in a future release of PostgreSQL."), errhint("Refer to the PostgreSQL documentation for details about migrating to another password type."));
  }
  return encrypted_password;
}

/**
 * Check MD5 authentication response, and return STATUS_OK or STATUS_ERROR.
 *
 * 'shadow_pass' is the user's correct password or password hash, as stored
 * in pg_authid.rolpassword.
 * 'client_pass' is the response given by the remote user to the MD5 challenge.
 * 'md5_salt' is the salt used in the MD5 authentication challenge.
 *
 * In the error case, save a string at *logdetail that will be sent to the
 * postmaster log (but not the client).
 */
export function md5_crypt_verify(role: Ptr, shadow_pass: Ptr, client_pass: Ptr, md5_salt: Ptr, md5_salt_len: number, logdetail: Arr<Ptr>): number {
  let retval: number = 0;
  const errstr = [null] as Arr<Ptr>;
  if (get_password_type(shadow_pass) !== PASSWORD_TYPE_MD5) {
    // incompatible password hash format.
    logdetail[0] = psprintf("User \"%s\" has a password that cannot be used with MD5 authentication.", role);
    return STATUS_ERROR;
  }
  const crypt_pwd = newBytes(36);
  // Compute the correct answer for the MD5 challenge.
  // stored password already encrypted, only do salt
  if (!pg_md5_encrypt(shadow_pass.$add(strlen($("md5"))), md5_salt, md5_salt_len, crypt_pwd, errstr)) {
    logdetail[0] = errstr[0];
    return STATUS_ERROR;
  }
  if (strlen(client_pass) === strlen(crypt_pwd) && timingsafe_bcmp(client_pass, crypt_pwd, strlen(crypt_pwd)) === 0) {
    retval = STATUS_OK;
  } else {
    logdetail[0] = psprintf("Password does not match for user \"%s\".", role);
    retval = STATUS_ERROR;
  }
  return retval;
}

/**
 * Check given password for given user, and return STATUS_OK or STATUS_ERROR.
 *
 * 'shadow_pass' is the user's correct password hash, as stored in
 * pg_authid.rolpassword.
 * 'client_pass' is the password given by the remote user.
 *
 * In the error case, store a string at *logdetail that will be sent to the
 * postmaster log (but not the client).
 */
export function plain_crypt_verify(role: Ptr, shadow_pass: Ptr, client_pass: Ptr, logdetail: Arr<Ptr>): number {
  const errstr = [null] as Arr<Ptr>;
  const crypt_client_pass = newBytes(36);
  // Client sent password in plaintext.  If we have an MD5 hash stored, hash
  // the password the client sent, and compare the hashes.  Otherwise
  // compare the plaintext passwords directly.
  switch (get_password_type(shadow_pass)) {
    case PASSWORD_TYPE_SCRAM_SHA_256:
      if (scram_verify_plain_password(role, client_pass, shadow_pass)) {
        return STATUS_OK;
      } else {
        logdetail[0] = psprintf("Password does not match for user \"%s\".", role);
        return STATUS_ERROR;
      }
      break;
    case PASSWORD_TYPE_MD5:
      if (!pg_md5_encrypt(client_pass, role, strlen(role), crypt_client_pass, errstr)) {
        logdetail[0] = errstr[0];
        return STATUS_ERROR;
      }
      if (strlen(crypt_client_pass) === strlen(shadow_pass) && timingsafe_bcmp(crypt_client_pass, shadow_pass, strlen(shadow_pass)) === 0) {
        return STATUS_OK;
      } else {
        logdetail[0] = psprintf("Password does not match for user \"%s\".", role);
        return STATUS_ERROR;
      }
      break;
    case PASSWORD_TYPE_PLAINTEXT:
      // We never store passwords in plaintext, so this shouldn't
      // happen.
      break;
  }
  // This shouldn't happen.  Plain "password" authentication is possible
  // with any kind of stored password hash.
  logdetail[0] = psprintf("Password of user \"%s\" is in unrecognized format.", role);
  return STATUS_ERROR;
}

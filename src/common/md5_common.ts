// md5_common.c
//   Routines shared between all MD5 implementations used for encrypted
//   passwords.
//
// Sverre H. Huseby <sverrehu@online.no>
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/common/md5_common.c
import { pg_cryptohash_create, pg_cryptohash_error, pg_cryptohash_final, pg_cryptohash_free, pg_cryptohash_init, pg_cryptohash_update } from './cryptohash.ts';
import { PG_MD5 } from '../include/common/cryptohash.ts';
import { MD5_DIGEST_LENGTH } from '../include/common/md5.ts';
import { $, Arr, Ptr, memcpy, newBytes, toBytes } from '../runtime/c.ts';
import { free, malloc, strcpy, strlen } from '../runtime/libc.ts';
import type { pg_cryptohash_ctx } from './cryptohash.ts';

let bytesToHex$hex: Ptr = $("0123456789abcdef");

export function bytesToHex(b: Ptr, s: Ptr): void {
  let q: number = 0;
  let w: number = 0;
  for (q = 0, w = 0; q < 16; q++) {
    s.$m.i8[s.$o + w++] = bytesToHex$hex.$m.i8[bytesToHex$hex.$o + (b.$m.u8[b.$o + q] >> 4 & 0xf)];
    s.$m.i8[s.$o + w++] = bytesToHex$hex.$m.i8[bytesToHex$hex.$o + (b.$m.u8[b.$o + q] & 0xf)];
  }
  s.$m.i8[s.$o + w] = 0 /* \x0 */;
}

/**
 * pg_md5_hash
 *
 * Calculates the MD5 sum of the bytes in a buffer.
 *
 * SYNOPSIS    #include "md5.h"
 *         bool pg_md5_hash(const void *buff, size_t len, char *hexsum,
 *                          const char **errstr)
 *
 * INPUT      buff    the buffer containing the bytes that you want
 *             the MD5 sum of.
 *         len    number of bytes in the buffer.
 *
 * OUTPUT      hexsum  the MD5 sum as a '\0'-terminated string of
 *             hexadecimal digits.  an MD5 sum is 16 bytes long.
 *             each byte is represented by two hexadecimal
 *             characters.  you thus need to provide an array
 *             of 33 characters, including the trailing '\0'.
 *
 *         errstr  filled with a constant-string error message
 *             on failure return; NULL on success.
 *
 * RETURNS      false on failure (out of memory for internal buffers
 *         or MD5 computation failure) or true on success.
 *
 * STANDARDS    MD5 is described in RFC 1321.
 *
 * AUTHOR      Sverre H. Huseby <sverrehu@online.no>
 */
export function pg_md5_hash(buff: any, len: number, hexsum: Ptr, errstr: Arr<Ptr>): boolean {
  let ctx: pg_cryptohash_ctx = null;
  errstr[0] = null;
  ctx = pg_cryptohash_create(PG_MD5);
  if (ctx === null) {
    errstr[0] = pg_cryptohash_error(null); // returns OOM
    return false;
  }
  const sum = newBytes(16);
  if (pg_cryptohash_init(ctx) < 0 || pg_cryptohash_update(ctx, toBytes(buff), len) < 0 || pg_cryptohash_final(ctx, sum, 16) < 0) {
    errstr[0] = pg_cryptohash_error(ctx);
    pg_cryptohash_free(ctx);
    return false;
  }
  bytesToHex(sum, hexsum);
  pg_cryptohash_free(ctx);
  return true;
}

/**
 * pg_md5_binary
 *
 * As above, except that the MD5 digest is returned as a binary string
 * (of size MD5_DIGEST_LENGTH) rather than being converted to ASCII hex.
 */
export function pg_md5_binary(buff: any, len: number, outbuf: Ptr, errstr: Arr<Ptr>): boolean {
  let ctx: pg_cryptohash_ctx = null;
  errstr[0] = null;
  ctx = pg_cryptohash_create(PG_MD5);
  if (ctx === null) {
    errstr[0] = pg_cryptohash_error(null); // returns OOM
    return false;
  }
  if (pg_cryptohash_init(ctx) < 0 || pg_cryptohash_update(ctx, toBytes(buff), len) < 0 || pg_cryptohash_final(ctx, outbuf, MD5_DIGEST_LENGTH) < 0) {
    errstr[0] = pg_cryptohash_error(ctx);
    pg_cryptohash_free(ctx);
    return false;
  }
  pg_cryptohash_free(ctx);
  return true;
}

/**
 * Computes MD5 checksum of "passwd" (a null-terminated string) followed
 * by "salt" (which need not be null-terminated).
 *
 * Output format is "md5" followed by a 32-hex-digit MD5 checksum.
 * Hence, the output buffer "buf" must be at least 36 bytes long.
 *
 * Returns true if okay, false on error with *errstr providing some
 * error context.
 */
export function pg_md5_encrypt(passwd_: Ptr, salt: Ptr, salt_len: number, buf: Ptr, errstr: Arr<Ptr>): boolean {
  const passwd_len: number = strlen(passwd_);
  // +1 here is just to avoid risk of unportable malloc(0)
  const crypt_buf: Ptr = malloc(passwd_len + salt_len + 1);
  let ret: boolean = false;
  if (crypt_buf === null) {
    errstr[0] = $("out of memory");
    return false;
  }
  // Place salt at the end because it may be known by users trying to crack
  // the MD5 output.
  memcpy(crypt_buf, passwd_, passwd_len);
  memcpy(crypt_buf.$add(passwd_len), salt, salt_len);
  strcpy(buf, $("md5"));
  ret = pg_md5_hash(crypt_buf, passwd_len + salt_len, buf.$add(3), errstr);
  free(crypt_buf);
  return ret;
}

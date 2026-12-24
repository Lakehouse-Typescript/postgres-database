// hmac.c
//   Implements Keyed-Hashing for Message Authentication (HMAC)
//
// Fallback implementation of HMAC, as specified in RFC 2104.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/common/hmac.c
import { pg_cryptohash_create, pg_cryptohash_error, pg_cryptohash_final, pg_cryptohash_free, pg_cryptohash_init, pg_cryptohash_update } from './cryptohash.ts';
import { PG_MD5, PG_SHA1, PG_SHA224, PG_SHA256, PG_SHA384, PG_SHA512 } from '../include/common/cryptohash.ts';
import { MD5_BLOCK_SIZE, MD5_DIGEST_LENGTH } from '../include/common/md5.ts';
import { SHA1_BLOCK_SIZE, SHA1_DIGEST_LENGTH } from '../include/common/sha1.ts';
import { PG_SHA224_BLOCK_LENGTH, PG_SHA224_DIGEST_LENGTH, PG_SHA256_BLOCK_LENGTH, PG_SHA256_DIGEST_LENGTH, PG_SHA384_BLOCK_LENGTH, PG_SHA384_DIGEST_LENGTH, PG_SHA512_BLOCK_LENGTH, PG_SHA512_DIGEST_LENGTH } from '../include/common/sha2.ts';
import { $, Layout, Ptr, Struct, elemAt, memset, newBytes, setArr, zeroArr } from '../runtime/c.ts';
import { palloc, pfree } from '../runtime/memory.ts';
import type { pg_cryptohash_ctx } from './cryptohash.ts';
import type { pg_cryptohash_type } from '../include/common/cryptohash.ts';

export const HMAC_OPAD = 92;
export const HMAC_IPAD = 54;

/** Set of error states */

export const PG_HMAC_ERROR_NONE: number = 0;
export const PG_HMAC_ERROR_OOM: number = 1;
export const PG_HMAC_ERROR_INTERNAL: number = 2;

export type pg_hmac_errno = number;

/** Internal pg_hmac_ctx structure */
export class pg_hmac_ctx extends Struct {
  hash: pg_cryptohash_ctx = null;
  type: pg_cryptohash_type = 0;
  error: number = 0;
  errreason: Ptr = null;
  block_size: number = 0;
  digest_size: number = 0;
  k_ipad: Ptr = newBytes(128);
  k_opad: Ptr = newBytes(128);
  $copy(s: any): void { this.hash = s.hash; this.type = s.type; this.error = s.error; this.errreason = s.errreason; this.block_size = s.block_size; this.digest_size = s.digest_size; setArr(this.k_ipad, s.k_ipad, 128); setArr(this.k_opad, s.k_opad, 128); }
  $clear(): void { this.hash = null; this.type = 0; this.error = 0; this.errreason = null; this.block_size = 0; this.digest_size = 0; zeroArr(this.k_ipad, "mem", 128, null); zeroArr(this.k_opad, "mem", 128, null); }
  static at(p: pg_hmac_ctx, i: number): pg_hmac_ctx { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 288;
  static $layout: Layout = [["hash", 0, "ptr", 0], ["type", 8, "e32", 0], ["error", 12, "e32", 0], ["errreason", 16, "ptr", 0], ["block_size", 24, "i32", 0], ["digest_size", 28, "i32", 0], ["k_ipad", 32, "mem[]", 128], ["k_opad", 160, "mem[]", 128]];
}

// In backend, use palloc/pfree to ease the error handling.  In frontend,
// use malloc to be able to return a failure status back to the caller.

// Set of error states

// Internal pg_hmac_ctx structure

// Use the largest block size among supported options.  This wastes some
// memory but simplifies the allocation logic.

/**
 * pg_hmac_create
 *
 * Allocate a hash context.  Returns NULL on failure for an OOM.  The
 * backend issues an error, without returning.
 */
export function pg_hmac_create(type: pg_cryptohash_type): pg_hmac_ctx {
  let ctx: pg_hmac_ctx = null;
  ctx = new pg_hmac_ctx();
  if (ctx === null) {
    return null;
  }
  ctx.$zero();
  ctx.type = type;
  ctx.error = PG_HMAC_ERROR_NONE;
  ctx.errreason = null;
  // Initialize the context data.  This requires to know the digest and
  // block lengths, that depend on the type of hash used.
  switch (type) {
    case PG_MD5:
      ctx.digest_size = MD5_DIGEST_LENGTH;
      ctx.block_size = MD5_BLOCK_SIZE;
      break;
    case PG_SHA1:
      ctx.digest_size = SHA1_DIGEST_LENGTH;
      ctx.block_size = SHA1_BLOCK_SIZE;
      break;
    case PG_SHA224:
      ctx.digest_size = PG_SHA224_DIGEST_LENGTH;
      ctx.block_size = PG_SHA224_BLOCK_LENGTH;
      break;
    case PG_SHA256:
      ctx.digest_size = PG_SHA256_DIGEST_LENGTH;
      ctx.block_size = PG_SHA256_BLOCK_LENGTH;
      break;
    case PG_SHA384:
      ctx.digest_size = PG_SHA384_DIGEST_LENGTH;
      ctx.block_size = PG_SHA384_BLOCK_LENGTH;
      break;
    case PG_SHA512:
      ctx.digest_size = PG_SHA512_DIGEST_LENGTH;
      ctx.block_size = PG_SHA512_BLOCK_LENGTH;
      break;
  }
  ctx.hash = pg_cryptohash_create(type);
  if (ctx.hash === null) {
    ctx.$zero();
    pfree(ctx);
    return null;
  }
  return ctx;
}

/**
 * pg_hmac_init
 *
 * Initialize a HMAC context.  Returns 0 on success, -1 on failure.
 */
export function pg_hmac_init(ctx: pg_hmac_ctx, key: Ptr, len: number): number {
  let i: number = 0;
  let digest_size: number = 0;
  let block_size: number = 0;
  let shrinkbuf: Ptr = null;
  if (ctx === null) {
    return -1;
  }
  digest_size = ctx.digest_size;
  block_size = ctx.block_size;
  memset(ctx.k_opad, HMAC_OPAD, ctx.block_size);
  memset(ctx.k_ipad, HMAC_IPAD, ctx.block_size);
  // If the key is longer than the block size, pass it through the hash once
  // to shrink it down.
  if (len > block_size) {
    let hash_ctx: pg_cryptohash_ctx = null;
    // temporary buffer for one-time shrink
    shrinkbuf = palloc(digest_size);
    if (shrinkbuf === null) {
      ctx.error = PG_HMAC_ERROR_OOM;
      return -1;
    }
    memset(shrinkbuf, 0, digest_size);
    hash_ctx = pg_cryptohash_create(ctx.type);
    if (hash_ctx === null) {
      ctx.error = PG_HMAC_ERROR_OOM;
      pfree(shrinkbuf);
      return -1;
    }
    if (pg_cryptohash_init(hash_ctx) < 0 || pg_cryptohash_update(hash_ctx, key, len) < 0 || pg_cryptohash_final(hash_ctx, shrinkbuf, digest_size) < 0) {
      ctx.error = PG_HMAC_ERROR_INTERNAL;
      ctx.errreason = pg_cryptohash_error(hash_ctx);
      pg_cryptohash_free(hash_ctx);
      pfree(shrinkbuf);
      return -1;
    }
    key = shrinkbuf;
    len = digest_size;
    pg_cryptohash_free(hash_ctx);
  }
  for (i = 0; i < len; i++) {
    ctx.k_ipad.$put(i, (ctx.k_ipad.$u8(i) ^ key.$m.u8[key.$o + i]) & 0xff);
    ctx.k_opad.$put(i, (ctx.k_opad.$u8(i) ^ key.$m.u8[key.$o + i]) & 0xff);
  }
  // tmp = H(K XOR ipad, text)
  if (pg_cryptohash_init(ctx.hash) < 0 || pg_cryptohash_update(ctx.hash, ctx.k_ipad, ctx.block_size) < 0) {
    ctx.error = PG_HMAC_ERROR_INTERNAL;
    ctx.errreason = pg_cryptohash_error(ctx.hash);
    if (shrinkbuf) {
      pfree(shrinkbuf);
    }
    return -1;
  }
  if (shrinkbuf) {
    pfree(shrinkbuf);
  }
  return 0;
}

/**
 * pg_hmac_update
 *
 * Update a HMAC context.  Returns 0 on success, -1 on failure.
 */
export function pg_hmac_update(ctx: pg_hmac_ctx, data: Ptr, len: number): number {
  if (ctx === null) {
    return -1;
  }
  if (pg_cryptohash_update(ctx.hash, data, len) < 0) {
    ctx.error = PG_HMAC_ERROR_INTERNAL;
    ctx.errreason = pg_cryptohash_error(ctx.hash);
    return -1;
  }
  return 0;
}

/**
 * pg_hmac_final
 *
 * Finalize a HMAC context.  Returns 0 on success, -1 on failure.
 */
export function pg_hmac_final(ctx: pg_hmac_ctx, dest: Ptr, len: number): number {
  let h: Ptr = null;
  if (ctx === null) {
    return -1;
  }
  h = palloc(ctx.digest_size);
  if (h === null) {
    ctx.error = PG_HMAC_ERROR_OOM;
    return -1;
  }
  memset(h, 0, ctx.digest_size);
  if (pg_cryptohash_final(ctx.hash, h, ctx.digest_size) < 0) {
    ctx.error = PG_HMAC_ERROR_INTERNAL;
    ctx.errreason = pg_cryptohash_error(ctx.hash);
    pfree(h);
    return -1;
  }
  // H(K XOR opad, tmp)
  if (pg_cryptohash_init(ctx.hash) < 0 || pg_cryptohash_update(ctx.hash, ctx.k_opad, ctx.block_size) < 0 || pg_cryptohash_update(ctx.hash, h, ctx.digest_size) < 0 || pg_cryptohash_final(ctx.hash, dest, len) < 0) {
    ctx.error = PG_HMAC_ERROR_INTERNAL;
    ctx.errreason = pg_cryptohash_error(ctx.hash);
    pfree(h);
    return -1;
  }
  pfree(h);
  return 0;
}

/**
 * pg_hmac_free
 *
 * Free a HMAC context.
 */
export function pg_hmac_free(ctx: pg_hmac_ctx): void {
  if (ctx === null) {
    return;
  }
  pg_cryptohash_free(ctx.hash);
  ctx.$zero();
  pfree(ctx);
}

/**
 * pg_hmac_error
 *
 * Returns a static string providing details about an error that happened
 * during a HMAC computation.
 */
export function pg_hmac_error(ctx: pg_hmac_ctx): Ptr {
  if (ctx === null) {
    return $("out of memory");
  }
  // If a reason is provided, rely on it, else fallback to any error code
  // set.
  if (ctx.errreason) {
    return ctx.errreason;
  }
  switch (ctx.error) {
    case PG_HMAC_ERROR_NONE:
      return $("success");
    case PG_HMAC_ERROR_INTERNAL:
      return $("internal error");
    case PG_HMAC_ERROR_OOM:
      return $("out of memory");
  } // cannot be reached
  return $("success");
}

// cryptohash.c
//   Fallback implementations for cryptographic hash functions.
//
// This is the set of in-core functions used when there are no other
// alternative options like OpenSSL.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/common/cryptohash.c
import { pg_md5_final, pg_md5_init, pg_md5_update } from './md5.ts';
import { pg_md5_ctx } from './md5_int.ts';
import { pg_sha1_final, pg_sha1_init, pg_sha1_update } from './sha1.ts';
import { pg_sha1_ctx } from './sha1_int.ts';
import { pg_sha224_final, pg_sha224_init, pg_sha224_update, pg_sha256_final, pg_sha256_init, pg_sha256_update, pg_sha384_final, pg_sha384_init, pg_sha384_update, pg_sha512_final, pg_sha512_init, pg_sha512_update } from './sha2.ts';
import { pg_sha224_ctx, pg_sha384_ctx } from './sha2_int.ts';
import { PG_MD5, PG_SHA1, PG_SHA224, PG_SHA256, PG_SHA384, PG_SHA512 } from '../include/common/cryptohash.ts';
import { MD5_DIGEST_LENGTH } from '../include/common/md5.ts';
import { SHA1_DIGEST_LENGTH } from '../include/common/sha1.ts';
import { PG_SHA224_DIGEST_LENGTH, PG_SHA256_DIGEST_LENGTH, PG_SHA384_DIGEST_LENGTH, PG_SHA512_DIGEST_LENGTH } from '../include/common/sha2.ts';
import { $, Layout, Ptr, Struct, elemAt } from '../runtime/c.ts';
import { pfree } from '../runtime/memory.ts';
import type { pg_cryptohash_type } from '../include/common/cryptohash.ts';

/** Set of error states */

export const PG_CRYPTOHASH_ERROR_NONE: number = 0;
export const PG_CRYPTOHASH_ERROR_DEST_LEN: number = 1;

export type pg_cryptohash_errno = number;

/** Internal pg_cryptohash_ctx structure */
export class pg_cryptohash_ctx extends Struct {
  type: pg_cryptohash_type = 0;
  error: number = 0;
  data: pg_cryptohash_ctx_data = new pg_cryptohash_ctx_data();
  $copy(s: any): void { this.type = s.type; this.error = s.error; this.data.$set(s.data); }
  $clear(): void { this.type = 0; this.error = 0; this.data.$zero(); }
  static at(p: pg_cryptohash_ctx, i: number): pg_cryptohash_ctx { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 216;
  static $layout: Layout = [["type", 0, "e32", 0], ["error", 4, "e32", 0], ["data", 8, "obj", 0, () => pg_cryptohash_ctx_data]];
}

export class pg_cryptohash_ctx_data extends Struct {
  $md5: pg_md5_ctx = undefined;
  get md5(): pg_md5_ctx { return (this.$md5 ??= pg_md5_ctx.alloc()); }
  set md5(v: pg_md5_ctx) { this.md5.$set(v); }
  $sha1: pg_sha1_ctx = undefined;
  get sha1(): pg_sha1_ctx { return (this.$sha1 ??= pg_sha1_ctx.alloc()); }
  set sha1(v: pg_sha1_ctx) { this.sha1.$set(v); }
  $sha224: pg_sha224_ctx = undefined;
  get sha224(): pg_sha224_ctx { return (this.$sha224 ??= pg_sha224_ctx.alloc()); }
  set sha224(v: pg_sha224_ctx) { this.sha224.$set(v); }
  $sha256: pg_sha224_ctx = undefined;
  get sha256(): pg_sha224_ctx { return (this.$sha256 ??= pg_sha224_ctx.alloc()); }
  set sha256(v: pg_sha224_ctx) { this.sha256.$set(v); }
  $sha384: pg_sha384_ctx = undefined;
  get sha384(): pg_sha384_ctx { return (this.$sha384 ??= pg_sha384_ctx.alloc()); }
  set sha384(v: pg_sha384_ctx) { this.sha384.$set(v); }
  $sha512: pg_sha384_ctx = undefined;
  get sha512(): pg_sha384_ctx { return (this.$sha512 ??= pg_sha384_ctx.alloc()); }
  set sha512(v: pg_sha384_ctx) { this.sha512.$set(v); }
  $copy(s: any): void { this.md5.$set(s.md5); this.sha1.$set(s.sha1); this.sha224.$set(s.sha224); this.sha256.$set(s.sha256); this.sha384.$set(s.sha384); this.sha512.$set(s.sha512); }
  $clear(): void { this.$md5 = undefined; this.$sha1 = undefined; this.$sha224 = undefined; this.$sha256 = undefined; this.$sha384 = undefined; this.$sha512 = undefined; }
  static at(p: pg_cryptohash_ctx_data, i: number): pg_cryptohash_ctx_data { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 208;
  static $layout: Layout = [["md5", 0, "mem", 0], ["sha1", 0, "mem", 0], ["sha224", 0, "mem", 0], ["sha256", 0, "mem", 0], ["sha384", 0, "mem", 0], ["sha512", 0, "mem", 0]];
}

// In backend, use palloc/pfree to ease the error handling.  In frontend,
// use malloc to be able to return a failure status back to the caller.

// Set of error states

// Internal pg_cryptohash_ctx structure

/**
 * pg_cryptohash_create
 *
 * Allocate a hash context.  Returns NULL on failure for an OOM.  The
 * backend issues an error, without returning.
 */
export function pg_cryptohash_create(type: pg_cryptohash_type): pg_cryptohash_ctx {
  let ctx: pg_cryptohash_ctx = null;
  // Note that this always allocates enough space for the largest hash. A
  // smaller allocation would be enough for md5, sha224 and sha256, but the
  // small extra amount of memory does not make it worth complicating this
  // code.
  ctx = new pg_cryptohash_ctx();
  if (ctx === null) {
    return null;
  }
  ctx.$zero();
  ctx.type = type;
  ctx.error = PG_CRYPTOHASH_ERROR_NONE;
  return ctx;
}

/**
 * pg_cryptohash_init
 *
 * Initialize a hash context.  Returns 0 on success, and -1 on failure.
 */
export function pg_cryptohash_init(ctx: pg_cryptohash_ctx): number {
  if (ctx === null) {
    return -1;
  }
  switch (ctx.type) {
    case PG_MD5:
      pg_md5_init(ctx.data.md5);
      break;
    case PG_SHA1:
      pg_sha1_init(ctx.data.sha1);
      break;
    case PG_SHA224:
      pg_sha224_init(ctx.data.sha224);
      break;
    case PG_SHA256:
      pg_sha256_init(ctx.data.sha256);
      break;
    case PG_SHA384:
      pg_sha384_init(ctx.data.sha384);
      break;
    case PG_SHA512:
      pg_sha512_init(ctx.data.sha512);
      break;
  }
  return 0;
}

/**
 * pg_cryptohash_update
 *
 * Update a hash context.  Returns 0 on success, and -1 on failure.
 */
export function pg_cryptohash_update(ctx: pg_cryptohash_ctx, data: Ptr, len: number): number {
  if (ctx === null) {
    return -1;
  }
  switch (ctx.type) {
    case PG_MD5:
      pg_md5_update(ctx.data.md5, data, len);
      break;
    case PG_SHA1:
      pg_sha1_update(ctx.data.sha1, data, len);
      break;
    case PG_SHA224:
      pg_sha224_update(ctx.data.sha224, data, len);
      break;
    case PG_SHA256:
      pg_sha256_update(ctx.data.sha256, data, len);
      break;
    case PG_SHA384:
      pg_sha384_update(ctx.data.sha384, data, len);
      break;
    case PG_SHA512:
      pg_sha512_update(ctx.data.sha512, data, len);
      break;
  }
  return 0;
}

/**
 * pg_cryptohash_final
 *
 * Finalize a hash context.  Returns 0 on success, and -1 on failure.
 */
export function pg_cryptohash_final(ctx: pg_cryptohash_ctx, dest: Ptr, len: number): number {
  if (ctx === null) {
    return -1;
  }
  switch (ctx.type) {
    case PG_MD5:
      if (len < MD5_DIGEST_LENGTH) {
        ctx.error = PG_CRYPTOHASH_ERROR_DEST_LEN;
        return -1;
      }
      pg_md5_final(ctx.data.md5, dest);
      break;
    case PG_SHA1:
      if (len < SHA1_DIGEST_LENGTH) {
        ctx.error = PG_CRYPTOHASH_ERROR_DEST_LEN;
        return -1;
      }
      pg_sha1_final(ctx.data.sha1, dest);
      break;
    case PG_SHA224:
      if (len < PG_SHA224_DIGEST_LENGTH) {
        ctx.error = PG_CRYPTOHASH_ERROR_DEST_LEN;
        return -1;
      }
      pg_sha224_final(ctx.data.sha224, dest);
      break;
    case PG_SHA256:
      if (len < PG_SHA256_DIGEST_LENGTH) {
        ctx.error = PG_CRYPTOHASH_ERROR_DEST_LEN;
        return -1;
      }
      pg_sha256_final(ctx.data.sha256, dest);
      break;
    case PG_SHA384:
      if (len < PG_SHA384_DIGEST_LENGTH) {
        ctx.error = PG_CRYPTOHASH_ERROR_DEST_LEN;
        return -1;
      }
      pg_sha384_final(ctx.data.sha384, dest);
      break;
    case PG_SHA512:
      if (len < PG_SHA512_DIGEST_LENGTH) {
        ctx.error = PG_CRYPTOHASH_ERROR_DEST_LEN;
        return -1;
      }
      pg_sha512_final(ctx.data.sha512, dest);
      break;
  }
  return 0;
}

/**
 * pg_cryptohash_free
 *
 * Free a hash context.
 */
export function pg_cryptohash_free(ctx: pg_cryptohash_ctx): void {
  if (ctx === null) {
    return;
  }
  ctx.$zero();
  pfree(ctx);
}

/**
 * pg_cryptohash_error
 *
 * Returns a static string providing details about an error that
 * happened during a computation.
 */
export function pg_cryptohash_error(ctx: pg_cryptohash_ctx): Ptr {
  // This implementation would never fail because of an out-of-memory error,
  // except when creating the context.
  if (ctx === null) {
    return $("out of memory");
  }
  switch (ctx.error) {
    case PG_CRYPTOHASH_ERROR_NONE:
      return $("success");
    case PG_CRYPTOHASH_ERROR_DEST_LEN:
      return $("destination buffer too small");
  }
  return $("success");
}

import { Layout, Struct, elemAt, fieldBox } from '../../runtime/c.ts';
import type { pg_cryptohash_ctx } from '../../common/cryptohash.ts';
import type { pg_crc32c } from '../port/pg_crc32c.ts';
import type { Arr } from '../../runtime/c.ts';

/**
 * Supported checksum types. It's not necessarily the case that code using
 * these functions needs a cryptographically strong checksum; it may only
 * need to detect accidental modification. That's why we include CRC-32C: it's
 * much faster than any of the other algorithms. On the other hand, we omit
 * MD5 here because any new that does need a cryptographically strong checksum
 * should use something better.
 */

export const CHECKSUM_TYPE_NONE: number = 0;
export const CHECKSUM_TYPE_CRC32C: number = 1;
export const CHECKSUM_TYPE_SHA224: number = 2;
export const CHECKSUM_TYPE_SHA256: number = 3;
export const CHECKSUM_TYPE_SHA384: number = 4;
export const CHECKSUM_TYPE_SHA512: number = 5;
export type pg_checksum_type = number;

/** This is just a union of all applicable context types. */
export class pg_checksum_raw_context extends Struct {
  c_crc32c$v: pg_crc32c = 0;
  c_crc32c$p: Arr<pg_crc32c> = null;
  get c_crc32c(): pg_crc32c { const p = this.c_crc32c$p; return p === null ? this.c_crc32c$v : p[0]; }
  set c_crc32c(v: pg_crc32c) { const p = this.c_crc32c$p; if (p === null) this.c_crc32c$v = v; else p[0] = v; }
  get c_crc32c$(): Arr<pg_crc32c> { return (this.c_crc32c$p ??= fieldBox(this.c_crc32c$v, "u32")); }
  c_sha2$v: pg_cryptohash_ctx = null;
  c_sha2$p: Arr<pg_cryptohash_ctx> = null;
  get c_sha2(): pg_cryptohash_ctx { const p = this.c_sha2$p; return p === null ? this.c_sha2$v : p[0]; }
  set c_sha2(v: pg_cryptohash_ctx) { const p = this.c_sha2$p; if (p === null) this.c_sha2$v = v; else p[0] = v; }
  get c_sha2$(): Arr<pg_cryptohash_ctx> { return (this.c_sha2$p ??= fieldBox(this.c_sha2$v, "ptr")); }
  $copy(s: any): void { this.c_crc32c = s.c_crc32c; this.c_sha2 = s.c_sha2; }
  $clear(): void { this.c_crc32c = 0; this.c_sha2 = null; }
  static at(p: pg_checksum_raw_context, i: number): pg_checksum_raw_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["c_crc32c", 0, "u32", 0], ["c_sha2", 0, "ptr", 0]];
}

/**
 * This structure provides a convenient way to pass the checksum type and the
 * checksum context around together.
 */
export class pg_checksum_context extends Struct {
  type: pg_checksum_type = 0;
  raw_context: pg_checksum_raw_context = new pg_checksum_raw_context();
  $copy(s: any): void { this.type = s.type; this.raw_context.$set(s.raw_context); }
  $clear(): void { this.type = 0; this.raw_context.$zero(); }
  static at(p: pg_checksum_context, i: number): pg_checksum_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["raw_context", 8, "obj", 0, () => pg_checksum_raw_context]];
}

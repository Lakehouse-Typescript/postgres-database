// checksum_helper.c
//   Compute a checksum of any of various types using common routines
//
// Portions Copyright (c) 2016-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//     src/common/checksum_helper.c
import { pg_cryptohash_create, pg_cryptohash_final, pg_cryptohash_free, pg_cryptohash_init, pg_cryptohash_update } from './cryptohash.ts';
import { CHECKSUM_TYPE_CRC32C, CHECKSUM_TYPE_NONE, CHECKSUM_TYPE_SHA224, CHECKSUM_TYPE_SHA256, CHECKSUM_TYPE_SHA384, CHECKSUM_TYPE_SHA512 } from '../include/common/checksum_helper.ts';
import { PG_SHA224, PG_SHA256, PG_SHA384, PG_SHA512 } from '../include/common/cryptohash.ts';
import { PG_SHA224_DIGEST_LENGTH, PG_SHA256_DIGEST_LENGTH, PG_SHA384_DIGEST_LENGTH, PG_SHA512_DIGEST_LENGTH } from '../include/common/sha2.ts';
import { pg_strcasecmp } from '../port/pgstrcasecmp.ts';
import { $, Arr, Ptr, copyAs } from '../runtime/c.ts';
import { pg_comp_crc32c_sb8 } from '../runtime/sums.ts';
import type { pg_checksum_context, pg_checksum_type } from '../include/common/checksum_helper.ts';

/**
 * If 'name' is a recognized checksum type, set *type to the corresponding
 * constant and return true. Otherwise, set *type to CHECKSUM_TYPE_NONE and
 * return false.
 */
export function pg_checksum_parse_type(name: Ptr, type: Arr<pg_checksum_type>): boolean {
  let result_type: pg_checksum_type = CHECKSUM_TYPE_NONE;
  let result: boolean = true;
  if (pg_strcasecmp(name, $("none")) === 0) {
    result_type = CHECKSUM_TYPE_NONE;
  } else if (pg_strcasecmp(name, $("crc32c")) === 0) {
    result_type = CHECKSUM_TYPE_CRC32C;
  } else if (pg_strcasecmp(name, $("sha224")) === 0) {
    result_type = CHECKSUM_TYPE_SHA224;
  } else if (pg_strcasecmp(name, $("sha256")) === 0) {
    result_type = CHECKSUM_TYPE_SHA256;
  } else if (pg_strcasecmp(name, $("sha384")) === 0) {
    result_type = CHECKSUM_TYPE_SHA384;
  } else if (pg_strcasecmp(name, $("sha512")) === 0) {
    result_type = CHECKSUM_TYPE_SHA512;
  } else {
    result = false;
  }
  type[0] = result_type;
  return result;
}

/** Get the canonical human-readable name corresponding to a checksum type. */
export function pg_checksum_type_name(type: pg_checksum_type): Ptr {
  switch (type) {
    case CHECKSUM_TYPE_NONE:
      return $("NONE");
    case CHECKSUM_TYPE_CRC32C:
      return $("CRC32C");
    case CHECKSUM_TYPE_SHA224:
      return $("SHA224");
    case CHECKSUM_TYPE_SHA256:
      return $("SHA256");
    case CHECKSUM_TYPE_SHA384:
      return $("SHA384");
    case CHECKSUM_TYPE_SHA512:
      return $("SHA512");
  }
  return $("???");
}

/**
 * Initialize a checksum context for checksums of the given type.
 * Returns 0 for a success, -1 for a failure.
 */
export function pg_checksum_init(context: pg_checksum_context, type: pg_checksum_type): number {
  context.type = type;
  switch (type) {
    case CHECKSUM_TYPE_NONE:
      // do nothing
      break;
    case CHECKSUM_TYPE_CRC32C:
      context.raw_context.c_crc32c = 0xffffffff;
      break;
    case CHECKSUM_TYPE_SHA224:
      context.raw_context.c_sha2 = pg_cryptohash_create(PG_SHA224);
      if (context.raw_context.c_sha2 === null) {
        return -1;
      }
      if (pg_cryptohash_init(context.raw_context.c_sha2) < 0) {
        pg_cryptohash_free(context.raw_context.c_sha2);
        return -1;
      }
      break;
    case CHECKSUM_TYPE_SHA256:
      context.raw_context.c_sha2 = pg_cryptohash_create(PG_SHA256);
      if (context.raw_context.c_sha2 === null) {
        return -1;
      }
      if (pg_cryptohash_init(context.raw_context.c_sha2) < 0) {
        pg_cryptohash_free(context.raw_context.c_sha2);
        return -1;
      }
      break;
    case CHECKSUM_TYPE_SHA384:
      context.raw_context.c_sha2 = pg_cryptohash_create(PG_SHA384);
      if (context.raw_context.c_sha2 === null) {
        return -1;
      }
      if (pg_cryptohash_init(context.raw_context.c_sha2) < 0) {
        pg_cryptohash_free(context.raw_context.c_sha2);
        return -1;
      }
      break;
    case CHECKSUM_TYPE_SHA512:
      context.raw_context.c_sha2 = pg_cryptohash_create(PG_SHA512);
      if (context.raw_context.c_sha2 === null) {
        return -1;
      }
      if (pg_cryptohash_init(context.raw_context.c_sha2) < 0) {
        pg_cryptohash_free(context.raw_context.c_sha2);
        return -1;
      }
      break;
  }
  return 0;
}

/**
 * Update a checksum context with new data.
 * Returns 0 for a success, -1 for a failure.
 */
export function pg_checksum_update(context: pg_checksum_context, input: Ptr, len: number): number {
  switch (context.type) {
    case CHECKSUM_TYPE_NONE:
      // do nothing
      break;
    case CHECKSUM_TYPE_CRC32C:
      context.raw_context.c_crc32c = pg_comp_crc32c_sb8(context.raw_context.c_crc32c, input, len);
      break;
    case CHECKSUM_TYPE_SHA224:
    case CHECKSUM_TYPE_SHA256:
    case CHECKSUM_TYPE_SHA384:
    case CHECKSUM_TYPE_SHA512:
      if (pg_cryptohash_update(context.raw_context.c_sha2, input, len) < 0) {
        return -1;
      }
      break;
  }
  return 0;
}

/**
 * Finalize a checksum computation and write the result to an output buffer.
 *
 * The caller must ensure that the buffer is at least PG_CHECKSUM_MAX_LENGTH
 * bytes in length. The return value is the number of bytes actually written,
 * or -1 for a failure.
 */
export function pg_checksum_final(context: pg_checksum_context, output: Ptr): number {
  let retval: number = 0;
  switch (context.type) {
    case CHECKSUM_TYPE_NONE:
      break;
    case CHECKSUM_TYPE_CRC32C:
      context.raw_context.c_crc32c = (context.raw_context.c_crc32c ^ 0xffffffff) >>> 0;
      retval = 4;
      copyAs(output, "mem", context.raw_context.c_crc32c$, "u32", retval);
      break;
    case CHECKSUM_TYPE_SHA224:
      retval = PG_SHA224_DIGEST_LENGTH;
      if (pg_cryptohash_final(context.raw_context.c_sha2, output, retval) < 0) {
        return -1;
      }
      pg_cryptohash_free(context.raw_context.c_sha2);
      break;
    case CHECKSUM_TYPE_SHA256:
      retval = PG_SHA256_DIGEST_LENGTH;
      if (pg_cryptohash_final(context.raw_context.c_sha2, output, retval) < 0) {
        return -1;
      }
      pg_cryptohash_free(context.raw_context.c_sha2);
      break;
    case CHECKSUM_TYPE_SHA384:
      retval = PG_SHA384_DIGEST_LENGTH;
      if (pg_cryptohash_final(context.raw_context.c_sha2, output, retval) < 0) {
        return -1;
      }
      pg_cryptohash_free(context.raw_context.c_sha2);
      break;
    case CHECKSUM_TYPE_SHA512:
      retval = PG_SHA512_DIGEST_LENGTH;
      if (pg_cryptohash_final(context.raw_context.c_sha2, output, retval) < 0) {
        return -1;
      }
      pg_cryptohash_free(context.raw_context.c_sha2);
      break;
  }
  return retval;
}

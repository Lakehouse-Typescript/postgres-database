// cryptohashfuncs.c
//   Cryptographic hash functions
//
// Portions Copyright (c) 2018-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/adt/cryptohashfuncs.c
import { cstring_to_text } from './varlena.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { pg_cryptohash_create, pg_cryptohash_error, pg_cryptohash_final, pg_cryptohash_free, pg_cryptohash_init, pg_cryptohash_update } from '../../../common/cryptohash.ts';
import { pg_md5_hash } from '../../../common/md5_common.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { PG_MD5, PG_SHA1, PG_SHA224, PG_SHA256, PG_SHA384, PG_SHA512 } from '../../../include/common/cryptohash.ts';
import { PG_SHA224_DIGEST_LENGTH, PG_SHA256_DIGEST_LENGTH, PG_SHA384_DIGEST_LENGTH, PG_SHA512_DIGEST_LENGTH } from '../../../include/common/sha2.ts';
import { $, Arr, Datum, Ptr, newBytes } from '../../../runtime/c.ts';
import { DatumGetPointer, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { palloc0 } from '../../../runtime/memory.ts';
import type { pg_cryptohash_ctx } from '../../../common/cryptohash.ts';
import type { pg_cryptohash_type } from '../../../include/common/cryptohash.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';

/** For error reports. */
const $c = 'cryptohashfuncs.c';

// MD5

// MD5 produces a 16 byte (128 bit) hash; double it for hex

/** Create an MD5 hash of a text value and return it as hex string. */
export function md5_text(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let len: number = 0;
  const errstr = [null] as Arr<Ptr>;
  // Calculate the length of the buffer using varlena metadata
  len = VARSIZE_ANY_EXHDR(in_text);
  const hexsum = newBytes(33);
  // get the hash result
  if (pg_md5_hash(VARDATA_ANY(in_text), len, hexsum, errstr) === false) {
    throw ereport(21, $c, 46, 'md5_text')(errcode(2600), errmsg("could not compute %s hash: %s", "MD5", errstr[0]));
  }
  // convert to text and return it
  return cstring_to_text(hexsum) ?? 0;
}

/** Create an MD5 hash of a bytea value and return it as a hex string. */
export function md5_bytea(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let len: number = 0;
  const errstr = [null] as Arr<Ptr>;
  len = VARSIZE_ANY_EXHDR(in_);
  const hexsum = newBytes(33);
  if (pg_md5_hash(VARDATA_ANY(in_), len, hexsum, errstr) === false) {
    throw ereport(21, $c, 68, 'md5_bytea')(errcode(2600), errmsg("could not compute %s hash: %s", "MD5", errstr[0]));
  }
  return cstring_to_text(hexsum) ?? 0;
}

/** Internal routine to compute a cryptohash with the given bytea input. */
export function cryptohash_internal(type: pg_cryptohash_type, input: Ptr): Ptr {
  let data: Ptr = null;
  let typestr: Ptr = null;
  let digest_len: number = 0;
  let len: number = 0;
  let ctx: pg_cryptohash_ctx = null;
  let result: Ptr = null;
  switch (type) {
    case PG_SHA224:
      typestr = $("SHA224");
      digest_len = PG_SHA224_DIGEST_LENGTH;
      break;
    case PG_SHA256:
      typestr = $("SHA256");
      digest_len = PG_SHA256_DIGEST_LENGTH;
      break;
    case PG_SHA384:
      typestr = $("SHA384");
      digest_len = PG_SHA384_DIGEST_LENGTH;
      break;
    case PG_SHA512:
      typestr = $("SHA512");
      digest_len = PG_SHA512_DIGEST_LENGTH;
      break;
    case PG_MD5:
    case PG_SHA1:
      throw elog(21, $c, 109, 'cryptohash_internal')("unsupported cryptohash type %d", type);
      break;
  }
  result = palloc0(digest_len + VARHDRSZ);
  len = VARSIZE_ANY_EXHDR(input);
  data = VARDATA_ANY(input);
  ctx = pg_cryptohash_create(type);
  if (pg_cryptohash_init(ctx) < 0) {
    throw elog(21, $c, 119, 'cryptohash_internal')("could not initialize %s context: %s", typestr, pg_cryptohash_error(ctx));
  }
  if (pg_cryptohash_update(ctx, data, len) < 0) {
    throw elog(21, $c, 122, 'cryptohash_internal')("could not update %s context: %s", typestr, pg_cryptohash_error(ctx));
  }
  if (pg_cryptohash_final(ctx, VARDATA(result), digest_len) < 0) {
    throw elog(21, $c, 126, 'cryptohash_internal')("could not finalize %s context: %s", typestr, pg_cryptohash_error(ctx));
  }
  pg_cryptohash_free(ctx);
  SET_VARSIZE(result, digest_len + VARHDRSZ);
  return result;
}

/** SHA-2 variants */
export function sha224_bytea(fcinfo: FunctionCallInfoBaseData): Datum {
  const result: Ptr = cryptohash_internal(PG_SHA224, pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  return result ?? 0;
}

export function sha256_bytea(fcinfo: FunctionCallInfoBaseData): Datum {
  const result: Ptr = cryptohash_internal(PG_SHA256, pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  return result ?? 0;
}

export function sha384_bytea(fcinfo: FunctionCallInfoBaseData): Datum {
  const result: Ptr = cryptohash_internal(PG_SHA384, pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  return result ?? 0;
}

export function sha512_bytea(fcinfo: FunctionCallInfoBaseData): Datum {
  const result: Ptr = cryptohash_internal(PG_SHA512, pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  return result ?? 0;
}

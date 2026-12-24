// toast_compression.c
//   Functions for toast compression.
//
// Copyright (c) 2021-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/access/common/toast_compression.c
import { errcode, errmsg_internal } from '../../utils/error/elog.ts';
import { PGLZ_strategy_default, pglz_compress, pglz_decompress } from '../../../common/pg_lzcompress.ts';
import { DEFAULT_TOAST_COMPRESSION, InvalidCompressionMethod, TOAST_INVALID_COMPRESSION_ID, TOAST_LZ4_COMPRESSION, TOAST_PGLZ_COMPRESSION } from '../../../include/access/toast_compression.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { VARHDRSZ_COMPRESSED, varatt_external } from '../../../include/varatt.ts';
import { VARATT_EXTERNAL_GET_COMPRESS_METHOD, VARATT_EXTERNAL_IS_COMPRESSED, VARDATA_COMPRESSED_GET_COMPRESS_METHOD, VARDATA_COMPRESSED_GET_EXTSIZE } from '../../../include/varatt.inline.ts';
import { $, Ptr, memcpy, setPlain } from '../../../runtime/c.ts';
import { SET_VARSIZE, SET_VARSIZE_COMPRESSED, VARATT_IS_COMPRESSED, VARATT_IS_EXTERNAL_ONDISK, VARDATA, VARDATA_ANY, VARDATA_EXTERNAL, VARSIZE, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { strcmp } from '../../../runtime/libc.ts';
import { LZ4_compressBound, LZ4_compress_default, LZ4_decompress_safe, LZ4_decompress_safe_partial, LZ4_versionNumber } from '../../../runtime/lz4.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import type { ToastCompressionId } from '../../../include/access/toast_compression.ts';

/** For error reports. */
const $c = 'toast_compression.c';

// GUC
export let default_toast_compression: number = DEFAULT_TOAST_COMPRESSION;
export function set_default_toast_compression(v: number): number { return (default_toast_compression = v); }

/**
 * Compress a varlena using PGLZ.
 *
 * Returns the compressed varlena, or NULL if compression fails.
 */
export function pglz_compress_datum(value: Ptr): Ptr {
  let valsize: number = 0;
  let len: number = 0;
  let tmp: Ptr = null;
  valsize = VARSIZE_ANY_EXHDR(value) | 0;
  // No point in wasting a palloc cycle if value size is outside the allowed
  // range for compression.
  if (valsize < PGLZ_strategy_default.min_input_size || valsize > PGLZ_strategy_default.max_input_size) {
    return null;
  }
  // Figure out the maximum possible size of the pglz output, add the bytes
  // that will be needed for varlena overhead, and allocate that amount.
  //
  // VARSIZE_ANY_EXHDR's refusal to return values higher than 1GB are what
  // protect this addition from wraparound; the PGLZ strategy doesn't
  // provide a useful backstop.
  tmp = palloc(valsize + 4 + VARHDRSZ_COMPRESSED);
  len = pglz_compress(VARDATA_ANY(value), valsize, tmp.$add(VARHDRSZ_COMPRESSED), null);
  if (len < 0) {
    pfree(tmp);
    return null;
  }
  SET_VARSIZE_COMPRESSED(tmp, len + VARHDRSZ_COMPRESSED);
  return tmp;
}

/** Decompress a varlena that was compressed using PGLZ. */
export function pglz_decompress_datum(value: Ptr): Ptr {
  let result: Ptr = null;
  let rawsize: number = 0;
  // Allocate memory for the uncompressed data.  VARLENA_EXTSIZE_MASK
  // protects this against overflow.
  result = palloc(VARDATA_COMPRESSED_GET_EXTSIZE(value) + VARHDRSZ);
  // decompress the data
  rawsize = pglz_decompress(value.$add(VARHDRSZ_COMPRESSED), VARSIZE(value) - VARHDRSZ_COMPRESSED | 0, VARDATA(result), VARDATA_COMPRESSED_GET_EXTSIZE(value) | 0, true);
  if (rawsize < 0) {
    throw ereport(21, $c, 104, 'pglz_decompress_datum')(errcode(16779816), errmsg_internal("compressed pglz data is corrupt"));
  }
  SET_VARSIZE(result, rawsize + VARHDRSZ);
  return result;
}

/** Decompress part of a varlena that was compressed using PGLZ. */
export function pglz_decompress_datum_slice(value: Ptr, slicelength: number): Ptr {
  let result: Ptr = null;
  let rawsize: number = 0;
  // Allocate memory for the uncompressed data.  Caller must have checked
  // the requested size, but verify.
  if (!(slicelength <= 0x3fffffff)) {
    throw elog(21, $c, 128, 'pglz_decompress_datum_slice')("value is too big");
  }
  result = palloc(slicelength + VARHDRSZ);
  // decompress the data
  rawsize = pglz_decompress(value.$add(VARHDRSZ_COMPRESSED), VARSIZE(value) - VARHDRSZ_COMPRESSED | 0, VARDATA(result), slicelength, false);
  if (rawsize < 0) {
    throw ereport(21, $c, 137, 'pglz_decompress_datum_slice')(errcode(16779816), errmsg_internal("compressed pglz data is corrupt"));
  }
  SET_VARSIZE(result, rawsize + VARHDRSZ);
  return result;
}

/**
 * Compress a varlena using LZ4.
 *
 * Returns the compressed varlena, or NULL if compression fails.
 */
export function lz4_compress_datum(value: Ptr): Ptr {
  let valsize: number = 0;
  let len: number = 0;
  let max_size: number = 0;
  let tmp: Ptr = null;
  valsize = VARSIZE_ANY_EXHDR(value) | 0;
  // Figure out the maximum possible size of the LZ4 output, add the bytes
  // that will be needed for varlena overhead, and allocate that amount.
  //
  // The current (2026) definition of LZ4_compressBound cannot yield a value
  // that can wrap-around the VARHDRSZ_COMPRESSED addition in 32-bit
  // machines, but we have no way to prevent future LZ4 development (or a
  // malicious LZ4 library) from changing that, so verify.
  max_size = LZ4_compressBound(valsize);
  if (!(max_size <= 0x3fffffff)) {
    throw elog(21, $c, 176, 'lz4_compress_datum')("toast object size is too big");
  }
  tmp = palloc(max_size + VARHDRSZ_COMPRESSED);
  len = LZ4_compress_default(VARDATA_ANY(value), tmp.$add(VARHDRSZ_COMPRESSED), valsize, max_size);
  if (len <= 0) {
    throw elog(21, $c, 183, 'lz4_compress_datum')("lz4 compression failed");
  }
  // data is incompressible so just free the memory and return NULL
  if (len > valsize) {
    pfree(tmp);
    return null;
  }
  SET_VARSIZE_COMPRESSED(tmp, len + VARHDRSZ_COMPRESSED);
  return tmp;
}

/** Decompress a varlena that was compressed using LZ4. */
export function lz4_decompress_datum(value: Ptr): Ptr {
  let rawsize: number = 0;
  let result: Ptr = null;
  // Allocate memory for the uncompressed data.  VARLENA_EXTSIZE_MASK
  // protects this against overflow.
  result = palloc(VARDATA_COMPRESSED_GET_EXTSIZE(value) + VARHDRSZ);
  // decompress the data
  rawsize = LZ4_decompress_safe(value.$add(VARHDRSZ_COMPRESSED), VARDATA(result), VARSIZE(value) - VARHDRSZ_COMPRESSED | 0, VARDATA_COMPRESSED_GET_EXTSIZE(value) | 0);
  if (rawsize < 0) {
    throw ereport(21, $c, 224, 'lz4_decompress_datum')(errcode(16779816), errmsg_internal("compressed lz4 data is corrupt"));
  }
  SET_VARSIZE(result, rawsize + VARHDRSZ);
  return result;
}

/** Decompress part of a varlena that was compressed using LZ4. */
export function lz4_decompress_datum_slice(value: Ptr, slicelength: number): Ptr {
  let rawsize: number = 0;
  let result: Ptr = null;
  // slice decompression not supported prior to 1.8.3
  if (LZ4_versionNumber() < 10803) {
    return lz4_decompress_datum(value);
  }
  // Allocate memory for the uncompressed data.  Caller must have checked
  // the requested size, but verify.
  if (!(slicelength <= 0x3fffffff)) {
    throw elog(21, $c, 257, 'lz4_decompress_datum_slice')("toast object size is too big");
  }
  result = palloc(slicelength + VARHDRSZ);
  // decompress the data
  rawsize = LZ4_decompress_safe_partial(value.$add(VARHDRSZ_COMPRESSED), VARDATA(result), VARSIZE(value) - VARHDRSZ_COMPRESSED | 0, slicelength, slicelength);
  if (rawsize < 0) {
    throw ereport(21, $c, 267, 'lz4_decompress_datum_slice')(errcode(16779816), errmsg_internal("compressed lz4 data is corrupt"));
  }
  SET_VARSIZE(result, rawsize + VARHDRSZ);
  return result;
}

/**
 * Extract compression ID from a varlena.
 *
 * Returns TOAST_INVALID_COMPRESSION_ID if the varlena is not compressed.
 */
export function toast_get_compression_id(attr: Ptr): ToastCompressionId {
  let cmid: ToastCompressionId = TOAST_INVALID_COMPRESSION_ID;
  // If it is stored externally then fetch the compression method id from
  // the external toast pointer.  If compressed inline, fetch it from the
  // toast compression header.
  if (VARATT_IS_EXTERNAL_ONDISK(attr)) {
    const toast_pointer = varatt_external.alloc();
    {
      const attre: Ptr = attr;
      memcpy(toast_pointer, VARDATA_EXTERNAL(attre), varatt_external.$size);
    }
    if (VARATT_EXTERNAL_IS_COMPRESSED(setPlain(varatt_external.alloc(), toast_pointer, 16))) {
      cmid = VARATT_EXTERNAL_GET_COMPRESS_METHOD(setPlain(varatt_external.alloc(), toast_pointer, 16));
    }
  } else if (VARATT_IS_COMPRESSED(attr)) {
    cmid = VARDATA_COMPRESSED_GET_COMPRESS_METHOD(attr);
  }
  return cmid;
}

/**
 * CompressionNameToMethod - Get compression method from compression name
 *
 * Search in the available built-in methods.  If the compression not found
 * in the built-in methods then return InvalidCompressionMethod.
 */
export function CompressionNameToMethod(compression: Ptr): number {
  if (strcmp(compression, $("pglz")) === 0) {
    return TOAST_PGLZ_COMPRESSION;
  } else if (strcmp(compression, $("lz4")) === 0) {
    return TOAST_LZ4_COMPRESSION;
  }
  return InvalidCompressionMethod;
}

/** GetCompressionMethodName - Get compression method name */
export function GetCompressionMethodName(method: number): Ptr {
  switch (method) {
    case TOAST_PGLZ_COMPRESSION:
      return $("pglz");
    case TOAST_LZ4_COMPRESSION:
      return $("lz4");
    default:
      throw elog(21, $c, 342, 'GetCompressionMethodName')("invalid compression method %c", method);
      return null; // keep compiler quiet
  }
}

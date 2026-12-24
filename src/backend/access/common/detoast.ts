// detoast.c
//   Retrieve compressed or external variable size attributes.
//
// Copyright (c) 2000-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/access/common/detoast.c
import { lz4_decompress_datum, lz4_decompress_datum_slice, pglz_decompress_datum, pglz_decompress_datum_slice } from './toast_compression.ts';
import { table_close, table_open } from '../table/table.ts';
import { DatumGetEOHP, EOH_flatten_into, EOH_get_flat_size } from '../../utils/adt/expandeddatum.ts';
import { pglz_maximum_compressed_size } from '../../../common/pg_lzcompress.ts';
import { table_relation_fetch_toast_slice } from '../../../include/access/tableam.inline.ts';
import { TOAST_LZ4_COMPRESSION_ID, TOAST_PGLZ_COMPRESSION_ID } from '../../../include/access/toast_compression.ts';
import { toast_compress_header } from '../../../include/access/toast_internals.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { AccessShareLock } from '../../../include/storage/lockdefs.ts';
import { VARHDRSZ_SHORT, varatt_external, varatt_indirect } from '../../../include/varatt.ts';
import { VARATT_EXTERNAL_GET_COMPRESS_METHOD, VARATT_EXTERNAL_GET_EXTSIZE, VARATT_EXTERNAL_IS_COMPRESSED, VARDATA_COMPRESSED_GET_EXTSIZE } from '../../../include/varatt.inline.ts';
import { Datum, Layout, Ptr, Struct, elemAt, memcpy, samePtr, setPlain } from '../../../runtime/c.ts';
import { DatumGetPointer, SET_VARSIZE, SET_VARSIZE_COMPRESSED, VARATT_IS_COMPRESSED, VARATT_IS_EXTERNAL, VARATT_IS_EXTERNAL_EXPANDED, VARATT_IS_EXTERNAL_INDIRECT, VARATT_IS_EXTERNAL_ONDISK, VARATT_IS_SHORT, VARDATA, VARDATA_EXTERNAL, VARDATA_SHORT, VARSIZE, VARSIZE_ANY, VARSIZE_SHORT } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import type { ToastCompressionId } from '../../../include/access/toast_compression.ts';
import type { ExpandedObjectHeader } from '../../../include/utils/expandeddatum.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'detoast.c';

/**
 * detoast_external_attr -
 *
 * Public entry point to get back a toasted value from
 * external source (possibly still in compressed format).
 *
 * This will return a datum that contains all the data internally, ie, not
 * relying on external storage or memory, but it can still be compressed or
 * have a short header.  Note some callers assume that if the input is an
 * EXTERNAL datum, the result will be a pfree'able chunk.
 */
export function detoast_external_attr(attr: Ptr): Ptr {
  let result: Ptr = null;
  // It's critical that the stored varlena mask does not allow for toast
  // objects bigger than what can be allocated with palloc; otherwise,
  // buffer overflows can be caused by adversarial toast objects.
  if (VARATT_IS_EXTERNAL_ONDISK(attr)) {
    // This is an external stored plain value
    result = toast_fetch_datum(attr);
  } else if (VARATT_IS_EXTERNAL_INDIRECT(attr)) {
    // This is an indirect pointer --- dereference it
    const redirect = varatt_indirect.alloc();
    {
      const attre: Ptr = attr;
      memcpy(redirect, VARDATA_EXTERNAL(attre), varatt_indirect.$size);
    }
    attr = redirect.pointer;
    // nested indirect Datums aren't allowed
    // recurse if value is still external in some other way
    if (VARATT_IS_EXTERNAL(attr)) {
      return detoast_external_attr(attr);
    }
    // Copy into the caller's memory context, in case caller tries to
    // pfree the result.
    result = palloc(VARSIZE_ANY(attr));
    memcpy(result, attr, VARSIZE_ANY(attr));
  } else if (VARATT_IS_EXTERNAL_EXPANDED(attr)) {
    // This is an expanded-object pointer --- get flat format
    let eoh: ExpandedObjectHeader = null;
    let resultsize: number = 0;
    eoh = DatumGetEOHP(attr ?? 0);
    resultsize = EOH_get_flat_size(eoh);
    result = palloc(resultsize);
    EOH_flatten_into(eoh, result, resultsize);
  } else {
    // This is a plain value inside of the main tuple - why am I called?
    result = attr;
  }
  return result;
}

/**
 * detoast_attr -
 *
 * Public entry point to get back a toasted value from compression
 * or external storage.  The result is always non-extended varlena form.
 *
 * Note some callers assume that if the input is an EXTERNAL or COMPRESSED
 * datum, the result will be a pfree'able chunk.
 */
export function detoast_attr(attr: Ptr): Ptr {
  if (VARATT_IS_EXTERNAL_ONDISK(attr)) {
    // This is an externally stored datum --- fetch it back from there
    attr = toast_fetch_datum(attr);
    // If it's compressed, decompress it
    if (VARATT_IS_COMPRESSED(attr)) {
      const tmp: Ptr = attr;
      attr = toast_decompress_datum(tmp);
      pfree(tmp);
    }
  } else if (VARATT_IS_EXTERNAL_INDIRECT(attr)) {
    // This is an indirect pointer --- dereference it
    const redirect = varatt_indirect.alloc();
    {
      const attre: Ptr = attr;
      memcpy(redirect, VARDATA_EXTERNAL(attre), varatt_indirect.$size);
    }
    attr = redirect.pointer;
    // nested indirect Datums aren't allowed
    // recurse in case value is still extended in some other way
    attr = detoast_attr(attr);
    // if it isn't, we'd better copy it
    if (samePtr(attr, redirect.pointer)) {
      let result: Ptr = null;
      result = palloc(VARSIZE_ANY(attr));
      memcpy(result, attr, VARSIZE_ANY(attr));
      attr = result;
    }
  } else if (VARATT_IS_EXTERNAL_EXPANDED(attr)) {
    // This is an expanded-object pointer --- get flat format
    attr = detoast_external_attr(attr);
    // flatteners are not allowed to produce compressed/short output
  } else if (VARATT_IS_COMPRESSED(attr)) {
    // This is a compressed value inside of the main tuple
    attr = toast_decompress_datum(attr);
  } else if (VARATT_IS_SHORT(attr)) {
    // This is a short-header varlena --- convert to 4-byte header format
    const data_size: number = VARSIZE_SHORT(attr) - VARHDRSZ_SHORT;
    const new_size: number = data_size + VARHDRSZ;
    let new_attr: Ptr = null;
    new_attr = palloc(new_size);
    SET_VARSIZE(new_attr, new_size);
    memcpy(VARDATA(new_attr), VARDATA_SHORT(attr), data_size);
    attr = new_attr;
  }
  return attr;
}

/**
 * detoast_attr_slice -
 *
 *   Public entry point to get back part of a toasted value
 *   from compression or external storage.
 *
 * sliceoffset is where to start (zero or more)
 * If slicelength < 0, return everything beyond sliceoffset
 */
export function detoast_attr_slice(attr: Ptr, sliceoffset: number, slicelength: number): Ptr {
  let $n: number;
  let preslice: Ptr = null;
  let result: Ptr = null;
  let attrdata: Ptr = null;
  let slicelimit: number = 0;
  let attrsize: number = 0;
  if (sliceoffset < 0) {
    throw elog(21, $c, 224, 'detoast_attr_slice')("invalid sliceoffset: %d", sliceoffset);
  }
  // Compute slicelimit = offset + length, or -1 if we must fetch all of the
  // value.  In case of integer overflow, we must fetch all.
  if (slicelength < 0) {
    slicelimit = -1;
  } else if (($n = sliceoffset + slicelength) !== (slicelimit = $n | 0)) {
    slicelength = slicelimit = -1;
  }
  if (VARATT_IS_EXTERNAL_ONDISK(attr)) {
    const toast_pointer = varatt_external.alloc();
    {
      const attre: Ptr = attr;
      memcpy(toast_pointer, VARDATA_EXTERNAL(attre), varatt_external.$size);
    }
    // fast path for non-compressed external datums
    if (!VARATT_EXTERNAL_IS_COMPRESSED(setPlain(varatt_external.alloc(), toast_pointer, 16))) {
      return toast_fetch_datum_slice(attr, sliceoffset, slicelength);
    }
    // For compressed values, we need to fetch enough slices to decompress
    // at least the requested part (when a prefix is requested).
    // Otherwise, just fetch all slices.
    if (slicelimit >= 0) {
      let max_size: number = VARATT_EXTERNAL_GET_EXTSIZE(setPlain(varatt_external.alloc(), toast_pointer, 16)) | 0;
      // Determine maximum amount of compressed data needed for a prefix
      // of a given length (after decompression).
      //
      // At least for now, if it's LZ4 data, we'll have to fetch the
      // whole thing, because there doesn't seem to be an API call to
      // determine how much compressed data we need to be sure of being
      // able to decompress the required slice.
      if (VARATT_EXTERNAL_GET_COMPRESS_METHOD(setPlain(varatt_external.alloc(), toast_pointer, 16)) === TOAST_PGLZ_COMPRESSION_ID) {
        max_size = pglz_maximum_compressed_size(slicelimit, max_size);
      }
      // Fetch enough compressed slices (compressed marker will get set
      // automatically).
      preslice = toast_fetch_datum_slice(attr, 0, max_size);
    } else {
      preslice = toast_fetch_datum(attr);
    }
  } else if (VARATT_IS_EXTERNAL_INDIRECT(attr)) {
    const redirect = varatt_indirect.alloc();
    {
      const attre: Ptr = attr;
      memcpy(redirect, VARDATA_EXTERNAL(attre), varatt_indirect.$size);
    }
    // nested indirect Datums aren't allowed
    return detoast_attr_slice(redirect.pointer, sliceoffset, slicelength);
  } else if (VARATT_IS_EXTERNAL_EXPANDED(attr)) {
    // pass it off to detoast_external_attr to flatten
    preslice = detoast_external_attr(attr);
  } else {
    preslice = attr;
  }
  if (VARATT_IS_COMPRESSED(preslice)) {
    const tmp: Ptr = preslice;
    // Decompress enough to encompass the slice and the offset
    if (slicelimit >= 0) {
      preslice = toast_decompress_datum_slice(tmp, slicelimit);
    } else {
      preslice = toast_decompress_datum(tmp);
    }
    if (!samePtr(tmp, attr)) {
      pfree(tmp);
    }
  }
  if (VARATT_IS_SHORT(preslice)) {
    attrdata = VARDATA_SHORT(preslice);
    attrsize = VARSIZE_SHORT(preslice) - VARHDRSZ_SHORT | 0;
  } else {
    attrdata = VARDATA(preslice);
    attrsize = VARSIZE(preslice) - VARHDRSZ | 0;
  }
  // slicing of datum for compressed cases and plain value
  if (sliceoffset >= attrsize) {
    sliceoffset = 0;
    slicelength = 0;
  } else if (slicelength < 0 || slicelimit > attrsize) {
    slicelength = attrsize - sliceoffset;
  }
  result = palloc(slicelength + VARHDRSZ);
  SET_VARSIZE(result, slicelength + VARHDRSZ);
  memcpy(VARDATA(result), attrdata.$add(sliceoffset), slicelength);
  if (!samePtr(preslice, attr)) {
    pfree(preslice);
  }
  return result;
}

/**
 * toast_fetch_datum -
 *
 * Reconstruct an in memory Datum from the chunks saved
 * in the toast relation
 */
export function toast_fetch_datum(attr: Ptr): Ptr {
  let toastrel: RelationData = null;
  let result: Ptr = null;
  let attrsize: number = 0;
  if (!VARATT_IS_EXTERNAL_ONDISK(attr)) {
    throw elog(21, $c, 360, 'toast_fetch_datum')("toast_fetch_datum shouldn't be called for non-ondisk datums");
  }
  const toast_pointer = varatt_external.alloc();
  // Must copy to access aligned fields
  {
    const attre: Ptr = attr;
    memcpy(toast_pointer, VARDATA_EXTERNAL(attre), varatt_external.$size);
  }
  attrsize = VARATT_EXTERNAL_GET_EXTSIZE(setPlain(varatt_external.alloc(), toast_pointer, 16)) | 0;
  result = palloc(attrsize + VARHDRSZ);
  if (VARATT_EXTERNAL_IS_COMPRESSED(setPlain(varatt_external.alloc(), toast_pointer, 16))) {
    SET_VARSIZE_COMPRESSED(result, attrsize + VARHDRSZ);
  } else {
    SET_VARSIZE(result, attrsize + VARHDRSZ);
  }
  if (attrsize === 0) {
    return result;
  }
  // Probably shouldn't happen, but just in
  // case.
  // Open the toast relation and its indexes
  toastrel = table_open(toast_pointer.va_toastrelid, AccessShareLock);
  // Fetch all chunks
  table_relation_fetch_toast_slice(toastrel, toast_pointer.va_valueid, attrsize, 0, attrsize, result);
  // Close toast table
  table_close(toastrel, AccessShareLock);
  return result;
}

/**
 * toast_fetch_datum_slice -
 *
 * Reconstruct a segment of a Datum from the chunks saved
 * in the toast relation
 *
 * Note that this function supports non-compressed external datums
 * and compressed external datums (in which case the requested slice
 * has to be a prefix, i.e. sliceoffset has to be 0).
 */
export function toast_fetch_datum_slice(attr: Ptr, sliceoffset: number, slicelength: number): Ptr {
  let toastrel: RelationData = null;
  let result: Ptr = null;
  let attrsize: number = 0;
  if (!VARATT_IS_EXTERNAL_ONDISK(attr)) {
    throw elog(21, $c, 414, 'toast_fetch_datum_slice')("toast_fetch_datum_slice shouldn't be called for non-ondisk datums");
  }
  const toast_pointer = varatt_external.alloc();
  // Must copy to access aligned fields
  {
    const attre: Ptr = attr;
    memcpy(toast_pointer, VARDATA_EXTERNAL(attre), varatt_external.$size);
  }
  // It's nonsense to fetch slices of a compressed datum unless when it's a
  // prefix -- this isn't lo_* we can't return a compressed datum which is
  // meaningful to toast later.
  attrsize = VARATT_EXTERNAL_GET_EXTSIZE(setPlain(varatt_external.alloc(), toast_pointer, 16)) | 0;
  if (sliceoffset >= attrsize) {
    sliceoffset = 0;
    slicelength = 0;
  }
  // When fetching a prefix of a compressed external datum, account for the
  // space required by va_tcinfo, which is stored at the beginning as an
  // int32 value.
  if (VARATT_EXTERNAL_IS_COMPRESSED(setPlain(varatt_external.alloc(), toast_pointer, 16)) && slicelength > 0) {
    slicelength = slicelength + 4 | 0;
  }
  // Adjust length request if needed.  (Note: our sole caller,
  // detoast_attr_slice, protects us against sliceoffset + slicelength
  // overflowing.)
  if (sliceoffset + slicelength > attrsize || slicelength < 0) {
    slicelength = attrsize - sliceoffset;
  }
  result = palloc(slicelength + VARHDRSZ);
  if (VARATT_EXTERNAL_IS_COMPRESSED(setPlain(varatt_external.alloc(), toast_pointer, 16))) {
    SET_VARSIZE_COMPRESSED(result, slicelength + VARHDRSZ);
  } else {
    SET_VARSIZE(result, slicelength + VARHDRSZ);
  }
  if (slicelength === 0) {
    return result; // Can save a lot of work at this point!
  }
  // Open the toast relation
  toastrel = table_open(toast_pointer.va_toastrelid, AccessShareLock);
  // Fetch all chunks
  table_relation_fetch_toast_slice(toastrel, toast_pointer.va_valueid, attrsize, sliceoffset, slicelength, result);
  // Close toast table
  table_close(toastrel, AccessShareLock);
  return result;
}

/**
 * toast_decompress_datum -
 *
 * Decompress a compressed version of a varlena datum
 */
export function toast_decompress_datum(attr: Ptr): Ptr {
  let cmid: ToastCompressionId = 0;
  // Fetch the compression method id stored in the compression header and
  // decompress the data using the appropriate decompression routine.
  cmid = toast_compress_header.of(attr).tcinfo >>> 30;
  switch (cmid) {
    case TOAST_PGLZ_COMPRESSION_ID:
      return pglz_decompress_datum(attr);
    case TOAST_LZ4_COMPRESSION_ID:
      return lz4_decompress_datum(attr);
    default:
      throw elog(21, $c, 498, 'toast_decompress_datum')("invalid compression method id %d", cmid);
      return null; // keep compiler quiet
  }
}

/**
 * toast_decompress_datum_slice -
 *
 * Decompress the front of a compressed version of a varlena datum.
 * offset handling happens in detoast_attr_slice.
 * Here we just decompress a slice from the front.
 */
export function toast_decompress_datum_slice(attr: Ptr, slicelength: number): Ptr {
  let cmid: ToastCompressionId = 0;
  // Some callers may pass a slicelength that's more than the actual
  // decompressed size.  If so, just decompress normally.  This avoids
  // possibly allocating a larger-than-necessary result object, and may be
  // faster and/or more robust as well.  Notably, some versions of liblz4
  // have been seen to give wrong results if passed an output size that is
  // more than the data's true decompressed size.
  if (slicelength >>> 0 >= (toast_compress_header.of(attr).tcinfo & 1073741823)) {
    return toast_decompress_datum(attr);
  }
  // Fetch the compression method id stored in the compression header and
  // decompress the data slice using the appropriate decompression routine.
  cmid = toast_compress_header.of(attr).tcinfo >>> 30;
  switch (cmid) {
    case TOAST_PGLZ_COMPRESSION_ID:
      return pglz_decompress_datum_slice(attr, slicelength);
    case TOAST_LZ4_COMPRESSION_ID:
      return lz4_decompress_datum_slice(attr, slicelength);
    default:
      throw elog(21, $c, 541, 'toast_decompress_datum_slice')("invalid compression method id %d", cmid);
      return null; // keep compiler quiet
  }
}

/**
 * toast_raw_datum_size -
 *
 * Return the raw (detoasted) size of a varlena datum
 * (including the VARHDRSZ header)
 */
export function toast_raw_datum_size(value: Datum): number {
  const attr: Ptr = DatumGetPointer(value);
  let result: number = 0;
  if (VARATT_IS_EXTERNAL_ONDISK(attr)) {
    // va_rawsize is the size of the original datum -- including header
    const toast_pointer = varatt_external.alloc();
    {
      const attre: Ptr = attr;
      memcpy(toast_pointer, VARDATA_EXTERNAL(attre), varatt_external.$size);
    }
    result = toast_pointer.va_rawsize;
  } else if (VARATT_IS_EXTERNAL_INDIRECT(attr)) {
    const toast_pointer = varatt_indirect.alloc();
    {
      const attre: Ptr = attr;
      memcpy(toast_pointer, VARDATA_EXTERNAL(attre), varatt_indirect.$size);
    }
    // nested indirect Datums aren't allowed
    return toast_raw_datum_size(toast_pointer.pointer ?? 0);
  } else if (VARATT_IS_EXTERNAL_EXPANDED(attr)) {
    result = EOH_get_flat_size(DatumGetEOHP(value));
  } else if (VARATT_IS_COMPRESSED(attr)) {
    // here, va_rawsize is just the payload size
    result = VARDATA_COMPRESSED_GET_EXTSIZE(attr) + VARHDRSZ;
  } else if (VARATT_IS_SHORT(attr)) {
    // we have to normalize the header length to VARHDRSZ or else the
    // callers of this function will be confused.
    result = VARSIZE_SHORT(attr) - VARHDRSZ_SHORT + VARHDRSZ;
  } else {
    // plain untoasted datum
    result = VARSIZE(attr);
  }
  return result;
}

/**
 * toast_datum_size
 *
 * Return the physical storage size (possibly compressed) of a varlena datum
 */
export function toast_datum_size(value: Datum): number {
  const attr: Ptr = DatumGetPointer(value);
  let result: number = 0;
  if (VARATT_IS_EXTERNAL_ONDISK(attr)) {
    // Attribute is stored externally - return the extsize whether
    // compressed or not.  We do not count the size of the toast pointer
    // ... should we?
    const toast_pointer = varatt_external.alloc();
    {
      const attre: Ptr = attr;
      memcpy(toast_pointer, VARDATA_EXTERNAL(attre), varatt_external.$size);
    }
    result = VARATT_EXTERNAL_GET_EXTSIZE(setPlain(varatt_external.alloc(), toast_pointer, 16));
  } else if (VARATT_IS_EXTERNAL_INDIRECT(attr)) {
    const toast_pointer = varatt_indirect.alloc();
    {
      const attre: Ptr = attr;
      memcpy(toast_pointer, VARDATA_EXTERNAL(attre), varatt_indirect.$size);
    }
    // nested indirect Datums aren't allowed
    return toast_datum_size(toast_pointer.pointer ?? 0);
  } else if (VARATT_IS_EXTERNAL_EXPANDED(attr)) {
    result = EOH_get_flat_size(DatumGetEOHP(value));
  } else if (VARATT_IS_SHORT(attr)) {
    result = VARSIZE_SHORT(attr);
  } else {
    // Attribute is stored inline either compressed or not, just calculate
    // the size of the datum in either case.
    result = VARSIZE(attr);
  }
  return result;
}

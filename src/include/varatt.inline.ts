import { VARHDRSZ } from './c.ts';
import { VARLENA_EXTSIZE_BITS, VARLENA_EXTSIZE_MASK, varatt_external } from './varatt.ts';
import { refAt, setPlain, toBytes } from '../runtime/c.ts';

/** Decompressed size of a compressed-in-line varlena datum */
export function VARDATA_COMPRESSED_GET_EXTSIZE(PTR: any): number {
  return refAt(toBytes(PTR), 4, "u32")[0] & VARLENA_EXTSIZE_MASK;
}

/** Compression method of a compressed-in-line varlena datum */
export function VARDATA_COMPRESSED_GET_COMPRESS_METHOD(PTR: any): number {
  return refAt(toBytes(PTR), 4, "u32")[0] >>> VARLENA_EXTSIZE_BITS;
}

/** Same for external Datums; but note argument is a varatt_external */
export function VARATT_EXTERNAL_GET_EXTSIZE(toast_pointer: varatt_external): number {
  return toast_pointer.va_extinfo & VARLENA_EXTSIZE_MASK;
}

export function VARATT_EXTERNAL_GET_COMPRESS_METHOD(toast_pointer: varatt_external): number {
  return toast_pointer.va_extinfo >>> VARLENA_EXTSIZE_BITS;
}

/**
 * Testing whether an externally-stored value is compressed now requires
 * comparing size stored in va_extinfo (the actual length of the external data)
 * to rawsize (the original uncompressed datum's size).  The latter includes
 * VARHDRSZ overhead, the former doesn't.  We never use compression unless it
 * actually saves space, so we expect either equality or less-than.
 */
export function VARATT_EXTERNAL_IS_COMPRESSED(toast_pointer: varatt_external): boolean {
  return VARATT_EXTERNAL_GET_EXTSIZE(setPlain(varatt_external.alloc(), toast_pointer, 16)) < toast_pointer.va_rawsize - VARHDRSZ;
}

// datum.c
//   POSTGRES Datum (abstract data type) manipulation routines.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/datum.c
import { toast_raw_datum_size } from '../../access/common/detoast.ts';
import { DatumGetEOHP, EOH_flatten_into, EOH_get_flat_size, TransferExpandedObject } from './expandeddatum.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { CurrentMemoryContext } from '../mmgr/mcxt.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { Arr, Datum, Ptr, bytesOf, compareAs, copyAs, copyText, memcmp, memcpy, peek, poke, samePtr, scalarBox } from '../../../runtime/c.ts';
import { BoolGetDatum, CharGetDatum, DatumGetCString, DatumGetChar, DatumGetInt16, DatumGetInt32, DatumGetPointer, Int16GetDatum, Int32GetDatum, VARATT_IS_EXTERNAL_EXPANDED, VARATT_IS_EXTERNAL_EXPANDED_RW, VARDATA_ANY, VARSIZE_ANY, datumBytes, getDatum8, putDatum8, sameDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { strlen } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { hash_bytes } from '../../../runtime/sums.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { ExpandedObjectHeader } from '../../../include/utils/expandeddatum.ts';

/** For error reports. */
const $c = 'datum.c';

// In the implementation of these routines we assume the following:
//
// A) if a type is "byVal" then all the information is stored in the
// Datum itself (i.e. no pointers involved!). In this case the
// length of the type is always greater than zero and not more than
// "sizeof(Datum)"
//
// B) if a type is not "byVal" and it has a fixed length (typlen > 0),
// then the "Datum" always contains a pointer to a stream of bytes.
// The number of significant bytes are always equal to the typlen.
//
// C) if a type is not "byVal" and has typlen == -1,
// then the "Datum" always points to a "varlena".
// This varlena structure has information about the actual length of this
// particular instance of the type and about its value.
//
// D) if a type is not "byVal" and has typlen == -2,
// then the "Datum" always points to a null-terminated C string.
//
// Note that we do not treat "toasted" datums specially; therefore what
// will be copied or compared is the compressed data or toast reference.
// An exception is made for datumCopy() of an expanded object, however,
// because most callers expect to get a simple contiguous (and pfree'able)
// result from datumCopy().  See also datumTransfer().

/**
 * datumGetSize
 *
 * Find the "real" size of a datum, given the datum value,
 * whether it is a "by value", and the declared type length.
 * (For TOAST pointer datums, this is the size of the pointer datum.)
 *
 * This is essentially an out-of-line version of the att_addlength_datum()
 * macro in access/tupmacs.h.  We do a tad more error checking though.
 */
export function datumGetSize(value: Datum, typByVal: boolean, typLen: number): number {
  let size: number = 0;
  if (typByVal) {
    // Pass-by-value types are always fixed-length
    size = typLen;
  } else {
    if (typLen > 0) {
      // Fixed-length pass-by-ref type
      size = typLen;
    } else if (typLen === -1) {
      // It is a varlena datatype
      const s: Ptr = DatumGetPointer(value);
      if (s === null) {
        throw ereport(21, $c, 88, 'datumGetSize')(errcode(130), errmsg("invalid Datum pointer"));
      }
      size = VARSIZE_ANY(s);
    } else if (typLen === -2) {
      // It is a cstring datatype
      const s: Ptr = DatumGetPointer(value);
      if (s === null) {
        throw ereport(21, $c, 100, 'datumGetSize')(errcode(130), errmsg("invalid Datum pointer"));
      }
      size = strlen(s) + 1;
    } else {
      throw elog(21, $c, 108, 'datumGetSize')("invalid typLen: %d", typLen);
      size = 0; // keep compiler quiet
    }
  }
  return size;
}

/**
 * datumCopy
 *
 * Make a copy of a non-NULL datum.
 *
 * If the datatype is pass-by-reference, memory is obtained with palloc().
 *
 * If the value is a reference to an expanded object, we flatten into memory
 * obtained with palloc().  We need to copy because one of the main uses of
 * this function is to copy a datum out of a transient memory context that's
 * about to be destroyed, and the expanded object is probably in a child
 * context that will also go away.  Moreover, many callers assume that the
 * result is a single pfree-able chunk.
 */
export function datumCopy(value: Datum, typByVal: boolean, typLen: number): Datum {
  let res: Datum = 0;
  if (typByVal) {
    res = value;
  } else if (typLen === -1) {
    // It is a varlena datatype
    const vl: Ptr = DatumGetPointer(value);
    if (VARATT_IS_EXTERNAL_EXPANDED(vl)) {
      // Flatten into the caller's memory context
      const eoh: ExpandedObjectHeader = DatumGetEOHP(value);
      let resultsize: number = 0;
      let resultptr: Ptr = null;
      resultsize = EOH_get_flat_size(eoh);
      resultptr = palloc(resultsize);
      EOH_flatten_into(eoh, resultptr, resultsize);
      res = resultptr ?? 0;
    } else {
      // Otherwise, just copy the varlena datum verbatim
      let realSize: number = 0;
      let resultptr: Ptr = null;
      realSize = VARSIZE_ANY(vl);
      resultptr = palloc(realSize);
      copyText(resultptr, vl, realSize);
      res = resultptr ?? 0;
    }
  } else {
    // Pass by reference, but not varlena, so not toasted
    let realSize: number = 0;
    let resultptr: Ptr = null;
    realSize = datumGetSize(value, typByVal, typLen);
    resultptr = palloc(realSize);
    copyAs(resultptr, "mem", DatumGetPointer(value), "any", realSize);
    res = resultptr ?? 0;
  }
  return res;
}

/**
 * datumTransfer
 *
 * Transfer a non-NULL datum into the current memory context.
 *
 * This is equivalent to datumCopy() except when the datum is a read-write
 * pointer to an expanded object.  In that case we merely reparent the object
 * into the current context, and return its standard R/W pointer (in case the
 * given one is a transient pointer of shorter lifespan).
 */
export function datumTransfer(value: Datum, typByVal: boolean, typLen: number): Datum {
  if (!typByVal && typLen === -1 && VARATT_IS_EXTERNAL_EXPANDED_RW(DatumGetPointer(value))) {
    value = TransferExpandedObject(value, CurrentMemoryContext);
  } else {
    value = datumCopy(value, typByVal, typLen);
  }
  return value;
}

/**
 * datumIsEqual
 *
 * Return true if two datums are equal, false otherwise
 *
 * NOTE: XXX!
 * We just compare the bytes of the two values, one by one.
 * This routine will return false if there are 2 different
 * representations of the same value (something along the lines
 * of say the representation of zero in one's complement arithmetic).
 * Also, it will probably not give the answer you want if either
 * datum has been "toasted".
 *
 * Do not try to make this any smarter than it currently is with respect
 * to "toasted" datums, because some of the callers could be working in the
 * context of an aborted transaction.
 */
export function datumIsEqual(value1: Datum, value2: Datum, typByVal: boolean, typLen: number): boolean {
  let res: boolean = false;
  if (typByVal) {
    // just compare the two datums. NOTE: just comparing "len" bytes will
    // not do the work, because we do not know how these bytes are aligned
    // inside the "Datum".  We assume instead that any given datatype is
    // consistent about how it fills extraneous bits in the Datum.
    res = sameDatum(value1, value2, typLen);
  } else {
    let size1: number = 0;
    let size2: number = 0;
    let s1: Ptr = null;
    let s2: Ptr = null;
    // Compare the bytes pointed by the pointers stored in the datums.
    size1 = datumGetSize(value1, typByVal, typLen);
    size2 = datumGetSize(value2, typByVal, typLen);
    if (size1 !== size2) {
      return false;
    }
    s1 = DatumGetPointer(value1);
    s2 = DatumGetPointer(value2);
    res = memcmp(s1, s2, size1) === 0;
  }
  return res;
}

/**
 * datum_image_eq
 *
 * Compares two datums for identical contents when coerced to a signed integer
 * of typLen bytes.  Return true if the two datums are equal, false otherwise.
 *
 * The coercion is required as we're not always careful to use the correct
 * PG_RETURN_* macro.  If we didn't do this, a Datum that's been formed and
 * deformed into a tuple may not have the same signed representation as the
 * other datum value.
 */
export function datum_image_eq(value1: Datum, value2: Datum, typByVal: boolean, typLen: number): boolean {
  let len1: number = 0;
  let len2: number = 0;
  let result: boolean = true;
  if (typByVal) {
    switch (typLen) {
      case 1:
        result = DatumGetChar(value1) === DatumGetChar(value2);
        break;
      case 2:
        result = DatumGetInt16(value1) === DatumGetInt16(value2);
        break;
      case 4:
        result = DatumGetInt32(value1) === DatumGetInt32(value2);
        break;
      default:
        result = sameDatum(value1, value2, typLen);
        break;
    }
  } else if (typLen > 0) {
    result = compareAs(DatumGetPointer(value1), "any", DatumGetPointer(value2), "any", typLen) === 0;
  } else if (typLen === -1) {
    len1 = toast_raw_datum_size(value1);
    len2 = toast_raw_datum_size(value2);
    // No need to de-toast if lengths don't match.
    if (len1 !== len2) {
      result = false;
    } else {
      let arg1val: Ptr = null;
      let arg2val: Ptr = null;
      arg1val = pg_detoast_datum_packed(DatumGetPointer(value1));
      arg2val = pg_detoast_datum_packed(DatumGetPointer(value2));
      result = memcmp(VARDATA_ANY(arg1val), VARDATA_ANY(arg2val), len1 - VARHDRSZ) === 0;
      // Only free memory if it's a copy made here.
      if (!samePtr(arg1val, DatumGetPointer(value1))) {
        pfree(arg1val);
      }
      if (!samePtr(arg2val, DatumGetPointer(value2))) {
        pfree(arg2val);
      }
    }
  } else if (typLen === -2) {
    let s1: Ptr = null;
    let s2: Ptr = null;
    // Compare cstring datums
    s1 = DatumGetCString(value1);
    s2 = DatumGetCString(value2);
    len1 = strlen(s1) + 1;
    len2 = strlen(s2) + 1;
    if (len1 !== len2) {
      return false;
    }
    result = memcmp(s1, s2, len1) === 0;
  } else {
    throw elog(21, $c, 342, 'datum_image_eq')("unexpected typLen: %d", typLen);
  }
  return result;
}

/**
 * datum_image_hash
 *
 * Generate a hash value based on the binary representation of 'value' when
 * represented as a signed integer of typLen bytes.  Most use cases will want
 * to use the hash function specific to the Datum's type, however, some corner
 * cases require generating a hash value based on the actual bits rather than
 * the logical value.
 */
export function datum_image_hash(value_in: Datum, typByVal: boolean, typLen: number): number {
  const value = [value_in];
  let len: number = 0;
  let result: number = 0;
  if (typByVal) {
    switch (typLen) {
      case 1:
        value[0] = CharGetDatum(DatumGetChar(value[0]));
        break;
      case 2:
        value[0] = Int16GetDatum(DatumGetInt16(value[0]));
        break;
      case 4:
        value[0] = Int32GetDatum(DatumGetInt32(value[0]));
        break;
    }
    // Nothing needs done for 64-bit types
    result = hash_bytes(datumBytes(value[0], typLen), 8);
  } else if (typLen > 0) {
    result = hash_bytes(DatumGetPointer(value[0]), typLen);
  } else if (typLen === -1) {
    let val: Ptr = null;
    len = toast_raw_datum_size(value[0]);
    val = pg_detoast_datum_packed(DatumGetPointer(value[0]));
    result = hash_bytes(VARDATA_ANY(val), len - VARHDRSZ | 0);
    // Only free memory if it's a copy made here.
    if (!samePtr(val, DatumGetPointer(value[0]))) {
      pfree(val);
    }
  } else if (typLen === -2) {
    let s: Ptr = null;
    s = DatumGetCString(value[0]);
    len = strlen(s) + 1;
    result = hash_bytes(s, len | 0);
  } else {
    throw elog(21, $c, 408, 'datum_image_hash')("unexpected typLen: %d", typLen);
    result = 0; // keep compiler quiet
  }
  return result;
}

/**
 * btequalimage
 *
 * Generic "equalimage" support function.
 *
 * B-Tree operator classes whose equality function could safely be replaced by
 * datum_image_eq() in all cases can use this as their "equalimage" support
 * function.
 *
 * Currently, we unconditionally assume that any B-Tree operator class that
 * registers btequalimage as its support function 4 must be able to safely use
 * optimizations like deduplication (i.e. we return true unconditionally).  If
 * it ever proved necessary to rescind support for an operator class, we could
 * do that in a targeted fashion by doing something with the opcintype
 * argument.
 */
export function btequalimage(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(true);
}

/**
 * datumEstimateSpace
 *
 * Compute the amount of space that datumSerialize will require for a
 * particular Datum.
 */
export function datumEstimateSpace(value: Datum, isnull: boolean, typByVal: boolean, typLen: number): number {
  let sz: number = 4;
  if (!isnull) {
    // no need to use add_size, can't overflow
    if (typByVal) {
      sz += 8;
    } else if (typLen === -1 && VARATT_IS_EXTERNAL_EXPANDED(DatumGetPointer(value))) {
      // Expanded objects need to be flattened, see comment below
      sz += EOH_get_flat_size(DatumGetEOHP(value));
    } else {
      sz += datumGetSize(value, typByVal, typLen);
    }
  }
  return sz;
}

/**
 * datumSerialize
 *
 * Serialize a possibly-NULL datum into caller-provided storage.
 *
 * Note: "expanded" objects are flattened so as to produce a self-contained
 * representation, but other sorts of toast pointers are transferred as-is.
 * This is because the intended use of this function is to pass the value
 * to another process within the same database server.  The other process
 * could not access an "expanded" object within this process's memory, but
 * we assume it can dereference the same TOAST pointers this one can.
 *
 * The format is as follows: first, we write a 4-byte header word, which
 * is either the length of a pass-by-reference datum, -1 for a
 * pass-by-value datum, or -2 for a NULL.  If the value is NULL, nothing
 * further is written.  If it is pass-by-value, sizeof(Datum) bytes
 * follow.  Otherwise, the number of bytes indicated by the header word
 * follow.  The caller is responsible for ensuring that there is enough
 * storage to store the number of bytes that will be written; use
 * datumEstimateSpace() to find out how many will be needed.
 * *start_address is updated to point to the byte immediately following
 * those written.
 */
export function datumSerialize(value_in: Datum, isnull: boolean, typByVal: boolean, typLen: number, start_address: Arr<Ptr>): void {
  const value = [value_in];
  let eoh: ExpandedObjectHeader = null;
  const header = scalarBox("i32", 0);
  // Write header word.
  if (isnull) {
    header[0] = -2;
  } else if (typByVal) {
    header[0] = typLen === 8 ? -8 : -1; // tells how to read it back
  } else if (typLen === -1 && VARATT_IS_EXTERNAL_EXPANDED(DatumGetPointer(value[0]))) {
    eoh = DatumGetEOHP(value[0]);
    header[0] = EOH_get_flat_size(eoh) | 0;
  } else {
    header[0] = datumGetSize(value[0], typByVal, typLen) | 0;
  }
  poke(start_address[0], "i32", header[0]);
  start_address[0] = start_address[0].$add(4);
  // If not null, write payload bytes.
  if (!isnull) {
    if (typByVal) {
      putDatum8(start_address[0], value[0], typLen);
      start_address[0] = start_address[0].$add(8);
    } else if (eoh) {
      let tmp: Ptr = null;
      // EOH_flatten_into expects the target address to be maxaligned,
      // so we can't store directly to *start_address.
      tmp = palloc(header[0]);
      EOH_flatten_into(eoh, tmp, header[0]);
      memcpy(start_address[0], tmp, header[0]);
      start_address[0] = start_address[0].$add(header[0]);
      // be tidy.
      pfree(tmp);
    } else {
      copyAs(start_address[0], "mem", DatumGetPointer(value[0]), "any", header[0]);
      start_address[0] = start_address[0].$add(header[0]);
    }
  }
}

/**
 * datumRestore
 *
 * Restore a possibly-NULL datum previously serialized by datumSerialize.
 * *start_address is updated according to the number of bytes consumed.
 */
export function datumRestore(start_address: Arr<Ptr>, isnull: Arr<boolean>): Datum {
  const header = scalarBox("i32", 0);
  let d: any = null;
  // Read header word.
  header[0] = peek(start_address[0], "i32");
  start_address[0] = start_address[0].$add(4);
  // If this datum is NULL, we can stop here.
  if (header[0] === -2) {
    isnull[0] = true;
    return 0;
  }
  // OK, datum is not null.
  isnull[0] = false;
  // If this datum is pass-by-value, sizeof(Datum) bytes follow.
  if (header[0] === -1 || header[0] === -8) {
    const val: Datum[] = [0];
    val[0] = getDatum8(start_address[0], header[0] === -8 ? 8 : 4);
    start_address[0] = start_address[0].$add(8);
    return val[0];
  }
  // Pass-by-reference case; copy indicated number of bytes.
  d = palloc(header[0]);
  copyAs(d, "any", start_address[0], "mem", header[0]);
  start_address[0] = start_address[0].$add(header[0]);
  return d ?? 0;
}

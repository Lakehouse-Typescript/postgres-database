// array_expanded.c
//   Basic functions for manipulating expanded arrays.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/array_expanded.c
import { CopyArrayEls, deconstruct_array } from './arrayfuncs.ts';
import { DatumGetEOHP, EOH_init_header } from './expandeddatum.ts';
import { get_typlenbyvalalign } from '../cache/lsyscache.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { pg_detoast_datum, pg_detoast_datum_copy } from '../fmgr/fmgr.ts';
import { CurrentMemoryContext } from '../mmgr/mcxt.ts';
import { typalign_to_alignby } from '../../../include/access/tupmacs.inline.ts';
import { ArrayMetaState, ArrayType, EA_MAGIC, ExpandedArrayHeader } from '../../../include/utils/array.ts';
import { ExpandedObjectMethods } from '../../../include/utils/expandeddatum.ts';
import { EOHPGetRWDatum } from '../../../include/utils/expandeddatum.inline.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, alignDown, arrAt, copyAs, copyNumbers, fieldRef, memset, newArray, numbers, sizeof, struct, subArr } from '../../../runtime/c.ts';
import { DatumGetPointer, SET_VARSIZE, VARATT_IS_EXTERNAL_EXPANDED, VARATT_IS_EXTERNAL_EXPANDED_RW, VARSIZE, VARSIZE_ANY } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import { strlen } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal } from '../../../runtime/memory.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ExpandedObjectHeader } from '../../../include/utils/expandeddatum.ts';

/** For error reports. */
const $c = 'array_expanded.c';

// "Methods" required for an expanded object
export const EA_methods: ExpandedObjectMethods = struct(ExpandedObjectMethods, { get_flat_size: EA_get_flat_size, flatten_into: EA_flatten_into });

// Other local functions

/**
 * expand_array: convert an array Datum into an expanded array
 *
 * The expanded object will be a child of parentcontext.
 *
 * Some callers can provide cache space to avoid repeated lookups of element
 * type data across calls; if so, pass a metacache pointer, making sure that
 * metacache->element_type is initialized to InvalidOid before first call.
 * If no cross-call caching is required, pass NULL for metacache.
 */
export function expand_array(arraydatum: Datum, parentcontext: MemoryContextData, metacache: ArrayMetaState): Datum {
  let array: ArrayType = null;
  let eah: ExpandedArrayHeader = null;
  let objcxt: MemoryContextData = null;
  let oldcxt: MemoryContextData = null;
  // Allocate private context for expanded object.  We start by assuming
  // that the array won't be very large; but if it does grow a lot, don't
  // constrain aset.c's large-context behavior.
  objcxt = AllocSetContextCreateInternal(parentcontext, $("expanded array"), 0, 1024, 8388608);
  // Set up expanded array header
  eah = new ExpandedArrayHeader();
  EOH_init_header(eah, EA_methods, objcxt);
  eah.ea_magic = EA_MAGIC;
  // If the source is an expanded array, we may be able to optimize
  if (VARATT_IS_EXTERNAL_EXPANDED(DatumGetPointer(arraydatum))) {
    const oldeah: ExpandedArrayHeader = DatumGetEOHP(arraydatum) as any as ExpandedArrayHeader;
    // Update caller's cache if provided; we don't need it this time, but
    // next call might be for a non-expanded source array.  Furthermore,
    // if the caller didn't provide a cache area, use some local storage
    // to cache anyway, thereby avoiding a catalog lookup in the case
    // where we fall through to the flat-copy code path.
    if (metacache === null) {
      const fakecache = new ArrayMetaState();
      metacache = fakecache;
    }
    metacache.element_type = oldeah.element_type;
    metacache.typlen = oldeah.typlen;
    metacache.typbyval = oldeah.typbyval;
    metacache.typalign = oldeah.typalign;
    // If element type is pass-by-value and we have a Datum-array
    // representation, just copy the source's metadata and Datum/isnull
    // arrays.  The original flat array, if present at all, adds no
    // additional information so we need not copy it.
    if (oldeah.typbyval && oldeah.dvalues !== null) {
      copy_byval_expanded_array(eah, oldeah);
      // return a R/W pointer to the expanded array
      return EOHPGetRWDatum(eah);
    }
    // Otherwise, either we have only a flat representation or the
    // elements are pass-by-reference.  In either case, the best thing
    // seems to be to copy the source as a flat representation and then
    // deconstruct that later if necessary.  For the pass-by-ref case, we
    // could perhaps save some cycles with custom code that generates the
    // deconstructed representation in parallel with copying the values,
    // but it would be a lot of extra code for fairly marginal gain.  So,
    // fall through into the flat-source code path.
  }
  // Detoast and copy source array into private context, as a flat array.
  //
  // Note that this coding risks leaking some memory in the private context
  // if we have to fetch data from a TOAST table; however, experimentation
  // says that the leak is minimal.  Doing it this way saves a copy step,
  // which seems worthwhile, especially if the array is large enough to need
  // external storage.
  oldcxt = MemoryContextSwitchTo(objcxt);
  array = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(arraydatum)));
  MemoryContextSwitchTo(oldcxt);
  eah.ndims = array.ndim;
  // note these pointers point into the fvalue header!
  eah.dims = arrAt(array.$add(ArrayType.$size), "i32");
  eah.lbound = arrAt(array.$add(ArrayType.$size + (4 * array.ndim)), "i32");
  // Save array's element-type data for possible use later
  eah.element_type = array.elemtype;
  if (metacache !== null && metacache.element_type === eah.element_type) {
    // We have a valid cache of representational data
    eah.typlen = metacache.typlen;
    eah.typbyval = metacache.typbyval;
    eah.typalign = metacache.typalign;
  } else {
    // No, so look it up
    get_typlenbyvalalign(eah.element_type, eah.typlen$, eah.typbyval$, fieldRef(eah, "typalign", "i8"));
    // Update cache if provided
    if (metacache) {
      metacache.element_type = eah.element_type;
      metacache.typlen = eah.typlen;
      metacache.typbyval = eah.typbyval;
      metacache.typalign = eah.typalign;
    }
  }
  // we don't make a deconstructed representation now
  eah.dvalues = null;
  eah.dnulls = null;
  eah.dvalueslen = 0;
  eah.nelems = 0;
  eah.flat_size = 0;
  // remember we have a flat representation
  eah.fvalue = array;
  eah.fstartptr = array.$add(array.dataoffset !== 0 ? array.dataoffset : alignDown(ArrayType.$size + 8 * array.ndim + 7, 8));
  eah.fendptr = array.$add(VARSIZE(array));
  // return a R/W pointer to the expanded array
  return EOHPGetRWDatum(eah);
}

/** helper for expand_array(): copy pass-by-value Datum-array representation */
export function copy_byval_expanded_array(eah: ExpandedArrayHeader, oldeah: ExpandedArrayHeader): void {
  const objcxt: MemoryContextData = eah.eoh_context;
  const ndims: number = oldeah.ndims;
  const dvalueslen: number = oldeah.dvalueslen;
  // Copy array dimensionality information
  eah.ndims = ndims;
  // We can alloc both dimensionality arrays with one palloc
  eah.dims = numbers(Int32Array, ndims * 2);
  eah.lbound = subArr(eah.dims, ndims);
  // .. but don't assume the source's arrays are contiguous
  copyNumbers(eah.dims, 0, oldeah.dims, 0, "i32", ndims * 4);
  copyNumbers(eah.lbound, 0, oldeah.lbound, 0, "i32", ndims * 4);
  // Copy element-type data
  eah.element_type = oldeah.element_type;
  eah.typlen = oldeah.typlen;
  eah.typbyval = oldeah.typbyval;
  eah.typalign = oldeah.typalign;
  // Copy the deconstructed representation
  eah.dvalues = newArray<Datum>(dvalueslen, 0);
  copyAs(eah.dvalues, "datum", oldeah.dvalues, "datum", dvalueslen * 8);
  if (oldeah.dnulls) {
    eah.dnulls = newArray(dvalueslen, false);
    copyAs(eah.dnulls, "bool", oldeah.dnulls, "bool", dvalueslen * 1);
  } else {
    eah.dnulls = null;
  }
  eah.dvalueslen = dvalueslen;
  eah.nelems = oldeah.nelems;
  eah.flat_size = oldeah.flat_size;
  // we don't make a flat representation
  eah.fvalue = null;
  eah.fstartptr = null;
  eah.fendptr = null;
}

/** get_flat_size method for expanded arrays */
export function EA_get_flat_size(eohptr: ExpandedObjectHeader): number {
  const eah: ExpandedArrayHeader = eohptr as any as ExpandedArrayHeader;
  let nelems: number = 0;
  let ndims: number = 0;
  let dvalues: Arr<Datum> = null;
  let dnulls: Arr<boolean> = null;
  let nbytes: number = 0;
  let typalignby: number = 0;
  let i: number = 0;
  // Easy if we have a valid flattened value
  if (eah.fvalue) {
    return VARSIZE(eah.fvalue);
  }
  // If we have a cached size value, believe that
  if (eah.flat_size) {
    return eah.flat_size;
  }
  // Compute space needed by examining dvalues/dnulls.  Note that the result
  // array will have a nulls bitmap if dnulls isn't NULL, even if the array
  // doesn't actually contain any nulls now.
  nelems = eah.nelems;
  ndims = eah.ndims;
  dvalues = eah.dvalues;
  dnulls = eah.dnulls;
  nbytes = 0;
  typalignby = typalign_to_alignby(eah.typalign);
  for (i = 0; i < nelems; i++) {
    if (dnulls !== null && dnulls[i]) {
      continue;
    }
    nbytes = eah.typlen > 0 ? nbytes + eah.typlen : eah.typlen === -1 ? nbytes + VARSIZE_ANY(DatumGetPointer(dvalues[i])) : nbytes + (strlen(DatumGetPointer(dvalues[i])) + 1);
    nbytes = alignDown(nbytes + (typalignby - 1), typalignby);
    // check for overflow of total request
    if (!(nbytes <= 0x3fffffff)) {
      throw ereport(21, $c, 274, 'EA_get_flat_size')(errcode(261), errmsg("array size exceeds the maximum allowed (%zu)", 0x3fffffff));
    }
  }
  if (dnulls) {
    nbytes += alignDown(ArrayType.$size + 8 * ndims + Math.trunc((nelems + 7) / 8) + 7, 8);
  } else {
    nbytes += alignDown(ArrayType.$size + 8 * ndims + 7, 8);
  }
  // cache for next time
  eah.flat_size = nbytes;
  return nbytes;
}

/** flatten_into method for expanded arrays */
export function EA_flatten_into(eohptr: ExpandedObjectHeader, result: any, allocated_size: number): void {
  const eah: ExpandedArrayHeader = eohptr as any as ExpandedArrayHeader;
  const aresult: ArrayType = ArrayType.of(result);
  let nelems: number = 0;
  let ndims: number = 0;
  let dataoffset: number = 0;
  // Easy if we have a valid flattened value
  if (eah.fvalue) {
    copyAs(result, "any", eah.fvalue, "mem", allocated_size);
    return;
  }
  // Else allocation should match previous get_flat_size result
  // Fill result array from dvalues/dnulls
  nelems = eah.nelems;
  ndims = eah.ndims;
  if (eah.dnulls) {
    dataoffset = alignDown(ArrayType.$size + 8 * ndims + Math.trunc((nelems + 7) / 8) + 7, 8) | 0;
  } else {
    dataoffset = 0; // marker for no null bitmap
  }
  // We must ensure that any pad space is zero-filled
  memset(aresult, 0, allocated_size);
  SET_VARSIZE(aresult, allocated_size);
  aresult.ndim = ndims;
  aresult.dataoffset = dataoffset;
  aresult.elemtype = eah.element_type;
  copyNumbers(arrAt(aresult.$add(ArrayType.$size), "i32"), 0, eah.dims, 0, "i32", ndims * 4);
  copyNumbers(arrAt(aresult.$add(ArrayType.$size + (4 * aresult.ndim)), "i32"), 0, eah.lbound, 0, "i32", ndims * 4);
  CopyArrayEls(aresult, eah.dvalues, eah.dnulls, nelems, eah.typlen, eah.typbyval, eah.typalign, false);
}

// Argument fetching support code

/**
 * DatumGetExpandedArray: get a writable expanded array from an input argument
 *
 * Caution: if the input is a read/write pointer, this returns the input
 * argument; so callers must be sure that their changes are "safe", that is
 * they cannot leave the array in a corrupt state.
 */
export function DatumGetExpandedArray(d: Datum): ExpandedArrayHeader {
  // If it's a writable expanded array already, just return it
  if (VARATT_IS_EXTERNAL_EXPANDED_RW(DatumGetPointer(d))) {
    const eah: ExpandedArrayHeader = DatumGetEOHP(d) as any as ExpandedArrayHeader;
    return eah;
  }
  // Else expand the hard way
  d = expand_array(d, CurrentMemoryContext, null);
  return DatumGetEOHP(d) as any as ExpandedArrayHeader;
}

/** As above, when caller has the ability to cache element type info */
export function DatumGetExpandedArrayX(d: Datum, metacache: ArrayMetaState): ExpandedArrayHeader {
  // If it's a writable expanded array already, just return it
  if (VARATT_IS_EXTERNAL_EXPANDED_RW(DatumGetPointer(d))) {
    const eah: ExpandedArrayHeader = DatumGetEOHP(d) as any as ExpandedArrayHeader;
    // Update cache if provided
    if (metacache) {
      metacache.element_type = eah.element_type;
      metacache.typlen = eah.typlen;
      metacache.typbyval = eah.typbyval;
      metacache.typalign = eah.typalign;
    }
    return eah;
  }
  // Else expand using caller's cache if any
  d = expand_array(d, CurrentMemoryContext, metacache);
  return DatumGetEOHP(d) as any as ExpandedArrayHeader;
}

/**
 * DatumGetAnyArrayP: return either an expanded array or a detoasted varlena
 * array.  The result must not be modified in-place.
 */
export function DatumGetAnyArrayP(d: Datum): any {
  let eah: ExpandedArrayHeader = null;
  // If it's an expanded array (RW or RO), return the header pointer.
  if (VARATT_IS_EXTERNAL_EXPANDED(DatumGetPointer(d))) {
    eah = DatumGetEOHP(d) as any as ExpandedArrayHeader;
    return eah;
  }
  // Else do regular detoasting as needed
  return pg_detoast_datum(DatumGetPointer(d));
}

/**
 * Create the Datum/isnull representation of an expanded array object
 * if we didn't do so previously
 */
export function deconstruct_expanded_array(eah: ExpandedArrayHeader): void {
  if (eah.dvalues === null) {
    const oldcxt: MemoryContextData = MemoryContextSwitchTo(eah.eoh_context);
    const dvalues = [null] as Arr<Arr<Datum>>;
    const dnulls = [null] as Arr<Arr<boolean>>;
    const nelems = [0];
    dnulls[0] = null;
    deconstruct_array(eah.fvalue, eah.element_type, eah.typlen, eah.typbyval, eah.typalign, dvalues, eah.fvalue.dataoffset !== 0 ? dnulls : null, nelems);
    // Update header only after successful completion of this step.  If
    // deconstruct_array fails partway through, worst consequence is some
    // leaked memory in the object's context.  If the caller fails at a
    // later point, that's fine, since the deconstructed representation is
    // valid anyhow.
    eah.dvalues = dvalues[0];
    eah.dnulls = dnulls[0];
    eah.dvalueslen = eah.nelems = nelems[0];
    MemoryContextSwitchTo(oldcxt);
  }
}

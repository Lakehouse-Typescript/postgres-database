// expandeddatum.c
//   Support functions for "expanded" value representations.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/expandeddatum.c
import { MemoryContextDelete, MemoryContextSetParent } from '../mmgr/mcxt.ts';
import { EOH_HEADER_MAGIC } from '../../../include/utils/expandeddatum.ts';
import { EOHPGetRODatum, EOHPGetRWDatum } from '../../../include/utils/expandeddatum.inline.ts';
import { VARTAG_EXPANDED_RO, VARTAG_EXPANDED_RW, varatt_expanded } from '../../../include/varatt.ts';
import { Datum, Ptr, memcpy } from '../../../runtime/c.ts';
import { DatumGetPointer, SET_VARTAG_EXTERNAL, VARATT_IS_EXTERNAL_EXPANDED_RW, VARDATA_EXTERNAL } from '../../../runtime/datum.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ExpandedObjectHeader, ExpandedObjectMethods } from '../../../include/utils/expandeddatum.ts';

/**
 * DatumGetEOHP
 *
 * Given a Datum that is an expanded-object reference, extract the pointer.
 *
 * This is a bit tedious since the pointer may not be properly aligned;
 * compare VARATT_EXTERNAL_GET_POINTER().
 */
export function DatumGetEOHP(d: Datum): ExpandedObjectHeader {
  const datum: Ptr = DatumGetPointer(d);
  const ptr = varatt_expanded.alloc();
  memcpy(ptr, VARDATA_EXTERNAL(datum), varatt_expanded.$size);
  return ptr.eohptr;
}

/**
 * EOH_init_header
 *
 * Initialize the common header of an expanded object.
 *
 * The main thing this encapsulates is initializing the TOAST pointers.
 */
export function EOH_init_header(eohptr: ExpandedObjectHeader, methods: ExpandedObjectMethods, obj_context: MemoryContextData): void {
  eohptr.vl_len_ = EOH_HEADER_MAGIC;
  eohptr.eoh_methods = methods;
  eohptr.eoh_context = obj_context;
  const ptr = varatt_expanded.alloc();
  ptr.eohptr = eohptr;
  SET_VARTAG_EXTERNAL(eohptr.eoh_rw_ptr, VARTAG_EXPANDED_RW);
  memcpy(VARDATA_EXTERNAL(eohptr.eoh_rw_ptr), ptr, varatt_expanded.$size);
  SET_VARTAG_EXTERNAL(eohptr.eoh_ro_ptr, VARTAG_EXPANDED_RO);
  memcpy(VARDATA_EXTERNAL(eohptr.eoh_ro_ptr), ptr, varatt_expanded.$size);
}

/**
 * EOH_get_flat_size
 * EOH_flatten_into
 *
 * Convenience functions for invoking the "methods" of an expanded object.
 */
export function EOH_get_flat_size(eohptr: ExpandedObjectHeader): number {
  return eohptr.eoh_methods.get_flat_size(eohptr);
}

export function EOH_flatten_into(eohptr: ExpandedObjectHeader, result: any, allocated_size: number): void {
  eohptr.eoh_methods.flatten_into(eohptr, result, allocated_size);
}

/**
 * If the Datum represents a R/W expanded object, change it to R/O.
 * Otherwise return the original Datum.
 *
 * Caller must ensure that the datum is a non-null varlena value.  Typically
 * this is invoked via MakeExpandedObjectReadOnly(), which checks that.
 */
export function MakeExpandedObjectReadOnlyInternal(d: Datum): Datum {
  let eohptr: ExpandedObjectHeader = null;
  // Nothing to do if not a read-write expanded-object pointer
  if (!VARATT_IS_EXTERNAL_EXPANDED_RW(DatumGetPointer(d))) {
    return d;
  }
  // Now safe to extract the object pointer
  eohptr = DatumGetEOHP(d);
  // Return the built-in read-only pointer instead of given pointer
  return EOHPGetRODatum(eohptr);
}

/**
 * Transfer ownership of an expanded object to a new parent memory context.
 * The object must be referenced by a R/W pointer, and what we return is
 * always its "standard" R/W pointer, which is certain to have the same
 * lifespan as the object itself.  (The passed-in pointer might not, and
 * in any case wouldn't provide a unique identifier if it's not that one.)
 */
export function TransferExpandedObject(d: Datum, new_parent: MemoryContextData): Datum {
  const eohptr: ExpandedObjectHeader = DatumGetEOHP(d);
  // Assert caller gave a R/W pointer
  // Transfer ownership
  MemoryContextSetParent(eohptr.eoh_context, new_parent);
  // Return the object's standard read-write pointer
  return EOHPGetRWDatum(eohptr);
}

/** Delete an expanded object (must be referenced by a R/W pointer). */
export function DeleteExpandedObject(d: Datum): void {
  const eohptr: ExpandedObjectHeader = DatumGetEOHP(d);
  // Assert caller gave a R/W pointer
  // Kill it
  MemoryContextDelete(eohptr.eoh_context);
}

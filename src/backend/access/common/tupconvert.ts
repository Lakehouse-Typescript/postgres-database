// tupconvert.c
//   Tuple conversion support.
//
// These functions provide conversion between rowtypes that are logically
// equivalent but might have columns in a different order or different sets of
// dropped columns.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/common/tupconvert.c
import { build_attrmap_by_name_if_req, build_attrmap_by_position, free_attrmap } from './attmap.ts';
import { heap_deform_tuple, heap_form_tuple } from './heaptuple.ts';
import { ExecStoreVirtualTuple } from '../../executor/execTuples.ts';
import { bms_add_member, bms_is_member } from '../../nodes/bitmapset.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../../include/access/sysattr.ts';
import { TupleConversionMap } from '../../../include/access/tupconvert.ts';
import { ExecClearTuple, slot_getallattrs } from '../../../include/executor/tuptable.inline.ts';
import { Arr, Datum, Ptr, newArray, subArr, typed } from '../../../runtime/c.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { AttrMap } from '../../../include/access/attmap.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { TupleTableSlot } from '../../../include/executor/tuptable.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';

// The conversion setup routines have the following common API:
//
// The setup routine checks using attmap.c whether the given source and
// destination tuple descriptors are logically compatible.  If not, it throws
// an error.  If so, it returns NULL if they are physically compatible (ie, no
// conversion is needed), else a TupleConversionMap that can be used by
// execute_attr_map_tuple or execute_attr_map_slot to perform the conversion.
//
// The TupleConversionMap, if needed, is palloc'd in the caller's memory
// context.  Also, the given tuple descriptors are referenced by the map,
// so they must survive as long as the map is needed.
//
// The caller must supply a suitable primary error message to be used if
// a compatibility error is thrown.  Recommended coding practice is to use
// gettext_noop() on this string, so that it is translatable but won't
// actually be translated unless the error gets thrown.
//
//
// Implementation notes:
//
// The key component of a TupleConversionMap is an attrMap[] array with
// one entry per output column.  This entry contains the 1-based index of
// the corresponding input column, or zero to force a NULL value (for
// a dropped output column).  The TupleConversionMap also contains workspace
// arrays.

/**
 * Set up for tuple conversion, matching input and output columns by
 * position.  (Dropped columns are ignored in both input and output.)
 */
export function convert_tuples_by_position(indesc: TupleDescData, outdesc: TupleDescData, msg: Ptr): TupleConversionMap {
  let map: TupleConversionMap = null;
  let n: number = 0;
  let attrMap: AttrMap = null;
  // Verify compatibility and prepare attribute-number map
  attrMap = build_attrmap_by_position(indesc, outdesc, msg);
  if (attrMap === null) {
    // runtime conversion is not needed
    return null;
  }
  // Prepare the map structure
  map = new TupleConversionMap();
  map.indesc = indesc;
  map.outdesc = outdesc;
  map.attrMap = attrMap;
  // preallocate workspace for Datum arrays
  n = outdesc.natts + 1; // +1 for NULL
  map.outvalues = newArray<Datum>(n, 0);
  map.outisnull = newArray(n, false);
  n = indesc.natts + 1; // +1 for NULL
  map.invalues = newArray<Datum>(n, 0);
  map.inisnull = newArray(n, false);
  map.invalues[0] = 0; // set up the NULL entry
  map.inisnull[0] = true;
  return map;
}

/**
 * Set up for tuple conversion, matching input and output columns by name.
 * (Dropped columns are ignored in both input and output.)  This is intended
 * for use when the rowtypes are related by inheritance, so we expect an exact
 * match of both type and typmod.  The error messages will be a bit unhelpful
 * unless both rowtypes are named composite types.
 */
export function convert_tuples_by_name(indesc: TupleDescData, outdesc: TupleDescData): TupleConversionMap {
  let attrMap: AttrMap = null;
  // Verify compatibility and prepare attribute-number map
  attrMap = build_attrmap_by_name_if_req(indesc, outdesc, false);
  if (attrMap === null) {
    // runtime conversion is not needed
    return null;
  }
  return convert_tuples_by_name_attrmap(indesc, outdesc, attrMap);
}

/**
 * Set up tuple conversion for input and output TupleDescs using the given
 * AttrMap.
 */
export function convert_tuples_by_name_attrmap(indesc: TupleDescData, outdesc: TupleDescData, attrMap: AttrMap): TupleConversionMap {
  let n: number = outdesc.natts;
  let map: TupleConversionMap = null;
  // Prepare the map structure
  map = new TupleConversionMap();
  map.indesc = indesc;
  map.outdesc = outdesc;
  map.attrMap = attrMap;
  // preallocate workspace for Datum arrays
  map.outvalues = newArray<Datum>(n, 0);
  map.outisnull = newArray(n, false);
  n = indesc.natts + 1; // +1 for NULL
  map.invalues = newArray<Datum>(n, 0);
  map.inisnull = newArray(n, false);
  map.invalues[0] = 0; // set up the NULL entry
  map.inisnull[0] = true;
  return map;
}

/** Perform conversion of a tuple according to the map. */
export function execute_attr_map_tuple(tuple: HeapTupleData, map: TupleConversionMap): HeapTupleData {
  const attrMap: AttrMap = map.attrMap;
  const invalues: Arr<Datum> = map.invalues;
  const inisnull: Arr<boolean> = map.inisnull;
  const outvalues: Arr<Datum> = map.outvalues;
  const outisnull: Arr<boolean> = map.outisnull;
  let i: number = 0;
  // Extract all the values of the old tuple, offsetting the arrays so that
  // invalues[0] is left NULL and invalues[1] is the first source attribute;
  // this exactly matches the numbering convention in attrMap.
  heap_deform_tuple(tuple, map.indesc, subArr(invalues, 1), subArr(inisnull, 1));
  // Transpose into proper fields of the new tuple.
  for (i = 0; i < attrMap.maplen; i++) {
    const j: number = attrMap.attnums[i];
    outvalues[i] = invalues[j];
    outisnull[i] = inisnull[j];
  }
  // Now form the new tuple.
  return heap_form_tuple(map.outdesc, outvalues, outisnull);
}

/** Perform conversion of a tuple slot according to the map. */
export function execute_attr_map_slot(attrMap: AttrMap, in_slot: TupleTableSlot, out_slot: TupleTableSlot): TupleTableSlot {
  let invalues: Arr<Datum> = null;
  let inisnull: Arr<boolean> = null;
  let outvalues: Arr<Datum> = null;
  let outisnull: Arr<boolean> = null;
  let outnatts: number = 0;
  let i: number = 0;
  // Sanity checks
  outnatts = out_slot.tts_tupleDescriptor.natts;
  // Extract all the values of the in slot.
  slot_getallattrs(in_slot);
  // Before doing the mapping, clear any old contents from the out slot
  ExecClearTuple(out_slot);
  invalues = in_slot.tts_values;
  inisnull = in_slot.tts_isnull;
  outvalues = out_slot.tts_values;
  outisnull = out_slot.tts_isnull;
  // Transpose into proper fields of the out slot.
  for (i = 0; i < outnatts; i++) {
    const j: number = attrMap.attnums[i] - 1;
    // attrMap->attnums[i] == 0 means it's a NULL datum.
    if (j === -1) {
      outvalues[i] = 0;
      outisnull[i] = true;
    } else {
      outvalues[i] = invalues[j];
      outisnull[i] = inisnull[j];
    }
  }
  ExecStoreVirtualTuple(out_slot);
  return out_slot;
}

/**
 * Perform conversion of bitmap of columns according to the map.
 *
 * The input and output bitmaps are offset by
 * FirstLowInvalidHeapAttributeNumber to accommodate system cols, like the
 * column-bitmaps in RangeTblEntry.
 */
export function execute_attr_map_cols(attrMap: AttrMap, in_cols: Bitmapset): Bitmapset {
  let out_cols: Bitmapset = null;
  let out_attnum: number = 0;
  // fast path for the common trivial case
  if (in_cols === null) {
    return null;
  }
  // For each output column, check which input column it corresponds to.
  out_cols = null;
  for (out_attnum = FirstLowInvalidHeapAttributeNumber; out_attnum <= attrMap.maplen; out_attnum++) {
    let in_attnum: number = 0;
    if (out_attnum < 0) {
      // System column. No mapping.
      in_attnum = out_attnum;
    } else if (out_attnum === 0) {
      continue;
    } else {
      // normal user column
      in_attnum = attrMap.attnums[out_attnum - 1];
      if (in_attnum === 0) {
        continue;
      }
    }
    if (bms_is_member(in_attnum - FirstLowInvalidHeapAttributeNumber, in_cols)) {
      out_cols = bms_add_member(out_cols, out_attnum - FirstLowInvalidHeapAttributeNumber);
    }
  }
  return out_cols;
}

/** Free a TupleConversionMap structure. */
export function free_conversion_map(map: TupleConversionMap): void {
  // indesc and outdesc are not ours to free
  free_attrmap(map.attrMap);
  pfree(map.invalues);
  pfree(typed(map.inisnull, "bool"));
  pfree(map.outvalues);
  pfree(typed(map.outisnull, "bool"));
  pfree(map);
}

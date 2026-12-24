// ginarrayproc.c
//   support functions for GIN's indexing of any array
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/gin/ginarrayproc.c
import { deconstruct_array } from '../../utils/adt/arrayfuncs.ts';
import { get_typlenbyvalalign } from '../../utils/cache/lsyscache.ts';
import { pg_detoast_datum_copy } from '../../utils/fmgr/fmgr.ts';
import { GIN_FALSE, GIN_MAYBE, GIN_SEARCH_MODE_ALL, GIN_SEARCH_MODE_DEFAULT, GIN_SEARCH_MODE_INCLUDE_EMPTY, GIN_TRUE } from '../../../include/access/gin.ts';
import { GinTernaryValueGetDatum } from '../../../include/access/gin.inline.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { Arr, Datum, Ptr, asArr, byteBox } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetInt32, DatumGetPointer, DatumGetUInt16 } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import type { GinTernaryValue } from '../../../include/access/gin.ts';
import type { StrategyNumber } from '../../../include/access/stratnum.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';

export const GinOverlapStrategy = 1;
export const GinContainsStrategy = 2;
export const GinContainedStrategy = 3;
export const GinEqualStrategy = 4;

/** For error reports. */
const $c = 'ginarrayproc.c';

/** extractValue support function */
export function ginarrayextract(fcinfo: FunctionCallInfoBaseData): Datum {
  // Make copy of array input to ensure it doesn't disappear while in use
  const array: ArrayType = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(fcinfo.args[0].value)));
  const nkeys: Arr<number> = asArr(DatumGetPointer(fcinfo.args[1].value), "i32");
  const nullFlags: Arr<Arr<boolean>> = DatumGetPointer(fcinfo.args[2].value);
  const elmlen = [0];
  const elmbyval = [false];
  const elmalign = byteBox(0);
  const elems = [null] as Arr<Arr<Datum>>;
  const nulls = [null] as Arr<Arr<boolean>>;
  const nelems = [0];
  get_typlenbyvalalign(array.elemtype, elmlen, elmbyval, elmalign);
  deconstruct_array(array, array.elemtype, elmlen[0], elmbyval[0], elmalign.$m.i8[elmalign.$o], elems, nulls, nelems);
  nkeys[0] = nelems[0];
  nullFlags[0] = nulls[0];
  // we should not free array, elems[i] points into it
  return elems[0] ?? 0;
}

/**
 * Formerly, ginarrayextract had only two arguments.  Now it has three,
 * but we still need a pg_proc entry with two args to support reloading
 * pre-9.1 contrib/intarray opclass declarations.  This compatibility
 * function should go away eventually.
 */
export function ginarrayextract_2args(fcinfo: FunctionCallInfoBaseData): Datum {
  if (fcinfo.nargs < 3) {
    // should not happen
    throw elog(21, $c, 71, 'ginarrayextract_2args')("ginarrayextract requires three arguments");
  }
  return ginarrayextract(fcinfo);
}

/** extractQuery support function */
export function ginqueryarrayextract(fcinfo: FunctionCallInfoBaseData): Datum {
  // Make copy of array input to ensure it doesn't disappear while in use
  const array: ArrayType = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(fcinfo.args[0].value)));
  const nkeys: Arr<number> = asArr(DatumGetPointer(fcinfo.args[1].value), "i32");
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[2].value);
  const nullFlags: Arr<Arr<boolean>> = DatumGetPointer(fcinfo.args[5].value);
  const searchMode: Arr<number> = asArr(DatumGetPointer(fcinfo.args[6].value), "i32");
  const elmlen = [0];
  const elmbyval = [false];
  const elmalign = byteBox(0);
  const elems = [null] as Arr<Arr<Datum>>;
  const nulls = [null] as Arr<Arr<boolean>>;
  const nelems = [0];
  get_typlenbyvalalign(array.elemtype, elmlen, elmbyval, elmalign);
  deconstruct_array(array, array.elemtype, elmlen[0], elmbyval[0], elmalign.$m.i8[elmalign.$o], elems, nulls, nelems);
  nkeys[0] = nelems[0];
  nullFlags[0] = nulls[0];
  switch (strategy) {
    case GinOverlapStrategy:
      searchMode[0] = GIN_SEARCH_MODE_DEFAULT;
      break;
    case GinContainsStrategy:
      if (nelems[0] > 0) {
        searchMode[0] = GIN_SEARCH_MODE_DEFAULT;
      } else {
        // everything contains the empty set
        searchMode[0] = GIN_SEARCH_MODE_ALL;
      }
      break;
    case GinContainedStrategy:
      // empty set is contained in everything
      searchMode[0] = GIN_SEARCH_MODE_INCLUDE_EMPTY;
      break;
    case GinEqualStrategy:
      if (nelems[0] > 0) {
        searchMode[0] = GIN_SEARCH_MODE_DEFAULT;
      } else {
        searchMode[0] = GIN_SEARCH_MODE_INCLUDE_EMPTY;
      }
      break;
    default:
      throw elog(21, $c, 131, 'ginqueryarrayextract')("ginqueryarrayextract: unknown strategy number: %d", strategy);
  }
  // we should not free array, elems[i] points into it
  return elems[0] ?? 0;
}

/** consistent support function */
export function ginarrayconsistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const check: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[0].value), "bool");
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[1].value);
  const nkeys: number = DatumGetInt32(fcinfo.args[3].value);
  const recheck: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[5].value), "bool");
  const nullFlags: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[7].value), "bool");
  let res: boolean = false;
  let i: number = 0;
  switch (strategy) {
    case GinOverlapStrategy:
      // result is not lossy
      recheck[0] = false;
      // must have a match for at least one non-null element
      res = false;
      for (i = 0; i < nkeys; i++) {
        if (check[i] && !nullFlags[i]) {
          res = true;
          break;
        }
      }
      break;
    case GinContainsStrategy:
      // result is not lossy
      recheck[0] = false;
      // must have all elements in check[] true, and no nulls
      res = true;
      for (i = 0; i < nkeys; i++) {
        if (!check[i] || nullFlags[i]) {
          res = false;
          break;
        }
      }
      break;
    case GinContainedStrategy:
      // we will need recheck
      recheck[0] = true;
      // can't do anything else useful here
      res = true;
      break;
    case GinEqualStrategy:
      // we will need recheck
      recheck[0] = true;
      // Must have all elements in check[] true; no discrimination
      // against nulls here.  This is because array_contain_compare and
      // array_eq handle nulls differently ...
      res = true;
      for (i = 0; i < nkeys; i++) {
        if (!check[i]) {
          res = false;
          break;
        }
      }
      break;
    default:
      throw elog(21, $c, 218, 'ginarrayconsistent')("ginarrayconsistent: unknown strategy number: %d", strategy);
      res = false;
  }
  return BoolGetDatum(res);
}

/** triconsistent support function */
export function ginarraytriconsistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const check: Ptr = DatumGetPointer(fcinfo.args[0].value);
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[1].value);
  const nkeys: number = DatumGetInt32(fcinfo.args[3].value);
  const nullFlags: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[6].value), "bool");
  let res: GinTernaryValue = 0;
  let i: number = 0;
  switch (strategy) {
    case GinOverlapStrategy:
      // must have a match for at least one non-null element
      res = GIN_FALSE;
      for (i = 0; i < nkeys; i++) {
        if (!nullFlags[i]) {
          if (check.$m.i8[check.$o + i] === GIN_TRUE) {
            res = GIN_TRUE;
            break;
          } else if (check.$m.i8[check.$o + i] === GIN_MAYBE && res === GIN_FALSE) {
            res = GIN_MAYBE;
          }
        }
      }
      break;
    case GinContainsStrategy:
      // must have all elements in check[] true, and no nulls
      res = GIN_TRUE;
      for (i = 0; i < nkeys; i++) {
        if (check.$m.i8[check.$o + i] === GIN_FALSE || nullFlags[i]) {
          res = GIN_FALSE;
          break;
        }
        if (check.$m.i8[check.$o + i] === GIN_MAYBE) {
          res = GIN_MAYBE;
        }
      }
      break;
    case GinContainedStrategy:
      // can't do anything else useful here
      res = GIN_MAYBE;
      break;
    case GinEqualStrategy:
      // Must have all elements in check[] true; no discrimination
      // against nulls here.  This is because array_contain_compare and
      // array_eq handle nulls differently ...
      res = GIN_MAYBE;
      for (i = 0; i < nkeys; i++) {
        if (check.$m.i8[check.$o + i] === GIN_FALSE) {
          res = GIN_FALSE;
          break;
        }
      }
      break;
    default:
      throw elog(21, $c, 305, 'ginarraytriconsistent')("ginarrayconsistent: unknown strategy number: %d", strategy);
      res = 0;
  }
  return GinTernaryValueGetDatum(res);
}

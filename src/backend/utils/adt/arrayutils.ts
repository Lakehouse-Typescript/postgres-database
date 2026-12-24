// arrayutils.c
//   This file contains some support routines required for array functions.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/arrayutils.c
import { array_contains_nulls, deconstruct_array_builtin } from './arrayfuncs.ts';
import { pg_strtoint32 } from './numutils.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { CSTRINGOID } from '../../../include/catalog/pg_type_d.ts';
import { MaxArraySize } from '../../../include/utils/array.ts';
import { Arr, Datum, numbers } from '../../../runtime/c.ts';
import { DatumGetCString } from '../../../runtime/datum.ts';
import { ereport, errsave } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { ArrayType } from '../../../include/utils/array.ts';

/** For error reports. */
const $c = 'arrayutils.c';

/**
 * Convert subscript list into linear element number (from 0)
 *
 * We assume caller has already range-checked the dimensions and subscripts,
 * so no overflow is possible.
 */
export function ArrayGetOffset(n: number, dim: Arr<number>, lb: Arr<number>, indx: Arr<number>): number {
  let i: number = 0;
  let scale: number = 1;
  let offset: number = 0;
  for (i = n - 1; i >= 0; i--) {
    offset += (indx[i] - lb[i]) * scale;
    scale = scale * dim[i];
  }
  return offset;
}

/**
 * Convert array dimensions into number of elements
 *
 * This must do overflow checking, since it is used to validate that a user
 * dimensionality request doesn't overflow what we can handle.
 *
 * The multiplication overflow check only works on machines that have int64
 * arithmetic, but that is nearly all platforms these days, and doing check
 * divides for those that don't seems way too expensive.
 */
export function ArrayGetNItems(ndim: number, dims: Arr<number>): number {
  return ArrayGetNItemsSafe(ndim, dims, null);
}

/**
 * This entry point can return the error into an ErrorSaveContext
 * instead of throwing an exception.  -1 is returned after an error.
 */
export function ArrayGetNItemsSafe(ndim: number, dims: Arr<number>, escontext: Node): number {
  let ret: number = 0;
  let i: number = 0;
  if (ndim <= 0) {
    return 0;
  }
  ret = 1;
  for (i = 0; i < ndim; i++) {
    let prod: bigint = 0n;
    // A negative dimension implies that UB-LB overflowed ...
    if (dims[i] < 0) {
      errsave(escontext, $c, 81, 'ArrayGetNItemsSafe')?.(errcode(261), errmsg("array size exceeds the maximum allowed (%d)", 134217727));
      return -1;
    }
    prod = BigInt.asIntN(64, BigInt(ret) * BigInt(dims[i]));
    ret = Number(BigInt.asIntN(32, prod));
    if (BigInt(ret) !== prod) {
      errsave(escontext, $c, 90, 'ArrayGetNItemsSafe')?.(errcode(261), errmsg("array size exceeds the maximum allowed (%d)", 134217727));
      return -1;
    }
  }
  if (ret > MaxArraySize) {
    errsave(escontext, $c, 97, 'ArrayGetNItemsSafe')?.(errcode(261), errmsg("array size exceeds the maximum allowed (%d)", 134217727));
    return -1;
  }
  return ret;
}

/**
 * Verify sanity of proposed lower-bound values for an array
 *
 * The lower-bound values must not be so large as to cause overflow when
 * calculating subscripts, e.g. lower bound 2147483640 with length 10
 * must be disallowed.  We actually insist that dims[i] + lb[i] be
 * computable without overflow, meaning that an array with last subscript
 * equal to INT_MAX will be disallowed.
 *
 * It is assumed that the caller already called ArrayGetNItems, so that
 * overflowed (negative) dims[] values have been eliminated.
 */
export function ArrayCheckBounds(ndim: number, dims: Arr<number>, lb: Arr<number>): void {
  ArrayCheckBoundsSafe(ndim, dims, lb, null);
}

/**
 * This entry point can return the error into an ErrorSaveContext
 * instead of throwing an exception.
 */
export function ArrayCheckBoundsSafe(ndim: number, dims: Arr<number>, lb: Arr<number>, escontext: Node): boolean {
  let $n: number;
  let i: number = 0;
  for (i = 0; i < ndim; i++) {
    // PG_USED_FOR_ASSERTS_ONLY prevents variable-isn't-read warnings
    let sum: number = 0;
    if (($n = dims[i] + lb[i]) !== (sum = $n | 0)) {
      errsave(escontext, $c, 138, 'ArrayCheckBoundsSafe')?.(errcode(261), errmsg("array lower bound is too large: %d", lb[i]));
      return false;
    }
  }
  return true;
}

/**
 * Compute ranges (sub-array dimensions) for an array slice
 *
 * We assume caller has validated slice endpoints, so overflow is impossible
 */
export function mda_get_range(n: number, span: Arr<number>, st: Arr<number>, endp: Arr<number>): void {
  let i: number = 0;
  for (i = 0; i < n; i++) {
    span[i] = endp[i] - st[i] + 1;
  }
}

/**
 * Compute products of array dimensions, ie, scale factors for subscripts
 *
 * We assume caller has validated dimensions, so overflow is impossible
 */
export function mda_get_prod(n: number, range: Arr<number>, prod: Arr<number>): void {
  let i: number = 0;
  prod[n - 1] = 1;
  for (i = n - 2; i >= 0; i--) {
    prod[i] = prod[i + 1] * range[i + 1];
  }
}

/**
 * From products of whole-array dimensions and spans of a sub-array,
 * compute offset distances needed to step through subarray within array
 *
 * We assume caller has validated dimensions, so overflow is impossible
 */
export function mda_get_offset_values(n: number, dist: Arr<number>, prod: Arr<number>, span: Arr<number>): void {
  let i: number = 0;
  let j: number = 0;
  dist[n - 1] = 0;
  for (j = n - 2; j >= 0; j--) {
    dist[j] = prod[j] - 1;
    for (i = j + 1; i < n; i++) {
      dist[j] -= (span[i] - 1) * prod[i];
    }
  }
}

/**
 * Generates the tuple that is lexicographically one greater than the current
 * n-tuple in "curr", with the restriction that the i-th element of "curr" is
 * less than the i-th element of "span".
 *
 * Returns -1 if no next tuple exists, else the subscript position (0..n-1)
 * corresponding to the dimension to advance along.
 *
 * We assume caller has validated dimensions, so overflow is impossible
 */
export function mda_next_tuple(n: number, curr: Arr<number>, span: Arr<number>): number {
  let i: number = 0;
  if (n <= 0) {
    return -1;
  }
  curr[n - 1] = (curr[n - 1] + 1) % span[n - 1];
  for (i = n - 1; i !== 0 && curr[i] === 0; i--) {
    curr[i - 1] = (curr[i - 1] + 1) % span[i - 1];
  }
  if (i) {
    return i;
  }
  if (curr[0]) {
    return 0;
  }
  return -1;
}

/**
 * ArrayGetIntegerTypmods: verify that argument is a 1-D cstring array,
 * and get the contents converted to integers.  Returns a palloc'd array
 * and places the length at *n.
 */
export function ArrayGetIntegerTypmods(arr: ArrayType, n: Arr<number>): Arr<number> {
  let result: Arr<number> = null;
  const elem_values = [null] as Arr<Arr<Datum>>;
  let i: number = 0;
  if (arr.elemtype !== CSTRINGOID) {
    throw ereport(21, $c, 240, 'ArrayGetIntegerTypmods')(errcode(352845954), errmsg("typmod array must be type cstring[]"));
  }
  if (arr.ndim !== 1) {
    throw ereport(21, $c, 245, 'ArrayGetIntegerTypmods')(errcode(352845954), errmsg("typmod array must be one-dimensional"));
  }
  if (array_contains_nulls(arr)) {
    throw ereport(21, $c, 250, 'ArrayGetIntegerTypmods')(errcode(67108994), errmsg("typmod array must not contain nulls"));
  }
  deconstruct_array_builtin(arr, CSTRINGOID, elem_values, null, n);
  result = numbers(Int32Array, n[0]);
  for (i = 0; i < n[0]; i++) {
    result[i] = pg_strtoint32(DatumGetCString(elem_values[0][i]));
  }
  pfree(elem_values[0]);
  return result;
}

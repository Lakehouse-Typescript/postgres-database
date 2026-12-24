// array_userfuncs.c
//   Misc user-visible array support functions
//
// Copyright (c) 2003-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/adt/array_userfuncs.c
import { AggCheckCallContext } from '../../executor/nodeAgg.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgbyte, pq_getmsgbytes, pq_getmsgend, pq_getmsgint, pq_getmsgint64, pq_sendbytes } from '../../libpq/pqformat.ts';
import { DatumGetExpandedArrayX } from './array_expanded.ts';
import { accumArrayResult, accumArrayResultAny, accumArrayResultArr, array_bitmap_copy, array_contains_nulls, array_create_iterator, array_free_iterator, array_iterate, array_set_element, construct_empty_array, construct_empty_expanded_array, construct_md_array, deconstruct_array, initArrayResult, initArrayResultArr, initArrayResultWithSize, makeArrayResult, makeArrayResultAny, makeArrayResultArr, makeMdArrayResult } from './arrayfuncs.ts';
import { ArrayCheckBounds, ArrayGetNItems } from './arrayutils.ts';
import { datumCopy } from './datum.ts';
import { format_type_be } from './format_type.ts';
import { getTypeBinaryInputInfo, getTypeBinaryOutputInfo, get_element_type, get_typlenbyvalalign } from '../cache/lsyscache.ts';
import { lookup_type_cache } from '../cache/typcache.ts';
import { errcode, errdetail, errmsg } from '../error/elog.ts';
import { FunctionCall2Coll, ReceiveFunctionCall, SendFunctionCall, fmgr_info_cxt, get_fn_expr_argtype, pg_detoast_datum, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { work_mem } from '../init/globals.ts';
import { CurrentMemoryContext } from '../mmgr/mcxt.ts';
import { tuplesort_end, tuplesort_performsort } from '../sort/tuplesort.ts';
import { tuplesort_begin_datum, tuplesort_getdatum, tuplesort_putdatum } from '../sort/tuplesortvariants.ts';
import { pg_global_prng_state, pg_prng_uint64_range } from '../../../common/pg_prng.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { ARRAY_GT_OP, ARRAY_LT_OP } from '../../../include/catalog/pg_operator_d.ts';
import { INT4OID } from '../../../include/catalog/pg_type_d.ts';
import { FmgrInfo } from '../../../include/fmgr.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { initReadOnlyStringInfo } from '../../../include/lib/stringinfo.inline.ts';
import { pq_sendbyte, pq_sendint16, pq_sendint32, pq_sendint64 } from '../../../include/libpq/pqformat.inline.ts';
import { T_Param, T_SupportRequestModifyInPlace } from '../../../include/nodes/nodes.ts';
import { list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { PARAM_EXTERN } from '../../../include/nodes/primnodes.ts';
import { pg_nextpower2_32 } from '../../../include/port/pg_bitutils.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ArrayMetaState, ArrayType } from '../../../include/utils/array.ts';
import { EOHPGetRWDatum } from '../../../include/utils/expandeddatum.inline.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { TUPLESORT_NONE } from '../../../include/utils/tuplesort.ts';
import { TYPECACHE_EQ_OPR_FINFO, TYPECACHE_GT_OPR, TYPECACHE_LT_OPR } from '../../../include/utils/typcache.ts';
import { Arr, Datum, Layout, Ptr, alignDown, arrAt, bare, copyAs, copyNumbers, elemAt, fieldBox, fieldRef, memcpy, numbers, readI32, reallocArr, samePtr, sizeof, subArr, toInt16, toInt8, typed } from '../../../runtime/c.ts';
import { DatumGetBool, DatumGetInt32, DatumGetPointer, Int32GetDatum, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE, VARSIZE_ANY_EXHDR, datumArrayBytes, datumArrayFrom } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { palloc, pfree, repalloc } from '../../../runtime/memory.ts';
import type { ArrayIteratorData } from './arrayfuncs.ts';
import type { Tuplesortstate } from '../sort/tuplesort.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { Param } from '../../../include/nodes/primnodes.ts';
import type { SupportRequestModifyInPlace } from '../../../include/nodes/supportnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { ArrayBuildState, ArrayBuildStateAny, ArrayBuildStateArr, ExpandedArrayHeader } from '../../../include/utils/array.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';

/**
 * SerialIOData
 *   Used for caching element-type data in array_agg_serialize
 */
export class SerialIOData extends bare(FmgrInfo) {
  constructor() { super(); this.fn_addr = null; this.fn_oid = 0; this.fn_nargs = 0; this.fn_strict = false; this.fn_retset = false; this.fn_stats = 0; this.fn_extra$v = null; this.fn_extra$p = null; this.fn_mcxt = null; this.fn_expr = null; }
  $copy(s: any): void { super.$copy(s);  }
  $clear(): void { super.$clear();  }
  static at(p: SerialIOData, i: number): SerialIOData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [];
}

/**
 * DeserialIOData
 *   Used for caching element-type data in array_agg_deserialize
 */
export class DeserialIOData extends bare(FmgrInfo) {
  typioparam$v: Oid = 0;
  typioparam$p: Arr<Oid> = null;
  get typioparam(): Oid { const p = this.typioparam$p; return p === null ? this.typioparam$v : p[0]; }
  set typioparam(v: Oid) { const p = this.typioparam$p; if (p === null) this.typioparam$v = v; else p[0] = v; }
  get typioparam$(): Arr<Oid> { return (this.typioparam$p ??= fieldBox(this.typioparam$v, "u32")); }
  constructor() { super(); this.fn_addr = null; this.fn_oid = 0; this.fn_nargs = 0; this.fn_strict = false; this.fn_retset = false; this.fn_stats = 0; this.fn_extra$v = null; this.fn_extra$p = null; this.fn_mcxt = null; this.fn_expr = null; }
  $copy(s: any): void { super.$copy(s); this.typioparam = s.typioparam; }
  $clear(): void { super.$clear(); this.typioparam = 0; }
  static at(p: DeserialIOData, i: number): DeserialIOData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["typioparam", 48, "u32", 0]];
}

/**
 * ArraySortCachedInfo
 *   Used for caching catalog data in array_sort
 */
export class ArraySortCachedInfo extends bare(ArrayMetaState) {
  /** "<" operator for element type */
  elem_lt_opr: Oid = 0;
  /** ">" operator for element type */
  elem_gt_opr: Oid = 0;
  /** pg_type OID of array type */
  array_type: Oid = 0;
  constructor() { super(); this.element_type = 0; this.typlen$v = 0; this.typlen$p = null; this.typbyval$v = false; this.typbyval$p = null; this.typalign = 0; this.typdelim = 0; this.typioparam$v = 0; this.typioparam$p = null; this.typiofunc$v = 0; this.typiofunc$p = null; this.proc = new FmgrInfo(); }
  $copy(s: any): void { super.$copy(s); this.elem_lt_opr = s.elem_lt_opr; this.elem_gt_opr = s.elem_gt_opr; this.array_type = s.array_type; }
  $clear(): void { super.$clear(); this.elem_lt_opr = 0; this.elem_gt_opr = 0; this.array_type = 0; }
  static at(p: ArraySortCachedInfo, i: number): ArraySortCachedInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["elem_lt_opr", 72, "u32", 0], ["elem_gt_opr", 76, "u32", 0], ["array_type", 80, "u32", 0]];
}

/** For error reports. */
const $c = 'array_userfuncs.c';

// SerialIOData
//   Used for caching element-type data in array_agg_serialize

// DeserialIOData
//   Used for caching element-type data in array_agg_deserialize

// ArraySortCachedInfo
//   Used for caching catalog data in array_sort

// metadata for array_create_iterator

// "<" operator for element type

// ">" operator for element type

// pg_type OID of array type

/**
 * fetch_array_arg_replace_nulls
 *
 * Fetch an array-valued argument in expanded form; if it's null, construct an
 * empty array value of the proper data type.  Also cache basic element type
 * information in fn_extra.
 *
 * Caution: if the input is a read/write pointer, this returns the input
 * argument; so callers must be sure that their changes are "safe", that is
 * they cannot leave the array in a corrupt state.
 *
 * If we're being called as an aggregate function, make sure any newly-made
 * expanded array is allocated in the aggregate state context, so as to save
 * copying operations.
 */
export function fetch_array_arg_replace_nulls(fcinfo: FunctionCallInfoBaseData, argno: number): ExpandedArrayHeader {
  let eah: ExpandedArrayHeader = null;
  let element_type: Oid = 0;
  let my_extra: ArrayMetaState = null;
  const resultcxt = [null] as Arr<MemoryContextData>;
  // If first time through, create datatype cache struct
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null) {
    my_extra = new ArrayMetaState();
    my_extra.element_type = InvalidOid;
    fcinfo.flinfo.fn_extra = my_extra;
  }
  // Figure out which context we want the result in
  if (AggCheckCallContext(fcinfo, resultcxt) === 0) {
    resultcxt[0] = CurrentMemoryContext;
  }
  // Now collect the array value
  if (!fcinfo.args[argno].isnull) {
    const oldcxt: MemoryContextData = MemoryContextSwitchTo(resultcxt[0]);
    eah = DatumGetExpandedArrayX(fcinfo.args[argno].value, my_extra);
    MemoryContextSwitchTo(oldcxt);
  } else {
    // We have to look up the array type and element type
    const arr_typeid: Oid = get_fn_expr_argtype(fcinfo.flinfo, argno);
    if (arr_typeid === 0) {
      throw ereport(21, $c, 117, 'fetch_array_arg_replace_nulls')(errcode(50856066), errmsg("could not determine input data type"));
    }
    element_type = get_element_type(arr_typeid);
    if (element_type === 0) {
      throw ereport(21, $c, 122, 'fetch_array_arg_replace_nulls')(errcode(67141764), errmsg("input data type is not an array"));
    }
    eah = construct_empty_expanded_array(element_type, resultcxt[0], my_extra);
  }
  return eah;
}

/**
 * array_append :
 *   push an element onto the end of a one-dimensional array
 */
export function array_append(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  let eah: ExpandedArrayHeader = null;
  let newelem: Datum = 0;
  let isNull: boolean = false;
  let result: Datum = 0;
  let dimv: Arr<number> = null;
  let lb: Arr<number> = null;
  const indx = [0];
  let my_extra: ArrayMetaState = null;
  eah = fetch_array_arg_replace_nulls(fcinfo, 0);
  isNull = fcinfo.args[1].isnull;
  if (isNull) {
    newelem = 0;
  } else {
    newelem = fcinfo.args[1].value;
  }
  if (eah.ndims === 1) {
    // append newelem
    lb = eah.lbound;
    dimv = eah.dims;
    // index of added elem is at lb[0] + (dimv[0] - 1) + 1
    if (($n = lb[0] + dimv[0]) !== (indx[0] = $n | 0)) {
      throw ereport(21, $c, 166, 'array_append')(errcode(50331778), errmsg("integer out of range"));
    }
  } else if (eah.ndims === 0) {
    indx[0] = 1;
  } else {
    throw ereport(21, $c, 173, 'array_append')(errcode(130), errmsg("argument must be empty or one-dimensional array"));
  }
  // Perform element insertion
  my_extra = fcinfo.flinfo.fn_extra;
  result = array_set_element(EOHPGetRWDatum(eah), 1, indx, newelem, isNull, -1, my_extra.typlen, my_extra.typbyval, my_extra.typalign);
  return result;
}

/**
 * array_append_support()
 *
 * Planner support function for array_append()
 */
export function array_append_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  let ret: Node = null;
  if (rawreq.type === T_SupportRequestModifyInPlace) {
    // We can optimize in-place appends if the function's array argument
    // is the array being assigned to.  We don't need to worry about array
    // references within the other argument.
    const req: SupportRequestModifyInPlace = rawreq as any as SupportRequestModifyInPlace;
    const arg: Param = list_nth_cell(req.args, 0).ptr_value;
    if (arg !== null && (arg as any as Node).type === T_Param && arg.paramkind === PARAM_EXTERN && arg.paramid === req.paramid) {
      ret = arg as any as Node;
    }
  }
  return ret ?? 0;
}

/**
 * array_prepend :
 *   push an element onto the front of a one-dimensional array
 */
export function array_prepend(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  let eah: ExpandedArrayHeader = null;
  let newelem: Datum = 0;
  let isNull: boolean = false;
  let result: Datum = 0;
  let lb: Arr<number> = null;
  const indx = [0];
  let lb0: number = 0;
  let my_extra: ArrayMetaState = null;
  isNull = fcinfo.args[0].isnull;
  if (isNull) {
    newelem = 0;
  } else {
    newelem = fcinfo.args[0].value;
  }
  eah = fetch_array_arg_replace_nulls(fcinfo, 1);
  if (eah.ndims === 1) {
    // prepend newelem
    lb = eah.lbound;
    lb0 = lb[0];
    if (($n = lb0 - 1) !== (indx[0] = $n | 0)) {
      throw ereport(21, $c, 248, 'array_prepend')(errcode(50331778), errmsg("integer out of range"));
    }
  } else if (eah.ndims === 0) {
    indx[0] = 1;
    lb0 = 1;
  } else {
    throw ereport(21, $c, 258, 'array_prepend')(errcode(130), errmsg("argument must be empty or one-dimensional array"));
  }
  // Perform element insertion
  my_extra = fcinfo.flinfo.fn_extra;
  result = array_set_element(EOHPGetRWDatum(eah), 1, indx, newelem, isNull, -1, my_extra.typlen, my_extra.typbyval, my_extra.typalign);
  // Readjust result's LB to match the input's, as expected for prepend
  if (eah.ndims === 1) {
    // This is ok whether we've deconstructed or not
    eah.lbound[0] = lb0;
  }
  return result;
}

/**
 * array_prepend_support()
 *
 * Planner support function for array_prepend()
 */
export function array_prepend_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  let ret: Node = null;
  if (rawreq.type === T_SupportRequestModifyInPlace) {
    // We can optimize in-place prepends if the function's array argument
    // is the array being assigned to.  We don't need to worry about array
    // references within the other argument.
    const req: SupportRequestModifyInPlace = rawreq as any as SupportRequestModifyInPlace;
    const arg: Param = list_nth_cell(req.args, 1).ptr_value;
    if (arg !== null && (arg as any as Node).type === T_Param && arg.paramkind === PARAM_EXTERN && arg.paramid === req.paramid) {
      ret = arg as any as Node;
    }
  }
  return ret ?? 0;
}

/**
 * array_cat :
 *   concatenate two nD arrays to form an nD array, or
 *   push an (n-1)D array onto the end of an nD array
 */
export function array_cat(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  let v1: ArrayType = null;
  let v2: ArrayType = null;
  let result: ArrayType = null;
  let dims: Arr<number> = null;
  let lbs: Arr<number> = null;
  let ndims: number = 0;
  let nitems: number = 0;
  let ndatabytes: number = 0;
  let nbytes: number = 0;
  let dims1: Arr<number> = null;
  let lbs1: Arr<number> = null;
  let ndims1: number = 0;
  let nitems1: number = 0;
  let ndatabytes1: number = 0;
  let dims2: Arr<number> = null;
  let lbs2: Arr<number> = null;
  let ndims2: number = 0;
  let nitems2: number = 0;
  let ndatabytes2: number = 0;
  let ovfl: boolean = false;
  let i: number = 0;
  let dat1: Ptr = null;
  let dat2: Ptr = null;
  let bitmap1: Ptr = null;
  let bitmap2: Ptr = null;
  let element_type: Oid = 0;
  let element_type1: Oid = 0;
  let element_type2: Oid = 0;
  let dataoffset: number = 0;
  // Concatenating a null array is a no-op, just return the other input
  if (fcinfo.args[0].isnull) {
    if (fcinfo.args[1].isnull) {
      fcinfo.isnull = true;
      return 0;
    }
    result = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
    return result ?? 0;
  }
  if (fcinfo.args[1].isnull) {
    result = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
    return result ?? 0;
  }
  v1 = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  v2 = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  element_type1 = v1.elemtype;
  element_type2 = v2.elemtype;
  // Check we have matching element types
  if (element_type1 !== element_type2) {
    throw ereport(21, $c, 371, 'array_cat')(errcode(67141764), errmsg("cannot concatenate incompatible arrays"), errdetail("Arrays with element types %s and %s are not compatible for concatenation.", format_type_be(element_type1), format_type_be(element_type2)));
  }
  // OK, use it
  element_type = element_type1;
  // We must have one of the following combinations of inputs:
  // 1) one empty array, and one non-empty array
  // 2) both arrays empty
  // 3) two arrays with ndims1 == ndims2
  // 4) ndims1 == ndims2 - 1
  // 5) ndims1 == ndims2 + 1
  ndims1 = v1.ndim;
  ndims2 = v2.ndim;
  // short circuit - if one input array is empty, and the other is not, we
  // return the non-empty one as the result
  //
  // if both are empty, return the first one
  if (ndims1 === 0 && ndims2 > 0) {
    return v2 ?? 0;
  }
  if (ndims2 === 0) {
    return v1 ?? 0;
  }
  // the rest fall under rule 3, 4, or 5
  if (ndims1 !== ndims2 && ndims1 !== ndims2 - 1 && ndims1 !== ndims2 + 1) {
    throw ereport(21, $c, 410, 'array_cat')(errcode(352845954), errmsg("cannot concatenate incompatible arrays"), errdetail("Arrays of %d and %d dimensions are not compatible for concatenation.", ndims1, ndims2));
  }
  // get argument array details
  lbs1 = arrAt(v1.$add(ArrayType.$size + (4 * v1.ndim)), "i32");
  lbs2 = arrAt(v2.$add(ArrayType.$size + (4 * v2.ndim)), "i32");
  dims1 = arrAt(v1.$add(ArrayType.$size), "i32");
  dims2 = arrAt(v2.$add(ArrayType.$size), "i32");
  dat1 = v1.$add(v1.dataoffset !== 0 ? v1.dataoffset : alignDown(ArrayType.$size + 8 * v1.ndim + 7, 8));
  dat2 = v2.$add(v2.dataoffset !== 0 ? v2.dataoffset : alignDown(ArrayType.$size + 8 * v2.ndim + 7, 8));
  bitmap1 = v1.dataoffset !== 0 ? v1.$add(ArrayType.$size + (8 * v1.ndim)) : null;
  bitmap2 = v2.dataoffset !== 0 ? v2.$add(ArrayType.$size + (8 * v2.ndim)) : null;
  nitems1 = ArrayGetNItems(ndims1, dims1);
  nitems2 = ArrayGetNItems(ndims2, dims2);
  ndatabytes1 = VARSIZE(v1) - (v1.dataoffset !== 0 ? v1.dataoffset : alignDown(ArrayType.$size + 8 * v1.ndim + 7, 8)) | 0;
  ndatabytes2 = VARSIZE(v2) - (v2.dataoffset !== 0 ? v2.dataoffset : alignDown(ArrayType.$size + 8 * v2.ndim + 7, 8)) | 0;
  if (ndims1 === ndims2) {
    // resulting array is made up of the elements (possibly arrays
    // themselves) of the input argument arrays
    ndims = ndims1;
    dims = numbers(Int32Array, ndims);
    lbs = numbers(Int32Array, ndims);
    dims[0] = dims1[0] + dims2[0];
    lbs[0] = lbs1[0];
    for (i = 1; i < ndims; i++) {
      if (dims1[i] !== dims2[i] || lbs1[i] !== lbs2[i]) {
        throw ereport(21, $c, 447, 'array_cat')(errcode(352845954), errmsg("cannot concatenate incompatible arrays"), errdetail("Arrays with differing element dimensions are not compatible for concatenation."));
      }
      dims[i] = dims1[i];
      lbs[i] = lbs1[i];
    }
  } else if (ndims1 === ndims2 - 1) {
    // resulting array has the second argument as the outer array, with
    // the first argument inserted at the front of the outer dimension
    ndims = ndims2;
    dims = numbers(Int32Array, ndims);
    lbs = numbers(Int32Array, ndims);
    copyNumbers(dims, 0, dims2, 0, "i32", ndims * 4);
    copyNumbers(lbs, 0, lbs2, 0, "i32", ndims * 4);
    // increment number of elements in outer array
    dims[0] += 1;
    // make sure the added element matches our existing elements
    for (i = 0; i < ndims1; i++) {
      if (dims1[i] !== dims[i + 1] || lbs1[i] !== lbs[i + 1]) {
        throw ereport(21, $c, 476, 'array_cat')(errcode(352845954), errmsg("cannot concatenate incompatible arrays"), errdetail("Arrays with differing dimensions are not compatible for concatenation."));
      }
    }
  } else {
    // (ndims1 == ndims2 + 1)
    //
    // resulting array has the first argument as the outer array, with the
    // second argument appended to the end of the outer dimension
    ndims = ndims1;
    dims = numbers(Int32Array, ndims);
    lbs = numbers(Int32Array, ndims);
    copyNumbers(dims, 0, dims1, 0, "i32", ndims * 4);
    copyNumbers(lbs, 0, lbs1, 0, "i32", ndims * 4);
    // increment number of elements in outer array
    dims[0] += 1;
    // make sure the added element matches our existing elements
    for (i = 0; i < ndims2; i++) {
      if (dims2[i] !== dims[i + 1] || lbs2[i] !== lbs[i + 1]) {
        throw ereport(21, $c, 504, 'array_cat')(errcode(352845954), errmsg("cannot concatenate incompatible arrays"), errdetail("Arrays with differing dimensions are not compatible for concatenation."));
      }
    }
  }
  // Do this mainly for overflow checking
  nitems = ArrayGetNItems(ndims, dims);
  ArrayCheckBounds(ndims, dims, lbs);
  // build the result array
  ovfl = ($n = ndatabytes1 + ndatabytes2) !== (ndatabytes = $n | 0);
  if (ovfl || !(ndatabytes <= 0x3fffffff)) {
    throw ereport(21, $c, 519, 'array_cat')(errcode(261), errmsg("result array is too big"));
  }
  ndatabytes = ndatabytes1 + ndatabytes2;
  if (v1.dataoffset !== 0 || v2.dataoffset !== 0) {
    dataoffset = alignDown(ArrayType.$size + 8 * ndims + Math.trunc((nitems + 7) / 8) + 7, 8) | 0;
    nbytes = ndatabytes + dataoffset;
  } else {
    dataoffset = 0; // marker for no null bitmap
    nbytes = ndatabytes + alignDown(ArrayType.$size + 8 * ndims + 7, 8) | 0;
  }
  result = ArrayType.palloc(nbytes);
  SET_VARSIZE(result, nbytes);
  result.ndim = ndims;
  result.dataoffset = dataoffset;
  result.elemtype = element_type;
  copyNumbers(arrAt(result.$add(ArrayType.$size), "i32"), 0, dims, 0, "i32", ndims * 4);
  copyNumbers(arrAt(result.$add(ArrayType.$size + (4 * result.ndim)), "i32"), 0, lbs, 0, "i32", ndims * 4);
  // data area is arg1 then arg2
  memcpy(result.$add(result.dataoffset !== 0 ? result.dataoffset : alignDown(ArrayType.$size + 8 * result.ndim + 7, 8)), dat1, ndatabytes1);
  memcpy(result.$add((result.dataoffset !== 0 ? result.dataoffset : alignDown(ArrayType.$size + 8 * result.ndim + 7, 8)) + ndatabytes1), dat2, ndatabytes2);
  // handle the null bitmap if needed
  if (result.dataoffset !== 0) {
    array_bitmap_copy(result.dataoffset !== 0 ? result.$add(ArrayType.$size + (8 * result.ndim)) : null, 0, bitmap1, 0, nitems1);
    array_bitmap_copy(result.dataoffset !== 0 ? result.$add(ArrayType.$size + (8 * result.ndim)) : null, nitems1, bitmap2, 0, nitems2);
  }
  return result ?? 0;
}

/** ARRAY_AGG(anynonarray) aggregate function */
export function array_agg_transfn(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1_typeid: Oid = get_fn_expr_argtype(fcinfo.flinfo, 1);
  const aggcontext = [null] as Arr<MemoryContextData>;
  let state_: ArrayBuildState = null;
  let elem: Datum = 0;
  if (arg1_typeid === InvalidOid) {
    throw ereport(21, $c, 570, 'array_agg_transfn')(errcode(50856066), errmsg("could not determine input data type"));
  }
  // Note: we do not need a run-time check about whether arg1_typeid is a
  // valid array element type, because the parser would have verified that
  // while resolving the input/result types of this polymorphic aggregate.
  if (AggCheckCallContext(fcinfo, aggcontext) === 0) {
    // cannot be called directly because of internal-type argument
    throw elog(21, $c, 583, 'array_agg_transfn')("array_agg_transfn called in non-aggregate context");
  }
  if (fcinfo.args[0].isnull) {
    state_ = initArrayResult(arg1_typeid, aggcontext[0], false);
  } else {
    state_ = DatumGetPointer(fcinfo.args[0].value);
  }
  elem = fcinfo.args[1].isnull ? 0 : fcinfo.args[1].value;
  state_ = accumArrayResult(state_, elem, fcinfo.args[1].isnull, arg1_typeid, aggcontext[0]);
  // The transition type for array_agg() is declared to be "internal", which
  // is a pass-by-value type the same size as a pointer.  So we can safely
  // pass the ArrayBuildState pointer through nodeAgg.c's machinations.
  return state_ ?? 0;
}

export function array_agg_combine(fcinfo: FunctionCallInfoBaseData): Datum {
  let state1: ArrayBuildState = null;
  let state2: ArrayBuildState = null;
  const agg_context = [null] as Arr<MemoryContextData>;
  let old_context: MemoryContextData = null;
  if (AggCheckCallContext(fcinfo, agg_context) === 0) {
    throw elog(21, $c, 616, 'array_agg_combine')("aggregate function called in non-aggregate context");
  }
  state1 = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  state2 = fcinfo.args[1].isnull ? null : DatumGetPointer(fcinfo.args[1].value);
  if (state2 === null) {
    // NULL state2 is easy, just return state1, which we know is already
    // in the agg_context
    if (state1 === null) {
      fcinfo.isnull = true;
      return 0;
    }
    return state1 ?? 0;
  }
  if (state1 === null) {
    // We must copy state2's data into the agg_context
    state1 = initArrayResultWithSize(state2.element_type, agg_context[0], false, state2.alen);
    old_context = MemoryContextSwitchTo(agg_context[0]);
    for (let i: number = 0; i < state2.nelems; i++) {
      if (!state2.dnulls[i]) {
        state1.dvalues[i] = datumCopy(state2.dvalues[i], state1.typbyval, state1.typlen);
      } else {
        state1.dvalues[i] = 0;
      }
    }
    MemoryContextSwitchTo(old_context);
    copyAs(state1.dnulls, "bool", state2.dnulls, "bool", 1 * state2.nelems);
    state1.nelems = state2.nelems;
    return state1 ?? 0;
  } else if (state2.nelems > 0) {
    // We only need to combine the two states if state2 has any elements
    const reqsize: number = state1.nelems + state2.nelems;
    const oldContext: MemoryContextData = MemoryContextSwitchTo(state1.mcontext);
    // Enlarge state1 arrays if needed
    if (state1.alen < reqsize) {
      // Use a power of 2 size rather than allocating just reqsize
      state1.alen = pg_nextpower2_32(reqsize >>> 0) | 0;
      state1.dvalues = reallocArr(state1.dvalues, "datum", state1.alen * 8);
      state1.dnulls = reallocArr(state1.dnulls, "bool", state1.alen * 1);
    }
    // Copy in the state2 elements to the end of the state1 arrays
    for (let i: number = 0; i < state2.nelems; i++) {
      if (!state2.dnulls[i]) {
        state1.dvalues[i + state1.nelems] = datumCopy(state2.dvalues[i], state1.typbyval, state1.typlen);
      } else {
        state1.dvalues[i + state1.nelems] = 0;
      }
    }
    copyAs(subArr(state1.dnulls, state1.nelems), "bool", state2.dnulls, "bool", 1 * state2.nelems);
    state1.nelems = reqsize;
    MemoryContextSwitchTo(oldContext);
  }
  return state1 ?? 0;
}

/**
 * array_agg_serialize
 *   Serialize ArrayBuildState into bytea.
 */
export function array_agg_serialize(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: ArrayBuildState = null;
  let result: Ptr = null;
  // cannot be called directly because of internal-type argument
  state_ = DatumGetPointer(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  // element_type. Putting this first is more convenient in deserialization
  pq_sendint32(buf, state_.element_type);
  // nelems -- send first so we know how large to make the dvalues and
  // dnulls array during deserialization.
  pq_sendint64(buf, BigInt.asUintN(64, BigInt(state_.nelems)));
  // alen can be decided during deserialization
  // typlen
  pq_sendint16(buf, state_.typlen & 0xffff);
  // typbyval
  pq_sendbyte(buf, +state_.typbyval);
  // typalign
  pq_sendbyte(buf, state_.typalign & 0xff);
  // dnulls
  pq_sendbytes(buf, typed(state_.dnulls, "bool"), 1 * state_.nelems | 0);
  // dvalues.  By agreement with array_agg_deserialize, when the element
  // type is byval, we just transmit the Datum array as-is, including any
  // null elements.  For by-ref types, we must invoke the element type's
  // send function, and we skip null elements (which is why the nulls flags
  // must be sent first).
  if (state_.typbyval) {
    pq_sendbytes(buf, datumArrayBytes(state_.dvalues, state_.nelems, state_.typlen), 8 * state_.nelems);
  } else {
    let iodata: SerialIOData = null;
    let i: number = 0;
    // Avoid repeat catalog lookups for typsend function
    iodata = fcinfo.flinfo.fn_extra;
    if (iodata === null) {
      const typsend = [0];
      const typisvarlena = [false];
      iodata = new SerialIOData();
      getTypeBinaryOutputInfo(state_.element_type, typsend, typisvarlena);
      fmgr_info_cxt(typsend[0], iodata, fcinfo.flinfo.fn_mcxt);
      fcinfo.flinfo.fn_extra = iodata;
    }
    for (i = 0; i < state_.nelems; i++) {
      let outputbytes: Ptr = null;
      if (state_.dnulls[i]) {
        continue;
      }
      outputbytes = SendFunctionCall(iodata, state_.dvalues[i]);
      pq_sendint32(buf, VARSIZE(outputbytes) - VARHDRSZ >>> 0);
      pq_sendbytes(buf, VARDATA(outputbytes), VARSIZE(outputbytes) - VARHDRSZ | 0);
    }
  }
  result = pq_endtypsend(buf);
  return result ?? 0;
}

export function array_agg_deserialize(fcinfo: FunctionCallInfoBaseData): Datum {
  let sstate: Ptr = null;
  let result: ArrayBuildState = null;
  let element_type: Oid = 0;
  let nelems: bigint = 0n;
  let temp: Ptr = null;
  if (AggCheckCallContext(fcinfo, null) === 0) {
    throw elog(21, $c, 804, 'array_agg_deserialize')("aggregate function called in non-aggregate context");
  }
  sstate = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const buf = new StringInfoData();
  // Initialize a StringInfo so that we can "receive" it using the standard
  // recv-function infrastructure.
  initReadOnlyStringInfo(buf, VARDATA_ANY(sstate), VARSIZE_ANY_EXHDR(sstate) | 0);
  // element_type
  element_type = pq_getmsgint(buf, 4);
  // nelems
  nelems = pq_getmsgint64(buf);
  // Create output ArrayBuildState with the needed number of elements
  result = initArrayResultWithSize(element_type, CurrentMemoryContext, false, Number(BigInt.asIntN(32, nelems)));
  result.nelems = Number(BigInt.asIntN(32, nelems));
  // typlen
  result.typlen = toInt16(pq_getmsgint(buf, 2));
  // typbyval
  result.typbyval = pq_getmsgbyte(buf) !== 0;
  // typalign
  result.typalign = toInt8(pq_getmsgbyte(buf));
  // dnulls
  temp = pq_getmsgbytes(buf, Number(BigInt.asIntN(32, BigInt.asUintN(64, 1n * nelems))));
  copyAs(result.dnulls, "bool", temp, "mem", Number(BigInt.asUintN(64, 1n * nelems)));
  // dvalues --- see comment in array_agg_serialize
  if (result.typbyval) {
    temp = pq_getmsgbytes(buf, Number(BigInt.asIntN(32, BigInt.asUintN(64, 8n * nelems))));
    datumArrayFrom(result.dvalues, temp, Number(nelems), result.typlen);
  } else {
    let iodata: DeserialIOData = null;
    // Avoid repeat catalog lookups for typreceive function
    iodata = fcinfo.flinfo.fn_extra;
    if (iodata === null) {
      const typreceive = [0];
      iodata = new DeserialIOData();
      getTypeBinaryInputInfo(element_type, typreceive, iodata.typioparam$);
      fmgr_info_cxt(typreceive[0], iodata, fcinfo.flinfo.fn_mcxt);
      fcinfo.flinfo.fn_extra = iodata;
    }
    for (let i: number = 0; BigInt(i) < nelems; i++) {
      let itemlen: number = 0;
      if (result.dnulls[i]) {
        result.dvalues[i] = 0;
        continue;
      }
      itemlen = pq_getmsgint(buf, 4) | 0;
      if (itemlen < 0 || itemlen > buf.len - buf.cursor) {
        throw ereport(21, $c, 878, 'array_agg_deserialize')(errcode(50462850), errmsg("insufficient data left in message"));
      }
      const elem_buf = new StringInfoData();
      // Rather than copying data around, we just initialize a
      // StringInfo pointing to the correct portion of the message
      // buffer.
      initReadOnlyStringInfo(elem_buf, buf.data.$add(buf.cursor), itemlen);
      buf.cursor += itemlen;
      // Now call the element's receiveproc
      result.dvalues[i] = ReceiveFunctionCall(iodata, elem_buf, iodata.typioparam, -1);
    }
  }
  pq_getmsgend(buf);
  return result ?? 0;
}

export function array_agg_finalfn(fcinfo: FunctionCallInfoBaseData): Datum {
  let result: Datum = 0;
  let state_: ArrayBuildState = null;
  // cannot be called directly because of internal-type argument
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  if (state_ === null) {
    fcinfo.isnull = true; // returns null iff no input values
    return 0;
  }
  const dims = new Int32Array(1);
  dims[0] = state_.nelems;
  const lbs = new Int32Array(1);
  lbs[0] = 1;
  // Make the result.  We cannot release the ArrayBuildState because
  // sometimes aggregate final functions are re-executed.  Rather, it is
  // nodeAgg.c's responsibility to reset the aggcontext when it's safe to do
  // so.
  result = makeMdArrayResult(state_, 1, dims, lbs, CurrentMemoryContext, false);
  return result;
}

/** ARRAY_AGG(anyarray) aggregate function */
export function array_agg_array_transfn(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1_typeid: Oid = get_fn_expr_argtype(fcinfo.flinfo, 1);
  const aggcontext = [null] as Arr<MemoryContextData>;
  let state_: ArrayBuildStateArr = null;
  if (arg1_typeid === InvalidOid) {
    throw ereport(21, $c, 947, 'array_agg_array_transfn')(errcode(50856066), errmsg("could not determine input data type"));
  }
  // Note: we do not need a run-time check about whether arg1_typeid is a
  // valid array type, because the parser would have verified that while
  // resolving the input/result types of this polymorphic aggregate.
  if (AggCheckCallContext(fcinfo, aggcontext) === 0) {
    // cannot be called directly because of internal-type argument
    throw elog(21, $c, 960, 'array_agg_array_transfn')("array_agg_array_transfn called in non-aggregate context");
  }
  if (fcinfo.args[0].isnull) {
    state_ = initArrayResultArr(arg1_typeid, InvalidOid, aggcontext[0], false);
  } else {
    state_ = DatumGetPointer(fcinfo.args[0].value);
  }
  state_ = accumArrayResultArr(state_, fcinfo.args[1].value, fcinfo.args[1].isnull, arg1_typeid, aggcontext[0]);
  // The transition type for array_agg() is declared to be "internal", which
  // is a pass-by-value type the same size as a pointer.  So we can safely
  // pass the ArrayBuildStateArr pointer through nodeAgg.c's machinations.
  return state_ ?? 0;
}

export function array_agg_array_combine(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  let state1: ArrayBuildStateArr = null;
  let state2: ArrayBuildStateArr = null;
  const agg_context = [null] as Arr<MemoryContextData>;
  let old_context: MemoryContextData = null;
  if (AggCheckCallContext(fcinfo, agg_context) === 0) {
    throw elog(21, $c, 992, 'array_agg_array_combine')("aggregate function called in non-aggregate context");
  }
  state1 = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  state2 = fcinfo.args[1].isnull ? null : DatumGetPointer(fcinfo.args[1].value);
  if (state2 === null) {
    // NULL state2 is easy, just return state1, which we know is already
    // in the agg_context
    if (state1 === null) {
      fcinfo.isnull = true;
      return 0;
    }
    return state1 ?? 0;
  }
  if (state1 === null) {
    // We must copy state2's data into the agg_context
    old_context = MemoryContextSwitchTo(agg_context[0]);
    state1 = initArrayResultArr(state2.array_type, InvalidOid, agg_context[0], false);
    state1.abytes = state2.abytes;
    state1.data = palloc(state1.abytes);
    if (state2.nullbitmap) {
      const size: number = Math.trunc((state2.aitems + 7) / 8);
      state1.nullbitmap = palloc(size);
      memcpy(state1.nullbitmap, state2.nullbitmap, size);
    }
    memcpy(state1.data, state2.data, state2.nbytes);
    state1.nbytes = state2.nbytes;
    state1.aitems = state2.aitems;
    state1.nitems = state2.nitems;
    state1.ndims = state2.ndims;
    copyNumbers(state1.dims, 0, state2.dims, 0, "i32", 24);
    copyNumbers(state1.lbs, 0, state2.lbs, 0, "i32", 24);
    state1.array_type = state2.array_type;
    state1.element_type = state2.element_type;
    MemoryContextSwitchTo(old_context);
    return state1 ?? 0;
  }
  // We only need to combine the two states if state2 has any items
  if (state2.nitems > 0) {
    let oldContext: MemoryContextData = null;
    let reqsize: number = 0;
    let newnitems: number = 0;
    let i: number = 0;
    // Check the states are compatible with each other.  Ensure we use the
    // same error messages that are listed in accumArrayResultArr so that
    // the same error is shown as would have been if we'd not used the
    // combine function for the aggregation.
    if (state1.ndims !== state2.ndims) {
      throw ereport(21, $c, 1057, 'array_agg_array_combine')(errcode(352845954), errmsg("cannot accumulate arrays of different dimensionality"));
    }
    // Check dimensions match ignoring the first dimension.
    for (i = 1; i < state1.ndims; i++) {
      if (state1.dims[i] !== state2.dims[i] || state1.lbs[i] !== state2.lbs[i]) {
        throw ereport(21, $c, 1065, 'array_agg_array_combine')(errcode(352845954), errmsg("cannot accumulate arrays of different dimensionality"));
      }
    }
    // Types should match already.
    // Calculate new sizes, guarding against overflow.
    if (($n = state1.nbytes + state2.nbytes) !== (reqsize = $n | 0) || ($n = state1.nitems + state2.nitems) !== (newnitems = $n | 0) || !(reqsize <= 0x3fffffff)) {
      throw ereport(21, $c, 1078, 'array_agg_array_combine')(errcode(261), errmsg("array size exceeds the maximum allowed (%zu)", 134217727));
    }
    oldContext = MemoryContextSwitchTo(state1.mcontext);
    // If there's not enough space in state1 then we'll need to reallocate
    // more.
    if (state1.abytes < reqsize) {
      // use a power of 2 size rather than allocating just reqsize
      state1.abytes = pg_nextpower2_32(reqsize >>> 0) | 0;
      state1.data = repalloc(state1.data, state1.abytes);
    }
    // Combine the null bitmaps, if present.
    if (state1.nullbitmap !== null || state2.nullbitmap !== null) {
      if (state1.nullbitmap === null) {
        // First input with nulls; we must retrospectively handle any
        // previous inputs by marking all their items non-null.
        state1.aitems = pg_nextpower2_32((256 > newnitems ? 256 : newnitems) >>> 0) | 0;
        state1.nullbitmap = palloc(Math.trunc((state1.aitems + 7) / 8));
        array_bitmap_copy(state1.nullbitmap, 0, null, 0, state1.nitems);
      } else if (newnitems > state1.aitems) {
        state1.aitems = pg_nextpower2_32(newnitems >>> 0) | 0;
        state1.nullbitmap = repalloc(state1.nullbitmap, Math.trunc((state1.aitems + 7) / 8));
      }
      // This will do the right thing if state2->nullbitmap is NULL:
      array_bitmap_copy(state1.nullbitmap, state1.nitems, state2.nullbitmap, 0, state2.nitems);
    }
    // Finally, combine the data and adjust sizes.
    memcpy(state1.data.$add(state1.nbytes), state2.data, state2.nbytes);
    state1.nbytes += state2.nbytes;
    state1.nitems += state2.nitems;
    state1.dims[0] += state2.dims[0];
    // remaining dims already match, per test above
    MemoryContextSwitchTo(oldContext);
  }
  return state1 ?? 0;
}

/**
 * array_agg_array_serialize
 *   Serialize ArrayBuildStateArr into bytea.
 */
export function array_agg_array_serialize(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: ArrayBuildStateArr = null;
  let result: Ptr = null;
  // cannot be called directly because of internal-type argument
  state_ = DatumGetPointer(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  // element_type. Putting this first is more convenient in deserialization
  // so that we can init the new state sooner.
  pq_sendint32(buf, state_.element_type);
  // array_type
  pq_sendint32(buf, state_.array_type);
  // nbytes
  pq_sendint32(buf, state_.nbytes >>> 0);
  // data
  pq_sendbytes(buf, state_.data, state_.nbytes);
  // abytes
  pq_sendint32(buf, state_.abytes >>> 0);
  // aitems
  pq_sendint32(buf, state_.aitems >>> 0);
  // nullbitmap
  if (state_.nullbitmap) {
    pq_sendbytes(buf, state_.nullbitmap, Math.trunc((state_.aitems + 7) / 8));
  }
  // nitems
  pq_sendint32(buf, state_.nitems >>> 0);
  // ndims
  pq_sendint32(buf, state_.ndims >>> 0);
  // dims: XXX should we just send ndims elements?
  pq_sendbytes(buf, typed(state_.dims, "i32"), 24);
  // lbs
  pq_sendbytes(buf, typed(state_.lbs, "i32"), 24);
  result = pq_endtypsend(buf);
  return result ?? 0;
}

export function array_agg_array_deserialize(fcinfo: FunctionCallInfoBaseData): Datum {
  let sstate: Ptr = null;
  let result: ArrayBuildStateArr = null;
  let element_type: Oid = 0;
  let array_type: Oid = 0;
  let nbytes: number = 0;
  let temp: Ptr = null;
  // cannot be called directly because of internal-type argument
  sstate = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const buf = new StringInfoData();
  // Initialize a StringInfo so that we can "receive" it using the standard
  // recv-function infrastructure.
  initReadOnlyStringInfo(buf, VARDATA_ANY(sstate), VARSIZE_ANY_EXHDR(sstate) | 0);
  // element_type
  element_type = pq_getmsgint(buf, 4);
  // array_type
  array_type = pq_getmsgint(buf, 4);
  // nbytes
  nbytes = pq_getmsgint(buf, 4) | 0;
  result = initArrayResultArr(array_type, element_type, CurrentMemoryContext, false);
  result.abytes = 1024;
  while (result.abytes < nbytes) {
    result.abytes = result.abytes * 2;
  }
  result.data = palloc(result.abytes);
  // data
  temp = pq_getmsgbytes(buf, nbytes);
  memcpy(result.data, temp, nbytes);
  result.nbytes = nbytes;
  // abytes
  result.abytes = pq_getmsgint(buf, 4) | 0;
  // aitems: might be 0
  result.aitems = pq_getmsgint(buf, 4) | 0;
  // nullbitmap
  if (result.aitems > 0) {
    const size: number = Math.trunc((result.aitems + 7) / 8);
    result.nullbitmap = palloc(size);
    temp = pq_getmsgbytes(buf, size);
    memcpy(result.nullbitmap, temp, size);
  } else {
    result.nullbitmap = null;
  }
  // nitems
  result.nitems = pq_getmsgint(buf, 4) | 0;
  // ndims
  result.ndims = pq_getmsgint(buf, 4) | 0;
  // dims
  temp = pq_getmsgbytes(buf, 24);
  copyAs(result.dims, "i32", temp, "mem", 24);
  // lbs
  temp = pq_getmsgbytes(buf, 24);
  copyAs(result.lbs, "i32", temp, "mem", 24);
  pq_getmsgend(buf);
  return result ?? 0;
}

export function array_agg_array_finalfn(fcinfo: FunctionCallInfoBaseData): Datum {
  let result: Datum = 0;
  let state_: ArrayBuildStateArr = null;
  // cannot be called directly because of internal-type argument
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  if (state_ === null) {
    fcinfo.isnull = true; // returns null iff no input values
    return 0;
  }
  // Make the result.  We cannot release the ArrayBuildStateArr because
  // sometimes aggregate final functions are re-executed.  Rather, it is
  // nodeAgg.c's responsibility to reset the aggcontext when it's safe to do
  // so.
  result = makeArrayResultArr(state_, CurrentMemoryContext, false);
  return result;
}

/**
 * array_position, array_position_start :
 *     return the offset of a value in an array.
 *
 * IS NOT DISTINCT FROM semantics are used for comparisons.  Return NULL when
 * the value is not found.
 */
export function array_position(fcinfo: FunctionCallInfoBaseData): Datum {
  return array_position_common(fcinfo);
}

export function array_position_start(fcinfo: FunctionCallInfoBaseData): Datum {
  return array_position_common(fcinfo);
}

/**
 * array_position_common
 *   Common code for array_position and array_position_start
 *
 * These are separate wrappers for the sake of opr_sanity regression test.
 * They are not strict so we have to test for null inputs explicitly.
 */
export function array_position_common(fcinfo: FunctionCallInfoBaseData): Datum {
  let array: ArrayType = null;
  const collation: Oid = fcinfo.fncollation;
  let element_type: Oid = 0;
  let searched_element: Datum = 0;
  const value: Datum[] = [0];
  const isnull = [false];
  let position: number = 0;
  let position_min: number = 0;
  let found: boolean = false;
  let typentry: TypeCacheEntry = null;
  let my_extra: ArrayMetaState = null;
  let null_search: boolean = false;
  let array_iterator: ArrayIteratorData = null;
  if (fcinfo.args[0].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  array = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  // We refuse to search for elements in multi-dimensional arrays, since we
  // have no good way to report the element's location in the array.
  if (array.ndim > 1) {
    throw ereport(21, $c, 1362, 'array_position_common')(errcode(1088), errmsg("searching for elements in multidimensional arrays is not supported"));
  }
  // Searching in an empty array is well-defined, though: it always fails
  if (array.ndim < 1) {
    fcinfo.isnull = true;
    return 0;
  }
  if (fcinfo.args[1].isnull) {
    // fast return when the array doesn't have nulls
    if (!array_contains_nulls(array)) {
      fcinfo.isnull = true;
      return 0;
    }
    searched_element = 0;
    null_search = true;
  } else {
    searched_element = fcinfo.args[1].value;
    null_search = false;
  }
  element_type = array.elemtype;
  position = readI32(array.$add(ArrayType.$size + (4 * array.ndim))) - 1;
  // figure out where to start
  if (fcinfo.nargs === 3) {
    if (fcinfo.args[2].isnull) {
      throw ereport(21, $c, 1391, 'array_position_common')(errcode(67108994), errmsg("initial position must not be null"));
    }
    position_min = DatumGetInt32(fcinfo.args[2].value);
  } else {
    position_min = readI32(array.$add(ArrayType.$size + (4 * array.ndim)));
  }
  // We arrange to look up type info for array_create_iterator only once per
  // series of calls, assuming the element type doesn't change underneath
  // us.
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null) {
    fcinfo.flinfo.fn_extra = new ArrayMetaState();
    my_extra = fcinfo.flinfo.fn_extra;
    my_extra.element_type = ~element_type >>> 0;
  }
  if (my_extra.element_type !== element_type) {
    get_typlenbyvalalign(element_type, my_extra.typlen$, my_extra.typbyval$, fieldRef(my_extra, "typalign", "i8"));
    typentry = lookup_type_cache(element_type, TYPECACHE_EQ_OPR_FINFO);
    if (typentry.eq_opr_finfo.fn_oid === 0) {
      throw ereport(21, $c, 1424, 'array_position_common')(errcode(52461700), errmsg("could not identify an equality operator for type %s", format_type_be(element_type)));
    }
    my_extra.element_type = element_type;
    fmgr_info_cxt(typentry.eq_opr_finfo.fn_oid, my_extra.proc, fcinfo.flinfo.fn_mcxt);
  }
  // Examine each array element until we find a match.
  array_iterator = array_create_iterator(array, 0, my_extra);
  while (array_iterate(array_iterator, value, isnull)) {
    position++;
    // skip initial elements if caller requested so
    if (position < position_min) {
      continue;
    }
    // Can't look at the array element's value if it's null; but if we
    // search for null, we have a hit and are done.
    if (isnull[0] || null_search) {
      if (isnull[0] && null_search) {
        found = true;
        break;
      } else {
        continue;
      }
    }
    // not nulls, so run the operator
    if (DatumGetBool(FunctionCall2Coll(my_extra.proc, collation, searched_element, value[0]))) {
      found = true;
      break;
    }
  }
  array_free_iterator(array_iterator);
  // Avoid leaking memory when handed toasted input
  if (!samePtr(array, ArrayType.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(array);
  }
  if (!found) {
    fcinfo.isnull = true;
    return 0;
  }
  return Int32GetDatum(position);
}

/**
 * array_positions :
 *     return an array of positions of a value in an array.
 *
 * IS NOT DISTINCT FROM semantics are used for comparisons.  Returns NULL when
 * the input array is NULL.  When the value is not found in the array, returns
 * an empty array.
 *
 * This is not strict so we have to test for null inputs explicitly.
 */
export function array_positions(fcinfo: FunctionCallInfoBaseData): Datum {
  let array: ArrayType = null;
  const collation: Oid = fcinfo.fncollation;
  let element_type: Oid = 0;
  let searched_element: Datum = 0;
  const value: Datum[] = [0];
  const isnull = [false];
  let position: number = 0;
  let typentry: TypeCacheEntry = null;
  let my_extra: ArrayMetaState = null;
  let null_search: boolean = false;
  let array_iterator: ArrayIteratorData = null;
  let astate: ArrayBuildState = null;
  if (fcinfo.args[0].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  array = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  // We refuse to search for elements in multi-dimensional arrays, since we
  // have no good way to report the element's location in the array.
  if (array.ndim > 1) {
    throw ereport(21, $c, 1516, 'array_positions')(errcode(1088), errmsg("searching for elements in multidimensional arrays is not supported"));
  }
  astate = initArrayResult(INT4OID, CurrentMemoryContext, false);
  // Searching in an empty array is well-defined, though: it always fails
  if (array.ndim < 1) {
    return makeArrayResult(astate, CurrentMemoryContext);
  }
  if (fcinfo.args[1].isnull) {
    // fast return when the array doesn't have nulls
    if (!array_contains_nulls(array)) {
      return makeArrayResult(astate, CurrentMemoryContext);
    }
    searched_element = 0;
    null_search = true;
  } else {
    searched_element = fcinfo.args[1].value;
    null_search = false;
  }
  element_type = array.elemtype;
  position = readI32(array.$add(ArrayType.$size + (4 * array.ndim))) - 1;
  // We arrange to look up type info for array_create_iterator only once per
  // series of calls, assuming the element type doesn't change underneath
  // us.
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null) {
    fcinfo.flinfo.fn_extra = new ArrayMetaState();
    my_extra = fcinfo.flinfo.fn_extra;
    my_extra.element_type = ~element_type >>> 0;
  }
  if (my_extra.element_type !== element_type) {
    get_typlenbyvalalign(element_type, my_extra.typlen$, my_extra.typbyval$, fieldRef(my_extra, "typalign", "i8"));
    typentry = lookup_type_cache(element_type, TYPECACHE_EQ_OPR_FINFO);
    if (typentry.eq_opr_finfo.fn_oid === 0) {
      throw ereport(21, $c, 1567, 'array_positions')(errcode(52461700), errmsg("could not identify an equality operator for type %s", format_type_be(element_type)));
    }
    my_extra.element_type = element_type;
    fmgr_info_cxt(typentry.eq_opr_finfo.fn_oid, my_extra.proc, fcinfo.flinfo.fn_mcxt);
  }
  // Accumulate each array position iff the element matches the given
  // element.
  array_iterator = array_create_iterator(array, 0, my_extra);
  while (array_iterate(array_iterator, value, isnull)) {
    position += 1;
    // Can't look at the array element's value if it's null; but if we
    // search for null, we have a hit.
    if (isnull[0] || null_search) {
      if (isnull[0] && null_search) {
        astate = accumArrayResult(astate, Int32GetDatum(position), false, INT4OID, CurrentMemoryContext);
      }
      continue;
    }
    // not nulls, so run the operator
    if (DatumGetBool(FunctionCall2Coll(my_extra.proc, collation, searched_element, value[0]))) {
      astate = accumArrayResult(astate, Int32GetDatum(position), false, INT4OID, CurrentMemoryContext);
    }
  }
  array_free_iterator(array_iterator);
  // Avoid leaking memory when handed toasted input
  if (!samePtr(array, ArrayType.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(array);
  }
  return makeArrayResult(astate, CurrentMemoryContext);
}

/**
 * array_shuffle_n
 *   Return a copy of array with n randomly chosen items.
 *
 * The number of items must not exceed the size of the first dimension of the
 * array.  We preserve the first dimension's lower bound if keep_lb,
 * else it's set to 1.  Lower-order dimensions are preserved in any case.
 *
 * NOTE: it would be cleaner to look up the elmlen/elmbval/elmalign info
 * from the system catalogs, given only the elmtyp. However, the caller is
 * in a better position to cache this info across multiple calls.
 */
export function array_shuffle_n(array: ArrayType, n: number, keep_lb: boolean, elmtyp: Oid, typentry: TypeCacheEntry): ArrayType {
  let result: ArrayType = null;
  let ndim: number = 0;
  let dims: Arr<number> = null;
  let lbs: Arr<number> = null;
  const nelm = [0];
  let nitem: number = 0;
  let elmlen: number = 0;
  let elmbyval: boolean = false;
  let elmalign: number = 0;
  const elms = [null] as Arr<Arr<Datum>>;
  let ielms$: Arr<Datum> = null, ielms = 0;
  const nuls = [null] as Arr<Arr<boolean>>;
  let inuls$: Arr<boolean> = null, inuls = 0;
  ndim = array.ndim;
  dims = arrAt(array.$add(ArrayType.$size), "i32");
  lbs = arrAt(array.$add(ArrayType.$size + (4 * array.ndim)), "i32");
  elmlen = typentry.typlen;
  elmbyval = typentry.typbyval;
  elmalign = typentry.typalign;
  // If the target array is empty, exit fast
  if (ndim < 1 || dims[0] < 1 || n < 1) {
    return construct_empty_array(elmtyp);
  }
  deconstruct_array(array, elmtyp, elmlen, elmbyval, elmalign, elms, nuls, nelm);
  nitem = dims[0]; // total number of items
  nelm[0] = Math.trunc(nelm[0] / nitem); // number of elements per item // else it's caller error
  // Shuffle array using Fisher-Yates algorithm.  Scan the array and swap
  // current item (nelm datums starting at ielms) with a randomly chosen
  // later item (nelm datums starting at jelms) in each iteration.  We can
  // stop once we've done n iterations; then first n items are the result.
  ielms$ = elms[0], ielms = 0;
  inuls$ = nuls[0], inuls = 0;
  for (let i: number = 0; i < n; i++) {
    const j: number = Number(BigInt.asIntN(32, pg_prng_uint64_range(pg_global_prng_state, BigInt.asUintN(64, BigInt(i)), BigInt.asUintN(64, BigInt(nitem - 1))))) * nelm[0];
    let jelms$: Arr<Datum> = elms[0], jelms = j;
    let jnuls$: Arr<boolean> = nuls[0], jnuls = j;
    // Swap i'th and j'th items; advance ielms/inuls to next item
    for (let k: number = 0; k < nelm[0]; k++) {
      const elm: Datum = ielms$[ielms];
      const nul: boolean = inuls$[inuls];
      ielms$[ielms++] = jelms$[jelms];
      inuls$[inuls++] = jnuls$[jnuls];
      jelms$[jelms++] = elm;
      jnuls$[jnuls++] = nul;
    }
  }
  const rdims = new Int32Array(6);
  // Set up dimensions of the result
  copyNumbers(rdims, 0, dims, 0, "i32", ndim * 4);
  const rlbs = new Int32Array(6);
  copyNumbers(rlbs, 0, lbs, 0, "i32", ndim * 4);
  rdims[0] = n;
  if (!keep_lb) {
    rlbs[0] = 1;
  }
  result = construct_md_array(elms[0], nuls[0], ndim, rdims, rlbs, elmtyp, elmlen, elmbyval, elmalign);
  pfree(elms[0]);
  pfree(nuls[0]);
  return result;
}

/**
 * array_shuffle
 *
 * Returns an array with the same dimensions as the input array, with its
 * first-dimension elements in random order.
 */
export function array_shuffle(fcinfo: FunctionCallInfoBaseData): Datum {
  const array: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let result: ArrayType = null;
  let elmtyp: Oid = 0;
  let typentry: TypeCacheEntry = null;
  // There is no point in shuffling empty arrays or arrays with less than
  // two items.
  if (array.ndim < 1 || readI32(array.$add(ArrayType.$size)) < 2) {
    return array ?? 0;
  }
  elmtyp = array.elemtype;
  typentry = fcinfo.flinfo.fn_extra;
  if (typentry === null || typentry.type_id !== elmtyp) {
    typentry = lookup_type_cache(elmtyp, 0);
    fcinfo.flinfo.fn_extra = typentry;
  }
  result = array_shuffle_n(array, readI32(array.$add(ArrayType.$size)), true, elmtyp, typentry);
  return result ?? 0;
}

/**
 * array_sample
 *
 * Returns an array of n randomly chosen first-dimension elements
 * from the input array.
 */
export function array_sample(fcinfo: FunctionCallInfoBaseData): Datum {
  const array: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  const n: number = DatumGetInt32(fcinfo.args[1].value);
  let result: ArrayType = null;
  let elmtyp: Oid = 0;
  let typentry: TypeCacheEntry = null;
  let nitem: number = 0;
  nitem = array.ndim < 1 ? 0 : readI32(array.$add(ArrayType.$size));
  if (n < 0 || n > nitem) {
    throw ereport(21, $c, 1764, 'array_sample')(errcode(50856066), errmsg("sample size must be between 0 and %d", nitem));
  }
  elmtyp = array.elemtype;
  typentry = fcinfo.flinfo.fn_extra;
  if (typentry === null || typentry.type_id !== elmtyp) {
    typentry = lookup_type_cache(elmtyp, 0);
    fcinfo.flinfo.fn_extra = typentry;
  }
  result = array_shuffle_n(array, n, false, elmtyp, typentry);
  return result ?? 0;
}

/**
 * array_reverse_n
 *   Return a copy of array with reversed items.
 *
 * NOTE: it would be cleaner to look up the elmlen/elmbval/elmalign info
 * from the system catalogs, given only the elmtyp. However, the caller is
 * in a better position to cache this info across multiple calls.
 */
export function array_reverse_n(array: ArrayType, elmtyp: Oid, typentry: TypeCacheEntry): ArrayType {
  let result: ArrayType = null;
  let ndim: number = 0;
  let dims: Arr<number> = null;
  let lbs: Arr<number> = null;
  const nelm = [0];
  let nitem: number = 0;
  let elmlen: number = 0;
  let elmbyval: boolean = false;
  let elmalign: number = 0;
  const elms = [null] as Arr<Arr<Datum>>;
  let ielms$: Arr<Datum> = null, ielms = 0;
  const nuls = [null] as Arr<Arr<boolean>>;
  let inuls$: Arr<boolean> = null, inuls = 0;
  ndim = array.ndim;
  dims = arrAt(array.$add(ArrayType.$size), "i32");
  lbs = arrAt(array.$add(ArrayType.$size + (4 * array.ndim)), "i32");
  elmlen = typentry.typlen;
  elmbyval = typentry.typbyval;
  elmalign = typentry.typalign;
  deconstruct_array(array, elmtyp, elmlen, elmbyval, elmalign, elms, nuls, nelm);
  nitem = dims[0]; // total number of items
  nelm[0] = Math.trunc(nelm[0] / nitem); // number of elements per item
  // Reverse the array
  ielms$ = elms[0], ielms = 0;
  inuls$ = nuls[0], inuls = 0;
  for (let i: number = 0; i < Math.trunc(nitem / 2); i++) {
    const j: number = (nitem - i - 1) * nelm[0];
    let jelms$: Arr<Datum> = elms[0], jelms = j;
    let jnuls$: Arr<boolean> = nuls[0], jnuls = j;
    // Swap i'th and j'th items; advance ielms/inuls to next item
    for (let k: number = 0; k < nelm[0]; k++) {
      const elm: Datum = ielms$[ielms];
      const nul: boolean = inuls$[inuls];
      ielms$[ielms++] = jelms$[jelms];
      inuls$[inuls++] = jnuls$[jnuls];
      jelms$[jelms++] = elm;
      jnuls$[jnuls++] = nul;
    }
  }
  const rdims = new Int32Array(6);
  // Set up dimensions of the result
  copyNumbers(rdims, 0, dims, 0, "i32", ndim * 4);
  const rlbs = new Int32Array(6);
  copyNumbers(rlbs, 0, lbs, 0, "i32", ndim * 4);
  rdims[0] = nitem;
  result = construct_md_array(elms[0], nuls[0], ndim, rdims, rlbs, elmtyp, elmlen, elmbyval, elmalign);
  pfree(elms[0]);
  pfree(nuls[0]);
  return result;
}

/**
 * array_reverse
 *
 * Returns an array with the same dimensions as the input array, with its
 * first-dimension elements in reverse order.
 */
export function array_reverse(fcinfo: FunctionCallInfoBaseData): Datum {
  const array: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let result: ArrayType = null;
  let elmtyp: Oid = 0;
  let typentry: TypeCacheEntry = null;
  // There is no point in reversing empty arrays or arrays with less than
  // two items.
  if (array.ndim < 1 || readI32(array.$add(ArrayType.$size)) < 2) {
    return array ?? 0;
  }
  elmtyp = array.elemtype;
  typentry = fcinfo.flinfo.fn_extra;
  if (typentry === null || typentry.type_id !== elmtyp) {
    typentry = lookup_type_cache(elmtyp, 0);
    fcinfo.flinfo.fn_extra = typentry;
  }
  result = array_reverse_n(array, elmtyp, typentry);
  return result ?? 0;
}

/**
 * array_sort
 *
 * Sorts the first dimension of the array.
 */
export function array_sort_internal(array: ArrayType, descending: boolean, nulls_first: boolean, fcinfo: FunctionCallInfoBaseData): ArrayType {
  let newarray: ArrayType = null;
  const collation: Oid = fcinfo.fncollation;
  let ndim: number = 0;
  let dims: Arr<number> = null;
  let lbs: Arr<number> = null;
  let cache_info: ArraySortCachedInfo = null;
  let elmtyp: Oid = 0;
  let sort_typ: Oid = 0;
  let sort_opr: Oid = 0;
  let tuplesortstate: Tuplesortstate = null;
  let array_iterator: ArrayIteratorData = null;
  const value: Datum[] = [0];
  const isnull = [false];
  let astate: ArrayBuildStateAny = null;
  ndim = array.ndim;
  dims = arrAt(array.$add(ArrayType.$size), "i32");
  lbs = arrAt(array.$add(ArrayType.$size + (4 * array.ndim)), "i32");
  // Quick exit if we don't need to sort
  if (ndim < 1 || dims[0] < 2) {
    return array;
  }
  // Set up cache area if we didn't already
  cache_info = fcinfo.flinfo.fn_extra;
  if (cache_info === null) {
    cache_info = new ArraySortCachedInfo();
    fcinfo.flinfo.fn_extra = cache_info;
  }
  // Fetch and cache required data if we don't have it
  elmtyp = array.elemtype;
  if (elmtyp !== cache_info.element_type) {
    let typentry: TypeCacheEntry = null;
    typentry = lookup_type_cache(elmtyp, TYPECACHE_LT_OPR | TYPECACHE_GT_OPR);
    cache_info.element_type = elmtyp;
    cache_info.typlen = typentry.typlen;
    cache_info.typbyval = typentry.typbyval;
    cache_info.typalign = typentry.typalign;
    cache_info.elem_lt_opr = typentry.lt_opr;
    cache_info.elem_gt_opr = typentry.gt_opr;
    cache_info.array_type = typentry.typarray;
  }
  // Identify the sort operator to use
  if (ndim === 1) {
    // Need to sort the element type
    sort_typ = elmtyp;
    sort_opr = descending ? cache_info.elem_gt_opr : cache_info.elem_lt_opr;
  } else {
    // Otherwise we're sorting arrays
    sort_typ = cache_info.array_type;
    if (sort_typ === 0) {
      throw ereport(21, $c, 1964, 'array_sort_internal')(errcode(67137668), errmsg("could not find array type for data type %s", format_type_be(elmtyp)));
    }
    // We know what operators to use for arrays
    sort_opr = (descending ? ARRAY_GT_OP : ARRAY_LT_OP) >>> 0;
  }
  // Fail if we don't know how to sort.  The error message is chosen to
  // match what array_lt()/array_gt() will say in the multidimensional case.
  if (sort_opr === 0) {
    throw ereport(21, $c, 1977, 'array_sort_internal')(errcode(1088), errmsg("could not identify a comparison function for type %s", format_type_be(elmtyp)));
  }
  // Put the things to be sorted (elements or sub-arrays) into a tuplesort
  tuplesortstate = tuplesort_begin_datum(sort_typ, sort_opr, collation, nulls_first, work_mem, null, TUPLESORT_NONE);
  array_iterator = array_create_iterator(array, ndim - 1, cache_info);
  while (array_iterate(array_iterator, value, isnull)) {
    tuplesort_putdatum(tuplesortstate, value[0], isnull[0]);
  }
  array_free_iterator(array_iterator);
  // Do the sort
  tuplesort_performsort(tuplesortstate);
  // Extract results into a new array
  while (tuplesort_getdatum(tuplesortstate, true, false, value, isnull, null)) {
    astate = accumArrayResultAny(astate, value[0], isnull[0], sort_typ, CurrentMemoryContext);
  }
  tuplesort_end(tuplesortstate);
  newarray = ArrayType.of(pg_detoast_datum(DatumGetPointer(makeArrayResultAny(astate, CurrentMemoryContext, true))));
  // Adjust lower bound to match the input
  arrAt(newarray.$add(ArrayType.$size + (4 * newarray.ndim)), "i32")[0] = lbs[0];
  return newarray;
}

export function array_sort(fcinfo: FunctionCallInfoBaseData): Datum {
  const array: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  return array_sort_internal(array, false, false, fcinfo) ?? 0;
}

export function array_sort_order(fcinfo: FunctionCallInfoBaseData): Datum {
  const array: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  const descending: boolean = DatumGetBool(fcinfo.args[1].value);
  return array_sort_internal(array, descending, descending, fcinfo) ?? 0;
}

export function array_sort_order_nulls_first(fcinfo: FunctionCallInfoBaseData): Datum {
  const array: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  const descending: boolean = DatumGetBool(fcinfo.args[1].value);
  const nulls_first: boolean = DatumGetBool(fcinfo.args[2].value);
  return array_sort_internal(array, descending, nulls_first, fcinfo) ?? 0;
}

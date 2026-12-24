// arrayfuncs.c
//   Support functions for arrays.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/arrayfuncs.c
import { pq_begintypsend, pq_endtypsend, pq_getmsgint, pq_sendbytes } from '../../libpq/pqformat.ts';
import { estimate_expression_value } from '../../optimizer/util/clauses.ts';
import { scanner_isspace } from '../../parser/scansup.ts';
import { DatumGetAnyArrayP, DatumGetExpandedArray, deconstruct_expanded_array, expand_array } from './array_expanded.ts';
import { ArrayCheckBounds, ArrayGetNItems, ArrayGetOffset, mda_get_offset_values, mda_get_prod, mda_get_range, mda_next_tuple } from './arrayutils.ts';
import { datumCopy } from './datum.ts';
import { DatumGetEOHP } from './expandeddatum.ts';
import { format_type_be, format_type_extended } from './format_type.ts';
import { estimate_array_length } from './selfuncs.ts';
import { cstring_to_text } from './varlena.ts';
import { get_array_type, get_element_type, get_type_io_data, get_typlenbyvalalign } from '../cache/lsyscache.ts';
import { lookup_type_cache } from '../cache/typcache.ts';
import { errcode, errdetail, errmsg } from '../error/elog.ts';
import { InputFunctionCallSafe, OutputFunctionCall, ReceiveFunctionCall, SendFunctionCall, fmgr_info, fmgr_info_cxt, get_fn_expr_argtype, pg_detoast_datum, pg_detoast_datum_copy } from '../fmgr/fmgr.ts';
import { end_MultiFuncCall, init_MultiFuncCall, per_MultiFuncCall } from '../fmgr/funcapi.ts';
import { pg_verifymbstr } from '../mb/mbutils.ts';
import { MemoryContextDelete, pstrdup } from '../mmgr/mcxt.ts';
import { appendStringInfoChar, initStringInfo, resetStringInfo } from '../../../common/stringinfo.ts';
import { FirstGenbkiObjectId } from '../../../include/access/transam.ts';
import { typalign_to_alignby } from '../../../include/access/tupmacs.inline.ts';
import { PG_INT32_MAX, PG_INT32_MIN, VARHDRSZ } from '../../../include/c.ts';
import { CHAROID, CSTRINGOID, FLOAT4OID, FLOAT8OID, INT2OID, INT4OID, INT8OID, NAMEOID, OIDOID, RECORDOID, REGTYPEOID, TEXTOID, TIDOID, TYPALIGN_CHAR, TYPALIGN_DOUBLE, TYPALIGN_INT, TYPALIGN_SHORT, XIDOID } from '../../../include/catalog/pg_type_d.ts';
import { ExecEvalExpr } from '../../../include/executor/executor.inline.ts';
import { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { initReadOnlyStringInfo } from '../../../include/lib/stringinfo.inline.ts';
import { pq_sendint32 } from '../../../include/libpq/pqformat.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../../include/nodes/execnodes.ts';
import { is_funcclause } from '../../../include/nodes/nodeFuncs.inline.ts';
import { T_SupportRequestRows } from '../../../include/nodes/nodes.ts';
import { list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { NAMEDATALEN } from '../../../include/pg_config_manual.ts';
import { pg_nextpower2_32 } from '../../../include/port/pg_bitutils.inline.ts';
import { NullableDatum } from '../../../include/postgres.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ERANGE, INT_MAX, _ISdigit } from '../../../include/system.ts';
import { ArrayBuildState, ArrayBuildStateAny, ArrayBuildStateArr, ArrayMetaState, ArrayType, MAXDIM, MaxArraySize } from '../../../include/utils/array.ts';
import { array_iter } from '../../../include/utils/arrayaccess.ts';
import { array_iter_next, array_iter_setup } from '../../../include/utils/arrayaccess.inline.ts';
import { EOHPGetRWDatum } from '../../../include/utils/expandeddatum.inline.ts';
import { F_HASH_RECORD } from '../../../include/utils/fmgroids.ts';
import { IOFunc_input, IOFunc_output, IOFunc_receive, IOFunc_send } from '../../../include/utils/lsyscache.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { TYPECACHE_CMP_PROC_FINFO, TYPECACHE_EQ_OPR_FINFO, TYPECACHE_HASH_EXTENDED_PROC_FINFO, TYPECACHE_HASH_PROC_FINFO, TypeCacheEntry } from '../../../include/utils/typcache.ts';
import { pg_strcasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, addrOf, alignDown, alignPtr, arrAt, bare, byteBox, compareAs, copyAs, copyNumbers, elemAt, fieldBox, fieldRef, fillAs, memOf, memcpy, newArray, newBytes, numbers, offOf, ptrTo, readI32, reallocArr, samePtr, sizeof, subArr, toBytes, typed } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetFloat8, DatumGetInt32, DatumGetInt64, DatumGetObjectId, DatumGetPointer, DatumGetUInt32, DatumGetUInt64, Int32GetDatum, Int64GetDatum, SET_VARSIZE, UInt32GetDatum, UInt64GetDatum, VARATT_IS_EXTERNAL_EXPANDED, VARDATA, VARSIZE, VARSIZE_ANY, callInfo, fetch_att, isExpandedHeader, store_att_byval } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { __ctype_b_loc, errno, set_errno, strcpy, strlen, strncmp, strtol } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, palloc, pfree, repalloc } from '../../../runtime/memory.ts';
import { pg_sprintf } from '../../../runtime/printf.ts';
import type { FmgrInfo } from '../../../include/fmgr.ts';
import type { FuncCallContext } from '../../../include/funcapi.ts';
import type { ExprContext, ExprState, ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { FuncExpr } from '../../../include/nodes/primnodes.ts';
import type { SupportRequestRows } from '../../../include/nodes/supportnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { ArrayMapState, ExpandedArrayHeader } from '../../../include/utils/array.ts';

/** ReadArrayToken return type */

export const ATOK_LEVEL_START: number = 0;
export const ATOK_LEVEL_END: number = 1;
export const ATOK_DELIM: number = 2;
export const ATOK_ELEM: number = 3;
export const ATOK_ELEM_NULL: number = 4;
export const ATOK_ERROR: number = 5;

export type ArrayToken = number;

/** Working state for array_iterate() */
export class ArrayIteratorData extends Struct {
  /** array we're iterating through */
  arr: ArrayType = null;
  /** its null bitmap, if any */
  nullbitmap: Ptr = null;
  /** total number of elements in array */
  nitems: number = 0;
  /** element type's length */
  typlen$v: number = 0;
  typlen$p: Arr<number> = null;
  get typlen(): number { const p = this.typlen$p; return p === null ? this.typlen$v : p[0]; }
  set typlen(v: number) { const p = this.typlen$p; if (p === null) this.typlen$v = v; else p[0] = v; }
  get typlen$(): Arr<number> { return (this.typlen$p ??= fieldBox(this.typlen$v, "i16")); }
  /** element type's byval property */
  typbyval$v: boolean = false;
  typbyval$p: Arr<boolean> = null;
  get typbyval(): boolean { const p = this.typbyval$p; return p === null ? this.typbyval$v : p[0]; }
  set typbyval(v: boolean) { const p = this.typbyval$p; if (p === null) this.typbyval$v = v; else p[0] = v; }
  get typbyval$(): Arr<boolean> { return (this.typbyval$p ??= fieldBox(this.typbyval$v, "bool")); }
  /** element type's align property */
  typalign: number = 0;
  /** typalign mapped to numeric alignment */
  typalignby: number = 0;
  /** slice dimension, or 0 if not slicing */
  slice_ndim: number = 0;
  /** number of elements per slice */
  slice_len: number = 0;
  /** slice dims array */
  slice_dims: Arr<number> = null;
  /** slice lbound array */
  slice_lbound: Arr<number> = null;
  /** workspace of length slice_len */
  slice_values: Arr<Datum> = null;
  /** workspace of length slice_len */
  slice_nulls: Arr<boolean> = null;
  /** our current position in the array */
  data_ptr: Ptr = null;
  /** the item # we're at in the array */
  current_item: number = 0;
  $copy(s: any): void { this.arr = s.arr; this.nullbitmap = s.nullbitmap; this.nitems = s.nitems; this.typlen = s.typlen; this.typbyval = s.typbyval; this.typalign = s.typalign; this.typalignby = s.typalignby; this.slice_ndim = s.slice_ndim; this.slice_len = s.slice_len; this.slice_dims = s.slice_dims; this.slice_lbound = s.slice_lbound; this.slice_values = s.slice_values; this.slice_nulls = s.slice_nulls; this.data_ptr = s.data_ptr; this.current_item = s.current_item; }
  $clear(): void { this.arr = null; this.nullbitmap = null; this.nitems = 0; this.typlen = 0; this.typbyval = false; this.typalign = 0; this.typalignby = 0; this.slice_ndim = 0; this.slice_len = 0; this.slice_dims = null; this.slice_lbound = null; this.slice_values = null; this.slice_nulls = null; this.data_ptr = null; this.current_item = 0; }
  static at(p: ArrayIteratorData, i: number): ArrayIteratorData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["arr", 0, "ptr", 0], ["nullbitmap", 8, "ptr", 0], ["nitems", 16, "i32", 0], ["typlen", 20, "i16", 0], ["typbyval", 22, "bool", 0], ["typalign", 23, "i8", 0], ["typalignby", 24, "u8", 0], ["slice_ndim", 28, "i32", 0], ["slice_len", 32, "i32", 0], ["slice_dims", 40, "ptr", 0], ["slice_lbound", 48, "ptr", 0], ["slice_values", 56, "ptr", 0], ["slice_nulls", 64, "ptr", 0], ["data_ptr", 72, "ptr", 0], ["current_item", 80, "i32", 0]];
}

export class generate_subscripts_fctx extends Struct {
  lower: number = 0;
  upper: number = 0;
  reverse: boolean = false;
  $copy(s: any): void { this.lower = s.lower; this.upper = s.upper; this.reverse = s.reverse; }
  $clear(): void { this.lower = 0; this.upper = 0; this.reverse = false; }
  static at(p: generate_subscripts_fctx, i: number): generate_subscripts_fctx { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["lower", 0, "i32", 0], ["upper", 4, "i32", 0], ["reverse", 8, "bool", 0]];
}

export class array_unnest_fctx extends bare(array_iter) {
  nextelem: number = 0;
  numelems: number = 0;
  constructor() { super(); this.datumptr = null; this.isnullptr = null; this.dataptr = null; this.bitmapptr = null; this.bitmask = 0; this.elmlen = 0; this.elmbyval = false; this.elmalignby = 0; }
  $copy(s: any): void { super.$copy(s); this.nextelem = s.nextelem; this.numelems = s.numelems; }
  $clear(): void { super.$clear(); this.nextelem = 0; this.numelems = 0; }
  static at(p: array_unnest_fctx, i: number): array_unnest_fctx { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["nextelem", 48, "i32", 0], ["numelems", 52, "i32", 0]];
}

/** For error reports. */
const $c = 'arrayfuncs.c';

// GUC parameter
export let Array_nulls: boolean = true;
export function set_Array_nulls(v: boolean): boolean { return (Array_nulls = v); }

// Local definitions

// ReadArrayToken return type

// Working state for array_iterate()

// basic info about the array, set up during array_create_iterator()

// array we're iterating through

// its null bitmap, if any

// total number of elements in array

// element type's length

// element type's byval property

// element type's align property

// typalign mapped to numeric alignment

// information about the requested slice size

// slice dimension, or 0 if not slicing

// number of elements per slice

// slice dims array

// slice lbound array

// workspace of length slice_len

// workspace of length slice_len

// current position information, updated on each iteration

// our current position in the array

// the item # we're at in the array

/**
 * array_in :
 *     converts an array from the external format in "string" to
 *     its internal format.
 *
 * return value :
 *     the internal representation of the input array
 */
export function array_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const string: Ptr = DatumGetCString(fcinfo.args[0].value); // external form
  const element_type: Oid = DatumGetObjectId(fcinfo.args[1].value);
  // type of an array
  // element
  const typmod: number = DatumGetInt32(fcinfo.args[2].value); // typmod for array elements
  const escontext: Node = fcinfo.context;
  let typlen: number = 0;
  let typbyval: boolean = false;
  let typalign: number = 0;
  let typalignby: number = 0;
  let typdelim: number = 0;
  let typioparam: Oid = 0;
  const p = [null] as Arr<Ptr>;
  const nitems = [0];
  const values = [null] as Arr<Arr<Datum>>;
  const nulls = [null] as Arr<Arr<boolean>>;
  let hasnulls: boolean = false;
  let nbytes: number = 0;
  let dataoffset: number = 0;
  let retval: ArrayType = null;
  const ndim = [0];
  let my_extra: ArrayMetaState = null;
  // We arrange to look up info about element type, including its input
  // conversion proc, only once per series of calls, assuming the element
  // type doesn't change underneath us.
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null) {
    fcinfo.flinfo.fn_extra = new ArrayMetaState();
    my_extra = fcinfo.flinfo.fn_extra;
    my_extra.element_type = ~element_type >>> 0;
  }
  if (my_extra.element_type !== element_type) {
    // Get info about element type, including its input conversion proc
    get_type_io_data(element_type, IOFunc_input, my_extra.typlen$, my_extra.typbyval$, fieldRef(my_extra, "typalign", "i8"), fieldRef(my_extra, "typdelim", "i8"), my_extra.typioparam$, my_extra.typiofunc$);
    fmgr_info_cxt(my_extra.typiofunc, my_extra.proc, fcinfo.flinfo.fn_mcxt);
    my_extra.element_type = element_type;
  }
  typlen = my_extra.typlen;
  typbyval = my_extra.typbyval;
  typalign = my_extra.typalign;
  typalignby = typalign_to_alignby(typalign);
  typdelim = my_extra.typdelim;
  typioparam = my_extra.typioparam;
  const dim = new Int32Array(6);
  const lBound = new Int32Array(6);
  // Initialize dim[] and lBound[] for ReadArrayStr, in case there is no
  // explicit dimension info.  (If there is, ReadArrayDimensions will
  // overwrite this.)
  for (let i: number = 0; i < MAXDIM; i++) {
    dim[i] = -1; // indicates "not yet known"
    lBound[i] = 1; // default lower bound
  }
  // Start processing the input string.
  //
  // If the input string starts with dimension info, read and use that.
  // Otherwise, we'll determine the dimensions during ReadArrayStr.
  p[0] = string;
  if (!ReadArrayDimensions(p, ndim, dim, lBound, string, escontext)) {
    return 0;
  }
  if (ndim[0] === 0) {
    // No array dimensions, so next character should be a left brace
    if (p[0].$i8(0) !== 123 /* '{' */) {
      errsave(escontext, $c, 266, 'array_in')?.(errcode(33685634), errmsg("malformed array literal: \"%s\"", string), errdetail("Array value must start with \"{\" or dimension information."));
      return 0;
    }
  } else {
    // If array dimensions are given, expect '=' operator
    if (strncmp(p[0], $("="), strlen($("="))) !== 0) {
      errsave(escontext, $c, 275, 'array_in')?.(errcode(33685634), errmsg("malformed array literal: \"%s\"", string), errdetail("Missing \"%s\" after array dimensions.", "="));
      return 0;
    }
    p[0] = p[0].$add(strlen($("=")));
    // Allow whitespace after it
    while (scanner_isspace(p[0].$i8(0))) {
      p[0] = p[0].$add(1);
    }
    if (p[0].$i8(0) !== 123 /* '{' */) {
      errsave(escontext, $c, 286, 'array_in')?.(errcode(33685634), errmsg("malformed array literal: \"%s\"", string), errdetail("Array contents must start with \"{\"."));
      return 0;
    }
  }
  // Parse the value part, in the curly braces: { ... }
  if (!ReadArrayStr(p, my_extra.proc, typioparam, typmod, typdelim, typlen, typbyval, typalign, ndim, dim, nitems, values, nulls, string, escontext)) {
    return 0;
  }
  // only whitespace is allowed after the closing brace
  while (p[0].$i8(0)) {
    if (!scanner_isspace((p[0] = p[0].$add(1), p[0].$add(-1)).$i8(0))) {
      errsave(escontext, $c, 309, 'array_in')?.(errcode(33685634), errmsg("malformed array literal: \"%s\"", string), errdetail("Junk after closing right brace."));
      return 0;
    }
  }
  // Empty array?
  if (nitems[0] === 0) {
    return construct_empty_array(element_type) ?? 0;
  }
  // Check for nulls, compute total data space needed
  hasnulls = false;
  nbytes = 0;
  for (let i: number = 0; i < nitems[0]; i++) {
    if (nulls[0][i]) {
      hasnulls = true;
    } else {
      // let's just make sure data is not toasted
      if (typlen === -1) {
        values[0][i] = pg_detoast_datum(DatumGetPointer(values[0][i])) ?? 0;
      }
      nbytes = (typlen > 0 ? nbytes + typlen : typlen === -1 ? nbytes + VARSIZE_ANY(DatumGetPointer(values[0][i])) : nbytes + (strlen(DatumGetPointer(values[0][i])) + 1)) | 0;
      nbytes = alignDown(nbytes + (typalignby - 1), typalignby) | 0;
      // check for overflow of total request
      if (!(nbytes <= 0x3fffffff)) {
        errsave(escontext, $c, 337, 'array_in')?.(errcode(261), errmsg("array size exceeds the maximum allowed (%zu)", 0x3fffffff));
        return 0;
      }
    }
  }
  if (hasnulls) {
    dataoffset = alignDown(ArrayType.$size + 8 * ndim[0] + Math.trunc((nitems[0] + 7) / 8) + 7, 8) | 0;
    nbytes += dataoffset;
  } else {
    dataoffset = 0; // marker for no null bitmap
    nbytes = nbytes + alignDown(ArrayType.$size + 8 * ndim[0] + 7, 8) | 0;
  }
  // Construct the final array datum
  retval = ArrayType.palloc(nbytes);
  SET_VARSIZE(retval, nbytes);
  retval.ndim = ndim[0];
  retval.dataoffset = dataoffset;
  // This comes from the array's pg_type.typelem (which points to the base
  // data type's pg_type.oid) and stores system oids in user tables. This
  // oid must be preserved by binary upgrades.
  retval.elemtype = element_type;
  copyNumbers(arrAt(retval.$add(ArrayType.$size), "i32"), 0, dim, 0, "i32", ndim[0] * 4);
  copyNumbers(arrAt(retval.$add(ArrayType.$size + (4 * retval.ndim)), "i32"), 0, lBound, 0, "i32", ndim[0] * 4);
  CopyArrayEls(retval, values[0], nulls[0], nitems[0], typlen, typbyval, typalign, true);
  pfree(values[0]);
  pfree(nulls[0]);
  return retval ?? 0;
}

/**
 * ReadArrayDimensions
 *  parses the array dimensions part of the input and converts the values
 *  to internal format.
 *
 * On entry, *srcptr points to the string to parse. It is advanced to point
 * after whitespace (if any) and dimension info (if any).
 *
 * *ndim_p, dim[], and lBound[] are output variables. They are filled with the
 * number of dimensions (<= MAXDIM), the lengths of each dimension, and the
 * lower subscript bounds, respectively.  If no dimension info appears,
 * *ndim_p will be set to zero, and dim[] and lBound[] are unchanged.
 *
 * 'origStr' is the original input string, used only in error messages.
 * If *escontext points to an ErrorSaveContext, details of any error are
 * reported there.
 *
 * Result:
 * true for success, false for failure (if escontext is provided).
 *
 * Note that dim[] and lBound[] are allocated by the caller, and must have
 * MAXDIM elements.
 */
export function ReadArrayDimensions(srcptr: Arr<Ptr>, ndim_p: Arr<number>, dim: Arr<number>, lBound: Arr<number>, origStr: Ptr, escontext: Node): boolean {
  let $n: number;
  const p = [srcptr[0]];
  let ndim: number = 0;
  // Dimension info takes the form of one or more [n] or [m:n] items.  This
  // loop iterates once per dimension item.
  ndim = 0;
  for (;;) {
    let q: Ptr = null;
    const ub = [0];
    const i = [0];
    // Note: we currently allow whitespace between, but not within,
    // dimension items.
    while (scanner_isspace(p[0].$i8(0))) {
      p[0] = p[0].$add(1);
    }
    if (p[0].$i8(0) !== 91 /* '[' */) {
      break;
    }
    // no more dimension items
    p[0] = p[0].$add(1);
    if (ndim >= MAXDIM) {
      errsave(escontext, $c, 433, 'ReadArrayDimensions')?.(errcode(261), errmsg("number of array dimensions exceeds the maximum allowed (%d)", 6));
      return false;
    }
    q = p[0];
    if (!ReadDimensionInt(p, i, origStr, escontext)) {
      return false;
    }
    if (samePtr(p[0], q)) {
      // no digits?
      errsave(escontext, $c, 442, 'ReadArrayDimensions')?.(errcode(33685634), errmsg("malformed array literal: \"%s\"", origStr), errdetail("\"[\" must introduce explicitly-specified array dimensions."));
      return false;
    }
    if (p[0].$i8(0) === 58 /* ':' */) {
      // [m:n] format
      lBound[ndim] = i[0];
      p[0] = p[0].$add(1);
      q = p[0];
      if (!ReadDimensionInt(p, ub, origStr, escontext)) {
        return false;
      }
      if (samePtr(p[0], q)) {
        // no digits?
        errsave(escontext, $c, 456, 'ReadArrayDimensions')?.(errcode(33685634), errmsg("malformed array literal: \"%s\"", origStr), errdetail("Missing array dimension value."));
        return false;
      }
    } else {
      // [n] format
      lBound[ndim] = 1;
      ub[0] = i[0];
    }
    if (p[0].$i8(0) !== 93 /* ']' */) {
      errsave(escontext, $c, 468, 'ReadArrayDimensions')?.(errcode(33685634), errmsg("malformed array literal: \"%s\"", origStr), errdetail("Missing \"%s\" after array dimensions.", "]"));
      return false;
    }
    p[0] = p[0].$add(1);
    // Note: we could accept ub = lb-1 to represent a zero-length
    // dimension.  However, that would result in an empty array, for which
    // we don't keep any dimension data, so that e.g. [1:0] and [101:100]
    // would be equivalent.  Given the lack of field demand, there seems
    // little point in allowing such cases.
    if (ub[0] < lBound[ndim]) {
      errsave(escontext, $c, 483, 'ReadArrayDimensions')?.(errcode(352845954), errmsg("upper bound cannot be less than lower bound"));
      return false;
    }
    // Upper bound of INT_MAX must be disallowed, cf ArrayCheckBounds()
    if (ub[0] === INT_MAX) {
      errsave(escontext, $c, 489, 'ReadArrayDimensions')?.(errcode(261), errmsg("array upper bound is too large: %d", ub[0]));
      return false;
    }
    // Compute "ub - lBound[ndim] + 1", detecting overflow
    if (($n = ub[0] - lBound[ndim]) !== (ub[0] = $n | 0) || ($n = ub[0] + 1) !== (ub[0] = $n | 0)) {
      errsave(escontext, $c, 496, 'ReadArrayDimensions')?.(errcode(261), errmsg("array size exceeds the maximum allowed (%zu)", 134217727));
      return false;
    }
    dim[ndim] = ub[0];
    ndim++;
  }
  srcptr[0] = p[0];
  ndim_p[0] = ndim;
  return true;
}

/**
 * ReadDimensionInt
 *  parse an integer, for the array dimensions
 *
 * On entry, *srcptr points to the string to parse. It is advanced past the
 * digits of the integer. If there are no digits, returns true and leaves
 * *srcptr unchanged.
 *
 * Result:
 * true for success, false for failure (if escontext is provided).
 *  On success, the parsed integer is returned in *result.
 */
export function ReadDimensionInt(srcptr: Arr<Ptr>, result: Arr<number>, origStr: Ptr, escontext: Node): boolean {
  const p: Ptr = srcptr[0];
  let l: number = 0;
  // don't accept leading whitespace
  if ((__ctype_b_loc()[0][p.$m.i8[p.$o] & 0xff] & _ISdigit) === 0 && p.$m.i8[p.$o] !== 45 /* '-' */ && p.$m.i8[p.$o] !== 43 /* '+' */) {
    result[0] = 0;
    return true;
  }
  set_errno(0);
  l = strtol(p, srcptr, 10);
  if (errno === ERANGE || l > PG_INT32_MAX || l < PG_INT32_MIN) {
    errsave(escontext, $c, 540, 'ReadDimensionInt')?.(errcode(261), errmsg("array bound is out of integer range"));
    return false;
  }
  result[0] = l | 0;
  return true;
}

/**
 * ReadArrayStr :
 *  parses the array string pointed to by *srcptr and converts the values
 *  to internal format.  Determines the array dimensions as it goes.
 *
 * On entry, *srcptr points to the string to parse (it must point to a '{').
 * On successful return, it is advanced to point past the closing '}'.
 *
 * If dimensions were specified explicitly, they are passed in *ndim_p and
 * dim[].  This function will check that the array values match the specified
 * dimensions.  If dimensions were not given, caller must pass *ndim_p == 0
 * and initialize all elements of dim[] to -1.  Then this function will
 * deduce the dimensions from the structure of the input and store them in
 * *ndim_p and the dim[] array.
 *
 * Element type information:
 * inputproc: type-specific input procedure for element datatype.
 * typioparam, typmod: auxiliary values to pass to inputproc.
 * typdelim: the value delimiter (type-specific).
 * typlen, typbyval, typalign: storage parameters of element datatype.
 *
 * Outputs:
 *  *ndim_p, dim: dimensions deduced from the input structure.
 *  *nitems_p: total number of elements.
 * *values_p[]: palloc'd array, filled with converted data values.
 * *nulls_p[]: palloc'd array, filled with is-null markers.
 *
 * 'origStr' is the original input string, used only in error messages.
 * If *escontext points to an ErrorSaveContext, details of any error are
 * reported there.
 *
 * Result:
 * true for success, false for failure (if escontext is provided).
 */
export function ReadArrayStr(srcptr: Arr<Ptr>, inputproc: FmgrInfo, typioparam: Oid, typmod: number, typdelim: number, typlen: number, typbyval: boolean, typalign: number, ndim_p: Arr<number>, dim: Arr<number>, nitems_p: Arr<number>, values_p: Arr<Arr<Datum>>, nulls_p: Arr<Arr<boolean>>, origStr: Ptr, escontext: Node): boolean {
  let ndim: number = 0;
  let dimensions_specified: boolean = false;
  let maxitems: number = 0;
  let values: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  let elembuf: StringInfoData;
  let nest_level: number = 0;
  let nitems: number = 0;
  let ndim_frozen: boolean = false;
  let expect_delim: boolean = false;
  let nelems: Arr<number>;
  dimension_error: {
    ndim = ndim_p[0];
    dimensions_specified = ndim !== 0;
    elembuf = new StringInfoData();
    nelems = new Int32Array(6);
    // Allocate some starting output workspace; we'll enlarge as needed
    maxitems = 16;
    values = newArray<Datum>(maxitems, 0);
    nulls = newArray(maxitems, false);
    // Allocate workspace to hold (string representation of) one element
    initStringInfo(elembuf);
    // Loop below assumes first token is ATOK_LEVEL_START
    // Parse tokens until we reach the matching right brace
    nest_level = 0;
    nitems = 0;
    ndim_frozen = dimensions_specified;
    expect_delim = false;
    do {
      let tok: number = 0;
      tok = ReadArrayToken(srcptr, elembuf, typdelim, origStr, escontext);
      switch (tok) {
        case ATOK_LEVEL_START:
          // Can't write left brace where delim is expected
          if (expect_delim) {
            errsave(escontext, $c, 638, 'ReadArrayStr')?.(errcode(33685634), errmsg("malformed array literal: \"%s\"", origStr), errdetail("Unexpected \"%c\" character.", 123 /* '{' */));
            return false;
          }
          // Initialize element counting in the new level
          if (nest_level >= MAXDIM) {
            errsave(escontext, $c, 645, 'ReadArrayStr')?.(errcode(261), errmsg("number of array dimensions exceeds the maximum allowed (%d)", 6));
            return false;
          }
          nelems[nest_level] = 0;
          nest_level++;
          if (nest_level > ndim) {
            // Can't increase ndim once it's frozen
            if (ndim_frozen) {
              break dimension_error;
            }
            ndim = nest_level;
          }
          break;
        case ATOK_LEVEL_END:
          // Can't get here with nest_level == 0
          // We allow a right brace to terminate an empty sub-array,
          // otherwise it must occur where we expect a delimiter.
          if (nelems[nest_level - 1] > 0 && !expect_delim) {
            errsave(escontext, $c, 670, 'ReadArrayStr')?.(errcode(33685634), errmsg("malformed array literal: \"%s\"", origStr), errdetail("Unexpected \"%c\" character.", 125 /* '}' */));
            return false;
          }
          nest_level--;
          // Nested sub-arrays count as elements of outer level
          if (nest_level > 0) {
            nelems[nest_level - 1]++;
          }
          // Note: if we had dimensionality info, then dim[nest_level]
          // is initially non-negative, and we'll check each sub-array's
          // length against that.
          if (dim[nest_level] < 0) {
            // Save length of first sub-array of this level
            dim[nest_level] = nelems[nest_level];
          } else if (nelems[nest_level] !== dim[nest_level]) {
            // Subsequent sub-arrays must have same length
            break dimension_error;
          }
          // Must have a delim or another right brace following, unless
          // we have reached nest_level 0, where this won't matter.
          expect_delim = true;
          break;
        case ATOK_DELIM:
          if (!expect_delim) {
            errsave(escontext, $c, 705, 'ReadArrayStr')?.(errcode(33685634), errmsg("malformed array literal: \"%s\"", origStr), errdetail("Unexpected \"%c\" character.", typdelim));
            return false;
          }
          expect_delim = false;
          break;
        case ATOK_ELEM:
        case ATOK_ELEM_NULL:
          // Can't get here with nest_level == 0
          // Disallow consecutive ELEM tokens
          if (expect_delim) {
            errsave(escontext, $c, 720, 'ReadArrayStr')?.(errcode(33685634), errmsg("malformed array literal: \"%s\"", origStr), errdetail("Unexpected array element."));
            return false;
          }
          // Enlarge the values/nulls arrays if needed
          if (nitems >= maxitems) {
            if (maxitems >= MaxArraySize) {
              errsave(escontext, $c, 729, 'ReadArrayStr')?.(errcode(261), errmsg("array size exceeds the maximum allowed (%zu)", 134217727));
              return false;
            }
            maxitems = (maxitems * 2 < 134217727 ? maxitems * 2 : 134217727) | 0;
            values = reallocArr(values, "datum", 8 * maxitems);
            nulls = reallocArr(nulls, "bool", 1 * maxitems);
          }
          // Read the element's value, or check that NULL is allowed
          if (!InputFunctionCallSafe(inputproc, tok === ATOK_ELEM_NULL ? null : elembuf.data, typioparam, typmod, escontext, subArr(values, nitems))) {
            return false;
          }
          nulls[nitems] = tok === ATOK_ELEM_NULL;
          nitems++;
          // Once we have found an element, the number of dimensions can
          // no longer increase, and subsequent elements must all be at
          // the same nesting depth.
          ndim_frozen = true;
          if (nest_level !== ndim) {
            break dimension_error;
          }
          // Count the new element
          nelems[nest_level - 1]++;
          // Must have a delim or a right brace following
          expect_delim = true;
          break;
        case ATOK_ERROR:
          return false;
      }
    } while (nest_level > 0);
    // Clean up and return results
    pfree(elembuf.data);
    ndim_p[0] = ndim;
    nitems_p[0] = nitems;
    values_p[0] = values;
    nulls_p[0] = nulls;
    return true;
  }
  if (dimensions_specified) {
    errsave(escontext, $c, 779, 'ReadArrayStr')?.(errcode(33685634), errmsg("malformed array literal: \"%s\"", origStr), errdetail("Specified array dimensions do not match array contents."));
    return false;
  } else {
    errsave(escontext, $c, 784, 'ReadArrayStr')?.(errcode(33685634), errmsg("malformed array literal: \"%s\"", origStr), errdetail("Multidimensional arrays must have sub-arrays with matching dimensions."));
    return false;
  }
}

/**
 * ReadArrayToken
 *  read one token from an array value string
 *
 * Starts scanning from *srcptr.  On non-error return, *srcptr is
 * advanced past the token.
 *
 * If the token is ATOK_ELEM, the de-escaped string is returned in elembuf.
 */
export function ReadArrayToken(srcptr: Arr<Ptr>, elembuf: StringInfoData, typdelim: number, origStr: Ptr, escontext: Node): number {
  let $tmp: Ptr;
  let p$: Mem = null, p = 0;
  let dstlen: number = 0;
  let has_escapes: boolean = false;
  ending_error: {
    unquoted_element: {
      quoted_element: {
        p$ = memOf($tmp = srcptr[0]), p = offOf($tmp);
        resetStringInfo(elembuf);
        // Identify token type.  Loop advances over leading whitespace.
        for (;;) {
          switch (p$.i8[p]) {
            case 0 /* \x0 */:
              break ending_error;
            case 123 /* '{' */:
              srcptr[0] = ptrTo(p$, p + 1);
              return ATOK_LEVEL_START;
            case 125 /* '}' */:
              srcptr[0] = ptrTo(p$, p + 1);
              return ATOK_LEVEL_END;
            case 34 /* '"' */:
              p++;
              break quoted_element;
            default:
              if (p$.i8[p] === typdelim) {
                srcptr[0] = ptrTo(p$, p + 1);
                return ATOK_DELIM;
              }
              if (scanner_isspace(p$.i8[p])) {
                p++;
                continue;
              }
              break unquoted_element;
          }
        }
      }
      for (;;) {
        switch (p$.i8[p]) {
          case 0 /* \x0 */:
            break ending_error;
          case 92 /* '\' */:
            // Skip backslash, copy next character as-is.
            p++;
            if (p$.i8[p] === 0 /* \x0 */) {
              break ending_error;
            }
            appendStringInfoChar(elembuf, p$.i8[p++]);
            break;
          case 34 /* '"' */:
            // If next non-whitespace isn't typdelim or a brace, complain
            // about incorrect quoting.  While we could leave such cases
            // to be detected as incorrect token sequences, the resulting
            // message wouldn't be as helpful.  (We could also give the
            // incorrect-quoting error when next is '{', but treating that
            // as a token sequence error seems better.)
            while (p$.i8[++p] !== 0 /* \x0 */) {
              if (p$.i8[p] === typdelim || p$.i8[p] === 125 /* '}' */ || p$.i8[p] === 123 /* '{' */) {
                srcptr[0] = ptrTo(p$, p);
                return ATOK_ELEM;
              }
              if (!scanner_isspace(p$.i8[p])) {
                errsave(escontext, $c, 872, 'ReadArrayToken')?.(errcode(33685634), errmsg("malformed array literal: \"%s\"", origStr), errdetail("Incorrectly quoted array element."));
                return ATOK_ERROR;
              }
            }
            break ending_error;
          default:
            appendStringInfoChar(elembuf, p$.i8[p++]);
            break;
        }
      }
    }
    // We don't include trailing whitespace in the result.  dstlen tracks how
    // much of the output string is known to not be trailing whitespace.
    dstlen = 0;
    has_escapes = false;
    for (;;) {
      switch (p$.i8[p]) {
        case 0 /* \x0 */:
          break ending_error;
        case 123 /* '{' */:
          errsave(escontext, $c, 899, 'ReadArrayToken')?.(errcode(33685634), errmsg("malformed array literal: \"%s\"", origStr), errdetail("Unexpected \"%c\" character.", 123 /* '{' */));
          return ATOK_ERROR;
        case 34 /* '"' */:
          // Must double-quote all or none of an element.
          errsave(escontext, $c, 906, 'ReadArrayToken')?.(errcode(33685634), errmsg("malformed array literal: \"%s\"", origStr), errdetail("Incorrectly quoted array element."));
          return ATOK_ERROR;
        case 92 /* '\' */:
          // Skip backslash, copy next character as-is.
          p++;
          if (p$.i8[p] === 0 /* \x0 */) {
            break ending_error;
          }
          appendStringInfoChar(elembuf, p$.i8[p++]);
          dstlen = elembuf.len; // treat it as non-whitespace
          has_escapes = true;
          break;
        default:
          // End of elem?
          if (p$.i8[p] === typdelim || p$.i8[p] === 125 /* '}' */) {
            // hack: truncate the output string to dstlen
            elembuf.data.$put(dstlen, 0 /* \x0 */);
            elembuf.len = dstlen;
            srcptr[0] = ptrTo(p$, p);
            // Check if it's unquoted "NULL"
            if (Array_nulls && !has_escapes && pg_strcasecmp(elembuf.data, $("NULL")) === 0) {
              return ATOK_ELEM_NULL;
            } else {
              return ATOK_ELEM;
            }
          }
          appendStringInfoChar(elembuf, p$.i8[p]);
          if (!scanner_isspace(p$.i8[p])) {
            dstlen = elembuf.len;
          }
          p++;
          break;
      }
    }
  }
  errsave(escontext, $c, 943, 'ReadArrayToken')?.(errcode(33685634), errmsg("malformed array literal: \"%s\"", origStr), errdetail("Unexpected end of input."));
  return ATOK_ERROR;
}

/**
 * Copy data into an array object from a temporary array of Datums.
 *
 * array: array object (with header fields already filled in)
 * values: array of Datums to be copied
 * nulls: array of is-null flags (can be NULL if no nulls)
 * nitems: number of Datums to be copied
 * typbyval, typlen, typalign: info about element datatype
 * freedata: if true and element type is pass-by-ref, pfree data values
 * referenced by Datums after copying them.
 *
 * If the input data is of varlena type, the caller must have ensured that
 * the values are not toasted.  (Doing it here doesn't work since the
 * caller has already allocated space for the array...)
 */
export function CopyArrayEls(array: ArrayType, values: Arr<Datum>, nulls: Arr<boolean>, nitems: number, typlen: number, typbyval: boolean, typalign: number, freedata: boolean): void {
  let $tmp: Ptr;
  let p$: Mem = memOf($tmp = array.$add(array.dataoffset !== 0 ? array.dataoffset : alignDown(ArrayType.$size + 8 * array.ndim + 7, 8))), p = offOf($tmp);
  let bitmap$: Mem = memOf($tmp = array.dataoffset !== 0 ? array.$add(ArrayType.$size + (8 * array.ndim)) : null), bitmap = offOf($tmp);
  let bitval: number = 0;
  let bitmask: number = 1;
  const typalignby: number = typalign_to_alignby(typalign);
  let i: number = 0;
  if (typbyval) {
    freedata = false;
  }
  for (i = 0; i < nitems; i++) {
    if (nulls !== null && nulls[i]) {
      if (bitmap$ === null) { // shouldn't happen
        throw elog(21, $c, 989, 'CopyArrayEls')("null array element where not supported");
      }
      // bitmap bit stays 0
    } else {
      bitval |= bitmask;
      p += ArrayCastAndSet(values[i], typlen, typbyval, typalignby, ptrTo(p$, p));
      if (freedata) {
        pfree(DatumGetPointer(values[i]));
      }
    }
    if (bitmap$ !== null) {
      bitmask <<= 1;
      if (bitmask === 0x100) {
        bitmap$.u8[bitmap++] = bitval & 0xff;
        bitval = 0;
        bitmask = 1;
      }
    }
  }
  if (bitmap$ !== null && bitmask !== 1) {
    bitmap$.u8[bitmap] = bitval & 0xff;
  }
}

/**
 * array_out :
 *      takes the internal representation of an array and returns a string
 *     containing the array in its external format.
 */
export function array_out(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const v: any = DatumGetAnyArrayP(fcinfo.args[0].value);
  const element_type: Oid = isExpandedHeader(v) ? v.element_type : ArrayType.of(v).elemtype;
  let typlen: number = 0;
  let typbyval: boolean = false;
  let typalign: number = 0;
  let typdelim: number = 0;
  let p$: Mem = null, p = 0;
  let tmp$: Mem = null, tmp = 0;
  let retval: Ptr = null;
  let values: Arr<Ptr> = null;
  // 33 per dim since we assume 15 digits per number + ':' +'[]'
  //
  // +2 allows for assignment operator + trailing null
  let needquotes: Arr<boolean> = null;
  let needdims: boolean = false;
  let overall_length: number = 0;
  let nitems: number = 0;
  let i: number = 0;
  let j: number = 0;
  let k: number = 0;
  let ndim: number = 0;
  let dims: Arr<number> = null;
  let lb: Arr<number> = null;
  let my_extra: ArrayMetaState = null;
  // We arrange to look up info about element type, including its output
  // conversion proc, only once per series of calls, assuming the element
  // type doesn't change underneath us.
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null) {
    fcinfo.flinfo.fn_extra = new ArrayMetaState();
    my_extra = fcinfo.flinfo.fn_extra;
    my_extra.element_type = ~element_type >>> 0;
  }
  if (my_extra.element_type !== element_type) {
    // Get info about element type, including its output conversion proc
    get_type_io_data(element_type, IOFunc_output, my_extra.typlen$, my_extra.typbyval$, fieldRef(my_extra, "typalign", "i8"), fieldRef(my_extra, "typdelim", "i8"), my_extra.typioparam$, my_extra.typiofunc$);
    fmgr_info_cxt(my_extra.typiofunc, my_extra.proc, fcinfo.flinfo.fn_mcxt);
    my_extra.element_type = element_type;
  }
  typlen = my_extra.typlen;
  typbyval = my_extra.typbyval;
  typalign = my_extra.typalign;
  typdelim = my_extra.typdelim;
  ndim = isExpandedHeader(v) ? v.ndims : ArrayType.of(v).ndim;
  dims = isExpandedHeader(v) ? v.dims : arrAt(ArrayType.of(v).$add(ArrayType.$size), "i32");
  lb = isExpandedHeader(v) ? v.lbound : arrAt(ArrayType.of(v).$add(ArrayType.$size + (4 * ArrayType.of(v).ndim)), "i32");
  nitems = ArrayGetNItems(ndim, dims);
  if (nitems === 0) {
    retval = pstrdup($("{}"));
    return CStringGetDatum(retval);
  }
  // we will need to add explicit dimensions if any dimension has a lower
  // bound other than one
  for (i = 0; i < ndim; i++) {
    if (lb[i] !== 1) {
      needdims = true;
      break;
    }
  }
  // Convert all values to string form, count total space needed (including
  // any overhead such as escaping backslashes), and detect whether each
  // item needs double quotes.
  values = newArray(nitems, null);
  needquotes = newArray(nitems, false);
  overall_length = 0;
  const iter = new array_iter();
  array_iter_setup(iter, v, typlen, typbyval, typalign);
  for (i = 0; i < nitems; i++) {
    let itemvalue: Datum = 0;
    const isnull = [false];
    let needquote: boolean = false;
    // Get source element, checking for NULL
    itemvalue = array_iter_next(iter, isnull, i);
    if (isnull[0]) {
      values[i] = pstrdup($("NULL"));
      overall_length += 4;
      needquote = false;
    } else {
      values[i] = OutputFunctionCall(my_extra.proc, itemvalue);
      // count data plus backslashes; detect chars needing quotes
      if (values[i].$i8(0) === 0 /* \x0 */) {
        needquote = true; // force quotes for empty string
      } else if (pg_strcasecmp(values[i], $("NULL")) === 0) {
        needquote = true; // force quotes for literal NULL
      } else {
        needquote = false;
      }
      for (tmp$ = memOf($tmp = values[i]), tmp = offOf($tmp); tmp$.i8[tmp] !== 0 /* \x0 */; ptrTo(tmp$, tmp++)) {
        const ch: number = tmp$.i8[tmp];
        overall_length += 1;
        if (ch === 34 /* '"' */ || ch === 92 /* '\' */) {
          needquote = true;
          overall_length += 1;
        } else if (ch === 123 /* '{' */ || ch === 125 /* '}' */ || ch === typdelim || scanner_isspace(ch)) {
          needquote = true;
        }
      }
    }
    needquotes[i] = needquote;
    // Count the pair of double quotes, if needed
    if (needquote) {
      overall_length += 2;
    }
    // and the comma (or other typdelim delimiter)
    overall_length += 1;
  }
  // The very last array element doesn't have a typdelim delimiter after it,
  // but that's OK; that space is needed for the trailing '\0'.
  //
  // Now count total number of curly brace pairs in output string.
  for (i = j = 0, k = 1; i < ndim; i++) {
    j += k, k = k * dims[i];
  }
  overall_length += 2 * j;
  const dims_str = newBytes(200);
  // Format explicit dimensions if required
  dims_str.$m.i8[dims_str.$o] = 0 /* \x0 */;
  if (needdims) {
    let ptr$: Mem = memOf(dims_str), ptr = offOf(dims_str);
    for (i = 0; i < ndim; i++) {
      pg_sprintf(ptrTo(ptr$, ptr), "[%d:%d]", lb[i], lb[i] + dims[i] - 1);
      ptr += strlen(ptrTo(ptr$, ptr));
    }
    ptr$.i8[ptr++] = $("=").$i8(0);
    ptr$.i8[ptr] = 0 /* \x0 */;
    overall_length += ptr - dims_str.$o;
  }
  // Now construct the output string
  retval = palloc(overall_length);
  p$ = memOf(retval), p = offOf(retval);
  if (needdims) {
    strcpy(ptrTo(p$, p), dims_str), p += strlen(ptrTo(p$, p));
  }
  p$.i8[p++] = 123 /* '{' */, p$.i8[p] = 0 /* \x0 */;
  const indx = [0, 0, 0, 0, 0, 0];
  for (i = 0; i < ndim; i++) {
    indx[i] = 0;
  }
  j = 0;
  k = 0;
  do {
    for (i = j; i < ndim - 1; i++) {
      p$.i8[p++] = 123 /* '{' */, p$.i8[p] = 0 /* \x0 */;
    }
    if (needquotes[k]) {
      p$.i8[p++] = 34 /* '"' */, p$.i8[p] = 0 /* \x0 */;
      for (tmp$ = memOf($tmp = values[k]), tmp = offOf($tmp); tmp$.i8[tmp]; ptrTo(tmp$, tmp++)) {
        const ch: number = tmp$.i8[tmp];
        if (ch === 34 /* '"' */ || ch === 92 /* '\' */) {
          p$.i8[p++] = 92 /* '\' */;
        }
        p$.i8[p++] = ch;
      }
      p$.i8[p] = 0 /* \x0 */;
      p$.i8[p++] = 34 /* '"' */, p$.i8[p] = 0 /* \x0 */;
    } else {
      strcpy(ptrTo(p$, p), values[k]), p += strlen(ptrTo(p$, p));
    }
    pfree(values[k++]);
    for (i = ndim - 1; i >= 0; i--) {
      if (++indx[i] < dims[i]) {
        p$.i8[p++] = typdelim, p$.i8[p] = 0 /* \x0 */;
        break;
      } else {
        indx[i] = 0;
        p$.i8[p++] = 125 /* '}' */, p$.i8[p] = 0 /* \x0 */;
      }
    }
    j = i;
  } while (j !== -1);
  // Assert that we calculated the string length accurately
  pfree(values);
  pfree(typed(needquotes, "bool"));
  return CStringGetDatum(retval);
}

/**
 * array_recv :
 *     converts an array from the external binary format to
 *     its internal format.
 *
 * return value :
 *     the internal representation of the input array
 */
export function array_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  const spec_element_type: Oid = DatumGetObjectId(fcinfo.args[1].value);
  // type of an array
  // element
  const typmod: number = DatumGetInt32(fcinfo.args[2].value); // typmod for array elements
  let element_type: Oid = 0;
  let typlen: number = 0;
  let typbyval: boolean = false;
  let typalign: number = 0;
  let typioparam: Oid = 0;
  let i: number = 0;
  let nitems: number = 0;
  let dataPtr: Arr<Datum> = null;
  let nullsPtr: Arr<boolean> = null;
  const hasnulls = [false];
  const nbytes = [0];
  let dataoffset: number = 0;
  let retval: ArrayType = null;
  let ndim: number = 0;
  let flags: number = 0;
  let my_extra: ArrayMetaState = null;
  // Get the array header information
  ndim = pq_getmsgint(buf, 4) | 0;
  if (ndim < 0) {
    // we do allow zero-dimension arrays
    throw ereport(21, $c, 1303, 'array_recv')(errcode(50462850), errmsg("invalid number of dimensions: %d", ndim));
  }
  if (ndim > MAXDIM) {
    throw ereport(21, $c, 1307, 'array_recv')(errcode(261), errmsg("number of array dimensions (%d) exceeds the maximum allowed (%d)", ndim, 6));
  }
  flags = pq_getmsgint(buf, 4) | 0;
  if (flags !== 0 && flags !== 1) {
    throw ereport(21, $c, 1314, 'array_recv')(errcode(50462850), errmsg("invalid array flags"));
  }
  // Check element type recorded in the data
  element_type = pq_getmsgint(buf, 4);
  // From a security standpoint, it doesn't matter whether the input's
  // element type matches what we expect: the element type's receive
  // function has to be robust enough to cope with invalid data.  However,
  // from a user-friendliness standpoint, it's nicer to complain about type
  // mismatches than to throw "improper binary format" errors.  But there's
  // a problem: only built-in types have OIDs that are stable enough to
  // believe that a mismatch is a real issue.  So complain only if both OIDs
  // are in the built-in range.  Otherwise, carry on with the element type
  // we "should" be getting.
  if (element_type !== spec_element_type) {
    if (element_type < FirstGenbkiObjectId && spec_element_type < FirstGenbkiObjectId) {
      throw ereport(21, $c, 1336, 'array_recv')(errcode(67141764), errmsg("binary data has array element type %u (%s) instead of expected %u (%s)", element_type, format_type_extended(element_type, -1, 0x2), spec_element_type, format_type_extended(spec_element_type, -1, 0x2)));
    }
    element_type = spec_element_type;
  }
  const dim = new Int32Array(6);
  const lBound = new Int32Array(6);
  for (i = 0; i < ndim; i++) {
    dim[i] = pq_getmsgint(buf, 4) | 0;
    lBound[i] = pq_getmsgint(buf, 4) | 0;
  }
  // This checks for overflow of array dimensions
  nitems = ArrayGetNItems(ndim, dim);
  ArrayCheckBounds(ndim, dim, lBound);
  // We arrange to look up info about element type, including its receive
  // conversion proc, only once per series of calls, assuming the element
  // type doesn't change underneath us.
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null) {
    fcinfo.flinfo.fn_extra = new ArrayMetaState();
    my_extra = fcinfo.flinfo.fn_extra;
    my_extra.element_type = ~element_type >>> 0;
  }
  if (my_extra.element_type !== element_type) {
    // Get info about element type, including its receive proc
    get_type_io_data(element_type, IOFunc_receive, my_extra.typlen$, my_extra.typbyval$, fieldRef(my_extra, "typalign", "i8"), fieldRef(my_extra, "typdelim", "i8"), my_extra.typioparam$, my_extra.typiofunc$);
    if (my_extra.typiofunc === 0) {
      throw ereport(21, $c, 1380, 'array_recv')(errcode(52461700), errmsg("no binary input function available for type %s", format_type_be(element_type)));
    }
    fmgr_info_cxt(my_extra.typiofunc, my_extra.proc, fcinfo.flinfo.fn_mcxt);
    my_extra.element_type = element_type;
  }
  if (nitems === 0) {
    // Return empty array ... but not till we've validated element_type
    return construct_empty_array(element_type) ?? 0;
  }
  typlen = my_extra.typlen;
  typbyval = my_extra.typbyval;
  typalign = my_extra.typalign;
  typioparam = my_extra.typioparam;
  dataPtr = newArray<Datum>(nitems, 0);
  nullsPtr = newArray(nitems, false);
  ReadArrayBinary(buf, nitems, my_extra.proc, typioparam, typmod, typlen, typbyval, typalign, dataPtr, nullsPtr, hasnulls, nbytes);
  if (hasnulls[0]) {
    dataoffset = alignDown(ArrayType.$size + 8 * ndim + Math.trunc((nitems + 7) / 8) + 7, 8) | 0;
    nbytes[0] += dataoffset;
  } else {
    dataoffset = 0; // marker for no null bitmap
    nbytes[0] = nbytes[0] + alignDown(ArrayType.$size + 8 * ndim + 7, 8) | 0;
  }
  retval = ArrayType.palloc(nbytes[0]);
  SET_VARSIZE(retval, nbytes[0]);
  retval.ndim = ndim;
  retval.dataoffset = dataoffset;
  retval.elemtype = element_type;
  copyNumbers(arrAt(retval.$add(ArrayType.$size), "i32"), 0, dim, 0, "i32", ndim * 4);
  copyNumbers(arrAt(retval.$add(ArrayType.$size + (4 * retval.ndim)), "i32"), 0, lBound, 0, "i32", ndim * 4);
  CopyArrayEls(retval, dataPtr, nullsPtr, nitems, typlen, typbyval, typalign, true);
  pfree(dataPtr);
  pfree(typed(nullsPtr, "bool"));
  return retval ?? 0;
}

/**
 * ReadArrayBinary:
 *  collect the data elements of an array being read in binary style.
 *
 * Inputs:
 * buf: the data buffer to read from.
 * nitems: total number of array elements (already read).
 * receiveproc: type-specific receive procedure for element datatype.
 * typioparam, typmod: auxiliary values to pass to receiveproc.
 * typlen, typbyval, typalign: storage parameters of element datatype.
 *
 * Outputs:
 * values[]: filled with converted data values.
 * nulls[]: filled with is-null markers.
 * *hasnulls: set true iff there are any null elements.
 * *nbytes: set to total size of data area needed (including alignment
 *   padding but not including array header overhead).
 *
 * Note that values[] and nulls[] are allocated by the caller, and must have
 * nitems elements.
 */
export function ReadArrayBinary(buf: StringInfoData, nitems: number, receiveproc: FmgrInfo, typioparam: Oid, typmod: number, typlen: number, typbyval: boolean, typalign: number, values: Arr<Datum>, nulls: Arr<boolean>, hasnulls: Arr<boolean>, nbytes: Arr<number>): void {
  let i: number = 0;
  let hasnull: boolean = false;
  let totbytes: number = 0;
  const typalignby: number = typalign_to_alignby(typalign);
  for (i = 0; i < nitems; i++) {
    let itemlen: number = 0;
    // Get and check the item length
    itemlen = pq_getmsgint(buf, 4) | 0;
    if (itemlen < -1 || itemlen > buf.len - buf.cursor) {
      throw ereport(21, $c, 1484, 'ReadArrayBinary')(errcode(50462850), errmsg("insufficient data left in message"));
    }
    if (itemlen === -1) {
      // -1 length means NULL
      values[i] = ReceiveFunctionCall(receiveproc, null, typioparam, typmod);
      nulls[i] = true;
      continue;
    }
    const elem_buf = new StringInfoData();
    // Rather than copying data around, we just initialize a StringInfo
    // pointing to the correct portion of the message buffer.
    initReadOnlyStringInfo(elem_buf, buf.data.$add(buf.cursor), itemlen);
    buf.cursor += itemlen;
    // Now call the element's receiveproc
    values[i] = ReceiveFunctionCall(receiveproc, elem_buf, typioparam, typmod);
    nulls[i] = false;
    // Trouble if it didn't eat the whole buffer
    if (elem_buf.cursor !== itemlen) {
      throw ereport(21, $c, 1512, 'ReadArrayBinary')(errcode(50462850), errmsg("improper binary format in array element %d", i + 1));
    }
  }
  // Check for nulls, compute total data space needed
  hasnull = false;
  totbytes = 0;
  for (i = 0; i < nitems; i++) {
    if (nulls[i]) {
      hasnull = true;
    } else {
      // let's just make sure data is not toasted
      if (typlen === -1) {
        values[i] = pg_detoast_datum(DatumGetPointer(values[i])) ?? 0;
      }
      totbytes = (typlen > 0 ? totbytes + typlen : typlen === -1 ? totbytes + VARSIZE_ANY(DatumGetPointer(values[i])) : totbytes + (strlen(DatumGetPointer(values[i])) + 1)) | 0;
      totbytes = alignDown(totbytes + (typalignby - 1), typalignby) | 0;
      // check for overflow of total request
      if (!(totbytes <= 0x3fffffff)) {
        throw ereport(21, $c, 1536, 'ReadArrayBinary')(errcode(261), errmsg("array size exceeds the maximum allowed (%zu)", 0x3fffffff));
      }
    }
  }
  hasnulls[0] = hasnull;
  nbytes[0] = totbytes;
}

/**
 * array_send :
 *     takes the internal representation of an array and returns a bytea
 *     containing the array in its external binary format.
 */
export function array_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const v: any = DatumGetAnyArrayP(fcinfo.args[0].value);
  const element_type: Oid = isExpandedHeader(v) ? v.element_type : ArrayType.of(v).elemtype;
  let typlen: number = 0;
  let typbyval: boolean = false;
  let typalign: number = 0;
  let nitems: number = 0;
  let i: number = 0;
  let ndim: number = 0;
  let dim: Arr<number> = null;
  let lb: Arr<number> = null;
  let my_extra: ArrayMetaState = null;
  // We arrange to look up info about element type, including its send
  // conversion proc, only once per series of calls, assuming the element
  // type doesn't change underneath us.
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null) {
    fcinfo.flinfo.fn_extra = new ArrayMetaState();
    my_extra = fcinfo.flinfo.fn_extra;
    my_extra.element_type = ~element_type >>> 0;
  }
  if (my_extra.element_type !== element_type) {
    // Get info about element type, including its send proc
    get_type_io_data(element_type, IOFunc_send, my_extra.typlen$, my_extra.typbyval$, fieldRef(my_extra, "typalign", "i8"), fieldRef(my_extra, "typdelim", "i8"), my_extra.typioparam$, my_extra.typiofunc$);
    if (my_extra.typiofunc === 0) {
      throw ereport(21, $c, 1591, 'array_send')(errcode(52461700), errmsg("no binary output function available for type %s", format_type_be(element_type)));
    }
    fmgr_info_cxt(my_extra.typiofunc, my_extra.proc, fcinfo.flinfo.fn_mcxt);
    my_extra.element_type = element_type;
  }
  typlen = my_extra.typlen;
  typbyval = my_extra.typbyval;
  typalign = my_extra.typalign;
  ndim = isExpandedHeader(v) ? v.ndims : ArrayType.of(v).ndim;
  dim = isExpandedHeader(v) ? v.dims : arrAt(ArrayType.of(v).$add(ArrayType.$size), "i32");
  lb = isExpandedHeader(v) ? v.lbound : arrAt(ArrayType.of(v).$add(ArrayType.$size + (4 * ArrayType.of(v).ndim)), "i32");
  nitems = ArrayGetNItems(ndim, dim);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  // Send the array header information
  pq_sendint32(buf, ndim >>> 0);
  pq_sendint32(buf, ((isExpandedHeader(v) ? v.dvalues !== null ? v.dnulls !== null : v.fvalue.dataoffset !== 0 : ArrayType.of(v).dataoffset !== 0) ? 1 : 0) >>> 0);
  pq_sendint32(buf, element_type);
  for (i = 0; i < ndim; i++) {
    pq_sendint32(buf, dim[i] >>> 0);
    pq_sendint32(buf, lb[i] >>> 0);
  }
  const iter = new array_iter();
  // Send the array elements using the element's own sendproc
  array_iter_setup(iter, v, typlen, typbyval, typalign);
  for (i = 0; i < nitems; i++) {
    let itemvalue: Datum = 0;
    const isnull = [false];
    // Get source element, checking for NULL
    itemvalue = array_iter_next(iter, isnull, i);
    if (isnull[0]) {
      // -1 length means a NULL
      pq_sendint32(buf, 4294967295);
    } else {
      let outputbytes: Ptr = null;
      outputbytes = SendFunctionCall(my_extra.proc, itemvalue);
      pq_sendint32(buf, VARSIZE(outputbytes) - VARHDRSZ >>> 0);
      pq_sendbytes(buf, VARDATA(outputbytes), VARSIZE(outputbytes) - VARHDRSZ | 0);
      pfree(outputbytes);
    }
  }
  return pq_endtypsend(buf) ?? 0;
}

/**
 * array_ndims :
 *     returns the number of dimensions of the array pointed to by "v"
 */
export function array_ndims(fcinfo: FunctionCallInfoBaseData): Datum {
  const v: any = DatumGetAnyArrayP(fcinfo.args[0].value);
  // Sanity check: does it look like an array at all?
  if ((isExpandedHeader(v) ? v.ndims : ArrayType.of(v).ndim) <= 0 || (isExpandedHeader(v) ? v.ndims : ArrayType.of(v).ndim) > MAXDIM) {
    fcinfo.isnull = true;
    return 0;
  }
  return Int32GetDatum(isExpandedHeader(v) ? v.ndims : ArrayType.of(v).ndim);
}

/**
 * array_dims :
 *     returns the dimensions of the array pointed to by "v", as a "text"
 */
export function array_dims(fcinfo: FunctionCallInfoBaseData): Datum {
  const v: any = DatumGetAnyArrayP(fcinfo.args[0].value);
  let p$: Mem = null, p = 0;
  let i: number = 0;
  let dimv: Arr<number> = null;
  let lb: Arr<number> = null;
  // 33 since we assume 15 digits per number + ':' +'[]'
  //
  // +1 for trailing null
  // Sanity check: does it look like an array at all?
  if ((isExpandedHeader(v) ? v.ndims : ArrayType.of(v).ndim) <= 0 || (isExpandedHeader(v) ? v.ndims : ArrayType.of(v).ndim) > MAXDIM) {
    fcinfo.isnull = true;
    return 0;
  }
  dimv = isExpandedHeader(v) ? v.dims : arrAt(ArrayType.of(v).$add(ArrayType.$size), "i32");
  lb = isExpandedHeader(v) ? v.lbound : arrAt(ArrayType.of(v).$add(ArrayType.$size + (4 * ArrayType.of(v).ndim)), "i32");
  const buf = newBytes(199);
  p$ = memOf(buf), p = offOf(buf);
  for (i = 0; i < (isExpandedHeader(v) ? v.ndims : ArrayType.of(v).ndim); i++) {
    pg_sprintf(ptrTo(p$, p), "[%d:%d]", lb[i], dimv[i] + lb[i] - 1);
    p += strlen(ptrTo(p$, p));
  }
  return cstring_to_text(buf) ?? 0;
}

/**
 * array_lower :
 *   returns the lower dimension, of the DIM requested, for
 *   the array pointed to by "v", as an int4
 */
export function array_lower(fcinfo: FunctionCallInfoBaseData): Datum {
  const v: any = DatumGetAnyArrayP(fcinfo.args[0].value);
  const reqdim: number = DatumGetInt32(fcinfo.args[1].value);
  let lb: Arr<number> = null;
  let result: number = 0;
  // Sanity check: does it look like an array at all?
  if ((isExpandedHeader(v) ? v.ndims : ArrayType.of(v).ndim) <= 0 || (isExpandedHeader(v) ? v.ndims : ArrayType.of(v).ndim) > MAXDIM) {
    fcinfo.isnull = true;
    return 0;
  }
  // Sanity check: was the requested dim valid
  if (reqdim <= 0 || reqdim > (isExpandedHeader(v) ? v.ndims : ArrayType.of(v).ndim)) {
    fcinfo.isnull = true;
    return 0;
  }
  lb = isExpandedHeader(v) ? v.lbound : arrAt(ArrayType.of(v).$add(ArrayType.$size + (4 * ArrayType.of(v).ndim)), "i32");
  result = lb[reqdim - 1];
  return Int32GetDatum(result);
}

/**
 * array_upper :
 *   returns the upper dimension, of the DIM requested, for
 *   the array pointed to by "v", as an int4
 */
export function array_upper(fcinfo: FunctionCallInfoBaseData): Datum {
  const v: any = DatumGetAnyArrayP(fcinfo.args[0].value);
  const reqdim: number = DatumGetInt32(fcinfo.args[1].value);
  let dimv: Arr<number> = null;
  let lb: Arr<number> = null;
  let result: number = 0;
  // Sanity check: does it look like an array at all?
  if ((isExpandedHeader(v) ? v.ndims : ArrayType.of(v).ndim) <= 0 || (isExpandedHeader(v) ? v.ndims : ArrayType.of(v).ndim) > MAXDIM) {
    fcinfo.isnull = true;
    return 0;
  }
  // Sanity check: was the requested dim valid
  if (reqdim <= 0 || reqdim > (isExpandedHeader(v) ? v.ndims : ArrayType.of(v).ndim)) {
    fcinfo.isnull = true;
    return 0;
  }
  lb = isExpandedHeader(v) ? v.lbound : arrAt(ArrayType.of(v).$add(ArrayType.$size + (4 * ArrayType.of(v).ndim)), "i32");
  dimv = isExpandedHeader(v) ? v.dims : arrAt(ArrayType.of(v).$add(ArrayType.$size), "i32");
  result = dimv[reqdim - 1] + lb[reqdim - 1] - 1;
  return Int32GetDatum(result);
}

/**
 * array_length :
 *   returns the length, of the dimension requested, for
 *   the array pointed to by "v", as an int4
 */
export function array_length(fcinfo: FunctionCallInfoBaseData): Datum {
  const v: any = DatumGetAnyArrayP(fcinfo.args[0].value);
  const reqdim: number = DatumGetInt32(fcinfo.args[1].value);
  let dimv: Arr<number> = null;
  let result: number = 0;
  // Sanity check: does it look like an array at all?
  if ((isExpandedHeader(v) ? v.ndims : ArrayType.of(v).ndim) <= 0 || (isExpandedHeader(v) ? v.ndims : ArrayType.of(v).ndim) > MAXDIM) {
    fcinfo.isnull = true;
    return 0;
  }
  // Sanity check: was the requested dim valid
  if (reqdim <= 0 || reqdim > (isExpandedHeader(v) ? v.ndims : ArrayType.of(v).ndim)) {
    fcinfo.isnull = true;
    return 0;
  }
  dimv = isExpandedHeader(v) ? v.dims : arrAt(ArrayType.of(v).$add(ArrayType.$size), "i32");
  result = dimv[reqdim - 1];
  return Int32GetDatum(result);
}

/**
 * array_cardinality:
 *   returns the total number of elements in an array
 */
export function array_cardinality(fcinfo: FunctionCallInfoBaseData): Datum {
  const v: any = DatumGetAnyArrayP(fcinfo.args[0].value);
  return Int32GetDatum(ArrayGetNItems(isExpandedHeader(v) ? v.ndims : ArrayType.of(v).ndim, isExpandedHeader(v) ? v.dims : arrAt(ArrayType.of(v).$add(ArrayType.$size), "i32")));
}

/**
 * array_get_element :
 *   This routine takes an array datum and a subscript array and returns
 *   the referenced item as a Datum.  Note that for a pass-by-reference
 *   datatype, the returned Datum is a pointer into the array object.
 *
 * This handles both ordinary varlena arrays and fixed-length arrays.
 *
 * Inputs:
 * arraydatum: the array object (mustn't be NULL)
 * nSubscripts: number of subscripts supplied
 * indx[]: the subscript values
 * arraytyplen: pg_type.typlen for the array type
 * elmlen: pg_type.typlen for the array's element type
 * elmbyval: pg_type.typbyval for the array's element type
 * elmalign: pg_type.typalign for the array's element type
 *
 * Outputs:
 * The return value is the element Datum.
 * *isNull is set to indicate whether the element is NULL.
 */
export function array_get_element(arraydatum: Datum, nSubscripts: number, indx: Arr<number>, arraytyplen: number, elmlen: number, elmbyval: boolean, elmalign: number, isNull: Arr<boolean>): Datum {
  let i: number = 0;
  let ndim: number = 0;
  let dim: Arr<number> = null;
  let lb: Arr<number> = null;
  let offset: number = 0;
  let arraydataptr: Ptr = null;
  let retptr: Ptr = null;
  let arraynullsptr: Ptr = null;
  if (arraytyplen > 0) {
    // fixed-length arrays -- these are assumed to be 1-d, 0-based
    ndim = 1;
    const fixedDim = new Int32Array(1);
    fixedDim[0] = Math.trunc(arraytyplen / elmlen);
    const fixedLb = new Int32Array(1);
    fixedLb[0] = 0;
    dim = fixedDim;
    lb = fixedLb;
    arraydataptr = DatumGetPointer(arraydatum);
    arraynullsptr = null;
  } else if (VARATT_IS_EXTERNAL_EXPANDED(DatumGetPointer(arraydatum))) {
    // expanded array: let's do this in a separate function
    return array_get_element_expanded(arraydatum, nSubscripts, indx, arraytyplen, elmlen, elmbyval, elmalign, isNull);
  } else {
    // detoast array if necessary, producing normal varlena input
    const array: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(arraydatum)));
    ndim = array.ndim;
    dim = arrAt(array.$add(ArrayType.$size), "i32");
    lb = arrAt(array.$add(ArrayType.$size + (4 * array.ndim)), "i32");
    arraydataptr = array.$add(array.dataoffset !== 0 ? array.dataoffset : alignDown(ArrayType.$size + 8 * array.ndim + 7, 8));
    arraynullsptr = array.dataoffset !== 0 ? array.$add(ArrayType.$size + (8 * array.ndim)) : null;
  }
  // Return NULL for invalid subscript
  if (ndim !== nSubscripts || ndim <= 0 || ndim > MAXDIM) {
    isNull[0] = true;
    return 0;
  }
  for (i = 0; i < ndim; i++) {
    if (indx[i] < lb[i] || indx[i] >= dim[i] + lb[i]) {
      isNull[0] = true;
      return 0;
    }
  }
  // Calculate the element number
  offset = ArrayGetOffset(nSubscripts, dim, lb, indx);
  // Check for NULL array element
  if (array_get_isnull(arraynullsptr, offset)) {
    isNull[0] = true;
    return 0;
  }
  // OK, get the element
  isNull[0] = false;
  retptr = array_seek(arraydataptr, 0, arraynullsptr, offset, elmlen, elmbyval, elmalign);
  return ArrayCast(retptr, elmbyval, elmlen);
}

/** Implementation of array_get_element() for an expanded array */
export function array_get_element_expanded(arraydatum: Datum, nSubscripts: number, indx: Arr<number>, arraytyplen: number, elmlen: number, elmbyval: boolean, elmalign: number, isNull: Arr<boolean>): Datum {
  let eah: ExpandedArrayHeader = null;
  let i: number = 0;
  let ndim: number = 0;
  let dim: Arr<number> = null;
  let lb: Arr<number> = null;
  let offset: number = 0;
  let dvalues: Arr<Datum> = null;
  let dnulls: Arr<boolean> = null;
  eah = DatumGetEOHP(arraydatum) as any as ExpandedArrayHeader;
  // sanity-check caller's info against object
  ndim = eah.ndims;
  dim = eah.dims;
  lb = eah.lbound;
  // Return NULL for invalid subscript
  if (ndim !== nSubscripts || ndim <= 0 || ndim > MAXDIM) {
    isNull[0] = true;
    return 0;
  }
  for (i = 0; i < ndim; i++) {
    if (indx[i] < lb[i] || indx[i] >= dim[i] + lb[i]) {
      isNull[0] = true;
      return 0;
    }
  }
  // Calculate the element number
  offset = ArrayGetOffset(nSubscripts, dim, lb, indx);
  // Deconstruct array if we didn't already.  Note that we apply this even
  // if the input is nominally read-only: it should be safe enough.
  deconstruct_expanded_array(eah);
  dvalues = eah.dvalues;
  dnulls = eah.dnulls;
  // Check for NULL array element
  if (dnulls !== null && dnulls[offset]) {
    isNull[0] = true;
    return 0;
  }
  // OK, get the element.  It's OK to return a pass-by-ref value as a
  // pointer into the expanded array, for the same reason that regular
  // array_get_element can return a pointer into flat arrays: the value is
  // assumed not to change for as long as the Datum reference can exist.
  isNull[0] = false;
  return dvalues[offset];
}

/**
 * array_get_slice :
 *      This routine takes an array and a range of indices (upperIndx and
 *      lowerIndx), creates a new array structure for the referred elements
 *      and returns a pointer to it.
 *
 * This handles both ordinary varlena arrays and fixed-length arrays.
 *
 * Inputs:
 * arraydatum: the array object (mustn't be NULL)
 * nSubscripts: number of subscripts supplied (must be same for upper/lower)
 * upperIndx[]: the upper subscript values
 * lowerIndx[]: the lower subscript values
 * upperProvided[]: true for provided upper subscript values
 * lowerProvided[]: true for provided lower subscript values
 * arraytyplen: pg_type.typlen for the array type
 * elmlen: pg_type.typlen for the array's element type
 * elmbyval: pg_type.typbyval for the array's element type
 * elmalign: pg_type.typalign for the array's element type
 *
 * Outputs:
 * The return value is the new array Datum (it's never NULL)
 *
 * Omitted upper and lower subscript values are replaced by the corresponding
 * array bound.
 *
 * NOTE: we assume it is OK to scribble on the provided subscript arrays
 * lowerIndx[] and upperIndx[]; also, these arrays must be of size MAXDIM
 * even when nSubscripts is less.  These are generally just temporaries.
 */
export function array_get_slice(arraydatum: Datum, nSubscripts: number, upperIndx: Arr<number>, lowerIndx: Arr<number>, upperProvided: Arr<boolean>, lowerProvided: Arr<boolean>, arraytyplen: number, elmlen: number, elmbyval: boolean, elmalign: number): Datum {
  let array: ArrayType = null;
  let newarray: ArrayType = null;
  let i: number = 0;
  let ndim: number = 0;
  let dim: Arr<number> = null;
  let lb: Arr<number> = null;
  let newlb: Arr<number> = null;
  let elemtype: Oid = 0;
  let arraydataptr: Ptr = null;
  let arraynullsptr: Ptr = null;
  let dataoffset: number = 0;
  let bytes: number = 0;
  if (arraytyplen > 0) {
    // fixed-length arrays -- currently, cannot slice these because parser
    // labels output as being of the fixed-length array type! Code below
    // shows how we could support it if the parser were changed to label
    // output as a suitable varlena array type.
    throw ereport(21, $c, 2069, 'array_get_slice')(errcode(1088), errmsg("slices of fixed-length arrays not implemented"));
    // fixed-length arrays -- these are assumed to be 1-d, 0-based
    //
    // XXX where would we get the correct ELEMTYPE from?
    ndim = 1;
    const fixedDim = new Int32Array(1);
    fixedDim[0] = Math.trunc(arraytyplen / elmlen);
    const fixedLb = new Int32Array(1);
    fixedLb[0] = 0;
    dim = fixedDim;
    lb = fixedLb;
    elemtype = InvalidOid; // XXX
    arraydataptr = DatumGetPointer(arraydatum);
    arraynullsptr = null;
  } else {
    // detoast input array if necessary
    array = ArrayType.of(pg_detoast_datum(DatumGetPointer(arraydatum)));
    ndim = array.ndim;
    dim = arrAt(array.$add(ArrayType.$size), "i32");
    lb = arrAt(array.$add(ArrayType.$size + (4 * array.ndim)), "i32");
    elemtype = array.elemtype;
    arraydataptr = array.$add(array.dataoffset !== 0 ? array.dataoffset : alignDown(ArrayType.$size + 8 * array.ndim + 7, 8));
    arraynullsptr = array.dataoffset !== 0 ? array.$add(ArrayType.$size + (8 * array.ndim)) : null;
  }
  // Check provided subscripts.  A slice exceeding the current array limits
  // is silently truncated to the array limits.  If we end up with an empty
  // slice, return an empty array.
  if (ndim < nSubscripts || ndim <= 0 || ndim > MAXDIM) {
    return construct_empty_array(elemtype) ?? 0;
  }
  for (i = 0; i < nSubscripts; i++) {
    if (!lowerProvided[i] || lowerIndx[i] < lb[i]) {
      lowerIndx[i] = lb[i];
    }
    if (!upperProvided[i] || upperIndx[i] >= dim[i] + lb[i]) {
      upperIndx[i] = dim[i] + lb[i] - 1;
    }
    if (lowerIndx[i] > upperIndx[i]) {
      return construct_empty_array(elemtype) ?? 0;
    }
  }
  // fill any missing subscript positions with full array range
  for (; i < ndim; i++) {
    lowerIndx[i] = lb[i];
    upperIndx[i] = dim[i] + lb[i] - 1;
    if (lowerIndx[i] > upperIndx[i]) {
      return construct_empty_array(elemtype) ?? 0;
    }
  }
  const span = new Int32Array(6);
  mda_get_range(ndim, span, lowerIndx, upperIndx);
  bytes = array_slice_size(arraydataptr, arraynullsptr, ndim, dim, lb, lowerIndx, upperIndx, elmlen, elmbyval, elmalign);
  // Currently, we put a null bitmap in the result if the source has one;
  // could be smarter ...
  if (arraynullsptr) {
    dataoffset = alignDown(ArrayType.$size + 8 * ndim + Math.trunc((ArrayGetNItems(ndim, span) + 7) / 8) + 7, 8) | 0;
    bytes += dataoffset;
  } else {
    dataoffset = 0; // marker for no null bitmap
    bytes = bytes + alignDown(ArrayType.$size + 8 * ndim + 7, 8) | 0;
  }
  newarray = ArrayType.palloc(bytes);
  SET_VARSIZE(newarray, bytes);
  newarray.ndim = ndim;
  newarray.dataoffset = dataoffset;
  newarray.elemtype = elemtype;
  copyNumbers(arrAt(newarray.$add(ArrayType.$size), "i32"), 0, span, 0, "i32", ndim * 4);
  // Lower bounds of the new array are set to 1.  Formerly (before 7.3) we
  // copied the given lowerIndx values ... but that seems confusing.
  newlb = arrAt(newarray.$add(ArrayType.$size + (4 * newarray.ndim)), "i32");
  for (i = 0; i < ndim; i++) {
    newlb[i] = 1;
  }
  array_extract_slice(newarray, ndim, dim, lb, arraydataptr, arraynullsptr, lowerIndx, upperIndx, elmlen, elmbyval, elmalign);
  return newarray ?? 0;
}

/**
 * array_set_element :
 *     This routine sets the value of one array element (specified by
 *     a subscript array) to a new value specified by "dataValue".
 *
 * This handles both ordinary varlena arrays and fixed-length arrays.
 *
 * Inputs:
 * arraydatum: the initial array object (mustn't be NULL)
 * nSubscripts: number of subscripts supplied
 * indx[]: the subscript values
 * dataValue: the datum to be inserted at the given position
 * isNull: whether dataValue is NULL
 * arraytyplen: pg_type.typlen for the array type
 * elmlen: pg_type.typlen for the array's element type
 * elmbyval: pg_type.typbyval for the array's element type
 * elmalign: pg_type.typalign for the array's element type
 *
 * Result:
 *     A new array is returned, just like the old except for the one
 *     modified entry.  The original array object is not changed,
 *     unless what is passed is a read-write reference to an expanded
 *     array object; in that case the expanded array is updated in-place.
 *
 * For one-dimensional arrays only, we allow the array to be extended
 * by assigning to a position outside the existing subscript range; any
 * positions between the existing elements and the new one are set to NULLs.
 * (XXX TODO: allow a corresponding behavior for multidimensional arrays)
 *
 * NOTE: For assignments, we throw an error for invalid subscripts etc,
 * rather than returning a NULL as the fetch operations do.
 */
export function array_set_element(arraydatum: Datum, nSubscripts: number, indx: Arr<number>, dataValue_in: Datum, isNull_in: boolean, arraytyplen: number, elmlen: number, elmbyval: boolean, elmalign: number): Datum {
  let $n: number;
  const dataValue = [dataValue_in];
  const isNull = [isNull_in];
  let array: ArrayType = null;
  let newarray: ArrayType = null;
  let i: number = 0;
  let ndim: number = 0;
  let offset: number = 0;
  let elt_ptr: Ptr = null;
  let newhasnulls: boolean = false;
  let oldnullbitmap: Ptr = null;
  let oldnitems: number = 0;
  let newnitems: number = 0;
  let olddatasize: number = 0;
  let newsize: number = 0;
  let olditemlen: number = 0;
  let newitemlen: number = 0;
  let overheadlen: number = 0;
  let oldoverheadlen: number = 0;
  let addedbefore: number = 0;
  let addedafter: number = 0;
  let lenbefore: number = 0;
  let lenafter: number = 0;
  const elmalignby: number = typalign_to_alignby(elmalign);
  if (arraytyplen > 0) {
    // fixed-length arrays -- these are assumed to be 1-d, 0-based. We
    // cannot extend them, either.
    let isname: boolean = false;
    let numelems: number = 0;
    let resultarray: Ptr = null;
    if (nSubscripts !== 1) {
      throw ereport(21, $c, 2250, 'array_set_element')(errcode(352845954), errmsg("wrong number of array subscripts"));
    }
    // Normally, any element of the array can be assigned to.  But for
    // type "name" we should not allow assignment to the last element,
    // since it's supposed to stay '\0'.  Unfortunately we can't directly
    // test whether the array is of type "name" without changing this
    // function's API.  But given the tiny usage of fixed-length-array
    // types, it should be good enough to check for elmlen = 1 and
    // arraytyplen = NAMEDATALEN.
    isname = elmlen === 1 && arraytyplen === NAMEDATALEN;
    if (isname) {
      numelems = NAMEDATALEN - 1;
    } else {
      numelems = Math.trunc(arraytyplen / elmlen);
    }
    if (indx[0] < 0 || indx[0] >= numelems) {
      throw ereport(21, $c, 2270, 'array_set_element')(errcode(352845954), errmsg("array subscript out of range"));
    }
    if (isNull[0]) {
      throw ereport(21, $c, 2275, 'array_set_element')(errcode(67108994), errmsg("cannot assign null value to an element of a fixed-length array"));
    }
    resultarray = palloc(arraytyplen);
    copyAs(resultarray, "mem", DatumGetPointer(arraydatum), "any", arraytyplen);
    elt_ptr = resultarray.$add(indx[0] * elmlen);
    ArrayCastAndSet(dataValue[0], elmlen, elmbyval, elmalignby, elt_ptr);
    // Another problem with allowing element assignment for type "name" is
    // that it can produce an invalidly-encoded string.  Reject that.
    if (isname) {
      pg_verifymbstr(resultarray, strlen(resultarray) | 0, false);
    }
    return resultarray ?? 0;
  }
  if (nSubscripts <= 0 || nSubscripts > MAXDIM) {
    throw ereport(21, $c, 2295, 'array_set_element')(errcode(352845954), errmsg("wrong number of array subscripts"));
  }
  // make sure item to be inserted is not toasted
  if (elmlen === -1 && !isNull[0]) {
    dataValue[0] = pg_detoast_datum(DatumGetPointer(dataValue[0])) ?? 0;
  }
  if (VARATT_IS_EXTERNAL_EXPANDED(DatumGetPointer(arraydatum))) {
    // expanded array: let's do this in a separate function
    return array_set_element_expanded(arraydatum, nSubscripts, indx, dataValue[0], isNull[0], arraytyplen, elmlen, elmbyval, elmalign);
  }
  // detoast input array if necessary
  array = ArrayType.of(pg_detoast_datum(DatumGetPointer(arraydatum)));
  ndim = array.ndim;
  const dim = new Int32Array(6);
  const lb = new Int32Array(6);
  // if number of dims is zero, i.e. an empty array, create an array with
  // nSubscripts dimensions, and set the lower bounds to the supplied
  // subscripts
  if (ndim === 0) {
    const elmtype: Oid = array.elemtype;
    for (i = 0; i < nSubscripts; i++) {
      dim[i] = 1;
      lb[i] = indx[i];
    }
    return construct_md_array(dataValue, isNull, nSubscripts, dim, lb, elmtype, elmlen, elmbyval, elmalign) ?? 0;
  }
  if (ndim !== nSubscripts) {
    throw ereport(21, $c, 2344, 'array_set_element')(errcode(352845954), errmsg("wrong number of array subscripts"));
  }
  // copy dim/lb since we may modify them
  copyNumbers(dim, 0, arrAt(array.$add(ArrayType.$size), "i32"), 0, "i32", ndim * 4);
  copyNumbers(lb, 0, arrAt(array.$add(ArrayType.$size + (4 * array.ndim)), "i32"), 0, "i32", ndim * 4);
  newhasnulls = array.dataoffset !== 0 || isNull[0];
  addedbefore = addedafter = 0;
  // Check subscripts.  We assume the existing subscripts passed
  // ArrayCheckBounds, so that dim[i] + lb[i] can be computed without
  // overflow.  But we must beware of other overflows in our calculations of
  // new dim[] values.
  if (ndim === 1) {
    if (indx[0] < lb[0]) {
      // addedbefore = lb[0] - indx[0];
      // dim[0] += addedbefore;
      if (($n = lb[0] - indx[0]) !== (addedbefore = $n | 0) || ($n = dim[0] + addedbefore) !== (dim[0] = $n | 0)) {
        throw ereport(21, $c, 2369, 'array_set_element')(errcode(261), errmsg("array size exceeds the maximum allowed (%zu)", 134217727));
      }
      lb[0] = indx[0];
      if (addedbefore > 1) {
        newhasnulls = true; // will insert nulls
      }
    }
    if (indx[0] >= dim[0] + lb[0]) {
      // addedafter = indx[0] - (dim[0] + lb[0]) + 1;
      // dim[0] += addedafter;
      if (($n = indx[0] - (dim[0] + lb[0])) !== (addedafter = $n | 0) || ($n = addedafter + 1) !== (addedafter = $n | 0) || ($n = dim[0] + addedafter) !== (dim[0] = $n | 0)) {
        throw ereport(21, $c, 2384, 'array_set_element')(errcode(261), errmsg("array size exceeds the maximum allowed (%zu)", 134217727));
      }
      if (addedafter > 1) {
        newhasnulls = true; // will insert nulls
      }
    }
  } else {
    // XXX currently we do not support extending multi-dimensional arrays
    // during assignment
    for (i = 0; i < ndim; i++) {
      if (indx[i] < lb[i] || indx[i] >= dim[i] + lb[i]) {
        throw ereport(21, $c, 2402, 'array_set_element')(errcode(352845954), errmsg("array subscript out of range"));
      }
    }
  }
  // This checks for overflow of the array dimensions
  newnitems = ArrayGetNItems(ndim, dim);
  ArrayCheckBounds(ndim, dim, lb);
  // Compute sizes of items and areas to copy
  if (newhasnulls) {
    overheadlen = alignDown(ArrayType.$size + 8 * ndim + Math.trunc((newnitems + 7) / 8) + 7, 8) | 0;
  } else {
    overheadlen = alignDown(ArrayType.$size + 8 * ndim + 7, 8) | 0;
  }
  oldnitems = ArrayGetNItems(ndim, arrAt(array.$add(ArrayType.$size), "i32"));
  oldnullbitmap = array.dataoffset !== 0 ? array.$add(ArrayType.$size + (8 * array.ndim)) : null;
  oldoverheadlen = (array.dataoffset !== 0 ? array.dataoffset : alignDown(ArrayType.$size + 8 * array.ndim + 7, 8)) | 0;
  olddatasize = VARSIZE(array) - oldoverheadlen | 0;
  if (addedbefore) {
    offset = 0;
    lenbefore = 0;
    olditemlen = 0;
    lenafter = olddatasize;
  } else if (addedafter) {
    offset = oldnitems;
    lenbefore = olddatasize;
    olditemlen = 0;
    lenafter = 0;
  } else {
    offset = ArrayGetOffset(nSubscripts, dim, lb, indx);
    elt_ptr = array_seek(array.$add(array.dataoffset !== 0 ? array.dataoffset : alignDown(ArrayType.$size + 8 * array.ndim + 7, 8)), 0, oldnullbitmap, offset, elmlen, elmbyval, elmalign);
    lenbefore = elt_ptr.$o - array.$add(array.dataoffset !== 0 ? array.dataoffset : alignDown(ArrayType.$size + 8 * array.ndim + 7, 8)).$o | 0;
    if (array_get_isnull(oldnullbitmap, offset)) {
      olditemlen = 0;
    } else {
      olditemlen = (elmlen > 0 ? 0 + elmlen : elmlen === -1 ? 0 + VARSIZE_ANY(elt_ptr) : 0 + (strlen(elt_ptr) + 1)) | 0;
      olditemlen = alignDown(olditemlen + (elmalignby - 1), elmalignby) | 0;
    }
    lenafter = olddatasize - lenbefore - olditemlen;
  }
  if (isNull[0]) {
    newitemlen = 0;
  } else {
    newitemlen = (elmlen > 0 ? 0 + elmlen : elmlen === -1 ? 0 + VARSIZE_ANY(DatumGetPointer(dataValue[0])) : 0 + (strlen(DatumGetPointer(dataValue[0])) + 1)) | 0;
    newitemlen = alignDown(newitemlen + (elmalignby - 1), elmalignby) | 0;
  }
  newsize = overheadlen + lenbefore + newitemlen + lenafter;
  // OK, create the new array and fill in header/dimensions
  newarray = ArrayType.palloc(newsize);
  SET_VARSIZE(newarray, newsize);
  newarray.ndim = ndim;
  newarray.dataoffset = newhasnulls ? overheadlen : 0;
  newarray.elemtype = array.elemtype;
  copyNumbers(arrAt(newarray.$add(ArrayType.$size), "i32"), 0, dim, 0, "i32", ndim * 4);
  copyNumbers(arrAt(newarray.$add(ArrayType.$size + (4 * newarray.ndim)), "i32"), 0, lb, 0, "i32", ndim * 4);
  // Fill in data
  memcpy(newarray.$add(overheadlen), array.$add(oldoverheadlen), lenbefore);
  if (!isNull[0]) {
    ArrayCastAndSet(dataValue[0], elmlen, elmbyval, elmalignby, newarray.$add(overheadlen + lenbefore));
  }
  memcpy(newarray.$add((overheadlen + lenbefore) + newitemlen), array.$add((oldoverheadlen + lenbefore) + olditemlen), lenafter);
  // Fill in nulls bitmap if needed
  //
  // Note: it's possible we just replaced the last NULL with a non-NULL, and
  // could get rid of the bitmap.  Seems not worth testing for though.
  if (newhasnulls) {
    const newnullbitmap: Ptr = newarray.dataoffset !== 0 ? newarray.$add(ArrayType.$size + (8 * newarray.ndim)) : null;
    // palloc0 above already marked any inserted positions as nulls
    // Fix the inserted value
    if (addedafter) {
      array_set_isnull(newnullbitmap, newnitems - 1, isNull[0]);
    } else {
      array_set_isnull(newnullbitmap, offset, isNull[0]);
    }
    // Fix the copied range(s)
    if (addedbefore) {
      array_bitmap_copy(newnullbitmap, addedbefore, oldnullbitmap, 0, oldnitems);
    } else {
      array_bitmap_copy(newnullbitmap, 0, oldnullbitmap, 0, offset);
      if (addedafter === 0) {
        array_bitmap_copy(newnullbitmap, offset + 1, oldnullbitmap, offset + 1, oldnitems - offset - 1);
      }
    }
  }
  return newarray ?? 0;
}

/**
 * Implementation of array_set_element() for an expanded array
 *
 * Note: as with any operation on a read/write expanded object, we must
 * take pains not to leave the object in a corrupt state if we fail partway
 * through.
 */
export function array_set_element_expanded(arraydatum: Datum, nSubscripts: number, indx: Arr<number>, dataValue: Datum, isNull: boolean, arraytyplen: number, elmlen: number, elmbyval: boolean, elmalign: number): Datum {
  let $n: number;
  let eah: ExpandedArrayHeader = null;
  let dvalues: Arr<Datum> = null;
  let dnulls: Arr<boolean> = null;
  let i: number = 0;
  let ndim: number = 0;
  let offset: number = 0;
  let dimschanged: boolean = false;
  let newhasnulls: boolean = false;
  let addedbefore: number = 0;
  let addedafter: number = 0;
  let oldValue: Ptr = null;
  // Convert to R/W object if not so already
  eah = DatumGetExpandedArray(arraydatum);
  // Sanity-check caller's info against object; we don't use it otherwise
  // Copy dimension info into local storage.  This allows us to modify the
  // dimensions if needed, while not messing up the expanded value if we
  // fail partway through.
  ndim = eah.ndims;
  const dim = new Int32Array(6);
  copyNumbers(dim, 0, eah.dims, 0, "i32", ndim * 4);
  const lb = new Int32Array(6);
  copyNumbers(lb, 0, eah.lbound, 0, "i32", ndim * 4);
  dimschanged = false;
  // if number of dims is zero, i.e. an empty array, create an array with
  // nSubscripts dimensions, and set the lower bounds to the supplied
  // subscripts.
  if (ndim === 0) {
    // Allocate adequate space for new dimension info.  This is harmless
    // if we fail later.
    eah.dims = numbers(Int32Array, nSubscripts);
    eah.lbound = numbers(Int32Array, nSubscripts);
    // Update local copies of dimension info
    ndim = nSubscripts;
    for (i = 0; i < nSubscripts; i++) {
      dim[i] = 0;
      lb[i] = indx[i];
    }
    dimschanged = true;
  } else if (ndim !== nSubscripts) {
    throw ereport(21, $c, 2598, 'array_set_element_expanded')(errcode(352845954), errmsg("wrong number of array subscripts"));
  }
  // Deconstruct array if we didn't already.  (Someday maybe add a special
  // case path for fixed-length, no-nulls cases, where we can overwrite an
  // element in place without ever deconstructing.  But today is not that
  // day.)
  deconstruct_expanded_array(eah);
  // Copy new element into array's context, if needed (we assume it's
  // already detoasted, so no junk should be created).  Doing this before
  // we've made any significant changes ensures that our behavior is sane
  // even when the source is a reference to some element of this same array.
  // If we fail further down, this memory is leaked, but that's reasonably
  // harmless.
  if (!eah.typbyval && !isNull) {
    const oldcxt: MemoryContextData = MemoryContextSwitchTo(eah.eoh_context);
    dataValue = datumCopy(dataValue, false, eah.typlen);
    MemoryContextSwitchTo(oldcxt);
  }
  dvalues = eah.dvalues;
  dnulls = eah.dnulls;
  newhasnulls = dnulls !== null || isNull;
  addedbefore = addedafter = 0;
  // Check subscripts (this logic must match array_set_element).  We assume
  // the existing subscripts passed ArrayCheckBounds, so that dim[i] + lb[i]
  // can be computed without overflow.  But we must beware of other
  // overflows in our calculations of new dim[] values.
  if (ndim === 1) {
    if (indx[0] < lb[0]) {
      // addedbefore = lb[0] - indx[0];
      // dim[0] += addedbefore;
      if (($n = lb[0] - indx[0]) !== (addedbefore = $n | 0) || ($n = dim[0] + addedbefore) !== (dim[0] = $n | 0)) {
        throw ereport(21, $c, 2646, 'array_set_element_expanded')(errcode(261), errmsg("array size exceeds the maximum allowed (%zu)", 134217727));
      }
      lb[0] = indx[0];
      dimschanged = true;
      if (addedbefore > 1) {
        newhasnulls = true; // will insert nulls
      }
    }
    if (indx[0] >= dim[0] + lb[0]) {
      // addedafter = indx[0] - (dim[0] + lb[0]) + 1;
      // dim[0] += addedafter;
      if (($n = indx[0] - (dim[0] + lb[0])) !== (addedafter = $n | 0) || ($n = addedafter + 1) !== (addedafter = $n | 0) || ($n = dim[0] + addedafter) !== (dim[0] = $n | 0)) {
        throw ereport(21, $c, 2662, 'array_set_element_expanded')(errcode(261), errmsg("array size exceeds the maximum allowed (%zu)", 134217727));
      }
      dimschanged = true;
      if (addedafter > 1) {
        newhasnulls = true; // will insert nulls
      }
    }
  } else {
    // XXX currently we do not support extending multi-dimensional arrays
    // during assignment
    for (i = 0; i < ndim; i++) {
      if (indx[i] < lb[i] || indx[i] >= dim[i] + lb[i]) {
        throw ereport(21, $c, 2681, 'array_set_element_expanded')(errcode(352845954), errmsg("array subscript out of range"));
      }
    }
  }
  // Check for overflow of the array dimensions
  if (dimschanged) {
    ArrayGetNItems(ndim, dim);
    ArrayCheckBounds(ndim, dim, lb);
  }
  // Now we can calculate linear offset of target item in array
  offset = ArrayGetOffset(nSubscripts, dim, lb, indx);
  // Physically enlarge existing dvalues/dnulls arrays if needed
  if (dim[0] > eah.dvalueslen) {
    // We want some extra space if we're enlarging
    let newlen: number = dim[0] + Math.trunc(dim[0] / 8);
    newlen = newlen > dim[0] ? newlen : dim[0]; // integer overflow guard
    eah.dvalues = dvalues = reallocArr(dvalues, "datum", newlen * 8);
    if (dnulls) {
      eah.dnulls = dnulls = reallocArr(dnulls, "bool", newlen * 1);
    }
    eah.dvalueslen = newlen;
  }
  // If we need a nulls bitmap and don't already have one, create it, being
  // sure to mark all existing entries as not null.
  if (newhasnulls && dnulls === null) {
    eah.dnulls = dnulls = newArray(eah.dvalueslen, false);
  }
  // We now have all the needed space allocated, so we're ready to make
  // irreversible changes.  Be very wary of allowing failure below here.
  // Flattened value will no longer represent array accurately
  eah.fvalue = null;
  // And we don't know the flattened size either
  eah.flat_size = 0;
  // Update dimensionality info if needed
  if (dimschanged) {
    eah.ndims = ndim;
    copyNumbers(eah.dims, 0, dim, 0, "i32", ndim * 4);
    copyNumbers(eah.lbound, 0, lb, 0, "i32", ndim * 4);
  }
  // Reposition items if needed, and fill addedbefore items with nulls
  if (addedbefore > 0) {
    copyAs(subArr(dvalues, addedbefore), "datum", dvalues, "datum", eah.nelems * 8);
    for (i = 0; i < addedbefore; i++) {
      dvalues[i] = 0;
    }
    if (dnulls) {
      copyAs(subArr(dnulls, addedbefore), "bool", dnulls, "bool", eah.nelems * 1);
      for (i = 0; i < addedbefore; i++) {
        dnulls[i] = true;
      }
    }
    eah.nelems += addedbefore;
  }
  // fill addedafter items with nulls
  if (addedafter > 0) {
    for (i = 0; i < addedafter; i++) {
      dvalues[eah.nelems + i] = 0;
    }
    if (dnulls) {
      for (i = 0; i < addedafter; i++) {
        dnulls[eah.nelems + i] = true;
      }
    }
    eah.nelems += addedafter;
  }
  // Grab old element value for pfree'ing, if needed.
  if (!eah.typbyval && (dnulls === null || !dnulls[offset])) {
    oldValue = DatumGetPointer(dvalues[offset]);
  } else {
    oldValue = null;
  }
  // And finally we can insert the new element.
  dvalues[offset] = dataValue;
  if (dnulls) {
    dnulls[offset] = isNull;
  }
  // Free old element if needed; this keeps repeated element replacements
  // from bloating the array's storage.  If the pfree somehow fails, it
  // won't corrupt the array.
  if (oldValue) {
    // Don't try to pfree a part of the original flat array
    if (oldValue.$o < eah.fstartptr.$o || oldValue.$o >= eah.fendptr.$o) {
      pfree(oldValue);
    }
  }
  // Done, return standard TOAST pointer for object
  return EOHPGetRWDatum(eah);
}

/**
 * array_set_slice :
 *     This routine sets the value of a range of array locations (specified
 *     by upper and lower subscript values) to new values passed as
 *     another array.
 *
 * This handles both ordinary varlena arrays and fixed-length arrays.
 *
 * Inputs:
 * arraydatum: the initial array object (mustn't be NULL)
 * nSubscripts: number of subscripts supplied (must be same for upper/lower)
 * upperIndx[]: the upper subscript values
 * lowerIndx[]: the lower subscript values
 * upperProvided[]: true for provided upper subscript values
 * lowerProvided[]: true for provided lower subscript values
 * srcArrayDatum: the source for the inserted values
 * isNull: indicates whether srcArrayDatum is NULL
 * arraytyplen: pg_type.typlen for the array type
 * elmlen: pg_type.typlen for the array's element type
 * elmbyval: pg_type.typbyval for the array's element type
 * elmalign: pg_type.typalign for the array's element type
 *
 * Result:
 *     A new array is returned, just like the old except for the
 *     modified range.  The original array object is not changed.
 *
 * Omitted upper and lower subscript values are replaced by the corresponding
 * array bound.
 *
 * For one-dimensional arrays only, we allow the array to be extended
 * by assigning to positions outside the existing subscript range; any
 * positions between the existing elements and the new ones are set to NULLs.
 * (XXX TODO: allow a corresponding behavior for multidimensional arrays)
 *
 * NOTE: we assume it is OK to scribble on the provided index arrays
 * lowerIndx[] and upperIndx[]; also, these arrays must be of size MAXDIM
 * even when nSubscripts is less.  These are generally just temporaries.
 *
 * NOTE: For assignments, we throw an error for silly subscripts etc,
 * rather than returning a NULL or empty array as the fetch operations do.
 */
export function array_set_slice(arraydatum: Datum, nSubscripts: number, upperIndx: Arr<number>, lowerIndx: Arr<number>, upperProvided: Arr<boolean>, lowerProvided: Arr<boolean>, srcArrayDatum: Datum, isNull: boolean, arraytyplen: number, elmlen: number, elmbyval: boolean, elmalign: number): Datum {
  let $n: number;
  let array: ArrayType = null;
  let srcArray: ArrayType = null;
  let newarray: ArrayType = null;
  let i: number = 0;
  let ndim: number = 0;
  let newhasnulls: boolean = false;
  let nitems: number = 0;
  let nsrcitems: number = 0;
  let olddatasize: number = 0;
  let newsize: number = 0;
  let olditemsize: number = 0;
  let newitemsize: number = 0;
  let overheadlen: number = 0;
  let oldoverheadlen: number = 0;
  let addedbefore: number = 0;
  let addedafter: number = 0;
  let lenbefore: number = 0;
  let lenafter: number = 0;
  let itemsbefore: number = 0;
  let itemsafter: number = 0;
  let nolditems: number = 0;
  // Currently, assignment from a NULL source array is a no-op
  if (isNull) {
    return arraydatum;
  }
  if (arraytyplen > 0) {
    // fixed-length arrays -- not got round to doing this...
    //
    // If we ever do implement this, note the special handling of type
    // "name" in array_set_element().
    throw ereport(21, $c, 2886, 'array_set_slice')(errcode(1088), errmsg("updates on slices of fixed-length arrays not implemented"));
  }
  // detoast arrays if necessary
  array = ArrayType.of(pg_detoast_datum(DatumGetPointer(arraydatum)));
  srcArray = ArrayType.of(pg_detoast_datum(DatumGetPointer(srcArrayDatum)));
  // note: we assume srcArray contains no toasted elements
  ndim = array.ndim;
  const dim = new Int32Array(6);
  const lb = new Int32Array(6);
  // if number of dims is zero, i.e. an empty array, create an array with
  // nSubscripts dimensions, and set the upper and lower bounds to the
  // supplied subscripts
  if (ndim === 0) {
    const dvalues = [null] as Arr<Arr<Datum>>;
    const dnulls = [null] as Arr<Arr<boolean>>;
    const nelems = [0];
    const elmtype: Oid = array.elemtype;
    deconstruct_array(srcArray, elmtype, elmlen, elmbyval, elmalign, dvalues, dnulls, nelems);
    for (i = 0; i < nSubscripts; i++) {
      if (!upperProvided[i] || !lowerProvided[i]) {
        throw ereport(21, $c, 2917, 'array_set_slice')(errcode(352845954), errmsg("array slice subscript must provide both boundaries"), errdetail("When assigning to a slice of an empty array value, slice boundaries must be fully specified."));
      }
      // compute "upperIndx[i] - lowerIndx[i] + 1", detecting overflow
      if (($n = upperIndx[i] - lowerIndx[i]) !== (dim[i] = $n | 0) || ($n = dim[i] + 1) !== (dim[i] = $n | 0)) {
        throw ereport(21, $c, 2926, 'array_set_slice')(errcode(261), errmsg("array size exceeds the maximum allowed (%zu)", 134217727));
      }
      lb[i] = lowerIndx[i];
    }
    // complain if too few source items; we ignore extras, however
    if (nelems[0] < ArrayGetNItems(nSubscripts, dim)) {
      throw ereport(21, $c, 2936, 'array_set_slice')(errcode(352845954), errmsg("source array too small"));
    }
    return construct_md_array(dvalues[0], dnulls[0], nSubscripts, dim, lb, elmtype, elmlen, elmbyval, elmalign) ?? 0;
  }
  if (ndim < nSubscripts || ndim <= 0 || ndim > MAXDIM) {
    throw ereport(21, $c, 2946, 'array_set_slice')(errcode(352845954), errmsg("wrong number of array subscripts"));
  }
  // copy dim/lb since we may modify them
  copyNumbers(dim, 0, arrAt(array.$add(ArrayType.$size), "i32"), 0, "i32", ndim * 4);
  copyNumbers(lb, 0, arrAt(array.$add(ArrayType.$size + (4 * array.ndim)), "i32"), 0, "i32", ndim * 4);
  newhasnulls = array.dataoffset !== 0 || srcArray.dataoffset !== 0;
  addedbefore = addedafter = 0;
  // Check subscripts.  We assume the existing subscripts passed
  // ArrayCheckBounds, so that dim[i] + lb[i] can be computed without
  // overflow.  But we must beware of other overflows in our calculations of
  // new dim[] values.
  if (ndim === 1) {
    if (!lowerProvided[0]) {
      lowerIndx[0] = lb[0];
    }
    if (!upperProvided[0]) {
      upperIndx[0] = dim[0] + lb[0] - 1;
    }
    if (lowerIndx[0] > upperIndx[0]) {
      throw ereport(21, $c, 2971, 'array_set_slice')(errcode(352845954), errmsg("upper bound cannot be less than lower bound"));
    }
    if (lowerIndx[0] < lb[0]) {
      // addedbefore = lb[0] - lowerIndx[0];
      // dim[0] += addedbefore;
      if (($n = lb[0] - lowerIndx[0]) !== (addedbefore = $n | 0) || ($n = dim[0] + addedbefore) !== (dim[0] = $n | 0)) {
        throw ereport(21, $c, 2980, 'array_set_slice')(errcode(261), errmsg("array size exceeds the maximum allowed (%zu)", 134217727));
      }
      lb[0] = lowerIndx[0];
      if (addedbefore > 1) {
        newhasnulls = true; // will insert nulls
      }
    }
    if (upperIndx[0] >= dim[0] + lb[0]) {
      // addedafter = upperIndx[0] - (dim[0] + lb[0]) + 1;
      // dim[0] += addedafter;
      if (($n = upperIndx[0] - (dim[0] + lb[0])) !== (addedafter = $n | 0) || ($n = addedafter + 1) !== (addedafter = $n | 0) || ($n = dim[0] + addedafter) !== (dim[0] = $n | 0)) {
        throw ereport(21, $c, 2995, 'array_set_slice')(errcode(261), errmsg("array size exceeds the maximum allowed (%zu)", 134217727));
      }
      if (addedafter > 1) {
        newhasnulls = true; // will insert nulls
      }
    }
  } else {
    // XXX currently we do not support extending multi-dimensional arrays
    // during assignment
    for (i = 0; i < nSubscripts; i++) {
      if (!lowerProvided[i]) {
        lowerIndx[i] = lb[i];
      }
      if (!upperProvided[i]) {
        upperIndx[i] = dim[i] + lb[i] - 1;
      }
      if (lowerIndx[i] > upperIndx[i]) {
        throw ereport(21, $c, 3016, 'array_set_slice')(errcode(352845954), errmsg("upper bound cannot be less than lower bound"));
      }
      if (lowerIndx[i] < lb[i] || upperIndx[i] >= dim[i] + lb[i]) {
        throw ereport(21, $c, 3021, 'array_set_slice')(errcode(352845954), errmsg("array subscript out of range"));
      }
    }
    // fill any missing subscript positions with full array range
    for (; i < ndim; i++) {
      lowerIndx[i] = lb[i];
      upperIndx[i] = dim[i] + lb[i] - 1;
      if (lowerIndx[i] > upperIndx[i]) {
        throw ereport(21, $c, 3031, 'array_set_slice')(errcode(352845954), errmsg("upper bound cannot be less than lower bound"));
      }
    }
  }
  // Do this mainly to check for overflow
  nitems = ArrayGetNItems(ndim, dim);
  ArrayCheckBounds(ndim, dim, lb);
  const span = new Int32Array(6);
  // Make sure source array has enough entries.  Note we ignore the shape of
  // the source array and just read entries serially.
  mda_get_range(ndim, span, lowerIndx, upperIndx);
  nsrcitems = ArrayGetNItems(ndim, span);
  if (nsrcitems > ArrayGetNItems(srcArray.ndim, arrAt(srcArray.$add(ArrayType.$size), "i32"))) {
    throw ereport(21, $c, 3048, 'array_set_slice')(errcode(352845954), errmsg("source array too small"));
  }
  // Compute space occupied by new entries, space occupied by replaced
  // entries, and required space for new array.
  if (newhasnulls) {
    overheadlen = alignDown(ArrayType.$size + 8 * ndim + Math.trunc((nitems + 7) / 8) + 7, 8) | 0;
  } else {
    overheadlen = alignDown(ArrayType.$size + 8 * ndim + 7, 8) | 0;
  }
  newitemsize = array_nelems_size(srcArray.$add(srcArray.dataoffset !== 0 ? srcArray.dataoffset : alignDown(ArrayType.$size + 8 * srcArray.ndim + 7, 8)), 0, srcArray.dataoffset !== 0 ? srcArray.$add(ArrayType.$size + (8 * srcArray.ndim)) : null, nsrcitems, elmlen, elmbyval, elmalign);
  oldoverheadlen = (array.dataoffset !== 0 ? array.dataoffset : alignDown(ArrayType.$size + 8 * array.ndim + 7, 8)) | 0;
  olddatasize = VARSIZE(array) - oldoverheadlen | 0;
  if (ndim > 1) {
    // here we do not need to cope with extension of the array; it would
    // be a lot more complicated if we had to do so...
    olditemsize = array_slice_size(array.$add(array.dataoffset !== 0 ? array.dataoffset : alignDown(ArrayType.$size + 8 * array.ndim + 7, 8)), array.dataoffset !== 0 ? array.$add(ArrayType.$size + (8 * array.ndim)) : null, ndim, dim, lb, lowerIndx, upperIndx, elmlen, elmbyval, elmalign);
    lenbefore = lenafter = 0; // keep compiler quiet
    itemsbefore = itemsafter = nolditems = 0;
  } else {
    // here we must allow for possibility of slice larger than orig array
    // and/or not adjacent to orig array subscripts
    const oldlb: number = readI32(array.$add(ArrayType.$size + (4 * array.ndim)));
    const oldub: number = oldlb + readI32(array.$add(ArrayType.$size)) - 1;
    const slicelb: number = oldlb > lowerIndx[0] ? oldlb : lowerIndx[0];
    const sliceub: number = oldub < upperIndx[0] ? oldub : upperIndx[0];
    const oldarraydata: Ptr = array.$add(array.dataoffset !== 0 ? array.dataoffset : alignDown(ArrayType.$size + 8 * array.ndim + 7, 8));
    const oldarraybitmap: Ptr = array.dataoffset !== 0 ? array.$add(ArrayType.$size + (8 * array.ndim)) : null;
    // count/size of old array entries that will go before the slice
    itemsbefore = (slicelb < oldub + 1 ? slicelb : oldub + 1) - oldlb;
    lenbefore = array_nelems_size(oldarraydata, 0, oldarraybitmap, itemsbefore, elmlen, elmbyval, elmalign);
    // count/size of old array entries that will be replaced by slice
    if (slicelb > sliceub) {
      nolditems = 0;
      olditemsize = 0;
    } else {
      nolditems = sliceub - slicelb + 1;
      olditemsize = array_nelems_size(oldarraydata.$add(lenbefore), itemsbefore, oldarraybitmap, nolditems, elmlen, elmbyval, elmalign);
    }
    // count/size of old array entries that will go after the slice
    itemsafter = oldub + 1 - (sliceub + 1 > oldlb ? sliceub + 1 : oldlb);
    lenafter = olddatasize - lenbefore - olditemsize;
  }
  newsize = overheadlen + olddatasize - olditemsize + newitemsize;
  newarray = ArrayType.palloc(newsize);
  SET_VARSIZE(newarray, newsize);
  newarray.ndim = ndim;
  newarray.dataoffset = newhasnulls ? overheadlen : 0;
  newarray.elemtype = array.elemtype;
  copyNumbers(arrAt(newarray.$add(ArrayType.$size), "i32"), 0, dim, 0, "i32", ndim * 4);
  copyNumbers(arrAt(newarray.$add(ArrayType.$size + (4 * newarray.ndim)), "i32"), 0, lb, 0, "i32", ndim * 4);
  if (ndim > 1) {
    // here we do not need to cope with extension of the array; it would
    // be a lot more complicated if we had to do so...
    array_insert_slice(newarray, array, srcArray, ndim, dim, lb, lowerIndx, upperIndx, elmlen, elmbyval, elmalign);
  } else {
    // fill in data
    memcpy(newarray.$add(overheadlen), array.$add(oldoverheadlen), lenbefore);
    memcpy(newarray.$add(overheadlen + lenbefore), srcArray.$add(srcArray.dataoffset !== 0 ? srcArray.dataoffset : alignDown(ArrayType.$size + 8 * srcArray.ndim + 7, 8)), newitemsize);
    memcpy(newarray.$add((overheadlen + lenbefore) + newitemsize), array.$add((oldoverheadlen + lenbefore) + olditemsize), lenafter);
    // fill in nulls bitmap if needed
    if (newhasnulls) {
      const newnullbitmap: Ptr = newarray.dataoffset !== 0 ? newarray.$add(ArrayType.$size + (8 * newarray.ndim)) : null;
      const oldnullbitmap: Ptr = array.dataoffset !== 0 ? array.$add(ArrayType.$size + (8 * array.ndim)) : null;
      // palloc0 above already marked any inserted positions as nulls
      array_bitmap_copy(newnullbitmap, addedbefore, oldnullbitmap, 0, itemsbefore);
      array_bitmap_copy(newnullbitmap, lowerIndx[0] - lb[0], srcArray.dataoffset !== 0 ? srcArray.$add(ArrayType.$size + (8 * srcArray.ndim)) : null, 0, nsrcitems);
      array_bitmap_copy(newnullbitmap, addedbefore + itemsbefore + nolditems, oldnullbitmap, itemsbefore + nolditems, itemsafter);
    }
  }
  return newarray ?? 0;
}

/**
 * array_ref : backwards compatibility wrapper for array_get_element
 *
 * This only works for detoasted/flattened varlena arrays, since the array
 * argument is declared as "ArrayType *".  However there's enough code like
 * that to justify preserving this API.
 */
export function array_ref(array: ArrayType, nSubscripts: number, indx: Arr<number>, arraytyplen: number, elmlen: number, elmbyval: boolean, elmalign: number, isNull: Arr<boolean>): Datum {
  return array_get_element(array ?? 0, nSubscripts, indx, arraytyplen, elmlen, elmbyval, elmalign, isNull);
}

/**
 * array_set : backwards compatibility wrapper for array_set_element
 *
 * This only works for detoasted/flattened varlena arrays, since the array
 * argument and result are declared as "ArrayType *".  However there's enough
 * code like that to justify preserving this API.
 */
export function array_set(array: ArrayType, nSubscripts: number, indx: Arr<number>, dataValue: Datum, isNull: boolean, arraytyplen: number, elmlen: number, elmbyval: boolean, elmalign: number): ArrayType {
  return ArrayType.of(pg_detoast_datum(DatumGetPointer(array_set_element(array ?? 0, nSubscripts, indx, dataValue, isNull, arraytyplen, elmlen, elmbyval, elmalign))));
}

/**
 * array_map()
 *
 * Map an array through an arbitrary expression.  Return a new array with
 * the same dimensions and each source element transformed by the given,
 * already-compiled expression.  Each source element is placed in the
 * innermost_caseval/innermost_casenull fields of the ExprState.
 *
 * Parameters are:
 * * arrayd: Datum representing array argument.
 * * exprstate: ExprState representing the per-element transformation.
 * * econtext: context for expression evaluation.
 * * retType: OID of element type of output array.  This must be the same as,
 *  or binary-compatible with, the result type of the expression.  It might
 *  be different from the input array's element type.
 * * amstate: workspace for array_map.  Must be zeroed by caller before
 *  first call, and not touched after that.
 *
 * It is legitimate to pass a freshly-zeroed ArrayMapState on each call,
 * but better performance can be had if the state can be preserved across
 * a series of calls.
 *
 * NB: caller must assure that input array is not NULL.  NULL elements in
 * the array are OK however.
 * NB: caller should be running in econtext's per-tuple memory context.
 */
export function array_map(arrayd: Datum, exprstate: ExprState, econtext: ExprContext, retType: Oid, amstate: ArrayMapState): Datum {
  const v: any = DatumGetAnyArrayP(arrayd);
  let result: ArrayType = null;
  let values: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  let dim: Arr<number> = null;
  let ndim: number = 0;
  let nitems: number = 0;
  let i: number = 0;
  let nbytes: number = 0;
  let dataoffset: number = 0;
  let hasnulls: boolean = false;
  let inpType: Oid = 0;
  let inp_typlen: number = 0;
  let inp_typbyval: boolean = false;
  let inp_typalign: number = 0;
  let typlen: number = 0;
  let typbyval: boolean = false;
  let typalign: number = 0;
  let typalignby: number = 0;
  let inp_extra: ArrayMetaState = null;
  let ret_extra: ArrayMetaState = null;
  const transform_source: Arr<Datum> = exprstate.innermost_caseval;
  const transform_source_isnull: Arr<boolean> = exprstate.innermost_casenull;
  inpType = isExpandedHeader(v) ? v.element_type : ArrayType.of(v).elemtype;
  ndim = isExpandedHeader(v) ? v.ndims : ArrayType.of(v).ndim;
  dim = isExpandedHeader(v) ? v.dims : arrAt(ArrayType.of(v).$add(ArrayType.$size), "i32");
  nitems = ArrayGetNItems(ndim, dim);
  // Check for empty array
  if (nitems <= 0) {
    // Return empty array
    return construct_empty_array(retType) ?? 0;
  }
  // We arrange to look up info about input and return element types only
  // once per series of calls, assuming the element type doesn't change
  // underneath us.
  inp_extra = amstate;
  ret_extra = amstate.ret_extra;
  if (inp_extra.element_type !== inpType) {
    get_typlenbyvalalign(inpType, inp_extra.typlen$, inp_extra.typbyval$, fieldRef(inp_extra, "typalign", "i8"));
    inp_extra.element_type = inpType;
  }
  inp_typlen = inp_extra.typlen;
  inp_typbyval = inp_extra.typbyval;
  inp_typalign = inp_extra.typalign;
  if (ret_extra.element_type !== retType) {
    get_typlenbyvalalign(retType, ret_extra.typlen$, ret_extra.typbyval$, fieldRef(ret_extra, "typalign", "i8"));
    ret_extra.element_type = retType;
  }
  typlen = ret_extra.typlen;
  typbyval = ret_extra.typbyval;
  typalign = ret_extra.typalign;
  typalignby = typalign_to_alignby(typalign);
  // Allocate temporary arrays for new values
  values = newArray<Datum>(nitems, 0);
  nulls = newArray(nitems, false);
  const iter = new array_iter();
  // Loop over source data
  array_iter_setup(iter, v, inp_typlen, inp_typbyval, inp_typalign);
  hasnulls = false;
  for (i = 0; i < nitems; i++) {
    // Get source element, checking for NULL
    transform_source[0] = array_iter_next(iter, transform_source_isnull, i);
    // Apply the given expression to source element
    values[i] = ExecEvalExpr(exprstate, econtext, subArr(nulls, i));
    if (nulls[i]) {
      hasnulls = true;
    } else {
      // Ensure data is not toasted
      if (typlen === -1) {
        values[i] = pg_detoast_datum(DatumGetPointer(values[i])) ?? 0;
      }
      // Update total result size
      nbytes = (typlen > 0 ? nbytes + typlen : typlen === -1 ? nbytes + VARSIZE_ANY(DatumGetPointer(values[i])) : nbytes + (strlen(DatumGetPointer(values[i])) + 1)) | 0;
      nbytes = alignDown(nbytes + (typalignby - 1), typalignby) | 0;
      // check for overflow of total request
      if (!(nbytes <= 0x3fffffff)) {
        throw ereport(21, $c, 3337, 'array_map')(errcode(261), errmsg("array size exceeds the maximum allowed (%zu)", 0x3fffffff));
      }
    }
  }
  // Allocate and fill the result array
  if (hasnulls) {
    dataoffset = alignDown(ArrayType.$size + 8 * ndim + Math.trunc((nitems + 7) / 8) + 7, 8) | 0;
    nbytes += dataoffset;
  } else {
    dataoffset = 0; // marker for no null bitmap
    nbytes = nbytes + alignDown(ArrayType.$size + 8 * ndim + 7, 8) | 0;
  }
  result = ArrayType.palloc(nbytes);
  SET_VARSIZE(result, nbytes);
  result.ndim = ndim;
  result.dataoffset = dataoffset;
  result.elemtype = retType;
  copyNumbers(arrAt(result.$add(ArrayType.$size), "i32"), 0, isExpandedHeader(v) ? v.dims : arrAt(ArrayType.of(v).$add(ArrayType.$size), "i32"), 0, "i32", ndim * 4);
  copyNumbers(arrAt(result.$add(ArrayType.$size + (4 * result.ndim)), "i32"), 0, isExpandedHeader(v) ? v.lbound : arrAt(ArrayType.of(v).$add(ArrayType.$size + (4 * ArrayType.of(v).ndim)), "i32"), 0, "i32", ndim * 4);
  CopyArrayEls(result, values, nulls, nitems, typlen, typbyval, typalign, false);
  // Note: do not risk trying to pfree the results of the called expression
  pfree(values);
  pfree(typed(nulls, "bool"));
  return result ?? 0;
}

/**
 * construct_array  --- simple method for constructing an array object
 *
 * elems: array of Datum items to become the array contents
 *     (NULL element values are not supported).
 * nelems: number of items
 * elmtype, elmlen, elmbyval, elmalign: info for the datatype of the items
 *
 * A palloc'd 1-D array object is constructed and returned.  Note that
 * elem values will be copied into the object even if pass-by-ref type.
 * Also note the result will be 0-D not 1-D if nelems = 0.
 *
 * NOTE: it would be cleaner to look up the elmlen/elmbval/elmalign info
 * from the system catalogs, given the elmtype.  However, the caller is
 * in a better position to cache this info across multiple uses, or even
 * to hard-wire values if the element type is hard-wired.
 */
export function construct_array(elems: Arr<Datum>, nelems: number, elmtype: Oid, elmlen: number, elmbyval: boolean, elmalign: number): ArrayType {
  const dims = new Int32Array(1);
  dims[0] = nelems;
  const lbs = new Int32Array(1);
  lbs[0] = 1;
  return construct_md_array(elems, null, 1, dims, lbs, elmtype, elmlen, elmbyval, elmalign);
}

/**
 * Like construct_array(), where elmtype must be a built-in type, and
 * elmlen/elmbyval/elmalign is looked up from hardcoded data.  This is often
 * useful when manipulating arrays from/for system catalogs.
 */
export function construct_array_builtin(elems: Arr<Datum>, nelems: number, elmtype: Oid): ArrayType {
  let elmlen: number = 0;
  let elmbyval: boolean = false;
  let elmalign: number = 0;
  switch (elmtype) {
    case CHAROID:
      elmlen = 1;
      elmbyval = true;
      elmalign = TYPALIGN_CHAR;
      break;
    case CSTRINGOID:
      elmlen = -2;
      elmbyval = false;
      elmalign = TYPALIGN_CHAR;
      break;
    case FLOAT4OID:
      elmlen = 4;
      elmbyval = true;
      elmalign = TYPALIGN_INT;
      break;
    case FLOAT8OID:
      elmlen = 8;
      elmbyval = true;
      elmalign = TYPALIGN_DOUBLE;
      break;
    case INT2OID:
      elmlen = 2;
      elmbyval = true;
      elmalign = TYPALIGN_SHORT;
      break;
    case INT4OID:
      elmlen = 4;
      elmbyval = true;
      elmalign = TYPALIGN_INT;
      break;
    case INT8OID:
      elmlen = 8;
      elmbyval = true;
      elmalign = TYPALIGN_DOUBLE;
      break;
    case NAMEOID:
      elmlen = NAMEDATALEN;
      elmbyval = false;
      elmalign = TYPALIGN_CHAR;
      break;
    case OIDOID:
    case REGTYPEOID:
      elmlen = 4;
      elmbyval = true;
      elmalign = TYPALIGN_INT;
      break;
    case TEXTOID:
      elmlen = -1;
      elmbyval = false;
      elmalign = TYPALIGN_INT;
      break;
    case TIDOID:
      elmlen = sizeof(ItemPointerData);
      elmbyval = false;
      elmalign = TYPALIGN_SHORT;
      break;
    case XIDOID:
      elmlen = 4;
      elmbyval = true;
      elmalign = TYPALIGN_INT;
      break;
    default:
      throw elog(21, $c, 3497, 'construct_array_builtin')("type %u not supported by construct_array_builtin()", elmtype);
      // keep compiler quiet
      elmlen = 0;
      elmbyval = false;
      elmalign = 0;
  }
  return construct_array(elems, nelems, elmtype, elmlen, elmbyval, elmalign);
}

/**
 * construct_md_array  --- simple method for constructing an array object
 *             with arbitrary dimensions and possible NULLs
 *
 * elems: array of Datum items to become the array contents
 * nulls: array of is-null flags (can be NULL if no nulls)
 * ndims: number of dimensions
 * dims: integer array with size of each dimension
 * lbs: integer array with lower bound of each dimension
 * elmtype, elmlen, elmbyval, elmalign: info for the datatype of the items
 *
 * A palloc'd ndims-D array object is constructed and returned.  Note that
 * elem values will be copied into the object even if pass-by-ref type.
 * Also note the result will be 0-D not ndims-D if any dims[i] = 0.
 *
 * NOTE: it would be cleaner to look up the elmlen/elmbval/elmalign info
 * from the system catalogs, given the elmtype.  However, the caller is
 * in a better position to cache this info across multiple uses, or even
 * to hard-wire values if the element type is hard-wired.
 */
export function construct_md_array(elems: Arr<Datum>, nulls: Arr<boolean>, ndims: number, dims: Arr<number>, lbs: Arr<number>, elmtype: Oid, elmlen: number, elmbyval: boolean, elmalign: number): ArrayType {
  let result: ArrayType = null;
  let hasnulls: boolean = false;
  let nbytes: number = 0;
  let dataoffset: number = 0;
  let i: number = 0;
  let nelems: number = 0;
  const elmalignby: number = typalign_to_alignby(elmalign);
  if (ndims < 0) {
    // we do allow zero-dimension arrays
    throw ereport(21, $c, 3544, 'construct_md_array')(errcode(50856066), errmsg("invalid number of dimensions: %d", ndims));
  }
  if (ndims > MAXDIM) {
    throw ereport(21, $c, 3548, 'construct_md_array')(errcode(261), errmsg("number of array dimensions (%d) exceeds the maximum allowed (%d)", ndims, 6));
  }
  // This checks for overflow of the array dimensions
  nelems = ArrayGetNItems(ndims, dims);
  ArrayCheckBounds(ndims, dims, lbs);
  // if ndims <= 0 or any dims[i] == 0, return empty array
  if (nelems <= 0) {
    return construct_empty_array(elmtype);
  }
  // compute required space
  nbytes = 0;
  hasnulls = false;
  for (i = 0; i < nelems; i++) {
    if (nulls !== null && nulls[i]) {
      hasnulls = true;
      continue;
    }
    // make sure data is not toasted
    if (elmlen === -1) {
      elems[i] = pg_detoast_datum(DatumGetPointer(elems[i])) ?? 0;
    }
    nbytes = (elmlen > 0 ? nbytes + elmlen : elmlen === -1 ? nbytes + VARSIZE_ANY(DatumGetPointer(elems[i])) : nbytes + (strlen(DatumGetPointer(elems[i])) + 1)) | 0;
    nbytes = alignDown(nbytes + (elmalignby - 1), elmalignby) | 0;
    // check for overflow of total request
    if (!(nbytes <= 0x3fffffff)) {
      throw ereport(21, $c, 3578, 'construct_md_array')(errcode(261), errmsg("array size exceeds the maximum allowed (%zu)", 0x3fffffff));
    }
  }
  // Allocate and initialize result array
  if (hasnulls) {
    dataoffset = alignDown(ArrayType.$size + 8 * ndims + Math.trunc((nelems + 7) / 8) + 7, 8) | 0;
    nbytes += dataoffset;
  } else {
    dataoffset = 0; // marker for no null bitmap
    nbytes = nbytes + alignDown(ArrayType.$size + 8 * ndims + 7, 8) | 0;
  }
  result = ArrayType.palloc(nbytes);
  SET_VARSIZE(result, nbytes);
  result.ndim = ndims;
  result.dataoffset = dataoffset;
  result.elemtype = elmtype;
  copyNumbers(arrAt(result.$add(ArrayType.$size), "i32"), 0, dims, 0, "i32", ndims * 4);
  copyNumbers(arrAt(result.$add(ArrayType.$size + (4 * result.ndim)), "i32"), 0, lbs, 0, "i32", ndims * 4);
  CopyArrayEls(result, elems, nulls, nelems, elmlen, elmbyval, elmalign, false);
  return result;
}

/** construct_empty_array  --- make a zero-dimensional array of given type */
export function construct_empty_array(elmtype: Oid): ArrayType {
  let result: ArrayType = null;
  result = ArrayType.palloc();
  SET_VARSIZE(result, ArrayType.$size);
  result.ndim = 0;
  result.dataoffset = 0;
  result.elemtype = elmtype;
  return result;
}

/**
 * construct_empty_expanded_array: make an empty expanded array
 * given only type information.  (metacache can be NULL if not needed.)
 */
export function construct_empty_expanded_array(element_type: Oid, parentcontext: MemoryContextData, metacache: ArrayMetaState): ExpandedArrayHeader {
  const array: ArrayType = construct_empty_array(element_type);
  let d: Datum = 0;
  d = expand_array(array ?? 0, parentcontext, metacache);
  pfree(array);
  return DatumGetEOHP(d) as any as ExpandedArrayHeader;
}

/**
 * deconstruct_array  --- simple method for extracting data from an array
 *
 * array: array object to examine (must not be NULL)
 * elmtype, elmlen, elmbyval, elmalign: info for the datatype of the items
 * elemsp: return value, set to point to palloc'd array of Datum values
 * nullsp: return value, set to point to palloc'd array of isnull markers
 * nelemsp: return value, set to number of extracted values
 *
 * The caller may pass nullsp == NULL if it does not support NULLs in the
 * array.  Note that this produces a very uninformative error message,
 * so do it only in cases where a NULL is really not expected.
 *
 * If array elements are pass-by-ref data type, the returned Datums will
 * be pointers into the array object.
 *
 * NOTE: it would be cleaner to look up the elmlen/elmbval/elmalign info
 * from the system catalogs, given the elmtype.  However, the caller is
 * in a better position to cache this info across multiple uses, or even
 * to hard-wire values if the element type is hard-wired.
 */
export function deconstruct_array(array: ArrayType, elmtype: Oid, elmlen: number, elmbyval: boolean, elmalign: number, elemsp: Arr<Arr<Datum>>, nullsp: Arr<Arr<boolean>>, nelemsp: Arr<number>): void {
  let $tmp: Ptr;
  let elems: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  let nelems: number = 0;
  let p: Ptr = null;
  let bitmap$: Mem = null, bitmap = 0;
  let bitmask: number = 0;
  let i: number = 0;
  const elmalignby: number = typalign_to_alignby(elmalign);
  nelems = ArrayGetNItems(array.ndim, arrAt(array.$add(ArrayType.$size), "i32"));
  elemsp[0] = elems = newArray<Datum>(nelems, 0);
  if (nullsp) {
    nullsp[0] = nulls = newArray(nelems, false);
  } else {
    nulls = null;
  }
  nelemsp[0] = nelems;
  p = array.$add(array.dataoffset !== 0 ? array.dataoffset : alignDown(ArrayType.$size + 8 * array.ndim + 7, 8));
  bitmap$ = memOf($tmp = array.dataoffset !== 0 ? array.$add(ArrayType.$size + (8 * array.ndim)) : null), bitmap = offOf($tmp);
  bitmask = 1;
  for (i = 0; i < nelems; i++) {
    // Get source element, checking for NULL
    if (bitmap$ !== null && (bitmap$.u8[bitmap] & bitmask) === 0) {
      elems[i] = 0;
      if (nulls) {
        nulls[i] = true;
      } else {
        throw ereport(21, $c, 3703, 'deconstruct_array')(errcode(67108994), errmsg("null array element not allowed in this context"));
      }
    } else {
      elems[i] = fetch_att(p, elmbyval, elmlen);
      p = elmlen > 0 ? p.$add(elmlen) : elmlen === -1 ? p.$add(VARSIZE_ANY(p)) : p.$add(strlen(p) + 1);
      p = alignPtr(p, elmalignby);
    }
    // advance bitmap pointer if any
    if (bitmap$ !== null) {
      bitmask <<= 1;
      if (bitmask === 0x100) {
        bitmap++;
        bitmask = 1;
      }
    }
  }
}

/**
 * Like deconstruct_array(), where elmtype must be a built-in type, and
 * elmlen/elmbyval/elmalign is looked up from hardcoded data.  This is often
 * useful when manipulating arrays from/for system catalogs.
 */
export function deconstruct_array_builtin(array: ArrayType, elmtype: Oid, elemsp: Arr<Arr<Datum>>, nullsp: Arr<Arr<boolean>>, nelemsp: Arr<number>): void {
  let elmlen: number = 0;
  let elmbyval: boolean = false;
  let elmalign: number = 0;
  switch (elmtype) {
    case CHAROID:
      elmlen = 1;
      elmbyval = true;
      elmalign = TYPALIGN_CHAR;
      break;
    case CSTRINGOID:
      elmlen = -2;
      elmbyval = false;
      elmalign = TYPALIGN_CHAR;
      break;
    case FLOAT8OID:
      elmlen = 8;
      elmbyval = true;
      elmalign = TYPALIGN_DOUBLE;
      break;
    case INT2OID:
      elmlen = 2;
      elmbyval = true;
      elmalign = TYPALIGN_SHORT;
      break;
    case INT4OID:
      elmlen = 4;
      elmbyval = true;
      elmalign = TYPALIGN_INT;
      break;
    case OIDOID:
      elmlen = 4;
      elmbyval = true;
      elmalign = TYPALIGN_INT;
      break;
    case TEXTOID:
      elmlen = -1;
      elmbyval = false;
      elmalign = TYPALIGN_INT;
      break;
    case TIDOID:
      elmlen = sizeof(ItemPointerData);
      elmbyval = false;
      elmalign = TYPALIGN_SHORT;
      break;
    default:
      throw elog(21, $c, 3792, 'deconstruct_array_builtin')("type %u not supported by deconstruct_array_builtin()", elmtype);
      // keep compiler quiet
      elmlen = 0;
      elmbyval = false;
      elmalign = 0;
  }
  deconstruct_array(array, elmtype, elmlen, elmbyval, elmalign, elemsp, nullsp, nelemsp);
}

/**
 * array_contains_nulls --- detect whether an array has any null elements
 *
 * This gives an accurate answer, whereas testing ARR_HASNULL only tells
 * if the array *might* contain a null.
 */
export function array_contains_nulls(array: ArrayType): boolean {
  let $tmp: Ptr;
  let nelems: number = 0;
  let bitmap$: Mem = null, bitmap = 0;
  let bitmask: number = 0;
  // Easy answer if there's no null bitmap
  if (array.dataoffset === 0) {
    return false;
  }
  nelems = ArrayGetNItems(array.ndim, arrAt(array.$add(ArrayType.$size), "i32"));
  bitmap$ = memOf($tmp = array.dataoffset !== 0 ? array.$add(ArrayType.$size + (8 * array.ndim)) : null), bitmap = offOf($tmp);
  // check whole bytes of the bitmap byte-at-a-time
  while (nelems >= 8) {
    if (bitmap$.u8[bitmap] !== 0xff) {
      return true;
    }
    bitmap++;
    nelems -= 8;
  }
  // check last partial byte
  bitmask = 1;
  while (nelems > 0) {
    if ((bitmap$.u8[bitmap] & bitmask) === 0) {
      return true;
    }
    bitmask <<= 1;
    nelems--;
  }
  return false;
}

/**
 * array_eq :
 *     compares two arrays for equality
 * result :
 *     returns true if the arrays are equal, false otherwise.
 *
 * Note: we do not use array_cmp here, since equality may be meaningful in
 * datatypes that don't have a total ordering (and hence no btree support).
 */
export function array_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const locfcinfo: FunctionCallInfoBaseData = callInfo(2);
  const array1: any = DatumGetAnyArrayP(fcinfo.args[0].value);
  const array2: any = DatumGetAnyArrayP(fcinfo.args[1].value);
  const collation: Oid = fcinfo.fncollation;
  const ndims1: number = isExpandedHeader(array1) ? array1.ndims : ArrayType.of(array1).ndim;
  const ndims2: number = isExpandedHeader(array2) ? array2.ndims : ArrayType.of(array2).ndim;
  const dims1: Arr<number> = isExpandedHeader(array1) ? array1.dims : arrAt(ArrayType.of(array1).$add(ArrayType.$size), "i32");
  const dims2: Arr<number> = isExpandedHeader(array2) ? array2.dims : arrAt(ArrayType.of(array2).$add(ArrayType.$size), "i32");
  const lbs1: Arr<number> = isExpandedHeader(array1) ? array1.lbound : arrAt(ArrayType.of(array1).$add(ArrayType.$size + (4 * ArrayType.of(array1).ndim)), "i32");
  const lbs2: Arr<number> = isExpandedHeader(array2) ? array2.lbound : arrAt(ArrayType.of(array2).$add(ArrayType.$size + (4 * ArrayType.of(array2).ndim)), "i32");
  const element_type: Oid = isExpandedHeader(array1) ? array1.element_type : ArrayType.of(array1).elemtype;
  let result: boolean = true;
  let nitems: number = 0;
  let typentry: TypeCacheEntry = null;
  let typlen: number = 0;
  let typbyval: boolean = false;
  let typalign: number = 0;
  let i: number = 0;
  if (element_type !== (isExpandedHeader(array2) ? array2.element_type : ArrayType.of(array2).elemtype)) {
    throw ereport(21, $c, 3880, 'array_eq')(errcode(67141764), errmsg("cannot compare arrays of different element types"));
  }
  // fast path if the arrays do not have the same dimensionality
  if (ndims1 !== ndims2 || compareAs(dims1, "i32", dims2, "i32", ndims1 * 4) !== 0 || compareAs(lbs1, "i32", lbs2, "i32", ndims1 * 4) !== 0) {
    result = false;
  } else {
    // We arrange to look up the equality function only once per series of
    // calls, assuming the element type doesn't change underneath us.  The
    // typcache is used so that we have no memory leakage when being used
    // as an index support function.
    typentry = fcinfo.flinfo.fn_extra;
    if (typentry === null || typentry.type_id !== element_type) {
      typentry = lookup_type_cache(element_type, TYPECACHE_EQ_OPR_FINFO);
      if (typentry.eq_opr_finfo.fn_oid === 0) {
        throw ereport(21, $c, 3904, 'array_eq')(errcode(52461700), errmsg("could not identify an equality operator for type %s", format_type_be(element_type)));
      }
      fcinfo.flinfo.fn_extra = typentry;
    }
    typlen = typentry.typlen;
    typbyval = typentry.typbyval;
    typalign = typentry.typalign;
    // apply the operator to each pair of array elements.
    locfcinfo.flinfo = typentry.eq_opr_finfo;
    locfcinfo.context = null;
    locfcinfo.resultinfo = null;
    locfcinfo.fncollation = collation;
    locfcinfo.isnull = false;
    locfcinfo.nargs = 2;
    // Loop over source data
    nitems = ArrayGetNItems(ndims1, dims1);
    const it1 = new array_iter();
    array_iter_setup(it1, array1, typlen, typbyval, typalign);
    const it2 = new array_iter();
    array_iter_setup(it2, array2, typlen, typbyval, typalign);
    for (i = 0; i < nitems; i++) {
      let elt1: Datum = 0;
      let elt2: Datum = 0;
      const isnull1 = [false];
      const isnull2 = [false];
      let oprresult: boolean = false;
      // Get elements, checking for NULL
      elt1 = array_iter_next(it1, isnull1, i);
      elt2 = array_iter_next(it2, isnull2, i);
      // We consider two NULLs equal; NULL and not-NULL are unequal.
      if (isnull1[0] && isnull2[0]) {
        continue;
      }
      if (isnull1[0] || isnull2[0]) {
        result = false;
        break;
      }
      // Apply the operator to the element pair; treat NULL as false
      locfcinfo.args[0].value = elt1;
      locfcinfo.args[0].isnull = false;
      locfcinfo.args[1].value = elt2;
      locfcinfo.args[1].isnull = false;
      locfcinfo.isnull = false;
      oprresult = DatumGetBool(locfcinfo.flinfo.fn_addr(locfcinfo));
      if (locfcinfo.isnull || !oprresult) {
        result = false;
        break;
      }
    }
  }
  // Avoid leaking memory when handed toasted input.
  if (!isExpandedHeader(array1)) {
    if (!samePtr(array1, DatumGetPointer(fcinfo.args[0].value))) {
      pfree(array1);
    }
  }
  if (!isExpandedHeader(array2)) {
    if (!samePtr(array2, DatumGetPointer(fcinfo.args[1].value))) {
      pfree(array2);
    }
  }
  return BoolGetDatum(result);
}

/**
 * array-array bool operators:
 *   Given two arrays, iterate comparison operators
 *   over the array. Uses logic similar to text comparison
 *   functions, except element-by-element instead of
 *   character-by-character.
 */
export function array_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(!DatumGetBool(array_eq(fcinfo)));
}

export function array_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(array_cmp(fcinfo) < 0);
}

export function array_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(array_cmp(fcinfo) > 0);
}

export function array_le(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(array_cmp(fcinfo) <= 0);
}

export function array_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(array_cmp(fcinfo) >= 0);
}

export function btarraycmp(fcinfo: FunctionCallInfoBaseData): Datum {
  return Int32GetDatum(array_cmp(fcinfo));
}

/**
 * array_cmp()
 * Internal comparison function for arrays.
 *
 * Returns -1, 0 or 1
 */
export function array_cmp(fcinfo: FunctionCallInfoBaseData): number {
  const locfcinfo: FunctionCallInfoBaseData = callInfo(2);
  const array1: any = DatumGetAnyArrayP(fcinfo.args[0].value);
  const array2: any = DatumGetAnyArrayP(fcinfo.args[1].value);
  const collation: Oid = fcinfo.fncollation;
  const ndims1: number = isExpandedHeader(array1) ? array1.ndims : ArrayType.of(array1).ndim;
  const ndims2: number = isExpandedHeader(array2) ? array2.ndims : ArrayType.of(array2).ndim;
  const dims1: Arr<number> = isExpandedHeader(array1) ? array1.dims : arrAt(ArrayType.of(array1).$add(ArrayType.$size), "i32");
  const dims2: Arr<number> = isExpandedHeader(array2) ? array2.dims : arrAt(ArrayType.of(array2).$add(ArrayType.$size), "i32");
  const nitems1: number = ArrayGetNItems(ndims1, dims1);
  const nitems2: number = ArrayGetNItems(ndims2, dims2);
  const element_type: Oid = isExpandedHeader(array1) ? array1.element_type : ArrayType.of(array1).elemtype;
  let result: number = 0;
  let typentry: TypeCacheEntry = null;
  let typlen: number = 0;
  let typbyval: boolean = false;
  let typalign: number = 0;
  let min_nitems: number = 0;
  let i: number = 0;
  if (element_type !== (isExpandedHeader(array2) ? array2.element_type : ArrayType.of(array2).elemtype)) {
    throw ereport(21, $c, 4049, 'array_cmp')(errcode(67141764), errmsg("cannot compare arrays of different element types"));
  }
  // We arrange to look up the comparison function only once per series of
  // calls, assuming the element type doesn't change underneath us. The
  // typcache is used so that we have no memory leakage when being used as
  // an index support function.
  typentry = fcinfo.flinfo.fn_extra;
  if (typentry === null || typentry.type_id !== element_type) {
    typentry = lookup_type_cache(element_type, TYPECACHE_CMP_PROC_FINFO);
    if (typentry.cmp_proc_finfo.fn_oid === 0) {
      throw ereport(21, $c, 4066, 'array_cmp')(errcode(52461700), errmsg("could not identify a comparison function for type %s", format_type_be(element_type)));
    }
    fcinfo.flinfo.fn_extra = typentry;
  }
  typlen = typentry.typlen;
  typbyval = typentry.typbyval;
  typalign = typentry.typalign;
  // apply the operator to each pair of array elements.
  locfcinfo.flinfo = typentry.cmp_proc_finfo;
  locfcinfo.context = null;
  locfcinfo.resultinfo = null;
  locfcinfo.fncollation = collation;
  locfcinfo.isnull = false;
  locfcinfo.nargs = 2;
  // Loop over source data
  min_nitems = nitems1 < nitems2 ? nitems1 : nitems2;
  const it1 = new array_iter();
  array_iter_setup(it1, array1, typlen, typbyval, typalign);
  const it2 = new array_iter();
  array_iter_setup(it2, array2, typlen, typbyval, typalign);
  for (i = 0; i < min_nitems; i++) {
    let elt1: Datum = 0;
    let elt2: Datum = 0;
    const isnull1 = [false];
    const isnull2 = [false];
    let cmpresult: number = 0;
    // Get elements, checking for NULL
    elt1 = array_iter_next(it1, isnull1, i);
    elt2 = array_iter_next(it2, isnull2, i);
    // We consider two NULLs equal; NULL > not-NULL.
    if (isnull1[0] && isnull2[0]) {
      continue;
    }
    if (isnull1[0]) {
      // arg1 is greater than arg2
      result = 1;
      break;
    }
    if (isnull2[0]) {
      // arg1 is less than arg2
      result = -1;
      break;
    }
    // Compare the pair of elements
    locfcinfo.args[0].value = elt1;
    locfcinfo.args[0].isnull = false;
    locfcinfo.args[1].value = elt2;
    locfcinfo.args[1].isnull = false;
    cmpresult = DatumGetInt32(locfcinfo.flinfo.fn_addr(locfcinfo));
    // We don't expect comparison support functions to return null
    if (cmpresult === 0) {
      continue;
    }
    // equal
    if (cmpresult < 0) {
      // arg1 is less than arg2
      result = -1;
      break;
    } else {
      // arg1 is greater than arg2
      result = 1;
      break;
    }
  }
  // If arrays contain same data (up to end of shorter one), apply
  // additional rules to sort by dimensionality.  The relative significance
  // of the different bits of information is historical; mainly we just care
  // that we don't say "equal" for arrays of different dimensionality.
  if (result === 0) {
    if (nitems1 !== nitems2) {
      result = nitems1 < nitems2 ? -1 : 1;
    } else if (ndims1 !== ndims2) {
      result = ndims1 < ndims2 ? -1 : 1;
    } else {
      for (i = 0; i < ndims1; i++) {
        if (dims1[i] !== dims2[i]) {
          result = dims1[i] < dims2[i] ? -1 : 1;
          break;
        }
      }
      if (result === 0) {
        const lbound1: Arr<number> = isExpandedHeader(array1) ? array1.lbound : arrAt(ArrayType.of(array1).$add(ArrayType.$size + (4 * ArrayType.of(array1).ndim)), "i32");
        const lbound2: Arr<number> = isExpandedHeader(array2) ? array2.lbound : arrAt(ArrayType.of(array2).$add(ArrayType.$size + (4 * ArrayType.of(array2).ndim)), "i32");
        for (i = 0; i < ndims1; i++) {
          if (lbound1[i] !== lbound2[i]) {
            result = lbound1[i] < lbound2[i] ? -1 : 1;
            break;
          }
        }
      }
    }
  }
  // Avoid leaking memory when handed toasted input.
  if (!isExpandedHeader(array1)) {
    if (!samePtr(array1, DatumGetPointer(fcinfo.args[0].value))) {
      pfree(array1);
    }
  }
  if (!isExpandedHeader(array2)) {
    if (!samePtr(array2, DatumGetPointer(fcinfo.args[1].value))) {
      pfree(array2);
    }
  }
  return result;
}

/**
 * array hashing
 *   Hash the elements and combine the results.
 */
export function hash_array(fcinfo: FunctionCallInfoBaseData): Datum {
  const locfcinfo: FunctionCallInfoBaseData = callInfo(1);
  const array: any = DatumGetAnyArrayP(fcinfo.args[0].value);
  const ndims: number = isExpandedHeader(array) ? array.ndims : ArrayType.of(array).ndim;
  const dims: Arr<number> = isExpandedHeader(array) ? array.dims : arrAt(ArrayType.of(array).$add(ArrayType.$size), "i32");
  const element_type: Oid = isExpandedHeader(array) ? array.element_type : ArrayType.of(array).elemtype;
  let result: number = 1;
  let nitems: number = 0;
  let typentry: TypeCacheEntry = null;
  let typlen: number = 0;
  let typbyval: boolean = false;
  let typalign: number = 0;
  let i: number = 0;
  // We arrange to look up the hash function only once per series of calls,
  // assuming the element type doesn't change underneath us.  The typcache
  // is used so that we have no memory leakage when being used as an index
  // support function.
  typentry = fcinfo.flinfo.fn_extra;
  if (typentry === null || typentry.type_id !== element_type) {
    typentry = lookup_type_cache(element_type, TYPECACHE_HASH_PROC_FINFO);
    if (typentry.hash_proc_finfo.fn_oid === 0 && element_type !== RECORDOID) {
      throw ereport(21, $c, 4227, 'hash_array')(errcode(52461700), errmsg("could not identify a hash function for type %s", format_type_be(element_type)));
    }
    // The type cache doesn't believe that record is hashable (see
    // cache_record_field_properties()), but since we're here, we're
    // committed to hashing, so we can assume it does.  Worst case, if any
    // components of the record don't support hashing, we will fail at
    // execution.
    if (element_type === RECORDOID) {
      let oldcontext: MemoryContextData = null;
      let record_typentry: TypeCacheEntry = null;
      oldcontext = MemoryContextSwitchTo(fcinfo.flinfo.fn_mcxt);
      // Make fake type cache entry structure.  Note that we can't just
      // modify typentry, since that points directly into the type
      // cache.
      record_typentry = new TypeCacheEntry();
      record_typentry.type_id = element_type;
      // fill in what we need below
      record_typentry.typlen = typentry.typlen;
      record_typentry.typbyval = typentry.typbyval;
      record_typentry.typalign = typentry.typalign;
      fmgr_info(F_HASH_RECORD, record_typentry.hash_proc_finfo);
      MemoryContextSwitchTo(oldcontext);
      typentry = record_typentry;
    }
    fcinfo.flinfo.fn_extra = typentry;
  }
  typlen = typentry.typlen;
  typbyval = typentry.typbyval;
  typalign = typentry.typalign;
  // apply the hash function to each array element.
  locfcinfo.flinfo = typentry.hash_proc_finfo;
  locfcinfo.context = null;
  locfcinfo.resultinfo = null;
  locfcinfo.fncollation = fcinfo.fncollation;
  locfcinfo.isnull = false;
  locfcinfo.nargs = 1;
  // Loop over source data
  nitems = ArrayGetNItems(ndims, dims);
  const iter = new array_iter();
  array_iter_setup(iter, array, typlen, typbyval, typalign);
  for (i = 0; i < nitems; i++) {
    let elt: Datum = 0;
    const isnull = [false];
    let elthash: number = 0;
    // Get element, checking for NULL
    elt = array_iter_next(iter, isnull, i);
    if (isnull[0]) {
      // Treat nulls as having hashvalue 0
      elthash = 0;
    } else {
      // Apply the hash function
      locfcinfo.args[0].value = elt;
      locfcinfo.args[0].isnull = false;
      elthash = DatumGetUInt32(locfcinfo.flinfo.fn_addr(locfcinfo));
      // We don't expect hash functions to return null
    }
    // Combine hash values of successive elements by multiplying the
    // current value by 31 and adding on the new element's hash value.
    //
    // The result is a sum in which each element's hash value is
    // multiplied by a different power of 31. This is modulo 2^32
    // arithmetic, and the powers of 31 modulo 2^32 form a cyclic group of
    // order 2^27. So for arrays of up to 2^27 elements, each element's
    // hash value is multiplied by a different (odd) number, resulting in
    // a good mixing of all the elements' hash values.
    result = (((((result << 5) >>> 0) - result) >>> 0) + elthash) >>> 0;
  }
  // Avoid leaking memory when handed toasted input.
  if (!isExpandedHeader(array)) {
    if (!samePtr(array, DatumGetPointer(fcinfo.args[0].value))) {
      pfree(array);
    }
  }
  return UInt32GetDatum(result);
}

/**
 * Returns 64-bit value by hashing a value to a 64-bit value, with a seed.
 * Otherwise, similar to hash_array.
 */
export function hash_array_extended(fcinfo: FunctionCallInfoBaseData): Datum {
  const locfcinfo: FunctionCallInfoBaseData = callInfo(2);
  const array: any = DatumGetAnyArrayP(fcinfo.args[0].value);
  const seed: bigint = BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value));
  const ndims: number = isExpandedHeader(array) ? array.ndims : ArrayType.of(array).ndim;
  const dims: Arr<number> = isExpandedHeader(array) ? array.dims : arrAt(ArrayType.of(array).$add(ArrayType.$size), "i32");
  const element_type: Oid = isExpandedHeader(array) ? array.element_type : ArrayType.of(array).elemtype;
  let result: bigint = 1n;
  let nitems: number = 0;
  let typentry: TypeCacheEntry = null;
  let typlen: number = 0;
  let typbyval: boolean = false;
  let typalign: number = 0;
  let i: number = 0;
  typentry = fcinfo.flinfo.fn_extra;
  if (typentry === null || typentry.type_id !== element_type) {
    typentry = lookup_type_cache(element_type, TYPECACHE_HASH_EXTENDED_PROC_FINFO);
    if (typentry.hash_extended_proc_finfo.fn_oid === 0) {
      throw ereport(21, $c, 4355, 'hash_array_extended')(errcode(52461700), errmsg("could not identify an extended hash function for type %s", format_type_be(element_type)));
    }
    fcinfo.flinfo.fn_extra = typentry;
  }
  typlen = typentry.typlen;
  typbyval = typentry.typbyval;
  typalign = typentry.typalign;
  locfcinfo.flinfo = typentry.hash_extended_proc_finfo;
  locfcinfo.context = null;
  locfcinfo.resultinfo = null;
  locfcinfo.fncollation = fcinfo.fncollation;
  locfcinfo.isnull = false;
  locfcinfo.nargs = 2;
  // Loop over source data
  nitems = ArrayGetNItems(ndims, dims);
  const iter = new array_iter();
  array_iter_setup(iter, array, typlen, typbyval, typalign);
  for (i = 0; i < nitems; i++) {
    let elt: Datum = 0;
    const isnull = [false];
    let elthash: bigint = 0n;
    // Get element, checking for NULL
    elt = array_iter_next(iter, isnull, i);
    if (isnull[0]) {
      elthash = 0n;
    } else {
      // Apply the hash function
      locfcinfo.args[0].value = elt;
      locfcinfo.args[0].isnull = false;
      locfcinfo.args[1].value = Int64GetDatum(BigInt.asIntN(64, seed));
      locfcinfo.args[1].isnull = false;
      elthash = DatumGetUInt64(locfcinfo.flinfo.fn_addr(locfcinfo));
      // We don't expect hash functions to return null
    }
    result = BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, result << 5n) - result) + elthash);
  }
  if (!isExpandedHeader(array)) {
    if (!samePtr(array, DatumGetPointer(fcinfo.args[0].value))) {
      pfree(array);
    }
  }
  return UInt64GetDatum(result);
}

// array overlap/containment comparisons
//   These use the same methods of comparing array elements as array_eq.
//   We consider only the elements of the arrays, ignoring dimensionality.

/**
 * array_contain_compare :
 *     compares two arrays for overlap/containment
 *
 * When matchall is true, return true if all members of array1 are in array2.
 * When matchall is false, return true if any members of array1 are in array2.
 */
export function array_contain_compare(array1: any, array2: any, collation: Oid, matchall: boolean, fn_extra: Arr<any>): boolean {
  const locfcinfo: FunctionCallInfoBaseData = callInfo(2);
  let result: boolean = matchall;
  const element_type: Oid = isExpandedHeader(array1) ? array1.element_type : ArrayType.of(array1).elemtype;
  let typentry: TypeCacheEntry = null;
  let nelems1: number = 0;
  const values2 = [null] as Arr<Arr<Datum>>;
  const nulls2 = [null] as Arr<Arr<boolean>>;
  const nelems2 = [0];
  let typlen: number = 0;
  let typbyval: boolean = false;
  let typalign: number = 0;
  let i: number = 0;
  let j: number = 0;
  if (element_type !== (isExpandedHeader(array2) ? array2.element_type : ArrayType.of(array2).elemtype)) {
    throw ereport(21, $c, 4440, 'array_contain_compare')(errcode(67141764), errmsg("cannot compare arrays of different element types"));
  }
  // We arrange to look up the equality function only once per series of
  // calls, assuming the element type doesn't change underneath us.  The
  // typcache is used so that we have no memory leakage when being used as
  // an index support function.
  typentry = fn_extra[0];
  if (typentry === null || typentry.type_id !== element_type) {
    typentry = lookup_type_cache(element_type, TYPECACHE_EQ_OPR_FINFO);
    if (typentry.eq_opr_finfo.fn_oid === 0) {
      throw ereport(21, $c, 4457, 'array_contain_compare')(errcode(52461700), errmsg("could not identify an equality operator for type %s", format_type_be(element_type)));
    }
    fn_extra[0] = typentry;
  }
  typlen = typentry.typlen;
  typbyval = typentry.typbyval;
  typalign = typentry.typalign;
  // Since we probably will need to scan array2 multiple times, it's
  // worthwhile to use deconstruct_array on it.  We scan array1 the hard way
  // however, since we very likely won't need to look at all of it.
  if (isExpandedHeader(array2)) {
    // This should be safe even if input is read-only
    deconstruct_expanded_array(array2);
    values2[0] = array2.dvalues;
    nulls2[0] = array2.dnulls;
    nelems2[0] = array2.nelems;
  } else {
    deconstruct_array(ArrayType.of(array2), element_type, typlen, typbyval, typalign, values2, nulls2, nelems2);
  }
  // Apply the comparison operator to each pair of array elements.
  locfcinfo.flinfo = typentry.eq_opr_finfo;
  locfcinfo.context = null;
  locfcinfo.resultinfo = null;
  locfcinfo.fncollation = collation;
  locfcinfo.isnull = false;
  locfcinfo.nargs = 2;
  // Loop over source data
  nelems1 = ArrayGetNItems(isExpandedHeader(array1) ? array1.ndims : ArrayType.of(array1).ndim, isExpandedHeader(array1) ? array1.dims : arrAt(toBytes(array1).$add(ArrayType.$size), "i32"));
  const it1 = new array_iter();
  array_iter_setup(it1, array1, typlen, typbyval, typalign);
  for (i = 0; i < nelems1; i++) {
    let elt1: Datum = 0;
    const isnull1 = [false];
    // Get element, checking for NULL
    elt1 = array_iter_next(it1, isnull1, i);
    // We assume that the comparison operator is strict, so a NULL can't
    // match anything.  XXX this diverges from the "NULL=NULL" behavior of
    // array_eq, should we act like that?
    if (isnull1[0]) {
      if (matchall) {
        result = false;
        break;
      }
      continue;
    }
    for (j = 0; j < nelems2[0]; j++) {
      const elt2: Datum = values2[0][j];
      const isnull2: boolean = nulls2[0] ? nulls2[0][j] : false;
      let oprresult: boolean = false;
      if (isnull2) {
        continue;
      }
      // can't match
      // Apply the operator to the element pair; treat NULL as false
      locfcinfo.args[0].value = elt1;
      locfcinfo.args[0].isnull = false;
      locfcinfo.args[1].value = elt2;
      locfcinfo.args[1].isnull = false;
      locfcinfo.isnull = false;
      oprresult = DatumGetBool(locfcinfo.flinfo.fn_addr(locfcinfo));
      if (!locfcinfo.isnull && oprresult) {
        break;
      }
    }
    if (j < nelems2[0]) {
      // found a match for elt1
      if (!matchall) {
        result = true;
        break;
      }
    } else {
      // no match for elt1
      if (matchall) {
        result = false;
        break;
      }
    }
  }
  return result;
}

export function arrayoverlap(fcinfo: FunctionCallInfoBaseData): Datum {
  const array1: any = DatumGetAnyArrayP(fcinfo.args[0].value);
  const array2: any = DatumGetAnyArrayP(fcinfo.args[1].value);
  const collation: Oid = fcinfo.fncollation;
  let result: boolean = false;
  result = array_contain_compare(array1, array2, collation, false, fcinfo.flinfo.fn_extra$);
  // Avoid leaking memory when handed toasted input.
  if (!isExpandedHeader(array1)) {
    if (!samePtr(array1, DatumGetPointer(fcinfo.args[0].value))) {
      pfree(array1);
    }
  }
  if (!isExpandedHeader(array2)) {
    if (!samePtr(array2, DatumGetPointer(fcinfo.args[1].value))) {
      pfree(array2);
    }
  }
  return BoolGetDatum(result);
}

export function arraycontains(fcinfo: FunctionCallInfoBaseData): Datum {
  const array1: any = DatumGetAnyArrayP(fcinfo.args[0].value);
  const array2: any = DatumGetAnyArrayP(fcinfo.args[1].value);
  const collation: Oid = fcinfo.fncollation;
  let result: boolean = false;
  result = array_contain_compare(array2, array1, collation, true, fcinfo.flinfo.fn_extra$);
  // Avoid leaking memory when handed toasted input.
  if (!isExpandedHeader(array1)) {
    if (!samePtr(array1, DatumGetPointer(fcinfo.args[0].value))) {
      pfree(array1);
    }
  }
  if (!isExpandedHeader(array2)) {
    if (!samePtr(array2, DatumGetPointer(fcinfo.args[1].value))) {
      pfree(array2);
    }
  }
  return BoolGetDatum(result);
}

export function arraycontained(fcinfo: FunctionCallInfoBaseData): Datum {
  const array1: any = DatumGetAnyArrayP(fcinfo.args[0].value);
  const array2: any = DatumGetAnyArrayP(fcinfo.args[1].value);
  const collation: Oid = fcinfo.fncollation;
  let result: boolean = false;
  result = array_contain_compare(array1, array2, collation, true, fcinfo.flinfo.fn_extra$);
  // Avoid leaking memory when handed toasted input.
  if (!isExpandedHeader(array1)) {
    if (!samePtr(array1, DatumGetPointer(fcinfo.args[0].value))) {
      pfree(array1);
    }
  }
  if (!isExpandedHeader(array2)) {
    if (!samePtr(array2, DatumGetPointer(fcinfo.args[1].value))) {
      pfree(array2);
    }
  }
  return BoolGetDatum(result);
}

// Array iteration functions
//   These functions are used to iterate efficiently through arrays

/**
 * array_create_iterator --- set up to iterate through an array
 *
 * If slice_ndim is zero, we will iterate element-by-element; the returned
 * datums are of the array's element type.
 *
 * If slice_ndim is 1..ARR_NDIM(arr), we will iterate by slices: the
 * returned datums are of the same array type as 'arr', but of size
 * equal to the rightmost N dimensions of 'arr'.
 *
 * The passed-in array must remain valid for the lifetime of the iterator.
 */
export function array_create_iterator(arr: ArrayType, slice_ndim: number, mstate: ArrayMetaState): ArrayIteratorData {
  const iterator: ArrayIteratorData = new ArrayIteratorData();
  // Sanity-check inputs --- caller should have got this right already
  if (slice_ndim < 0 || slice_ndim > arr.ndim) {
    throw elog(21, $c, 4646, 'array_create_iterator')("invalid arguments to array_create_iterator");
  }
  // Remember basic info about the array and its element type
  iterator.arr = arr;
  iterator.nullbitmap = arr.dataoffset !== 0 ? arr.$add(ArrayType.$size + (8 * arr.ndim)) : null;
  iterator.nitems = ArrayGetNItems(arr.ndim, arrAt(arr.$add(ArrayType.$size), "i32"));
  if (mstate !== null) {
    iterator.typlen = mstate.typlen;
    iterator.typbyval = mstate.typbyval;
    iterator.typalign = mstate.typalign;
  } else {
    get_typlenbyvalalign(arr.elemtype, iterator.typlen$, iterator.typbyval$, fieldRef(iterator, "typalign", "i8"));
  }
  iterator.typalignby = typalign_to_alignby(iterator.typalign);
  // Remember the slicing parameters.
  iterator.slice_ndim = slice_ndim;
  if (slice_ndim > 0) {
    // Get pointers into the array's dims and lbound arrays to represent
    // the dims/lbound arrays of a slice.  These are the same as the
    // rightmost N dimensions of the array.
    iterator.slice_dims = subArr(subArr(arrAt(arr.$add(ArrayType.$size), "i32"), arr.ndim), -slice_ndim);
    iterator.slice_lbound = subArr(subArr(arrAt(arr.$add(ArrayType.$size + (4 * arr.ndim)), "i32"), arr.ndim), -slice_ndim);
    // Compute number of elements in a slice.
    iterator.slice_len = ArrayGetNItems(slice_ndim, iterator.slice_dims);
    // Create workspace for building sub-arrays.
    iterator.slice_values = newArray<Datum>(iterator.slice_len, 0);
    iterator.slice_nulls = newArray(iterator.slice_len, false);
  }
  // Initialize our data pointer and linear element number.  These will
  // advance through the array during array_iterate().
  iterator.data_ptr = arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8));
  iterator.current_item = 0;
  return iterator;
}

/**
 * Iterate through the array referenced by 'iterator'.
 *
 * As long as there is another element (or slice), return it into
 * *value / *isnull, and return true.  Return false when no more data.
 */
export function array_iterate(iterator: ArrayIteratorData, value: Arr<Datum>, isnull: Arr<boolean>): boolean {
  // Done if we have reached the end of the array
  if (iterator.current_item >= iterator.nitems) {
    return false;
  }
  if (iterator.slice_ndim === 0) {
    // Scalar case: return one element.
    if (array_get_isnull(iterator.nullbitmap, iterator.current_item++)) {
      isnull[0] = true;
      value[0] = 0;
    } else {
      // non-NULL, so fetch the individual Datum to return
      let p: Ptr = iterator.data_ptr;
      isnull[0] = false;
      value[0] = fetch_att(p, iterator.typbyval, iterator.typlen);
      // Move our data pointer forward to the next element
      p = iterator.typlen > 0 ? p.$add(iterator.typlen) : iterator.typlen === -1 ? p.$add(VARSIZE_ANY(p)) : p.$add(strlen(p) + 1);
      p = alignPtr(p, iterator.typalignby);
      iterator.data_ptr = p;
    }
  } else {
    // Slice case: build and return an array of the requested size.
    let result: ArrayType = null;
    const values: Arr<Datum> = iterator.slice_values;
    const nulls: Arr<boolean> = iterator.slice_nulls;
    let p: Ptr = iterator.data_ptr;
    let i: number = 0;
    for (i = 0; i < iterator.slice_len; i++) {
      if (array_get_isnull(iterator.nullbitmap, iterator.current_item++)) {
        nulls[i] = true;
        values[i] = 0;
      } else {
        nulls[i] = false;
        values[i] = fetch_att(p, iterator.typbyval, iterator.typlen);
        // Move our data pointer forward to the next element
        p = iterator.typlen > 0 ? p.$add(iterator.typlen) : iterator.typlen === -1 ? p.$add(VARSIZE_ANY(p)) : p.$add(strlen(p) + 1);
        p = alignPtr(p, iterator.typalignby);
      }
    }
    iterator.data_ptr = p;
    result = construct_md_array(values, nulls, iterator.slice_ndim, iterator.slice_dims, iterator.slice_lbound, iterator.arr.elemtype, iterator.typlen, iterator.typbyval, iterator.typalign);
    isnull[0] = false;
    value[0] = result ?? 0;
  }
  return true;
}

/** Release an ArrayIterator data structure */
export function array_free_iterator(iterator: ArrayIteratorData): void {
  if (iterator.slice_ndim > 0) {
    pfree(iterator.slice_values);
    pfree(typed(iterator.slice_nulls, "bool"));
  }
  pfree(iterator);
}

// /

// |      Support  Routines        |

// /

/**
 * Check whether a specific array element is NULL
 *
 * nullbitmap: pointer to array's null bitmap (NULL if none)
 * offset: 0-based linear element number of array element
 */
export function array_get_isnull(nullbitmap: Ptr, offset: number): boolean {
  if (nullbitmap === null) {
    return false; // assume not null
  }
  if (nullbitmap.$m.u8[nullbitmap.$o + Math.trunc(offset / 8)] & 1 << offset % 8) {
    return false; // not null
  }
  return true;
}

/**
 * Set a specific array element's null-bitmap entry
 *
 * nullbitmap: pointer to array's null bitmap (mustn't be NULL)
 * offset: 0-based linear element number of array element
 * isNull: null status to set
 */
export function array_set_isnull(nullbitmap_in: Ptr, offset: number, isNull: boolean): void {
  let nullbitmap$ = memOf(nullbitmap_in), nullbitmap = offOf(nullbitmap_in);
  let bitmask: number = 0;
  nullbitmap += Math.trunc(offset / 8);
  bitmask = 1 << offset % 8;
  if (isNull) {
    nullbitmap$.u8[nullbitmap] &= ~bitmask;
  } else {
    nullbitmap$.u8[nullbitmap] |= bitmask;
  }
}

/**
 * Fetch array element at pointer, converted correctly to a Datum
 *
 * Caller must have handled case of NULL element
 */
export function ArrayCast(value: Ptr, byval: boolean, len: number): Datum {
  return fetch_att(value, byval, len);
}

/**
 * Copy datum to *dest and return total space used (including align padding)
 *
 * Caller must have handled case of NULL element
 */
export function ArrayCastAndSet(src: Datum, typlen: number, typbyval: boolean, typalignby: number, dest: Ptr): number {
  let inc: number = 0;
  if (typlen > 0) {
    if (typbyval) {
      store_att_byval(dest, src, typlen);
    } else {
      copyAs(dest, "mem", DatumGetPointer(src), "any", typlen);
    }
    inc = alignDown(typlen + (typalignby - 1), typalignby) | 0;
  } else {
    inc = (typlen > 0 ? 0 + typlen : typlen === -1 ? 0 + VARSIZE_ANY(DatumGetPointer(src)) : 0 + (strlen(DatumGetPointer(src)) + 1)) | 0;
    copyAs(dest, "mem", DatumGetPointer(src), "any", inc);
    inc = alignDown(inc + (typalignby - 1), typalignby) | 0;
  }
  return inc;
}

/**
 * Advance ptr over nitems array elements
 *
 * ptr: starting location in array
 * offset: 0-based linear element number of first element (the one at *ptr)
 * nullbitmap: start of array's null bitmap, or NULL if none
 * nitems: number of array elements to advance over (>= 0)
 * typlen, typbyval, typalign: storage parameters of array element datatype
 *
 * It is caller's responsibility to ensure that nitems is within range
 */
export function array_seek(ptr: Ptr, offset: number, nullbitmap_in: Ptr, nitems: number, typlen: number, typbyval: boolean, typalign: number): Ptr {
  let nullbitmap$ = memOf(nullbitmap_in), nullbitmap = offOf(nullbitmap_in);
  const typalignby: number = typalign_to_alignby(typalign);
  let bitmask: number = 0;
  let i: number = 0;
  // easy if fixed-size elements and no NULLs
  if (typlen > 0 && nullbitmap$ === null) {
    return ptr.$add(nitems * alignDown(typlen + (typalignby - 1), typalignby));
  }
  // seems worth having separate loops for NULL and no-NULLs cases
  if (nullbitmap$ !== null) {
    nullbitmap += Math.trunc(offset / 8);
    bitmask = 1 << offset % 8;
    for (i = 0; i < nitems; i++) {
      if (nullbitmap$.u8[nullbitmap] & bitmask) {
        ptr = typlen > 0 ? ptr.$add(typlen) : typlen === -1 ? ptr.$add(VARSIZE_ANY(ptr)) : ptr.$add(strlen(ptr) + 1);
        ptr = alignPtr(ptr, typalignby);
      }
      bitmask <<= 1;
      if (bitmask === 0x100) {
        nullbitmap++;
        bitmask = 1;
      }
    }
  } else {
    for (i = 0; i < nitems; i++) {
      ptr = typlen > 0 ? ptr.$add(typlen) : typlen === -1 ? ptr.$add(VARSIZE_ANY(ptr)) : ptr.$add(strlen(ptr) + 1);
      ptr = alignPtr(ptr, typalignby);
    }
  }
  return ptr;
}

/**
 * Compute total size of the nitems array elements starting at *ptr
 *
 * Parameters same as for array_seek
 */
export function array_nelems_size(ptr: Ptr, offset: number, nullbitmap: Ptr, nitems: number, typlen: number, typbyval: boolean, typalign: number): number {
  return array_seek(ptr, offset, nullbitmap, nitems, typlen, typbyval, typalign).$o - ptr.$o | 0;
}

/**
 * Copy nitems array elements from srcptr to destptr
 *
 * destptr: starting destination location (must be enough room!)
 * nitems: number of array elements to copy (>= 0)
 * srcptr: starting location in source array
 * offset: 0-based linear element number of first element (the one at *srcptr)
 * nullbitmap: start of source array's null bitmap, or NULL if none
 * typlen, typbyval, typalign: storage parameters of array element datatype
 *
 * Returns number of bytes copied
 *
 * NB: this does not take care of setting up the destination's null bitmap!
 */
export function array_copy(destptr: Ptr, nitems: number, srcptr: Ptr, offset: number, nullbitmap: Ptr, typlen: number, typbyval: boolean, typalign: number): number {
  let numbytes: number = 0;
  numbytes = array_nelems_size(srcptr, offset, nullbitmap, nitems, typlen, typbyval, typalign);
  memcpy(destptr, srcptr, numbytes);
  return numbytes;
}

/**
 * Copy nitems null-bitmap bits from source to destination
 *
 * destbitmap: start of destination array's null bitmap (mustn't be NULL)
 * destoffset: 0-based linear element number of first dest element
 * srcbitmap: start of source array's null bitmap, or NULL if none
 * srcoffset: 0-based linear element number of first source element
 * nitems: number of bits to copy (>= 0)
 *
 * If srcbitmap is NULL then we assume the source is all-non-NULL and
 * fill 1's into the destination bitmap.  Note that only the specified
 * bits in the destination map are changed, not any before or after.
 *
 * Note: this could certainly be optimized using standard bitblt methods.
 * However, it's not clear that the typical Postgres array has enough elements
 * to make it worth worrying too much.  For the moment, KISS.
 */
export function array_bitmap_copy(destbitmap_in: Ptr, destoffset: number, srcbitmap_in: Ptr, srcoffset: number, nitems: number): void {
  let destbitmap$ = memOf(destbitmap_in), destbitmap = offOf(destbitmap_in);
  let srcbitmap$ = memOf(srcbitmap_in), srcbitmap = offOf(srcbitmap_in);
  let destbitmask: number = 0;
  let destbitval: number = 0;
  let srcbitmask: number = 0;
  let srcbitval: number = 0;
  if (nitems <= 0) {
    return; // don't risk fetch off end of memory
  }
  destbitmap += Math.trunc(destoffset / 8);
  destbitmask = 1 << destoffset % 8;
  destbitval = destbitmap$.u8[destbitmap];
  if (srcbitmap$ !== null) {
    srcbitmap += Math.trunc(srcoffset / 8);
    srcbitmask = 1 << srcoffset % 8;
    srcbitval = srcbitmap$.u8[srcbitmap];
    while (nitems-- > 0) {
      if (srcbitval & srcbitmask) {
        destbitval |= destbitmask;
      } else {
        destbitval &= ~destbitmask;
      }
      destbitmask <<= 1;
      if (destbitmask === 0x100) {
        destbitmap$.u8[destbitmap++] = destbitval & 0xff;
        destbitmask = 1;
        if (nitems > 0) {
          destbitval = destbitmap$.u8[destbitmap];
        }
      }
      srcbitmask <<= 1;
      if (srcbitmask === 0x100) {
        srcbitmap++;
        srcbitmask = 1;
        if (nitems > 0) {
          srcbitval = srcbitmap$.u8[srcbitmap];
        }
      }
    }
    if (destbitmask !== 1) {
      destbitmap$.u8[destbitmap] = destbitval & 0xff;
    }
  } else {
    while (nitems-- > 0) {
      destbitval |= destbitmask;
      destbitmask <<= 1;
      if (destbitmask === 0x100) {
        destbitmap$.u8[destbitmap++] = destbitval & 0xff;
        destbitmask = 1;
        if (nitems > 0) {
          destbitval = destbitmap$.u8[destbitmap];
        }
      }
    }
    if (destbitmask !== 1) {
      destbitmap$.u8[destbitmap] = destbitval & 0xff;
    }
  }
}

/**
 * Compute space needed for a slice of an array
 *
 * We assume the caller has verified that the slice coordinates are valid.
 */
export function array_slice_size(arraydataptr: Ptr, arraynullsptr: Ptr, ndim: number, dim: Arr<number>, lb: Arr<number>, st: Arr<number>, endp: Arr<number>, typlen: number, typbyval: boolean, typalign: number): number {
  let $tmp: Ptr;
  let src_offset: number = 0;
  let ptr$: Mem = null, ptr = 0;
  let i: number = 0;
  let j: number = 0;
  let inc: number = 0;
  let count: number = 0;
  const typalignby: number = typalign_to_alignby(typalign);
  const span = new Int32Array(6);
  mda_get_range(ndim, span, st, endp);
  // Pretty easy for fixed element length without nulls ...
  if (typlen > 0 && arraynullsptr === null) {
    return ArrayGetNItems(ndim, span) * alignDown(typlen + (typalignby - 1), typalignby) | 0;
  }
  // Else gotta do it the hard way
  src_offset = ArrayGetOffset(ndim, dim, lb, st);
  ptr$ = memOf($tmp = array_seek(arraydataptr, 0, arraynullsptr, src_offset, typlen, typbyval, typalign)), ptr = offOf($tmp);
  const prod = new Int32Array(6);
  mda_get_prod(ndim, dim, prod);
  const dist = new Int32Array(6);
  mda_get_offset_values(ndim, dist, prod, span);
  const indx = new Int32Array(6);
  for (i = 0; i < ndim; i++) {
    indx[i] = 0;
  }
  j = ndim - 1;
  do {
    if (dist[j]) {
      ptr$ = memOf($tmp = array_seek(ptrTo(ptr$, ptr), src_offset, arraynullsptr, dist[j], typlen, typbyval, typalign)), ptr = offOf($tmp);
      src_offset += dist[j];
    }
    if (!array_get_isnull(arraynullsptr, src_offset)) {
      inc = (typlen > 0 ? 0 + typlen : typlen === -1 ? 0 + VARSIZE_ANY(ptrTo(ptr$, ptr)) : 0 + (strlen(ptrTo(ptr$, ptr)) + 1)) | 0;
      inc = alignDown(inc + (typalignby - 1), typalignby) | 0;
      ptr += inc;
      count += inc;
    }
    src_offset++;
  } while ((j = mda_next_tuple(ndim, indx, span)) !== -1);
  return count;
}

/**
 * Extract a slice of an array into consecutive elements in the destination
 * array.
 *
 * We assume the caller has verified that the slice coordinates are valid,
 * allocated enough storage for the result, and initialized the header
 * of the new array.
 */
export function array_extract_slice(newarray: ArrayType, ndim: number, dim: Arr<number>, lb: Arr<number>, arraydataptr: Ptr, arraynullsptr: Ptr, st: Arr<number>, endp: Arr<number>, typlen: number, typbyval: boolean, typalign: number): void {
  let $tmp: Ptr;
  let destdataptr$: Mem = memOf($tmp = newarray.$add(newarray.dataoffset !== 0 ? newarray.dataoffset : alignDown(ArrayType.$size + 8 * newarray.ndim + 7, 8))), destdataptr = offOf($tmp);
  const destnullsptr: Ptr = newarray.dataoffset !== 0 ? newarray.$add(ArrayType.$size + (8 * newarray.ndim)) : null;
  let srcdataptr$: Mem = null, srcdataptr = 0;
  let src_offset: number = 0;
  let dest_offset: number = 0;
  let i: number = 0;
  let j: number = 0;
  let inc: number = 0;
  src_offset = ArrayGetOffset(ndim, dim, lb, st);
  srcdataptr$ = memOf($tmp = array_seek(arraydataptr, 0, arraynullsptr, src_offset, typlen, typbyval, typalign)), srcdataptr = offOf($tmp);
  const prod = new Int32Array(6);
  mda_get_prod(ndim, dim, prod);
  const span = new Int32Array(6);
  mda_get_range(ndim, span, st, endp);
  const dist = new Int32Array(6);
  mda_get_offset_values(ndim, dist, prod, span);
  const indx = new Int32Array(6);
  for (i = 0; i < ndim; i++) {
    indx[i] = 0;
  }
  dest_offset = 0;
  j = ndim - 1;
  do {
    if (dist[j]) {
      // skip unwanted elements
      srcdataptr$ = memOf($tmp = array_seek(ptrTo(srcdataptr$, srcdataptr), src_offset, arraynullsptr, dist[j], typlen, typbyval, typalign)), srcdataptr = offOf($tmp);
      src_offset += dist[j];
    }
    inc = array_copy(ptrTo(destdataptr$, destdataptr), 1, ptrTo(srcdataptr$, srcdataptr), src_offset, arraynullsptr, typlen, typbyval, typalign);
    if (destnullsptr) {
      array_bitmap_copy(destnullsptr, dest_offset, arraynullsptr, src_offset, 1);
    }
    destdataptr += inc;
    srcdataptr += inc;
    src_offset++;
    dest_offset++;
  } while ((j = mda_next_tuple(ndim, indx, span)) !== -1);
}

/**
 * Insert a slice into an array.
 *
 * ndim/dim[]/lb[] are dimensions of the original array.  A new array with
 * those same dimensions is to be constructed.  destArray must already
 * have been allocated and its header initialized.
 *
 * st[]/endp[] identify the slice to be replaced.  Elements within the slice
 * volume are taken from consecutive elements of the srcArray; elements
 * outside it are copied from origArray.
 *
 * We assume the caller has verified that the slice coordinates are valid.
 */
export function array_insert_slice(destArray: ArrayType, origArray: ArrayType, srcArray: ArrayType, ndim: number, dim: Arr<number>, lb: Arr<number>, st: Arr<number>, endp: Arr<number>, typlen: number, typbyval: boolean, typalign: number): void {
  let $tmp: Ptr;
  let destPtr$: Mem = memOf($tmp = destArray.$add(destArray.dataoffset !== 0 ? destArray.dataoffset : alignDown(ArrayType.$size + 8 * destArray.ndim + 7, 8))), destPtr = offOf($tmp);
  let origPtr$: Mem = memOf($tmp = origArray.$add(origArray.dataoffset !== 0 ? origArray.dataoffset : alignDown(ArrayType.$size + 8 * origArray.ndim + 7, 8))), origPtr = offOf($tmp);
  let srcPtr$: Mem = memOf($tmp = srcArray.$add(srcArray.dataoffset !== 0 ? srcArray.dataoffset : alignDown(ArrayType.$size + 8 * srcArray.ndim + 7, 8))), srcPtr = offOf($tmp);
  const destBitmap: Ptr = destArray.dataoffset !== 0 ? destArray.$add(ArrayType.$size + (8 * destArray.ndim)) : null;
  const origBitmap: Ptr = origArray.dataoffset !== 0 ? origArray.$add(ArrayType.$size + (8 * origArray.ndim)) : null;
  const srcBitmap: Ptr = srcArray.dataoffset !== 0 ? srcArray.$add(ArrayType.$size + (8 * srcArray.ndim)) : null;
  const orignitems: number = ArrayGetNItems(origArray.ndim, arrAt(origArray.$add(ArrayType.$size), "i32"));
  let dest_offset: number = 0;
  let orig_offset: number = 0;
  let src_offset: number = 0;
  let i: number = 0;
  let j: number = 0;
  let inc: number = 0;
  dest_offset = ArrayGetOffset(ndim, dim, lb, st);
  // copy items before the slice start
  inc = array_copy(ptrTo(destPtr$, destPtr), dest_offset, ptrTo(origPtr$, origPtr), 0, origBitmap, typlen, typbyval, typalign);
  destPtr += inc;
  origPtr += inc;
  if (destBitmap) {
    array_bitmap_copy(destBitmap, 0, origBitmap, 0, dest_offset);
  }
  orig_offset = dest_offset;
  const prod = new Int32Array(6);
  mda_get_prod(ndim, dim, prod);
  const span = new Int32Array(6);
  mda_get_range(ndim, span, st, endp);
  const dist = new Int32Array(6);
  mda_get_offset_values(ndim, dist, prod, span);
  const indx = new Int32Array(6);
  for (i = 0; i < ndim; i++) {
    indx[i] = 0;
  }
  src_offset = 0;
  j = ndim - 1;
  do {
    // Copy/advance over elements between here and next part of slice
    if (dist[j]) {
      inc = array_copy(ptrTo(destPtr$, destPtr), dist[j], ptrTo(origPtr$, origPtr), orig_offset, origBitmap, typlen, typbyval, typalign);
      destPtr += inc;
      origPtr += inc;
      if (destBitmap) {
        array_bitmap_copy(destBitmap, dest_offset, origBitmap, orig_offset, dist[j]);
      }
      dest_offset += dist[j];
      orig_offset += dist[j];
    }
    // Copy new element at this slice position
    inc = array_copy(ptrTo(destPtr$, destPtr), 1, ptrTo(srcPtr$, srcPtr), src_offset, srcBitmap, typlen, typbyval, typalign);
    if (destBitmap) {
      array_bitmap_copy(destBitmap, dest_offset, srcBitmap, src_offset, 1);
    }
    destPtr += inc;
    srcPtr += inc;
    dest_offset++;
    src_offset++;
    // Advance over old element at this slice position
    origPtr$ = memOf($tmp = array_seek(ptrTo(origPtr$, origPtr), orig_offset, origBitmap, 1, typlen, typbyval, typalign)), origPtr = offOf($tmp);
    orig_offset++;
  } while ((j = mda_next_tuple(ndim, indx, span)) !== -1);
  // don't miss any data at the end
  array_copy(ptrTo(destPtr$, destPtr), orignitems - orig_offset, ptrTo(origPtr$, origPtr), orig_offset, origBitmap, typlen, typbyval, typalign);
  if (destBitmap) {
    array_bitmap_copy(destBitmap, dest_offset, origBitmap, orig_offset, orignitems - orig_offset);
  }
}

/**
 * initArrayResult - initialize an empty ArrayBuildState
 *
 * element_type is the array element type (must be a valid array element type)
 * rcontext is where to keep working state
 * subcontext is a flag determining whether to use a separate memory context
 *
 * Note: there are two common schemes for using accumArrayResult().
 * In the older scheme, you start with a NULL ArrayBuildState pointer, and
 * call accumArrayResult once per element.  In this scheme you end up with
 * a NULL pointer if there were no elements, which you need to special-case.
 * In the newer scheme, call initArrayResult and then call accumArrayResult
 * once per element.  In this scheme you always end with a non-NULL pointer
 * that you can pass to makeArrayResult; you get an empty array if there
 * were no elements.  This is preferred if an empty array is what you want.
 *
 * It's possible to choose whether to create a separate memory context for the
 * array build state, or whether to allocate it directly within rcontext.
 *
 * When there are many concurrent small states (e.g. array_agg() using hash
 * aggregation of many small groups), using a separate memory context for each
 * one may result in severe memory bloat. In such cases, use the same memory
 * context to initialize all such array build states, and pass
 * subcontext=false.
 *
 * In cases when the array build states have different lifetimes, using a
 * single memory context is impractical. Instead, pass subcontext=true so that
 * the array build states can be freed individually.
 */
export function initArrayResult(element_type: Oid, rcontext: MemoryContextData, subcontext: boolean): ArrayBuildState {
  // When using a subcontext, we can afford to start with a somewhat larger
  // initial array size.  Without subcontexts, we'd better hope that most of
  // the states stay small ...
  return initArrayResultWithSize(element_type, rcontext, subcontext, subcontext ? 64 : 8);
}

/**
 * initArrayResultWithSize
 *   As initArrayResult, but allow the initial size of the allocated arrays
 *   to be specified.
 */
export function initArrayResultWithSize(element_type: Oid, rcontext: MemoryContextData, subcontext: boolean, initsize: number): ArrayBuildState {
  let astate: ArrayBuildState = null;
  let arr_context: MemoryContextData = rcontext;
  // Make a temporary context to hold all the junk
  if (subcontext) {
    arr_context = AllocSetContextCreateInternal(rcontext, $("accumArrayResult"), 0, 8192, 8388608);
  }
  astate = new ArrayBuildState();
  astate.mcontext = arr_context;
  astate.private_cxt = subcontext;
  astate.alen = initsize;
  astate.dvalues = newArray<Datum>(astate.alen, 0);
  astate.dnulls = newArray(astate.alen, false);
  astate.nelems = 0;
  astate.element_type = element_type;
  get_typlenbyvalalign(element_type, astate.typlen$, astate.typbyval$, fieldRef(astate, "typalign", "i8"));
  return astate;
}

/**
 * accumArrayResult - accumulate one (more) Datum for an array result
 *
 * astate is working state (can be NULL on first call)
 * dvalue/disnull represent the new Datum to append to the array
 * element_type is the Datum's type (must be a valid array element type)
 * rcontext is where to keep working state
 */
export function accumArrayResult(astate: ArrayBuildState, dvalue: Datum, disnull: boolean, element_type: Oid, rcontext: MemoryContextData): ArrayBuildState {
  let oldcontext: MemoryContextData = null;
  if (astate === null) {
    // First time through --- initialize
    astate = initArrayResult(element_type, rcontext, true);
  } else {
  }
  oldcontext = MemoryContextSwitchTo(astate.mcontext);
  // enlarge dvalues[]/dnulls[] if needed
  if (astate.nelems >= astate.alen) {
    astate.alen = astate.alen * 2;
    // give an array-related error if we go past MaxAllocSize
    if (!(astate.alen * 8 <= 0x3fffffff)) {
      throw ereport(21, $c, 5418, 'accumArrayResult')(errcode(261), errmsg("array size exceeds the maximum allowed (%zu)", 0x3fffffff));
    }
    astate.dvalues = reallocArr(astate.dvalues, "datum", astate.alen * 8);
    astate.dnulls = reallocArr(astate.dnulls, "bool", astate.alen * 1);
  }
  // Ensure pass-by-ref stuff is copied into mcontext; and detoast it too if
  // it's varlena.  (You might think that detoasting is not needed here
  // because construct_md_array can detoast the array elements later.
  // However, we must not let construct_md_array modify the ArrayBuildState
  // because that would mean array_agg_finalfn damages its input, which is
  // verboten.  Also, this way frequently saves one copying step.)
  if (!disnull && !astate.typbyval) {
    if (astate.typlen === -1) {
      dvalue = pg_detoast_datum_copy(DatumGetPointer(dvalue)) ?? 0;
    } else {
      dvalue = datumCopy(dvalue, astate.typbyval, astate.typlen);
    }
  }
  astate.dvalues[astate.nelems] = dvalue;
  astate.dnulls[astate.nelems] = disnull;
  astate.nelems++;
  MemoryContextSwitchTo(oldcontext);
  return astate;
}

/**
 * makeArrayResult - produce 1-D final result of accumArrayResult
 *
 * Note: only releases astate if it was initialized within a separate memory
 * context (i.e. using subcontext=true when calling initArrayResult).
 *
 * astate is working state (must not be NULL)
 * rcontext is where to construct result
 */
export function makeArrayResult(astate: ArrayBuildState, rcontext: MemoryContextData): Datum {
  let ndims: number = 0;
  // If no elements were presented, we want to create an empty array
  ndims = astate.nelems > 0 ? 1 : 0;
  const dims = new Int32Array(1);
  dims[0] = astate.nelems;
  const lbs = new Int32Array(1);
  lbs[0] = 1;
  return makeMdArrayResult(astate, ndims, dims, lbs, rcontext, astate.private_cxt);
}

/**
 * makeMdArrayResult - produce multi-D final result of accumArrayResult
 *
 * beware: no check that specified dimensions match the number of values
 * accumulated.
 *
 * Note: if the astate was not initialized within a separate memory context
 * (that is, initArrayResult was called with subcontext=false), then using
 * release=true is illegal. Instead, release astate along with the rest of its
 * context when appropriate.
 *
 * astate is working state (must not be NULL)
 * rcontext is where to construct result
 * release is true if okay to release working state
 */
export function makeMdArrayResult(astate: ArrayBuildState, ndims: number, dims: Arr<number>, lbs: Arr<number>, rcontext: MemoryContextData, release: boolean): Datum {
  let result: ArrayType = null;
  let oldcontext: MemoryContextData = null;
  // Build the final array result in rcontext
  oldcontext = MemoryContextSwitchTo(rcontext);
  result = construct_md_array(astate.dvalues, astate.dnulls, ndims, dims, lbs, astate.element_type, astate.typlen, astate.typbyval, astate.typalign);
  MemoryContextSwitchTo(oldcontext);
  // Clean up all the junk
  if (release) {
    MemoryContextDelete(astate.mcontext);
  }
  return result ?? 0;
}

// The following three functions provide essentially the same API as
// initArrayResult/accumArrayResult/makeArrayResult, but instead of accepting
// inputs that are array elements, they accept inputs that are arrays and
// produce an output array having N+1 dimensions.  The inputs must all have
// identical dimensionality as well as element type.

/**
 * initArrayResultArr - initialize an empty ArrayBuildStateArr
 *
 * array_type is the array type (must be a valid varlena array type)
 * element_type is the type of the array's elements (lookup if InvalidOid)
 * rcontext is where to keep working state
 * subcontext is a flag determining whether to use a separate memory context
 */
export function initArrayResultArr(array_type: Oid, element_type: Oid, rcontext: MemoryContextData, subcontext: boolean): ArrayBuildStateArr {
  let astate: ArrayBuildStateArr = null;
  let arr_context: MemoryContextData = rcontext; // by default use the parent ctx
  // Lookup element type, unless element_type already provided
  if (element_type === 0) {
    element_type = get_element_type(array_type);
    if (element_type === 0) {
      throw ereport(21, $c, 5559, 'initArrayResultArr')(errcode(67141764), errmsg("data type %s is not an array type", format_type_be(array_type)));
    }
  }
  // Make a temporary context to hold all the junk
  if (subcontext) {
    arr_context = AllocSetContextCreateInternal(rcontext, $("accumArrayResultArr"), 0, 8192, 8388608);
  }
  // Note we initialize all fields to zero
  astate = new ArrayBuildStateArr();
  astate.mcontext = arr_context;
  astate.private_cxt = subcontext;
  // Save relevant datatype information
  astate.array_type = array_type;
  astate.element_type = element_type;
  return astate;
}

/**
 * accumArrayResultArr - accumulate one (more) sub-array for an array result
 *
 * astate is working state (can be NULL on first call)
 * dvalue/disnull represent the new sub-array to append to the array
 * array_type is the array type (must be a valid varlena array type)
 * rcontext is where to keep working state
 */
export function accumArrayResultArr(astate: ArrayBuildStateArr, dvalue: Datum, disnull: boolean, array_type: Oid, rcontext: MemoryContextData): ArrayBuildStateArr {
  let arg: ArrayType = null;
  let oldcontext: MemoryContextData = null;
  let dims: Arr<number> = null;
  let lbs: Arr<number> = null;
  let ndims: number = 0;
  let nitems: number = 0;
  let ndatabytes: number = 0;
  let data: Ptr = null;
  let i: number = 0;
  let newnitems: number = 0;
  // We disallow accumulating null subarrays.  Another plausible definition
  // is to ignore them, but callers that want that can just skip calling
  // this function.
  if (disnull) {
    throw ereport(21, $c, 5615, 'accumArrayResultArr')(errcode(67108994), errmsg("cannot accumulate null arrays"));
  }
  // Detoast input array in caller's context
  arg = ArrayType.of(pg_detoast_datum(DatumGetPointer(dvalue)));
  if (astate === null) {
    astate = initArrayResultArr(array_type, InvalidOid, rcontext, true);
  } else {
  }
  oldcontext = MemoryContextSwitchTo(astate.mcontext);
  // Collect this input's dimensions
  ndims = arg.ndim;
  dims = arrAt(arg.$add(ArrayType.$size), "i32");
  lbs = arrAt(arg.$add(ArrayType.$size + (4 * arg.ndim)), "i32");
  data = arg.$add(arg.dataoffset !== 0 ? arg.dataoffset : alignDown(ArrayType.$size + 8 * arg.ndim + 7, 8));
  nitems = ArrayGetNItems(ndims, dims);
  ndatabytes = VARSIZE(arg) - (arg.dataoffset !== 0 ? arg.dataoffset : alignDown(ArrayType.$size + 8 * arg.ndim + 7, 8)) | 0;
  // Check that the array doesn't grow too large
  newnitems = astate.nitems + nitems;
  if (newnitems > MaxArraySize) {
    throw ereport(21, $c, 5640, 'accumArrayResultArr')(errcode(261), errmsg("array size exceeds the maximum allowed (%zu)", 134217727));
  }
  if (astate.ndims === 0) {
    // First input; check/save the dimensionality info
    // Should we allow empty inputs and just produce an empty output?
    if (ndims === 0) {
      throw ereport(21, $c, 5651, 'accumArrayResultArr')(errcode(352845954), errmsg("cannot accumulate empty arrays"));
    }
    if (ndims + 1 > MAXDIM) {
      throw ereport(21, $c, 5655, 'accumArrayResultArr')(errcode(261), errmsg("number of array dimensions (%d) exceeds the maximum allowed (%d)", ndims + 1, 6));
    }
    // The output array will have n+1 dimensions, with the ones after the
    // first matching the input's dimensions.
    astate.ndims = ndims + 1;
    astate.dims[0] = 0;
    copyNumbers(astate.dims, 1, dims, 0, "i32", ndims * 4);
    astate.lbs[0] = 1;
    copyNumbers(astate.lbs, 1, lbs, 0, "i32", ndims * 4);
    // Allocate at least enough data space for this item
    astate.abytes = pg_nextpower2_32((1024 > ndatabytes + 1 ? 1024 : ndatabytes + 1) >>> 0) | 0;
    astate.data = palloc(astate.abytes);
  } else {
    // Second or later input: must match first input's dimensionality
    if (astate.ndims !== ndims + 1) {
      throw ereport(21, $c, 5678, 'accumArrayResultArr')(errcode(352845954), errmsg("cannot accumulate arrays of different dimensionality"));
    }
    for (i = 0; i < ndims; i++) {
      if (astate.dims[i + 1] !== dims[i] || astate.lbs[i + 1] !== lbs[i]) {
        throw ereport(21, $c, 5684, 'accumArrayResultArr')(errcode(352845954), errmsg("cannot accumulate arrays of different dimensionality"));
      }
    }
    // Enlarge data space if needed
    if (astate.nbytes + ndatabytes > astate.abytes) {
      astate.abytes = astate.abytes * 2 > astate.nbytes + ndatabytes ? astate.abytes * 2 : astate.nbytes + ndatabytes;
      astate.data = repalloc(astate.data, astate.abytes);
    }
  }
  // Copy the data portion of the sub-array.  Note we assume that the
  // advertised data length of the sub-array is properly aligned.  We do not
  // have to worry about detoasting elements since whatever's in the
  // sub-array should be OK already.
  memcpy(astate.data.$add(astate.nbytes), data, ndatabytes);
  astate.nbytes += ndatabytes;
  // Deal with null bitmap if needed
  if (astate.nullbitmap !== null || arg.dataoffset !== 0) {
    if (astate.nullbitmap === null) {
      // First input with nulls; we must retrospectively handle any
      // previous inputs by marking all their items non-null.
      astate.aitems = pg_nextpower2_32((256 > newnitems + 1 ? 256 : newnitems + 1) >>> 0) | 0;
      astate.nullbitmap = palloc(Math.trunc((astate.aitems + 7) / 8));
      array_bitmap_copy(astate.nullbitmap, 0, null, 0, astate.nitems);
    } else if (newnitems > astate.aitems) {
      astate.aitems = astate.aitems * 2 > newnitems ? astate.aitems * 2 : newnitems;
      astate.nullbitmap = repalloc(astate.nullbitmap, Math.trunc((astate.aitems + 7) / 8));
    }
    array_bitmap_copy(astate.nullbitmap, astate.nitems, arg.dataoffset !== 0 ? arg.$add(ArrayType.$size + (8 * arg.ndim)) : null, 0, nitems);
  }
  astate.nitems = newnitems;
  astate.dims[0] += 1;
  MemoryContextSwitchTo(oldcontext);
  // Release detoasted copy if any
  if (!samePtr(arg, ArrayType.of(DatumGetPointer(dvalue)))) {
    pfree(arg);
  }
  return astate;
}

/**
 * makeArrayResultArr - produce N+1-D final result of accumArrayResultArr
 *
 * astate is working state (must not be NULL)
 * rcontext is where to construct result
 * release is true if okay to release working state
 */
export function makeArrayResultArr(astate: ArrayBuildStateArr, rcontext: MemoryContextData, release: boolean): Datum {
  let result: ArrayType = null;
  let oldcontext: MemoryContextData = null;
  // Build the final array result in rcontext
  oldcontext = MemoryContextSwitchTo(rcontext);
  if (astate.ndims === 0) {
    // No inputs, return empty array
    result = construct_empty_array(astate.element_type);
  } else {
    let dataoffset: number = 0;
    let nbytes: number = 0;
    // Check for overflow of the array dimensions
    ArrayGetNItems(astate.ndims, astate.dims);
    ArrayCheckBounds(astate.ndims, astate.dims, astate.lbs);
    // Compute required space
    nbytes = astate.nbytes;
    if (astate.nullbitmap !== null) {
      dataoffset = alignDown(ArrayType.$size + 8 * astate.ndims + Math.trunc((astate.nitems + 7) / 8) + 7, 8) | 0;
      nbytes += dataoffset;
    } else {
      dataoffset = 0;
      nbytes = nbytes + alignDown(ArrayType.$size + 8 * astate.ndims + 7, 8) | 0;
    }
    result = ArrayType.palloc(nbytes);
    SET_VARSIZE(result, nbytes);
    result.ndim = astate.ndims;
    result.dataoffset = dataoffset;
    result.elemtype = astate.element_type;
    copyNumbers(arrAt(result.$add(ArrayType.$size), "i32"), 0, astate.dims, 0, "i32", astate.ndims * 4);
    copyNumbers(arrAt(result.$add(ArrayType.$size + (4 * result.ndim)), "i32"), 0, astate.lbs, 0, "i32", astate.ndims * 4);
    memcpy(result.$add(result.dataoffset !== 0 ? result.dataoffset : alignDown(ArrayType.$size + 8 * result.ndim + 7, 8)), astate.data, astate.nbytes);
    if (astate.nullbitmap !== null) {
      array_bitmap_copy(result.dataoffset !== 0 ? result.$add(ArrayType.$size + (8 * result.ndim)) : null, 0, astate.nullbitmap, 0, astate.nitems);
    }
  }
  MemoryContextSwitchTo(oldcontext);
  // Clean up all the junk
  if (release) {
    MemoryContextDelete(astate.mcontext);
  }
  return result ?? 0;
}

// The following three functions provide essentially the same API as
// initArrayResult/accumArrayResult/makeArrayResult, but can accept either
// scalar or array inputs, invoking the appropriate set of functions above.

/**
 * initArrayResultAny - initialize an empty ArrayBuildStateAny
 *
 * input_type is the input datatype (either element or array type)
 * rcontext is where to keep working state
 * subcontext is a flag determining whether to use a separate memory context
 */
export function initArrayResultAny(input_type: Oid, rcontext: MemoryContextData, subcontext: boolean): ArrayBuildStateAny {
  let astate: ArrayBuildStateAny = null;
  // int2vector and oidvector will satisfy both get_element_type and
  // get_array_type.  We prefer to treat them as scalars, to be consistent
  // with get_promoted_array_type.  Hence, check get_array_type not
  // get_element_type.
  if (get_array_type(input_type) === 0) {
    // Array case
    let arraystate: ArrayBuildStateArr = null;
    arraystate = initArrayResultArr(input_type, InvalidOid, rcontext, subcontext);
    astate = new ArrayBuildStateAny();
    astate.scalarstate = null;
    astate.arraystate = arraystate;
  } else {
    // Scalar case
    let scalarstate: ArrayBuildState = null;
    scalarstate = initArrayResult(input_type, rcontext, subcontext);
    astate = new ArrayBuildStateAny();
    astate.scalarstate = scalarstate;
    astate.arraystate = null;
  }
  return astate;
}

/**
 * accumArrayResultAny - accumulate one (more) input for an array result
 *
 * astate is working state (can be NULL on first call)
 * dvalue/disnull represent the new input to append to the array
 * input_type is the input datatype (either element or array type)
 * rcontext is where to keep working state
 */
export function accumArrayResultAny(astate: ArrayBuildStateAny, dvalue: Datum, disnull: boolean, input_type: Oid, rcontext: MemoryContextData): ArrayBuildStateAny {
  if (astate === null) {
    astate = initArrayResultAny(input_type, rcontext, true);
  }
  if (astate.scalarstate) {
    accumArrayResult(astate.scalarstate, dvalue, disnull, input_type, rcontext);
  } else {
    accumArrayResultArr(astate.arraystate, dvalue, disnull, input_type, rcontext);
  }
  return astate;
}

/**
 * makeArrayResultAny - produce final result of accumArrayResultAny
 *
 * astate is working state (must not be NULL)
 * rcontext is where to construct result
 * release is true if okay to release working state
 */
export function makeArrayResultAny(astate: ArrayBuildStateAny, rcontext: MemoryContextData, release: boolean): Datum {
  let result: Datum = 0;
  if (astate.scalarstate) {
    // Must use makeMdArrayResult to support "release" parameter
    let ndims: number = 0;
    // If no elements were presented, we want to create an empty array
    ndims = astate.scalarstate.nelems > 0 ? 1 : 0;
    const dims = new Int32Array(1);
    dims[0] = astate.scalarstate.nelems;
    const lbs = new Int32Array(1);
    lbs[0] = 1;
    result = makeMdArrayResult(astate.scalarstate, ndims, dims, lbs, rcontext, release);
  } else {
    result = makeArrayResultArr(astate.arraystate, rcontext, release);
  }
  return result;
}

export function array_larger(fcinfo: FunctionCallInfoBaseData): Datum {
  if (array_cmp(fcinfo) > 0) {
    return fcinfo.args[0].value;
  } else {
    return fcinfo.args[1].value;
  }
}

export function array_smaller(fcinfo: FunctionCallInfoBaseData): Datum {
  if (array_cmp(fcinfo) < 0) {
    return fcinfo.args[0].value;
  } else {
    return fcinfo.args[1].value;
  }
}

/**
 * generate_subscripts(array anyarray, dim int [, reverse bool])
 *   Returns all subscripts of the array for any dimension
 */
export function generate_subscripts(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let oldcontext: MemoryContextData = null;
  let fctx: generate_subscripts_fctx = null;
  // stuff done only on the first call of the function
  if (fcinfo.flinfo.fn_extra === null) {
    const v: any = DatumGetAnyArrayP(fcinfo.args[0].value);
    const reqdim: number = DatumGetInt32(fcinfo.args[1].value);
    let lb: Arr<number> = null;
    let dimv: Arr<number> = null;
    // create a function context for cross-call persistence
    funcctx = init_MultiFuncCall(fcinfo);
    // Sanity check: does it look like an array at all?
    if ((isExpandedHeader(v) ? v.ndims : ArrayType.of(v).ndim) <= 0 || (isExpandedHeader(v) ? v.ndims : ArrayType.of(v).ndim) > MAXDIM) {
      {
        let rsi: ReturnSetInfo = null;
        end_MultiFuncCall(fcinfo, funcctx);
        rsi = fcinfo.resultinfo as any as ReturnSetInfo;
        rsi.isDone = ExprEndResult;
        fcinfo.isnull = true;
        return 0;
      }
    }
    // Sanity check: was the requested dim valid
    if (reqdim <= 0 || reqdim > (isExpandedHeader(v) ? v.ndims : ArrayType.of(v).ndim)) {
      {
        let rsi: ReturnSetInfo = null;
        end_MultiFuncCall(fcinfo, funcctx);
        rsi = fcinfo.resultinfo as any as ReturnSetInfo;
        rsi.isDone = ExprEndResult;
        fcinfo.isnull = true;
        return 0;
      }
    }
    // switch to memory context appropriate for multiple function calls
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    fctx = new generate_subscripts_fctx();
    lb = isExpandedHeader(v) ? v.lbound : arrAt(ArrayType.of(v).$add(ArrayType.$size + (4 * ArrayType.of(v).ndim)), "i32");
    dimv = isExpandedHeader(v) ? v.dims : arrAt(ArrayType.of(v).$add(ArrayType.$size), "i32");
    fctx.lower = lb[reqdim - 1];
    fctx.upper = dimv[reqdim - 1] + lb[reqdim - 1] - 1;
    fctx.reverse = fcinfo.nargs < 3 ? false : DatumGetBool(fcinfo.args[2].value);
    funcctx.user_fctx = fctx;
    MemoryContextSwitchTo(oldcontext);
  }
  funcctx = per_MultiFuncCall(fcinfo);
  fctx = funcctx.user_fctx;
  if (fctx.lower <= fctx.upper) {
    if (!fctx.reverse) {
      {
        let rsi: ReturnSetInfo = null;
        funcctx.call_cntr++;
        rsi = fcinfo.resultinfo as any as ReturnSetInfo;
        rsi.isDone = ExprMultipleResult;
        return Int32GetDatum(fctx.lower++);
      }
    } else {
      {
        let rsi: ReturnSetInfo = null;
        funcctx.call_cntr++;
        rsi = fcinfo.resultinfo as any as ReturnSetInfo;
        rsi.isDone = ExprMultipleResult;
        return Int32GetDatum(fctx.upper--);
      }
    }
  } else {
    // done when there are no more elements left
    {
      let rsi: ReturnSetInfo = null;
      end_MultiFuncCall(fcinfo, funcctx);
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprEndResult;
      fcinfo.isnull = true;
      return 0;
    }
  }
}

/**
 * generate_subscripts_nodir
 *   Implements the 2-argument version of generate_subscripts
 */
export function generate_subscripts_nodir(fcinfo: FunctionCallInfoBaseData): Datum {
  // just call the other one -- it can handle both cases
  return generate_subscripts(fcinfo);
}

/**
 * array_fill_with_lower_bounds
 *   Create and fill array with defined lower bounds.
 */
export function array_fill_with_lower_bounds(fcinfo: FunctionCallInfoBaseData): Datum {
  let dims: ArrayType = null;
  let lbs: ArrayType = null;
  let result: ArrayType = null;
  let elmtype: Oid = 0;
  let value: Datum = 0;
  let isnull: boolean = false;
  if (fcinfo.args[1].isnull || fcinfo.args[2].isnull) {
    throw ereport(21, $c, 6052, 'array_fill_with_lower_bounds')(errcode(67108994), errmsg("dimension array or low bound array cannot be null"));
  }
  dims = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  lbs = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[2].value)));
  if (!fcinfo.args[0].isnull) {
    value = fcinfo.args[0].value;
    isnull = false;
  } else {
    value = 0;
    isnull = true;
  }
  elmtype = get_fn_expr_argtype(fcinfo.flinfo, 0);
  if (elmtype === 0) {
    throw elog(21, $c, 6072, 'array_fill_with_lower_bounds')("could not determine data type of input");
  }
  result = array_fill_internal(dims, lbs, value, isnull, elmtype, fcinfo);
  return result ?? 0;
}

/**
 * array_fill
 *   Create and fill array with default lower bounds.
 */
export function array_fill(fcinfo: FunctionCallInfoBaseData): Datum {
  let dims: ArrayType = null;
  let result: ArrayType = null;
  let elmtype: Oid = 0;
  let value: Datum = 0;
  let isnull: boolean = false;
  if (fcinfo.args[1].isnull) {
    throw ereport(21, $c, 6092, 'array_fill')(errcode(67108994), errmsg("dimension array or low bound array cannot be null"));
  }
  dims = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  if (!fcinfo.args[0].isnull) {
    value = fcinfo.args[0].value;
    isnull = false;
  } else {
    value = 0;
    isnull = true;
  }
  elmtype = get_fn_expr_argtype(fcinfo.flinfo, 0);
  if (elmtype === 0) {
    throw elog(21, $c, 6111, 'array_fill')("could not determine data type of input");
  }
  result = array_fill_internal(dims, null, value, isnull, elmtype, fcinfo);
  return result ?? 0;
}

export function create_array_envelope(ndims: number, dimv: Arr<number>, lbsv: Arr<number>, nbytes: number, elmtype: Oid, dataoffset: number): ArrayType {
  let result: ArrayType = null;
  result = ArrayType.palloc(nbytes);
  SET_VARSIZE(result, nbytes);
  result.ndim = ndims;
  result.dataoffset = dataoffset;
  result.elemtype = elmtype;
  copyNumbers(arrAt(result.$add(ArrayType.$size), "i32"), 0, dimv, 0, "i32", ndims * 4);
  copyNumbers(arrAt(result.$add(ArrayType.$size + (4 * result.ndim)), "i32"), 0, lbsv, 0, "i32", ndims * 4);
  return result;
}

export function array_fill_internal(dims: ArrayType, lbs: ArrayType, value: Datum, isnull: boolean, elmtype: Oid, fcinfo: FunctionCallInfoBaseData): ArrayType {
  let $tmp: Ptr;
  let result: ArrayType = null;
  let dimv: Arr<number> = null;
  let lbsv: Arr<number> = null;
  let ndims: number = 0;
  let nitems: number = 0;
  let elmlen: number = 0;
  let elmbyval: boolean = false;
  let elmalign: number = 0;
  let elmalignby: number = 0;
  let my_extra: ArrayMetaState = null;
  // Params checks
  if (dims.ndim > 1) {
    throw ereport(21, $c, 6155, 'array_fill_internal')(errcode(352845954), errmsg("wrong number of array subscripts"), errdetail("Dimension array must be one dimensional."));
  }
  if (array_contains_nulls(dims)) {
    throw ereport(21, $c, 6161, 'array_fill_internal')(errcode(67108994), errmsg("dimension values cannot be null"));
  }
  dimv = arrAt(dims.$add(dims.dataoffset !== 0 ? dims.dataoffset : alignDown(ArrayType.$size + 8 * dims.ndim + 7, 8)), "i32");
  ndims = dims.ndim > 0 ? readI32(dims.$add(ArrayType.$size)) : 0;
  if (ndims < 0) {
    // we do allow zero-dimension arrays
    throw ereport(21, $c, 6169, 'array_fill_internal')(errcode(50856066), errmsg("invalid number of dimensions: %d", ndims));
  }
  if (ndims > MAXDIM) {
    throw ereport(21, $c, 6173, 'array_fill_internal')(errcode(261), errmsg("number of array dimensions (%d) exceeds the maximum allowed (%d)", ndims, 6));
  }
  if (lbs !== null) {
    if (lbs.ndim > 1) {
      throw ereport(21, $c, 6181, 'array_fill_internal')(errcode(352845954), errmsg("wrong number of array subscripts"), errdetail("Dimension array must be one dimensional."));
    }
    if (array_contains_nulls(lbs)) {
      throw ereport(21, $c, 6187, 'array_fill_internal')(errcode(67108994), errmsg("dimension values cannot be null"));
    }
    if (ndims !== (lbs.ndim > 0 ? readI32(lbs.$add(ArrayType.$size)) : 0)) {
      throw ereport(21, $c, 6192, 'array_fill_internal')(errcode(352845954), errmsg("wrong number of array subscripts"), errdetail("Low bound array has different size than dimensions array."));
    }
    lbsv = arrAt(lbs.$add(lbs.dataoffset !== 0 ? lbs.dataoffset : alignDown(ArrayType.$size + 8 * lbs.ndim + 7, 8)), "i32");
  } else {
    let i: number = 0;
    const deflbs = new Int32Array(6);
    for (i = 0; i < MAXDIM; i++) {
      deflbs[i] = 1;
    }
    lbsv = deflbs;
  }
  // This checks for overflow of the array dimensions
  nitems = ArrayGetNItems(ndims, dimv);
  ArrayCheckBounds(ndims, dimv, lbsv);
  // fast track for empty array
  if (nitems <= 0) {
    return construct_empty_array(elmtype);
  }
  // We arrange to look up info about element type only once per series of
  // calls, assuming the element type doesn't change underneath us.
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null) {
    fcinfo.flinfo.fn_extra = new ArrayMetaState();
    my_extra = fcinfo.flinfo.fn_extra;
    my_extra.element_type = InvalidOid;
  }
  if (my_extra.element_type !== elmtype) {
    // Get info about element type
    get_typlenbyvalalign(elmtype, my_extra.typlen$, my_extra.typbyval$, fieldRef(my_extra, "typalign", "i8"));
    my_extra.element_type = elmtype;
  }
  elmlen = my_extra.typlen;
  elmbyval = my_extra.typbyval;
  elmalign = my_extra.typalign;
  elmalignby = typalign_to_alignby(elmalign);
  // compute required space
  if (!isnull) {
    let i: number = 0;
    let p$: Mem = null, p = 0;
    let nbytes: number = 0;
    let totbytes: number = 0;
    // make sure data is not toasted
    if (elmlen === -1) {
      value = pg_detoast_datum(DatumGetPointer(value)) ?? 0;
    }
    nbytes = (elmlen > 0 ? 0 + elmlen : elmlen === -1 ? 0 + VARSIZE_ANY(DatumGetPointer(value)) : 0 + (strlen(DatumGetPointer(value)) + 1)) | 0;
    nbytes = alignDown(nbytes + (elmalignby - 1), elmalignby) | 0;
    totbytes = nbytes * nitems;
    // check for overflow of multiplication or total request
    if (Math.trunc(totbytes / nbytes) !== nitems || !(totbytes <= 0x3fffffff)) {
      throw ereport(21, $c, 6266, 'array_fill_internal')(errcode(261), errmsg("array size exceeds the maximum allowed (%zu)", 0x3fffffff));
    }
    // This addition can't overflow, but it might cause us to go past
    // MaxAllocSize.  We leave it to palloc to complain in that case.
    totbytes = totbytes + alignDown(ArrayType.$size + 8 * ndims + 7, 8) | 0;
    result = create_array_envelope(ndims, dimv, lbsv, totbytes, elmtype, 0);
    p$ = memOf($tmp = result.$add(result.dataoffset !== 0 ? result.dataoffset : alignDown(ArrayType.$size + 8 * result.ndim + 7, 8))), p = offOf($tmp);
    for (i = 0; i < nitems; i++) {
      p += ArrayCastAndSet(value, elmlen, elmbyval, elmalignby, ptrTo(p$, p));
    }
  } else {
    let nbytes: number = 0;
    let dataoffset: number = 0;
    dataoffset = alignDown(ArrayType.$size + 8 * ndims + Math.trunc((nitems + 7) / 8) + 7, 8) | 0;
    nbytes = dataoffset;
    result = create_array_envelope(ndims, dimv, lbsv, nbytes, elmtype, dataoffset);
    // create_array_envelope already zeroed the bitmap, so we're done
  }
  return result;
}

/** UNNEST */
export function array_unnest(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let fctx: array_unnest_fctx = null;
  let oldcontext: MemoryContextData = null;
  // stuff done only on the first call of the function
  if (fcinfo.flinfo.fn_extra === null) {
    let arr: any = null;
    const elmlen = [0];
    const elmbyval = [false];
    const elmalign = byteBox(0);
    // create a function context for cross-call persistence
    funcctx = init_MultiFuncCall(fcinfo);
    // switch to memory context appropriate for multiple function calls
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    // Get the array value and detoast if needed.  We can't do this
    // earlier because if we have to detoast, we want the detoasted copy
    // to be in multi_call_memory_ctx, so it will go away when we're done
    // and not before.  (If no detoast happens, we assume the originally
    // passed array will stick around till then.)
    arr = DatumGetAnyArrayP(fcinfo.args[0].value);
    // allocate memory for user context
    fctx = new array_unnest_fctx();
    // get element-type data
    if (isExpandedHeader(arr)) {
      // we can just grab the type data from expanded array
      elmlen[0] = arr.typlen;
      elmbyval[0] = arr.typbyval;
      elmalign.$m.i8[elmalign.$o] = arr.typalign;
    } else {
      get_typlenbyvalalign(isExpandedHeader(arr) ? arr.element_type : ArrayType.of(arr).elemtype, elmlen, elmbyval, elmalign);
    }
    // initialize state
    array_iter_setup(fctx, arr, elmlen[0], elmbyval[0], elmalign.$m.i8[elmalign.$o]);
    fctx.nextelem = 0;
    fctx.numelems = ArrayGetNItems(isExpandedHeader(arr) ? arr.ndims : ArrayType.of(arr).ndim, isExpandedHeader(arr) ? arr.dims : arrAt(ArrayType.of(arr).$add(ArrayType.$size), "i32"));
    funcctx.user_fctx = fctx;
    MemoryContextSwitchTo(oldcontext);
  }
  // stuff done on every call of the function
  funcctx = per_MultiFuncCall(fcinfo);
  fctx = funcctx.user_fctx;
  if (fctx.nextelem < fctx.numelems) {
    const offset: number = fctx.nextelem++;
    let elem: Datum = 0;
    elem = array_iter_next(fctx, fcinfo.isnull$, offset);
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return elem;
    }
  } else {
    // do when there is no more left
    {
      let rsi: ReturnSetInfo = null;
      end_MultiFuncCall(fcinfo, funcctx);
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprEndResult;
      fcinfo.isnull = true;
      return 0;
    }
  }
}

/**
 * Planner support function for array_unnest(anyarray)
 *
 * Note: this is now also used for information_schema._pg_expandarray(),
 * which is simply a wrapper around array_unnest().
 */
export function array_unnest_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  let ret: Node = null;
  if (rawreq.type === T_SupportRequestRows) {
    // Try to estimate the number of rows returned
    const req: SupportRequestRows = rawreq as any as SupportRequestRows;
    if (is_funcclause(req.node)) { // be paranoid
      const args: List = (req.node as any as FuncExpr).args;
      let arg1: Node = null;
      // We can use estimated argument values here
      arg1 = estimate_expression_value(req.root, list_nth_cell(args, 0).ptr_value);
      req.rows = estimate_array_length(req.root, arg1);
      ret = req as any as Node;
    }
  }
  return ret ?? 0;
}

/**
 * array_replace/array_remove support
 *
 * Find all array entries matching (not distinct from) search/search_isnull,
 * and delete them if remove is true, else replace them with
 * replace/replace_isnull.  Comparisons are done using the specified
 * collation.  fcinfo is passed only for caching purposes.
 */
export function array_replace_internal(array: ArrayType, search: Datum, search_isnull: boolean, replace: Datum, replace_isnull: boolean, remove: boolean, collation: Oid, fcinfo: FunctionCallInfoBaseData): ArrayType {
  let $tmp: Ptr;
  const locfcinfo: FunctionCallInfoBaseData = callInfo(2);
  let result: ArrayType = null;
  let element_type: Oid = 0;
  let values: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  let dim: Arr<number> = null;
  let ndim: number = 0;
  let nitems: number = 0;
  let nresult: number = 0;
  let i: number = 0;
  let nbytes: number = 0;
  let dataoffset: number = 0;
  let hasnulls: boolean = false;
  let typlen: number = 0;
  let typbyval: boolean = false;
  let typalign: number = 0;
  let typalignby: number = 0;
  let arraydataptr: Ptr = null;
  let bitmap$: Mem = null, bitmap = 0;
  let bitmask: number = 0;
  let changed: boolean = false;
  let typentry: TypeCacheEntry = null;
  element_type = array.elemtype;
  ndim = array.ndim;
  dim = arrAt(array.$add(ArrayType.$size), "i32");
  nitems = ArrayGetNItems(ndim, dim);
  // Return input array unmodified if it is empty
  if (nitems <= 0) {
    return array;
  }
  // We can't remove elements from multi-dimensional arrays, since the
  // result might not be rectangular.
  if (remove && ndim > 1) {
    throw ereport(21, $c, 6476, 'array_replace_internal')(errcode(1088), errmsg("removing elements from multidimensional arrays is not supported"));
  }
  // We arrange to look up the equality function only once per series of
  // calls, assuming the element type doesn't change underneath us.
  typentry = fcinfo.flinfo.fn_extra;
  if (typentry === null || typentry.type_id !== element_type) {
    typentry = lookup_type_cache(element_type, TYPECACHE_EQ_OPR_FINFO);
    if (typentry.eq_opr_finfo.fn_oid === 0) {
      throw ereport(21, $c, 6491, 'array_replace_internal')(errcode(52461700), errmsg("could not identify an equality operator for type %s", format_type_be(element_type)));
    }
    fcinfo.flinfo.fn_extra = typentry;
  }
  typlen = typentry.typlen;
  typbyval = typentry.typbyval;
  typalign = typentry.typalign;
  typalignby = typalign_to_alignby(typalign);
  // Detoast values if they are toasted.  The replacement value must be
  // detoasted for insertion into the result array, while detoasting the
  // search value only once saves cycles.
  if (typlen === -1) {
    if (!search_isnull) {
      search = pg_detoast_datum(DatumGetPointer(search)) ?? 0;
    }
    if (!replace_isnull) {
      replace = pg_detoast_datum(DatumGetPointer(replace)) ?? 0;
    }
  }
  // Prepare to apply the comparison operator
  locfcinfo.flinfo = typentry.eq_opr_finfo;
  locfcinfo.context = null;
  locfcinfo.resultinfo = null;
  locfcinfo.fncollation = collation;
  locfcinfo.isnull = false;
  locfcinfo.nargs = 2;
  // Allocate temporary arrays for new values
  values = newArray<Datum>(nitems, 0);
  nulls = newArray(nitems, false);
  // Loop over source data
  arraydataptr = array.$add(array.dataoffset !== 0 ? array.dataoffset : alignDown(ArrayType.$size + 8 * array.ndim + 7, 8));
  bitmap$ = memOf($tmp = array.dataoffset !== 0 ? array.$add(ArrayType.$size + (8 * array.ndim)) : null), bitmap = offOf($tmp);
  bitmask = 1;
  hasnulls = false;
  nresult = 0;
  for (i = 0; i < nitems; i++) {
    let elt: Datum = 0;
    let isNull: boolean = false;
    let oprresult: boolean = false;
    let skip: boolean = false;
    // Get source element, checking for NULL
    if (bitmap$ !== null && (bitmap$.u8[bitmap] & bitmask) === 0) {
      isNull = true;
      // If searching for NULL, we have a match
      if (search_isnull) {
        if (remove) {
          skip = true;
          changed = true;
        } else if (!replace_isnull) {
          values[nresult] = replace;
          isNull = false;
          changed = true;
        }
      }
    } else {
      isNull = false;
      elt = fetch_att(arraydataptr, typbyval, typlen);
      arraydataptr = typlen > 0 ? arraydataptr.$add(typlen) : typlen === -1 ? arraydataptr.$add(VARSIZE_ANY(DatumGetPointer(elt))) : arraydataptr.$add(strlen(DatumGetPointer(elt)) + 1);
      arraydataptr = alignPtr(arraydataptr, typalignby);
      if (search_isnull) {
        // no match possible, keep element
        values[nresult] = elt;
      } else {
        // Apply the operator to the element pair; treat NULL as false
        locfcinfo.args[0].value = elt;
        locfcinfo.args[0].isnull = false;
        locfcinfo.args[1].value = search;
        locfcinfo.args[1].isnull = false;
        locfcinfo.isnull = false;
        oprresult = DatumGetBool(locfcinfo.flinfo.fn_addr(locfcinfo));
        if (locfcinfo.isnull || !oprresult) {
          // no match, keep element
          values[nresult] = elt;
        } else {
          // match, so replace or delete
          changed = true;
          if (remove) {
            skip = true;
          } else {
            values[nresult] = replace;
            isNull = replace_isnull;
          }
        }
      }
    }
    if (!skip) {
      nulls[nresult] = isNull;
      if (isNull) {
        hasnulls = true;
      } else {
        // Update total result size
        nbytes = (typlen > 0 ? nbytes + typlen : typlen === -1 ? nbytes + VARSIZE_ANY(DatumGetPointer(values[nresult])) : nbytes + (strlen(DatumGetPointer(values[nresult])) + 1)) | 0;
        nbytes = alignDown(nbytes + (typalignby - 1), typalignby) | 0;
        // check for overflow of total request
        if (!(nbytes <= 0x3fffffff)) {
          throw ereport(21, $c, 6612, 'array_replace_internal')(errcode(261), errmsg("array size exceeds the maximum allowed (%zu)", 0x3fffffff));
        }
      }
      nresult++;
    }
    // advance bitmap pointer if any
    if (bitmap$ !== null) {
      bitmask <<= 1;
      if (bitmask === 0x100) {
        bitmap++;
        bitmask = 1;
      }
    }
  }
  // If not changed just return the original array
  if (!changed) {
    pfree(values);
    pfree(typed(nulls, "bool"));
    return array;
  }
  // If all elements were removed return an empty array
  if (nresult === 0) {
    pfree(values);
    pfree(typed(nulls, "bool"));
    return construct_empty_array(element_type);
  }
  // Allocate and initialize the result array
  if (hasnulls) {
    dataoffset = alignDown(ArrayType.$size + 8 * ndim + Math.trunc((nresult + 7) / 8) + 7, 8) | 0;
    nbytes += dataoffset;
  } else {
    dataoffset = 0; // marker for no null bitmap
    nbytes = nbytes + alignDown(ArrayType.$size + 8 * ndim + 7, 8) | 0;
  }
  result = ArrayType.palloc(nbytes);
  SET_VARSIZE(result, nbytes);
  result.ndim = ndim;
  result.dataoffset = dataoffset;
  result.elemtype = element_type;
  copyNumbers(arrAt(result.$add(ArrayType.$size), "i32"), 0, arrAt(array.$add(ArrayType.$size), "i32"), 0, "i32", ndim * 4);
  copyNumbers(arrAt(result.$add(ArrayType.$size + (4 * result.ndim)), "i32"), 0, arrAt(array.$add(ArrayType.$size + (4 * array.ndim)), "i32"), 0, "i32", ndim * 4);
  if (remove) {
    // Adjust the result length
    arrAt(result.$add(ArrayType.$size), "i32")[0] = nresult;
  }
  // Insert data into result array
  CopyArrayEls(result, values, nulls, nresult, typlen, typbyval, typalign, false);
  pfree(values);
  pfree(typed(nulls, "bool"));
  return result;
}

/**
 * Remove any occurrences of an element from an array
 *
 * If used on a multi-dimensional array this will raise an error.
 */
export function array_remove(fcinfo: FunctionCallInfoBaseData): Datum {
  let array: ArrayType = null;
  const search: Datum = fcinfo.args[1].value;
  const search_isnull: boolean = fcinfo.args[1].isnull;
  if (fcinfo.args[0].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  array = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  array = array_replace_internal(array, search, search_isnull, 0, true, true, fcinfo.fncollation, fcinfo);
  return array ?? 0;
}

/** Replace any occurrences of an element in an array */
export function array_replace(fcinfo: FunctionCallInfoBaseData): Datum {
  let array: ArrayType = null;
  const search: Datum = fcinfo.args[1].value;
  const search_isnull: boolean = fcinfo.args[1].isnull;
  const replace: Datum = fcinfo.args[2].value;
  const replace_isnull: boolean = fcinfo.args[2].isnull;
  if (fcinfo.args[0].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  array = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  array = array_replace_internal(array, search, search_isnull, replace, replace_isnull, false, fcinfo.fncollation, fcinfo);
  return array ?? 0;
}

/**
 * Implements width_bucket(anyelement, anyarray).
 *
 * 'thresholds' is an array containing lower bound values for each bucket;
 * these must be sorted from smallest to largest, or bogus results will be
 * produced.  If N thresholds are supplied, the output is from 0 to N:
 * 0 is for inputs < first threshold, N is for inputs >= last threshold.
 */
export function width_bucket_array(fcinfo: FunctionCallInfoBaseData): Datum {
  const operand: Datum = fcinfo.args[0].value;
  const thresholds: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  const collation: Oid = fcinfo.fncollation;
  const element_type: Oid = thresholds.elemtype;
  let result: number = 0;
  // Check input
  if (thresholds.ndim > 1) {
    throw ereport(21, $c, 6754, 'width_bucket_array')(errcode(352845954), errmsg("thresholds must be one-dimensional array"));
  }
  if (array_contains_nulls(thresholds)) {
    throw ereport(21, $c, 6759, 'width_bucket_array')(errcode(67108994), errmsg("thresholds array must not contain NULLs"));
  }
  // We have a dedicated implementation for float8 data
  if (element_type === FLOAT8OID) {
    result = width_bucket_array_float8(operand, thresholds);
  } else {
    let typentry: TypeCacheEntry = null;
    // Cache information about the input type
    typentry = fcinfo.flinfo.fn_extra;
    if (typentry === null || typentry.type_id !== element_type) {
      typentry = lookup_type_cache(element_type, TYPECACHE_CMP_PROC_FINFO);
      if (typentry.cmp_proc_finfo.fn_oid === 0) {
        throw ereport(21, $c, 6778, 'width_bucket_array')(errcode(52461700), errmsg("could not identify a comparison function for type %s", format_type_be(element_type)));
      }
      fcinfo.flinfo.fn_extra = typentry;
    }
    // We have separate implementation paths for fixed- and variable-width
    // types, since indexing the array is a lot cheaper in the first case.
    if (typentry.typlen > 0) {
      result = width_bucket_array_fixed(operand, thresholds, collation, typentry);
    } else {
      result = width_bucket_array_variable(operand, thresholds, collation, typentry);
    }
  }
  // Avoid leaking memory when handed toasted input.
  if (!samePtr(thresholds, ArrayType.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(thresholds);
  }
  return Int32GetDatum(result);
}

/** width_bucket_array for float8 data. */
export function width_bucket_array_float8(operand: Datum, thresholds: ArrayType): number {
  const op: number = DatumGetFloat8(operand);
  let thresholds_data: Arr<number> = null;
  let left: number = 0;
  let right: number = 0;
  // Since we know the array contains no NULLs, we can just index it
  // directly.
  thresholds_data = arrAt(thresholds.$add(thresholds.dataoffset !== 0 ? thresholds.dataoffset : alignDown(ArrayType.$size + 8 * thresholds.ndim + 7, 8)), "f64");
  left = 0;
  right = ArrayGetNItems(thresholds.ndim, arrAt(thresholds.$add(ArrayType.$size), "i32"));
  // If the probe value is a NaN, it's greater than or equal to all possible
  // threshold values (including other NaNs), so we need not search.  Note
  // that this would give the same result as searching even if the array
  // contains multiple NaNs (as long as they're correctly sorted), since the
  // loop logic will find the rightmost of multiple equal threshold values.
  if (Number.isNaN(op)) {
    return right;
  }
  // Find the bucket
  while (left < right) {
    const mid: number = Math.trunc((left + right) / 2);
    if (Number.isNaN(thresholds_data[mid]) || op < thresholds_data[mid]) {
      right = mid;
    } else {
      left = mid + 1;
    }
  }
  return left;
}

/** width_bucket_array for generic fixed-width data types. */
export function width_bucket_array_fixed(operand: Datum, thresholds: ArrayType, collation: Oid, typentry: TypeCacheEntry): number {
  const locfcinfo: FunctionCallInfoBaseData = callInfo(2);
  let thresholds_data: Ptr = null;
  const typlen: number = typentry.typlen;
  const typbyval: boolean = typentry.typbyval;
  let left: number = 0;
  let right: number = 0;
  // Since we know the array contains no NULLs, we can just index it
  // directly.
  thresholds_data = thresholds.$add(thresholds.dataoffset !== 0 ? thresholds.dataoffset : alignDown(ArrayType.$size + 8 * thresholds.ndim + 7, 8));
  locfcinfo.flinfo = typentry.cmp_proc_finfo;
  locfcinfo.context = null;
  locfcinfo.resultinfo = null;
  locfcinfo.fncollation = collation;
  locfcinfo.isnull = false;
  locfcinfo.nargs = 2;
  // Find the bucket
  left = 0;
  right = ArrayGetNItems(thresholds.ndim, arrAt(thresholds.$add(ArrayType.$size), "i32"));
  while (left < right) {
    const mid: number = Math.trunc((left + right) / 2);
    let ptr: Ptr = null;
    let cmpresult: number = 0;
    ptr = thresholds_data.$add(mid * typlen);
    locfcinfo.args[0].value = operand;
    locfcinfo.args[0].isnull = false;
    locfcinfo.args[1].value = fetch_att(ptr, typbyval, typlen);
    locfcinfo.args[1].isnull = false;
    cmpresult = DatumGetInt32(locfcinfo.flinfo.fn_addr(locfcinfo));
    // We don't expect comparison support functions to return null
    if (cmpresult < 0) {
      right = mid;
    } else {
      left = mid + 1;
    }
  }
  return left;
}

/** width_bucket_array for generic variable-width data types. */
export function width_bucket_array_variable(operand: Datum, thresholds: ArrayType, collation: Oid, typentry: TypeCacheEntry): number {
  const locfcinfo: FunctionCallInfoBaseData = callInfo(2);
  let thresholds_data: Ptr = null;
  const typlen: number = typentry.typlen;
  const typbyval: boolean = typentry.typbyval;
  const typalign: number = typentry.typalign;
  const typalignby: number = typalign_to_alignby(typalign);
  let left: number = 0;
  let right: number = 0;
  thresholds_data = thresholds.$add(thresholds.dataoffset !== 0 ? thresholds.dataoffset : alignDown(ArrayType.$size + 8 * thresholds.ndim + 7, 8));
  locfcinfo.flinfo = typentry.cmp_proc_finfo;
  locfcinfo.context = null;
  locfcinfo.resultinfo = null;
  locfcinfo.fncollation = collation;
  locfcinfo.isnull = false;
  locfcinfo.nargs = 2;
  // Find the bucket
  left = 0;
  right = ArrayGetNItems(thresholds.ndim, arrAt(thresholds.$add(ArrayType.$size), "i32"));
  while (left < right) {
    const mid: number = Math.trunc((left + right) / 2);
    let ptr: Ptr = null;
    let i: number = 0;
    let cmpresult: number = 0;
    // Locate mid'th array element by advancing from left element
    ptr = thresholds_data;
    for (i = left; i < mid; i++) {
      ptr = typlen > 0 ? ptr.$add(typlen) : typlen === -1 ? ptr.$add(VARSIZE_ANY(ptr)) : ptr.$add(strlen(ptr) + 1);
      ptr = alignPtr(ptr, typalignby);
    }
    locfcinfo.args[0].value = operand;
    locfcinfo.args[0].isnull = false;
    locfcinfo.args[1].value = fetch_att(ptr, typbyval, typlen);
    locfcinfo.args[1].isnull = false;
    cmpresult = DatumGetInt32(locfcinfo.flinfo.fn_addr(locfcinfo));
    // We don't expect comparison support functions to return null
    if (cmpresult < 0) {
      right = mid;
    } else {
      left = mid + 1;
      // Move the thresholds pointer to match new "left" index, so we
      // don't have to seek over those elements again.  This trick
      // ensures we do only O(N) array indexing work, not O(N^2).
      ptr = typlen > 0 ? ptr.$add(typlen) : typlen === -1 ? ptr.$add(VARSIZE_ANY(ptr)) : ptr.$add(strlen(ptr) + 1);
      thresholds_data = alignPtr(ptr, typalignby);
    }
  }
  return left;
}

/**
 * Trim the last N elements from an array by building an appropriate slice.
 * Only the first dimension is trimmed.
 */
export function trim_array(fcinfo: FunctionCallInfoBaseData): Datum {
  const v: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  const n: number = DatumGetInt32(fcinfo.args[1].value);
  const array_length: number = v.ndim > 0 ? readI32(v.$add(ArrayType.$size)) : 0;
  const elmlen = [0];
  const elmbyval = [false];
  const elmalign = byteBox(0);
  let result: Datum = 0;
  // Per spec, throw an error if out of bounds
  if (n < 0 || n > array_length) {
    throw ereport(21, $c, 6993, 'trim_array')(errcode(352845954), errmsg("number of elements to trim must be between 0 and %d", array_length));
  }
  const lowerProvided = newArray(6, false);
  // Set all the bounds as unprovided except the first upper bound
  fillAs(lowerProvided, "bool", 0, 6);
  const upperProvided = newArray(6, false);
  fillAs(upperProvided, "bool", 0, 6);
  const upper = new Int32Array(6);
  if (v.ndim > 0) {
    upper[0] = readI32(v.$add(ArrayType.$size + (4 * v.ndim))) + array_length - n - 1;
    upperProvided[0] = true;
  }
  // Fetch the needed information about the element type
  get_typlenbyvalalign(v.elemtype, elmlen, elmbyval, elmalign);
  const lower = new Int32Array(6);
  // Get the slice
  result = array_get_slice(v ?? 0, 1, upper, lower, upperProvided, lowerProvided, -1, elmlen[0], elmbyval[0], elmalign.$m.i8[elmalign.$o]);
  return result;
}

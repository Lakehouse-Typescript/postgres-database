// brin_inclusion.c
//   Implementation of inclusion opclasses for BRIN
//
// This module provides framework BRIN support functions for the "inclusion"
// operator classes.  A few SQL-level support functions are also required for
// each opclass.
//
// The "inclusion" BRIN strategy is useful for types that support R-Tree
// operations.  This implementation is a straight mapping of those operations
// to the block-range nature of BRIN, with two exceptions: (a) we explicitly
// support "empty" elements: at least with range types, we need to consider
// emptiness separately from regular R-Tree strategies; and (b) we need to
// consider "unmergeable" elements, that is, a set of elements for whose union
// no representation exists.  The only case where that happens as of this
// writing is the INET type, where IPv6 values cannot be merged with IPv4
// values.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/brin/brin_inclusion.c
import { index_getprocid, index_getprocinfo } from '../index/indexam.ts';
import { datumCopy } from '../../utils/adt/datum.ts';
import { get_opcode } from '../../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache4, SysCacheGetAttrNotNull } from '../../utils/cache/syscache.ts';
import { lookup_type_cache } from '../../utils/cache/typcache.ts';
import { errcode, errdetail_internal, errmsg_internal } from '../../utils/error/elog.ts';
import { FunctionCall1Coll, FunctionCall2Coll, fmgr_info_copy, fmgr_info_cxt } from '../../utils/fmgr/fmgr.ts';
import { BrinOpcInfo } from '../../../include/access/brin_internal.ts';
import { RTAboveStrategyNumber, RTAdjacentStrategyNumber, RTBelowStrategyNumber, RTContainedByStrategyNumber, RTContainsElemStrategyNumber, RTContainsStrategyNumber, RTEqualStrategyNumber, RTGreaterEqualStrategyNumber, RTGreaterStrategyNumber, RTLeftStrategyNumber, RTLessEqualStrategyNumber, RTLessStrategyNumber, RTMaxStrategyNumber, RTOverAboveStrategyNumber, RTOverBelowStrategyNumber, RTOverLeftStrategyNumber, RTOverRightStrategyNumber, RTOverlapStrategyNumber, RTRightStrategyNumber, RTSameStrategyNumber, RTSubEqualStrategyNumber, RTSubStrategyNumber, RTSuperEqualStrategyNumber, RTSuperStrategyNumber } from '../../../include/access/stratnum.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { Anum_pg_amop_amopopr } from '../../../include/catalog/pg_amop_d.ts';
import { BOOLOID } from '../../../include/catalog/pg_type_d.ts';
import { AMOPSTRATEGY } from '../../../include/catalog/syscache_ids.ts';
import { FmgrInfo } from '../../../include/fmgr.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { Arr, Datum, Layout, Struct, addrOf, alignDown, alignPtr, allocArray, allocOf, asObj, elemAt, newArray, rawOf, samePtr, setArr, toInt16, zeroArr } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetObjectId, DatumGetPointer, ObjectIdGetDatum, UInt16GetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { BrinDesc } from '../../../include/access/brin_internal.ts';
import type { BrinValues } from '../../../include/access/brin_tuple.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { ScanKeyData } from '../../../include/access/skey.ts';
import type { CompactAttribute } from '../../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';

export const INCLUSION_UNION = 0;
export const INCLUSION_UNMERGEABLE = 1;
export const INCLUSION_CONTAINS_EMPTY = 2;
export const PROCNUM_EMPTY = 14;
export const PROCNUM_CONTAINS = 13;
export const PROCNUM_MERGEABLE = 12;
export const PROCNUM_MERGE = 11;
export const PROCNUM_BASE = 11;

export class InclusionOpaque extends Struct {
  extra_procinfos: FmgrInfo[] = allocArray(FmgrInfo, 4);
  extra_proc_missing: Arr<boolean> = newArray(4, false);
  cached_subtype: Oid = 0;
  strategy_procinfos: FmgrInfo[] = allocArray(FmgrInfo, 30);
  $copy(s: any): void { setArr(this.extra_procinfos, s.extra_procinfos, 4); setArr(this.extra_proc_missing, s.extra_proc_missing, 4); this.cached_subtype = s.cached_subtype; setArr(this.strategy_procinfos, s.strategy_procinfos, 30); }
  $clear(): void { zeroArr(this.extra_procinfos, "obj", 4, null); zeroArr(this.extra_proc_missing, "bool", 4, null); this.cached_subtype = 0; zeroArr(this.strategy_procinfos, "obj", 30, null); }
  static at(p: InclusionOpaque, i: number): InclusionOpaque { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 1640;
  static $layout: Layout = [["extra_procinfos", 0, "obj[]", 4, () => FmgrInfo], ["extra_proc_missing", 192, "bool[]", 4], ["cached_subtype", 196, "u32", 0], ["strategy_procinfos", 200, "obj[]", 30, () => FmgrInfo]];
}

/** For error reports. */
const $c = 'brin_inclusion.c';

// Additional SQL level support functions
//
// Procedure numbers must not use values reserved for BRIN itself; see
// brin_internal.h.

// maximum support procs we need

// required

// optional

// optional

// optional

// Subtract this from procnum to obtain index in InclusionOpaque arrays
// (Must be equal to minimum of private procnums).

// -
// The values stored in the bv_values arrays correspond to:
//
// INCLUSION_UNION
//   the union of the values in the block range
// INCLUSION_UNMERGEABLE
//   whether the values in the block range cannot be merged
//   (e.g. an IPv6 address amidst IPv4 addresses)
// INCLUSION_CONTAINS_EMPTY
//   whether an empty value is present in any tuple
//   in the block range

/** BRIN inclusion OpcInfo function */
export function brin_inclusion_opcinfo(fcinfo: FunctionCallInfoBaseData): Datum {
  const typoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: BrinOpcInfo = null;
  const bool_typcache: TypeCacheEntry = lookup_type_cache(BOOLOID, 0);
  // All members of opaque are initialized lazily; both procinfo arrays
  // start out as non-initialized by having fn_oid be InvalidOid, and
  // "missing" to false, by zeroing here.  strategy_procinfos elements can
  // be invalidated when cached_subtype changes by zeroing fn_oid.
  // extra_procinfo entries are never invalidated, but if a lookup fails
  // (which is expected), extra_proc_missing is set to true, indicating not
  // to look it up again.
  result = allocOf(BrinOpcInfo, 1680);
  result.oi_nstored = 3;
  result.oi_regular_nulls = true;
  result.oi_opaque = asObj(InclusionOpaque, alignPtr(rawOf(result).$add(40), 8));
  // the union
  result.oi_typcache[INCLUSION_UNION] = lookup_type_cache(typoid, 0);
  // includes elements that are not mergeable
  result.oi_typcache[INCLUSION_UNMERGEABLE] = bool_typcache;
  // includes the empty element
  result.oi_typcache[INCLUSION_CONTAINS_EMPTY] = bool_typcache;
  return result ?? 0;
}

/**
 * BRIN inclusion add value function
 *
 * Examine the given index tuple (which contains partial status of a certain
 * page range) by comparing it to the given value that comes from another heap
 * tuple.  If the new value is outside the union specified by the existing
 * tuple values, update the index tuple and return true.  Otherwise, return
 * false and do not modify in this case.
 */
export function brin_inclusion_add_value(fcinfo: FunctionCallInfoBaseData): Datum {
  const bdesc: BrinDesc = DatumGetPointer(fcinfo.args[0].value);
  const column: BrinValues = DatumGetPointer(fcinfo.args[1].value);
  const newval: Datum = fcinfo.args[2].value;
  const isnull: boolean = DatumGetBool(fcinfo.args[3].value);
  const colloid: Oid = fcinfo.fncollation;
  let finfo: FmgrInfo = null;
  let result: Datum = 0;
  let new_: boolean = false;
  let attno: AttrNumber = 0;
  let attr: CompactAttribute = null;
  attno = column.bv_attno;
  attr = TupleDescCompactAttr(bdesc.bd_tupdesc, attno - 1);
  // If the recorded value is null, copy the new value (which we know to be
  // not null), and we're almost done.
  if (column.bv_allnulls) {
    column.bv_values[INCLUSION_UNION] = datumCopy(newval, attr.attbyval, attr.attlen);
    column.bv_values[INCLUSION_UNMERGEABLE] = BoolGetDatum(false);
    column.bv_values[INCLUSION_CONTAINS_EMPTY] = BoolGetDatum(false);
    column.bv_allnulls = false;
    new_ = true;
  }
  // No need for further processing if the block range is marked as
  // containing unmergeable values.
  if (DatumGetBool(column.bv_values[INCLUSION_UNMERGEABLE])) {
    return BoolGetDatum(false);
  }
  // If the opclass supports the concept of empty values, test the passed
  // new value for emptiness; if it returns true, we need to set the
  // "contains empty" flag in the element (unless already set).
  finfo = inclusion_get_procinfo(bdesc, attno & 0xffff, PROCNUM_EMPTY, true);
  if (finfo !== null && DatumGetBool(FunctionCall1Coll(finfo, colloid, newval))) {
    if (!DatumGetBool(column.bv_values[INCLUSION_CONTAINS_EMPTY])) {
      column.bv_values[INCLUSION_CONTAINS_EMPTY] = BoolGetDatum(true);
      return BoolGetDatum(true);
    }
    return BoolGetDatum(false);
  }
  if (new_) {
    return BoolGetDatum(true);
  }
  // Check if the new value is already contained.
  finfo = inclusion_get_procinfo(bdesc, attno & 0xffff, PROCNUM_CONTAINS, true);
  if (finfo !== null && DatumGetBool(FunctionCall2Coll(finfo, colloid, column.bv_values[INCLUSION_UNION], newval))) {
    return BoolGetDatum(false);
  }
  // Check if the new value is mergeable to the existing union.  If it is
  // not, mark the value as containing unmergeable elements and get out.
  //
  // Note: at this point we could remove the value from the union, since
  // it's not going to be used any longer.  However, the BRIN framework
  // doesn't allow for the value not being present.  Improve someday.
  finfo = inclusion_get_procinfo(bdesc, attno & 0xffff, PROCNUM_MERGEABLE, true);
  if (finfo !== null && !DatumGetBool(FunctionCall2Coll(finfo, colloid, column.bv_values[INCLUSION_UNION], newval))) {
    column.bv_values[INCLUSION_UNMERGEABLE] = BoolGetDatum(true);
    return BoolGetDatum(true);
  }
  // Finally, merge the new value to the existing union.
  finfo = inclusion_get_procinfo(bdesc, attno & 0xffff, PROCNUM_MERGE, false);
  result = FunctionCall2Coll(finfo, colloid, column.bv_values[INCLUSION_UNION], newval);
  if (!attr.attbyval && !samePtr(DatumGetPointer(result), DatumGetPointer(column.bv_values[INCLUSION_UNION]))) {
    pfree(DatumGetPointer(column.bv_values[INCLUSION_UNION]));
    if (result === newval) {
      result = datumCopy(result, attr.attbyval, attr.attlen);
    }
  }
  column.bv_values[INCLUSION_UNION] = result;
  return BoolGetDatum(true);
}

/**
 * BRIN inclusion consistent function
 *
 * We're no longer dealing with NULL keys in the consistent function, that is
 * now handled by the AM code. That means we should not get any all-NULL ranges
 * either, because those can't be consistent with regular (not [IS] NULL) keys.
 *
 * All of the strategies are optional.
 */
export function brin_inclusion_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const bdesc: BrinDesc = DatumGetPointer(fcinfo.args[0].value);
  const column: BrinValues = DatumGetPointer(fcinfo.args[1].value);
  const key: ScanKeyData = DatumGetPointer(fcinfo.args[2].value);
  const colloid: Oid = fcinfo.fncollation;
  let subtype: Oid = 0;
  let unionval: Datum = 0;
  let attno: AttrNumber = 0;
  let query: Datum = 0;
  let finfo: FmgrInfo = null;
  let result: Datum = 0;
  // This opclass uses the old signature with only three arguments.
  // Should not be dealing with all-NULL ranges.
  // It has to be checked, if it contains elements that are not mergeable.
  if (DatumGetBool(column.bv_values[INCLUSION_UNMERGEABLE])) {
    return BoolGetDatum(true);
  }
  attno = key.sk_attno;
  subtype = key.sk_subtype;
  query = key.sk_argument;
  unionval = column.bv_values[INCLUSION_UNION];
  switch (key.sk_strategy) {
    // Placement strategies
    //
    // These are implemented by logically negating the result of the
    // converse placement operator; for this to work, the converse
    // operator must be part of the opclass.  An error will be thrown
    // by inclusion_get_strategy_procinfo() if the required strategy
    // is not part of the opclass.
    //
    // These all return false if either argument is empty, so there is
    // no need to check for empty elements.
    case RTLeftStrategyNumber:
      finfo = inclusion_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, RTOverRightStrategyNumber);
      result = FunctionCall2Coll(finfo, colloid, unionval, query);
      return BoolGetDatum(!DatumGetBool(result));
    case RTOverLeftStrategyNumber:
      finfo = inclusion_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, RTRightStrategyNumber);
      result = FunctionCall2Coll(finfo, colloid, unionval, query);
      return BoolGetDatum(!DatumGetBool(result));
    case RTOverRightStrategyNumber:
      finfo = inclusion_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, RTLeftStrategyNumber);
      result = FunctionCall2Coll(finfo, colloid, unionval, query);
      return BoolGetDatum(!DatumGetBool(result));
    case RTRightStrategyNumber:
      finfo = inclusion_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, RTOverLeftStrategyNumber);
      result = FunctionCall2Coll(finfo, colloid, unionval, query);
      return BoolGetDatum(!DatumGetBool(result));
    case RTBelowStrategyNumber:
      finfo = inclusion_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, RTOverAboveStrategyNumber);
      result = FunctionCall2Coll(finfo, colloid, unionval, query);
      return BoolGetDatum(!DatumGetBool(result));
    case RTOverBelowStrategyNumber:
      finfo = inclusion_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, RTAboveStrategyNumber);
      result = FunctionCall2Coll(finfo, colloid, unionval, query);
      return BoolGetDatum(!DatumGetBool(result));
    case RTOverAboveStrategyNumber:
      finfo = inclusion_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, RTBelowStrategyNumber);
      result = FunctionCall2Coll(finfo, colloid, unionval, query);
      return BoolGetDatum(!DatumGetBool(result));
    case RTAboveStrategyNumber:
      finfo = inclusion_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, RTOverBelowStrategyNumber);
      result = FunctionCall2Coll(finfo, colloid, unionval, query);
      return BoolGetDatum(!DatumGetBool(result));
    // Overlap and contains strategies
    //
    // These strategies are simple enough that we can simply call the
    // operator and return its result.  Empty elements don't change
    // the result.
    case RTOverlapStrategyNumber:
    case RTContainsStrategyNumber:
    case RTContainsElemStrategyNumber:
    case RTSubStrategyNumber:
    case RTSubEqualStrategyNumber:
      finfo = inclusion_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, key.sk_strategy);
      result = FunctionCall2Coll(finfo, colloid, unionval, query);
      return result;
    // Contained by strategies
    //
    // We cannot just call the original operator for the contained by
    // strategies because some elements can be contained even though
    // the union is not; instead we use the overlap operator.
    //
    // We check for empty elements separately as they are not merged
    // to the union but contained by everything.
    case RTContainedByStrategyNumber:
    case RTSuperStrategyNumber:
    case RTSuperEqualStrategyNumber:
      finfo = inclusion_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, RTOverlapStrategyNumber);
      result = FunctionCall2Coll(finfo, colloid, unionval, query);
      if (DatumGetBool(result)) {
        return BoolGetDatum(true);
      }
      return column.bv_values[2];
    // Adjacent strategy
    //
    // We test for overlap first but to be safe we need to call the
    // actual adjacent operator also.
    //
    // An empty element cannot be adjacent to any other, so there is
    // no need to check for it.
    case RTAdjacentStrategyNumber:
      finfo = inclusion_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, RTOverlapStrategyNumber);
      result = FunctionCall2Coll(finfo, colloid, unionval, query);
      if (DatumGetBool(result)) {
        return BoolGetDatum(true);
      }
      finfo = inclusion_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, RTAdjacentStrategyNumber);
      result = FunctionCall2Coll(finfo, colloid, unionval, query);
      return result;
    // Basic comparison strategies
    //
    // It is straightforward to support the equality strategies with
    // the contains operator.  Generally, inequality strategies do not
    // make much sense for the types which will be used with the
    // inclusion BRIN family of opclasses, but it is possible to
    // implement them with logical negation of the left-of and
    // right-of operators.
    //
    // NB: These strategies cannot be used with geometric datatypes
    // that use comparison of areas!  The only exception is the "same"
    // strategy.
    //
    // Empty elements are considered to be less than the others.  We
    // cannot use the empty support function to check the query is an
    // empty element, because the query can be another data type than
    // the empty support function argument.  So we will return true,
    // if there is a possibility that empty elements will change the
    // result.
    case RTLessStrategyNumber:
    case RTLessEqualStrategyNumber:
      finfo = inclusion_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, RTRightStrategyNumber);
      result = FunctionCall2Coll(finfo, colloid, unionval, query);
      if (!DatumGetBool(result)) {
        return BoolGetDatum(true);
      }
      return column.bv_values[2];
    case RTSameStrategyNumber:
    case RTEqualStrategyNumber:
      finfo = inclusion_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, RTContainsStrategyNumber);
      result = FunctionCall2Coll(finfo, colloid, unionval, query);
      if (DatumGetBool(result)) {
        return BoolGetDatum(true);
      }
      return column.bv_values[2];
    case RTGreaterEqualStrategyNumber:
      finfo = inclusion_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, RTLeftStrategyNumber);
      result = FunctionCall2Coll(finfo, colloid, unionval, query);
      if (!DatumGetBool(result)) {
        return BoolGetDatum(true);
      }
      return column.bv_values[2];
    case RTGreaterStrategyNumber:
      // no need to check for empty elements
      finfo = inclusion_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, RTLeftStrategyNumber);
      result = FunctionCall2Coll(finfo, colloid, unionval, query);
      return BoolGetDatum(!DatumGetBool(result));
    default:
      // shouldn't happen
      throw elog(21, $c, 462, 'brin_inclusion_consistent')("invalid strategy number %d", key.sk_strategy);
      return BoolGetDatum(false);
  }
}

/**
 * BRIN inclusion union function
 *
 * Given two BrinValues, update the first of them as a union of the summary
 * values contained in both.  The second one is untouched.
 */
export function brin_inclusion_union(fcinfo: FunctionCallInfoBaseData): Datum {
  const bdesc: BrinDesc = DatumGetPointer(fcinfo.args[0].value);
  const col_a: BrinValues = DatumGetPointer(fcinfo.args[1].value);
  const col_b: BrinValues = DatumGetPointer(fcinfo.args[2].value);
  const colloid: Oid = fcinfo.fncollation;
  let attno: AttrNumber = 0;
  let attr: CompactAttribute = null;
  let finfo: FmgrInfo = null;
  let result: Datum = 0;
  attno = col_a.bv_attno;
  attr = TupleDescCompactAttr(bdesc.bd_tupdesc, attno - 1);
  // If B includes empty elements, mark A similarly, if needed.
  if (!DatumGetBool(col_a.bv_values[INCLUSION_CONTAINS_EMPTY]) && DatumGetBool(col_b.bv_values[INCLUSION_CONTAINS_EMPTY])) {
    col_a.bv_values[INCLUSION_CONTAINS_EMPTY] = BoolGetDatum(true);
  }
  // Check if A includes elements that are not mergeable.
  if (DatumGetBool(col_a.bv_values[INCLUSION_UNMERGEABLE])) {
    return 0;
  }
  // If B includes elements that are not mergeable, mark A similarly.
  if (DatumGetBool(col_b.bv_values[INCLUSION_UNMERGEABLE])) {
    col_a.bv_values[INCLUSION_UNMERGEABLE] = BoolGetDatum(true);
    return 0;
  }
  // Check if A and B are mergeable; if not, mark A unmergeable.
  finfo = inclusion_get_procinfo(bdesc, attno & 0xffff, PROCNUM_MERGEABLE, true);
  if (finfo !== null && !DatumGetBool(FunctionCall2Coll(finfo, colloid, col_a.bv_values[INCLUSION_UNION], col_b.bv_values[INCLUSION_UNION]))) {
    col_a.bv_values[INCLUSION_UNMERGEABLE] = BoolGetDatum(true);
    return 0;
  }
  // Finally, merge B to A.
  finfo = inclusion_get_procinfo(bdesc, attno & 0xffff, PROCNUM_MERGE, false);
  result = FunctionCall2Coll(finfo, colloid, col_a.bv_values[INCLUSION_UNION], col_b.bv_values[INCLUSION_UNION]);
  if (!attr.attbyval && !samePtr(DatumGetPointer(result), DatumGetPointer(col_a.bv_values[INCLUSION_UNION]))) {
    pfree(DatumGetPointer(col_a.bv_values[INCLUSION_UNION]));
    if (result === col_b.bv_values[INCLUSION_UNION]) {
      result = datumCopy(result, attr.attbyval, attr.attlen);
    }
  }
  col_a.bv_values[INCLUSION_UNION] = result;
  return 0;
}

/**
 * Cache and return inclusion opclass support procedure
 *
 * Return the procedure corresponding to the given function support number
 * or null if it is not exists.  If missing_ok is true and the procedure
 * isn't set up for this opclass, return NULL instead of raising an error.
 */
export function inclusion_get_procinfo(bdesc: BrinDesc, attno: number, procnum: number, missing_ok: boolean): FmgrInfo {
  let opaque: InclusionOpaque = null;
  const basenum: number = procnum - PROCNUM_BASE & 0xffff;
  // We cache these in the opaque struct, to avoid repetitive syscache
  // lookups.
  opaque = bdesc.bd_info[attno - 1].oi_opaque;
  // If we already searched for this proc and didn't find it, don't bother
  // searching again.
  if (opaque.extra_proc_missing[basenum]) {
    return null;
  }
  if (opaque.extra_procinfos[basenum].fn_oid === InvalidOid) {
    if (index_getprocid(bdesc.bd_index, toInt16(attno), procnum) !== 0) {
      fmgr_info_copy(opaque.extra_procinfos[basenum], index_getprocinfo(bdesc.bd_index, toInt16(attno), procnum), bdesc.bd_context);
    } else {
      if (!missing_ok) {
        throw ereport(21, $c, 573, 'inclusion_get_procinfo')(errcode(117833860), errmsg_internal("invalid opclass definition"), errdetail_internal("The operator class is missing support function %d for column %d.", procnum, attno));
      }
      opaque.extra_proc_missing[basenum] = true;
      return null;
    }
  }
  return opaque.extra_procinfos[basenum];
}

/**
 * Cache and return the procedure of the given strategy
 *
 * Return the procedure corresponding to the given sub-type and strategy
 * number.  The data type of the index will be used as the left hand side of
 * the operator and the given sub-type will be used as the right hand side.
 * Throws an error if the pg_amop row does not exist, but that should not
 * happen with a properly configured opclass.
 *
 * It always throws an error when the data type of the opclass is different
 * from the data type of the column or the expression.  That happens when the
 * column data type has implicit cast to the opclass data type.  We don't
 * bother casting types, because this situation can easily be avoided by
 * setting storage data type to that of the opclass.  The same problem does not
 * apply to the data type of the right hand side, because the type in the
 * ScanKey always matches the opclass' one.
 *
 * Note: this function mirrors minmax_get_strategy_procinfo; if changes are
 * made here, see that function too.
 */
export function inclusion_get_strategy_procinfo(bdesc: BrinDesc, attno: number, subtype: Oid, strategynum: number): FmgrInfo {
  let opaque: InclusionOpaque = null;
  opaque = bdesc.bd_info[attno - 1].oi_opaque;
  // We cache the procedures for the last sub-type in the opaque struct, to
  // avoid repetitive syscache lookups.  If the sub-type is changed,
  // invalidate all the cached entries.
  if (opaque.cached_subtype !== subtype) {
    let i: number = 0;
    for (i = 1; i <= RTMaxStrategyNumber; i++) {
      opaque.strategy_procinfos[i - 1].fn_oid = InvalidOid;
    }
    opaque.cached_subtype = subtype;
  }
  if (opaque.strategy_procinfos[strategynum - 1].fn_oid === InvalidOid) {
    let attr: FormData_pg_attribute = null;
    let tuple: HeapTupleData = null;
    let opfamily: Oid = 0;
    let oprid: Oid = 0;
    opfamily = bdesc.bd_index.rd_opfamily[attno - 1];
    attr = TupleDescAttr(bdesc.bd_tupdesc, attno - 1);
    tuple = SearchSysCache4(AMOPSTRATEGY, ObjectIdGetDatum(opfamily), ObjectIdGetDatum(attr.atttypid), ObjectIdGetDatum(subtype), UInt16GetDatum(strategynum));
    if (tuple === null) {
      throw elog(21, $c, 647, 'inclusion_get_strategy_procinfo')("missing operator %d(%u,%u) in opfamily %u", strategynum, attr.atttypid, subtype, opfamily);
    }
    oprid = DatumGetObjectId(SysCacheGetAttrNotNull(AMOPSTRATEGY, tuple, Anum_pg_amop_amopopr));
    ReleaseSysCache(tuple);
    fmgr_info_cxt(get_opcode(oprid), opaque.strategy_procinfos[strategynum - 1], bdesc.bd_context);
  }
  return opaque.strategy_procinfos[strategynum - 1];
}

// brin_minmax.c
//   Implementation of Min/Max opclass for BRIN
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/brin/brin_minmax.c
import { datumCopy } from '../../utils/adt/datum.ts';
import { get_opcode } from '../../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache4, SysCacheGetAttrNotNull } from '../../utils/cache/syscache.ts';
import { lookup_type_cache } from '../../utils/cache/typcache.ts';
import { FunctionCall2Coll, fmgr_info_cxt } from '../../utils/fmgr/fmgr.ts';
import { BrinOpcInfo } from '../../../include/access/brin_internal.ts';
import { BTEqualStrategyNumber, BTGreaterEqualStrategyNumber, BTGreaterStrategyNumber, BTLessEqualStrategyNumber, BTLessStrategyNumber, BTMaxStrategyNumber } from '../../../include/access/stratnum.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { Anum_pg_amop_amopopr } from '../../../include/catalog/pg_amop_d.ts';
import { AMOPSTRATEGY } from '../../../include/catalog/syscache_ids.ts';
import { FmgrInfo } from '../../../include/fmgr.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { Datum, Layout, Struct, addrOf, alignDown, alignPtr, allocArray, allocOf, asObj, elemAt, rawOf, setArr, zeroArr } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetObjectId, DatumGetPointer, ObjectIdGetDatum, UInt16GetDatum } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { BrinDesc } from '../../../include/access/brin_internal.ts';
import type { BrinValues } from '../../../include/access/brin_tuple.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { ScanKeyData } from '../../../include/access/skey.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

export class MinmaxOpaque extends Struct {
  cached_subtype: Oid = 0;
  strategy_procinfos: FmgrInfo[] = allocArray(FmgrInfo, 5);
  $copy(s: any): void { this.cached_subtype = s.cached_subtype; setArr(this.strategy_procinfos, s.strategy_procinfos, 5); }
  $clear(): void { this.cached_subtype = 0; zeroArr(this.strategy_procinfos, "obj", 5, null); }
  static at(p: MinmaxOpaque, i: number): MinmaxOpaque { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 248;
  static $layout: Layout = [["cached_subtype", 0, "u32", 0], ["strategy_procinfos", 8, "obj[]", 5, () => FmgrInfo]];
}

/** For error reports. */
const $c = 'brin_minmax.c';

export function brin_minmax_opcinfo(fcinfo: FunctionCallInfoBaseData): Datum {
  const typoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: BrinOpcInfo = null;
  // opaque->strategy_procinfos is initialized lazily; here it is set to
  // all-uninitialized by palloc0 which sets fn_oid to InvalidOid.
  result = allocOf(BrinOpcInfo, 280);
  result.oi_nstored = 2;
  result.oi_regular_nulls = true;
  result.oi_opaque = asObj(MinmaxOpaque, alignPtr(rawOf(result).$add(32), 8));
  result.oi_typcache[0] = result.oi_typcache[1] = lookup_type_cache(typoid, 0);
  return result ?? 0;
}

/**
 * Examine the given index tuple (which contains partial status of a certain
 * page range) by comparing it to the given value that comes from another heap
 * tuple.  If the new value is outside the min/max range specified by the
 * existing tuple values, update the index tuple and return true.  Otherwise,
 * return false and do not modify in this case.
 */
export function brin_minmax_add_value(fcinfo: FunctionCallInfoBaseData): Datum {
  const bdesc: BrinDesc = DatumGetPointer(fcinfo.args[0].value);
  const column: BrinValues = DatumGetPointer(fcinfo.args[1].value);
  const newval: Datum = fcinfo.args[2].value;
  const isnull: boolean = DatumGetBool(fcinfo.args[3].value);
  const colloid: Oid = fcinfo.fncollation;
  let cmpFn: FmgrInfo = null;
  let compar: Datum = 0;
  let updated: boolean = false;
  let attr: FormData_pg_attribute = null;
  let attno: AttrNumber = 0;
  attno = column.bv_attno;
  attr = TupleDescAttr(bdesc.bd_tupdesc, attno - 1);
  // If the recorded value is null, store the new value (which we know to be
  // not null) as both minimum and maximum, and we're done.
  if (column.bv_allnulls) {
    column.bv_values[0] = datumCopy(newval, attr.attbyval, attr.attlen);
    column.bv_values[1] = datumCopy(newval, attr.attbyval, attr.attlen);
    column.bv_allnulls = false;
    return BoolGetDatum(true);
  }
  // Otherwise, need to compare the new value with the existing boundaries
  // and update them accordingly.  First check if it's less than the
  // existing minimum.
  cmpFn = minmax_get_strategy_procinfo(bdesc, attno & 0xffff, attr.atttypid, BTLessStrategyNumber);
  compar = FunctionCall2Coll(cmpFn, colloid, newval, column.bv_values[0]);
  if (DatumGetBool(compar)) {
    if (!attr.attbyval) {
      pfree(DatumGetPointer(column.bv_values[0]));
    }
    column.bv_values[0] = datumCopy(newval, attr.attbyval, attr.attlen);
    updated = true;
  }
  // And now compare it to the existing maximum.
  cmpFn = minmax_get_strategy_procinfo(bdesc, attno & 0xffff, attr.atttypid, BTGreaterStrategyNumber);
  compar = FunctionCall2Coll(cmpFn, colloid, newval, column.bv_values[1]);
  if (DatumGetBool(compar)) {
    if (!attr.attbyval) {
      pfree(DatumGetPointer(column.bv_values[1]));
    }
    column.bv_values[1] = datumCopy(newval, attr.attbyval, attr.attlen);
    updated = true;
  }
  return BoolGetDatum(updated);
}

/**
 * Given an index tuple corresponding to a certain page range and a scan key,
 * return whether the scan key is consistent with the index tuple's min/max
 * values.  Return true if so, false otherwise.
 *
 * We're no longer dealing with NULL keys in the consistent function, that is
 * now handled by the AM code. That means we should not get any all-NULL ranges
 * either, because those can't be consistent with regular (not [IS] NULL) keys.
 */
export function brin_minmax_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const bdesc: BrinDesc = DatumGetPointer(fcinfo.args[0].value);
  const column: BrinValues = DatumGetPointer(fcinfo.args[1].value);
  const key: ScanKeyData = DatumGetPointer(fcinfo.args[2].value);
  const colloid: Oid = fcinfo.fncollation;
  let subtype: Oid = 0;
  let attno: AttrNumber = 0;
  let value: Datum = 0;
  let matches: Datum = 0;
  let finfo: FmgrInfo = null;
  // This opclass uses the old signature with only three arguments.
  // Should not be dealing with all-NULL ranges.
  attno = key.sk_attno;
  subtype = key.sk_subtype;
  value = key.sk_argument;
  switch (key.sk_strategy) {
    case BTLessStrategyNumber:
    case BTLessEqualStrategyNumber:
      finfo = minmax_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, key.sk_strategy);
      matches = FunctionCall2Coll(finfo, colloid, column.bv_values[0], value);
      break;
    case BTEqualStrategyNumber:
      // In the equality case (WHERE col = someval), we want to return
      // the current page range if the minimum value in the range <=
      // scan key, and the maximum value >= scan key.
      finfo = minmax_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, BTLessEqualStrategyNumber);
      matches = FunctionCall2Coll(finfo, colloid, column.bv_values[0], value);
      if (!DatumGetBool(matches)) {
        break;
      }
      // max() >= scankey
      finfo = minmax_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, BTGreaterEqualStrategyNumber);
      matches = FunctionCall2Coll(finfo, colloid, column.bv_values[1], value);
      break;
    case BTGreaterEqualStrategyNumber:
    case BTGreaterStrategyNumber:
      finfo = minmax_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, key.sk_strategy);
      matches = FunctionCall2Coll(finfo, colloid, column.bv_values[1], value);
      break;
    default:
      // shouldn't happen
      throw elog(21, $c, 195, 'brin_minmax_consistent')("invalid strategy number %d", key.sk_strategy);
      matches = 0;
      break;
  }
  return matches;
}

/**
 * Given two BrinValues, update the first of them as a union of the summary
 * values contained in both.  The second one is untouched.
 */
export function brin_minmax_union(fcinfo: FunctionCallInfoBaseData): Datum {
  const bdesc: BrinDesc = DatumGetPointer(fcinfo.args[0].value);
  const col_a: BrinValues = DatumGetPointer(fcinfo.args[1].value);
  const col_b: BrinValues = DatumGetPointer(fcinfo.args[2].value);
  const colloid: Oid = fcinfo.fncollation;
  let attno: AttrNumber = 0;
  let attr: FormData_pg_attribute = null;
  let finfo: FmgrInfo = null;
  let needsadj: boolean = false;
  attno = col_a.bv_attno;
  attr = TupleDescAttr(bdesc.bd_tupdesc, attno - 1);
  // Adjust minimum, if B's min is less than A's min
  finfo = minmax_get_strategy_procinfo(bdesc, attno & 0xffff, attr.atttypid, BTLessStrategyNumber);
  needsadj = DatumGetBool(FunctionCall2Coll(finfo, colloid, col_b.bv_values[0], col_a.bv_values[0]));
  if (needsadj) {
    if (!attr.attbyval) {
      pfree(DatumGetPointer(col_a.bv_values[0]));
    }
    col_a.bv_values[0] = datumCopy(col_b.bv_values[0], attr.attbyval, attr.attlen);
  }
  // Adjust maximum, if B's max is greater than A's max
  finfo = minmax_get_strategy_procinfo(bdesc, attno & 0xffff, attr.atttypid, BTGreaterStrategyNumber);
  needsadj = DatumGetBool(FunctionCall2Coll(finfo, colloid, col_b.bv_values[1], col_a.bv_values[1]));
  if (needsadj) {
    if (!attr.attbyval) {
      pfree(DatumGetPointer(col_a.bv_values[1]));
    }
    col_a.bv_values[1] = datumCopy(col_b.bv_values[1], attr.attbyval, attr.attlen);
  }
  return 0;
}

/**
 * Cache and return the procedure for the given strategy.
 *
 * Note: this function mirrors inclusion_get_strategy_procinfo; see notes
 * there.  If changes are made here, see that function too.
 */
export function minmax_get_strategy_procinfo(bdesc: BrinDesc, attno: number, subtype: Oid, strategynum: number): FmgrInfo {
  let opaque: MinmaxOpaque = null;
  opaque = bdesc.bd_info[attno - 1].oi_opaque;
  // We cache the procedures for the previous subtype in the opaque struct,
  // to avoid repetitive syscache lookups.  If the subtype changed,
  // invalidate all the cached entries.
  if (opaque.cached_subtype !== subtype) {
    let i: number = 0;
    for (i = 1; i <= BTMaxStrategyNumber; i++) {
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
      throw elog(21, $c, 300, 'minmax_get_strategy_procinfo')("missing operator %d(%u,%u) in opfamily %u", strategynum, attr.atttypid, subtype, opfamily);
    }
    oprid = DatumGetObjectId(SysCacheGetAttrNotNull(AMOPSTRATEGY, tuple, Anum_pg_amop_amopopr));
    ReleaseSysCache(tuple);
    fmgr_info_cxt(get_opcode(oprid), opaque.strategy_procinfos[strategynum - 1], bdesc.bd_context);
  }
  return opaque.strategy_procinfos[strategynum - 1];
}

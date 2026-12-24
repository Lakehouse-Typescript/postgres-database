// amutils.c
//   SQL-level APIs related to index access methods.
//
// Copyright (c) 2016-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/adt/amutils.c
import { GetIndexAmRoutineByAmId } from '../../access/index/amapi.ts';
import { index_can_return, index_close, index_open } from '../../access/index/indexam.ts';
import { cstring_to_text, text_to_cstring } from './varlena.ts';
import { ReleaseSysCache, SearchSysCache1, SysCacheGetAttrNotNull } from '../cache/syscache.ts';
import { pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { AMPROP_ASC, AMPROP_BACKWARD_SCAN, AMPROP_BITMAP_SCAN, AMPROP_CAN_EXCLUDE, AMPROP_CAN_INCLUDE, AMPROP_CAN_MULTI_COL, AMPROP_CAN_ORDER, AMPROP_CAN_UNIQUE, AMPROP_CLUSTERABLE, AMPROP_DESC, AMPROP_DISTANCE_ORDERABLE, AMPROP_INDEX_SCAN, AMPROP_NULLS_FIRST, AMPROP_NULLS_LAST, AMPROP_ORDERABLE, AMPROP_RETURNABLE, AMPROP_SEARCH_ARRAY, AMPROP_SEARCH_NULLS, AMPROP_UNKNOWN } from '../../../include/access/amapi.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { int2vector } from '../../../include/c.ts';
import { FormData_pg_class } from '../../../include/catalog/pg_class.ts';
import { RELKIND_INDEX, RELKIND_PARTITIONED_INDEX } from '../../../include/catalog/pg_class_d.ts';
import { FormData_pg_index } from '../../../include/catalog/pg_index.ts';
import { Anum_pg_index_indoption, INDOPTION_DESC, INDOPTION_NULLS_FIRST } from '../../../include/catalog/pg_index_d.ts';
import { INDEXRELID, RELOID } from '../../../include/catalog/syscache_ids.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { AccessShareLock } from '../../../include/storage/lockdefs.ts';
import { pg_strcasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, elemAt, structArray } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetInt32, DatumGetInt64, DatumGetObjectId, DatumGetPointer, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import type { IndexAMProperty, IndexAmRoutine } from '../../../include/access/amapi.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** Convert string property name to enum, for efficiency */
export class am_propname extends Struct {
  name: Ptr = null;
  prop: IndexAMProperty = 0;
  $copy(s: any): void { this.name = s.name; this.prop = s.prop; }
  $clear(): void { this.name = null; this.prop = 0; }
  static at(p: am_propname, i: number): am_propname { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["name", 0, "ptr", 0], ["prop", 8, "e32", 0]];
}

// Convert string property name to enum, for efficiency
export const am_propnames: am_propname[] = structArray(am_propname, 18, [{ name: $("asc"), prop: AMPROP_ASC }, { name: $("desc"), prop: AMPROP_DESC }, { name: $("nulls_first"), prop: AMPROP_NULLS_FIRST }, { name: $("nulls_last"), prop: AMPROP_NULLS_LAST }, { name: $("orderable"), prop: AMPROP_ORDERABLE }, { name: $("distance_orderable"), prop: AMPROP_DISTANCE_ORDERABLE }, { name: $("returnable"), prop: AMPROP_RETURNABLE }, { name: $("search_array"), prop: AMPROP_SEARCH_ARRAY }, { name: $("search_nulls"), prop: AMPROP_SEARCH_NULLS }, { name: $("clusterable"), prop: AMPROP_CLUSTERABLE }, { name: $("index_scan"), prop: AMPROP_INDEX_SCAN }, { name: $("bitmap_scan"), prop: AMPROP_BITMAP_SCAN }, { name: $("backward_scan"), prop: AMPROP_BACKWARD_SCAN }, { name: $("can_order"), prop: AMPROP_CAN_ORDER }, { name: $("can_unique"), prop: AMPROP_CAN_UNIQUE }, { name: $("can_multi_col"), prop: AMPROP_CAN_MULTI_COL }, { name: $("can_exclude"), prop: AMPROP_CAN_EXCLUDE }, { name: $("can_include"), prop: AMPROP_CAN_INCLUDE }]);

export function lookup_prop_name(name: Ptr): IndexAMProperty {
  let i: number = 0;
  for (i = 0; i < 18; i++) {
    if (pg_strcasecmp(am_propnames[i].name, name) === 0) {
      return am_propnames[i].prop;
    }
  }
  // We do not throw an error, so that AMs can define their own properties
  return AMPROP_UNKNOWN;
}

/**
 * Common code for properties that are just bit tests of indoptions.
 *
 * tuple: the pg_index heaptuple
 * attno: identify the index column to test the indoptions of.
 * guard: if false, a boolean false result is forced (saves code in caller).
 * iopt_mask: mask for interesting indoption bit.
 * iopt_expect: value for a "true" result (should be 0 or iopt_mask).
 *
 * Returns false to indicate a NULL result (for "unknown/inapplicable"),
 * otherwise sets *res to the boolean value to return.
 */
export function test_indoption(tuple: HeapTupleData, attno: number, guard: boolean, iopt_mask: number, iopt_expect: number, res: Arr<boolean>): boolean {
  let datum: Datum = 0;
  let indoption: int2vector = null;
  let indoption_val: number = 0;
  if (!guard) {
    res[0] = false;
    return true;
  }
  datum = SysCacheGetAttrNotNull(INDEXRELID, tuple, Anum_pg_index_indoption);
  indoption = int2vector.of(DatumGetPointer(datum));
  indoption_val = indoption.values$at(attno - 1);
  res[0] = (indoption_val & iopt_mask) === iopt_expect;
  return true;
}

/**
 * Test property of an index AM, index, or index column.
 *
 * This is common code for different SQL-level funcs, so the amoid and
 * index_oid parameters are mutually exclusive; we look up the amoid from the
 * index_oid if needed, or if no index oid is given, we're looking at AM-wide
 * properties.
 */
export function indexam_property(fcinfo: FunctionCallInfoBaseData, propname: Ptr, amoid: Oid, index_oid: Oid, attno: number): Datum {
  const res = [false];
  const isnull = [false];
  let natts: number = 0;
  let prop: IndexAMProperty = 0;
  let routine: IndexAmRoutine = null;
  // Try to convert property name to enum (no error if not known)
  prop = lookup_prop_name(propname);
  // If we have an index OID, look up the AM, and get # of columns too
  if (index_oid !== 0) {
    let tuple: HeapTupleData = null;
    let rd_rel: FormData_pg_class = null;
    tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(index_oid));
    if (tuple === null) {
      fcinfo.isnull = true;
      return 0;
    }
    rd_rel = FormData_pg_class.of(GETSTRUCT(tuple));
    if (rd_rel.relkind !== RELKIND_INDEX && rd_rel.relkind !== RELKIND_PARTITIONED_INDEX) {
      ReleaseSysCache(tuple);
      fcinfo.isnull = true;
      return 0;
    }
    amoid = rd_rel.relam;
    natts = rd_rel.relnatts;
    ReleaseSysCache(tuple);
  }
  // At this point, either index_oid == InvalidOid or it's a valid index
  // OID. Also, after this test and the one below, either attno == 0 for
  // index-wide or AM-wide tests, or it's a valid column number in a valid
  // index.
  if (attno < 0 || attno > natts) {
    fcinfo.isnull = true;
    return 0;
  }
  // Get AM information.  If we don't have a valid AM OID, return NULL.
  routine = GetIndexAmRoutineByAmId(amoid, true);
  if (routine === null) {
    fcinfo.isnull = true;
    return 0;
  }
  // If there's an AM property routine, give it a chance to override the
  // generic logic.  Proceed if it returns false.
  if (routine.amproperty !== null && routine.amproperty(index_oid, attno, prop, propname, res, isnull)) {
    if (isnull[0]) {
      fcinfo.isnull = true;
      return 0;
    }
    return BoolGetDatum(res[0]);
  }
  if (attno > 0) {
    let tuple: HeapTupleData = null;
    let rd_index: FormData_pg_index = null;
    let iskey: boolean = true;
    // Handle column-level properties. Many of these need the pg_index row
    // (which we also need to use to check for nonkey atts) so we fetch
    // that first.
    tuple = SearchSysCache1(INDEXRELID, ObjectIdGetDatum(index_oid));
    if (tuple === null) {
      fcinfo.isnull = true;
      return 0;
    }
    rd_index = FormData_pg_index.of(GETSTRUCT(tuple));
    isnull[0] = true;
    // If amcaninclude, we might be looking at an attno for a nonkey
    // column, for which we (generically) assume that most properties are
    // null.
    if (routine.amcaninclude && attno > rd_index.indnkeyatts) {
      iskey = false;
    }
    switch (prop) {
      case AMPROP_ASC:
        if (iskey && test_indoption(tuple, attno, routine.amcanorder, INDOPTION_DESC, 0, res)) {
          isnull[0] = false;
        }
        break;
      case AMPROP_DESC:
        if (iskey && test_indoption(tuple, attno, routine.amcanorder, INDOPTION_DESC, INDOPTION_DESC, res)) {
          isnull[0] = false;
        }
        break;
      case AMPROP_NULLS_FIRST:
        if (iskey && test_indoption(tuple, attno, routine.amcanorder, INDOPTION_NULLS_FIRST, INDOPTION_NULLS_FIRST, res)) {
          isnull[0] = false;
        }
        break;
      case AMPROP_NULLS_LAST:
        if (iskey && test_indoption(tuple, attno, routine.amcanorder, INDOPTION_NULLS_FIRST, 0, res)) {
          isnull[0] = false;
        }
        break;
      case AMPROP_ORDERABLE:
        // generic assumption is that nonkey columns are not orderable
        res[0] = iskey ? routine.amcanorder : false;
        isnull[0] = false;
        break;
      case AMPROP_DISTANCE_ORDERABLE:
        // The conditions for whether a column is distance-orderable
        // are really up to the AM (at time of writing, only GiST
        // supports it at all). The planner has its own idea based on
        // whether it finds an operator with amoppurpose 'o', but
        // getting there from just the index column type seems like a
        // lot of work. So instead we expect the AM to handle this in
        // its amproperty routine. The generic result is to return
        // false if the AM says it never supports this, or if this is
        // a nonkey column, and null otherwise (meaning we don't
        // know).
        if (!iskey || !routine.amcanorderbyop) {
          res[0] = false;
          isnull[0] = false;
        }
        break;
      case AMPROP_RETURNABLE:
        // note that we ignore iskey for this property
        isnull[0] = false;
        res[0] = false;
        if (routine.amcanreturn) {
          // If possible, the AM should handle this test in its
          // amproperty function without opening the rel. But this
          // is the generic fallback if it does not.
          const indexrel: RelationData = index_open(index_oid, AccessShareLock);
          res[0] = index_can_return(indexrel, attno);
          index_close(indexrel, AccessShareLock);
        }
        break;
      case AMPROP_SEARCH_ARRAY:
        if (iskey) {
          res[0] = routine.amsearcharray;
          isnull[0] = false;
        }
        break;
      case AMPROP_SEARCH_NULLS:
        if (iskey) {
          res[0] = routine.amsearchnulls;
          isnull[0] = false;
        }
        break;
      default:
        break;
    }
    ReleaseSysCache(tuple);
    if (!isnull[0]) {
      return BoolGetDatum(res[0]);
    }
    fcinfo.isnull = true;
    return 0;
  }
  if (index_oid !== 0) {
    // Handle index-level properties.  Currently, these only depend on the
    // AM, but that might not be true forever, so we make users name an
    // index not just an AM.
    switch (prop) {
      case AMPROP_CLUSTERABLE:
        return BoolGetDatum(routine.amclusterable);
      case AMPROP_INDEX_SCAN:
        return BoolGetDatum((routine.amgettuple ? 1 : 0) !== 0);
      case AMPROP_BITMAP_SCAN:
        return BoolGetDatum((routine.amgetbitmap ? 1 : 0) !== 0);
      case AMPROP_BACKWARD_SCAN:
        return BoolGetDatum(routine.amcanbackward);
      default:
        fcinfo.isnull = true;
        return 0;
    }
  }
  // Handle AM-level properties (those that control what you can say in
  // CREATE INDEX).
  switch (prop) {
    case AMPROP_CAN_ORDER:
      return BoolGetDatum(routine.amcanorder);
    case AMPROP_CAN_UNIQUE:
      return BoolGetDatum(routine.amcanunique);
    case AMPROP_CAN_MULTI_COL:
      return BoolGetDatum(routine.amcanmulticol);
    case AMPROP_CAN_EXCLUDE:
      return BoolGetDatum((routine.amgettuple ? 1 : 0) !== 0);
    case AMPROP_CAN_INCLUDE:
      return BoolGetDatum(routine.amcaninclude);
    default:
      fcinfo.isnull = true;
      return 0;
  }
}

/** Test property of an AM specified by AM OID */
export function pg_indexam_has_property(fcinfo: FunctionCallInfoBaseData): Datum {
  const amoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const propname: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value)));
  return indexam_property(fcinfo, propname, amoid, InvalidOid, 0);
}

/** Test property of an index specified by index OID */
export function pg_index_has_property(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const propname: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value)));
  return indexam_property(fcinfo, propname, InvalidOid, relid, 0);
}

/** Test property of an index column specified by index OID and column number */
export function pg_index_column_has_property(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const attno: number = DatumGetInt32(fcinfo.args[1].value);
  const propname: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value)));
  // Reject attno 0 immediately, so that attno > 0 identifies this case
  if (attno <= 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return indexam_property(fcinfo, propname, InvalidOid, relid, attno);
}

/**
 * Return the name of the given phase, as used for progress reporting by the
 * given AM.
 */
export function pg_indexam_progress_phasename(fcinfo: FunctionCallInfoBaseData): Datum {
  const amoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const phasenum: bigint = DatumGetInt64(fcinfo.args[1].value);
  let routine: IndexAmRoutine = null;
  let name: Ptr = null;
  routine = GetIndexAmRoutineByAmId(amoid, true);
  if (routine === null || routine.ambuildphasename === null) {
    fcinfo.isnull = true;
    return 0;
  }
  name = routine.ambuildphasename(phasenum);
  if (name === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return cstring_to_text(name) ?? 0;
}

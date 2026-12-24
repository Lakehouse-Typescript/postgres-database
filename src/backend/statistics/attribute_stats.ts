// attribute_stats.c
//
//   PostgreSQL relation attribute statistics manipulation.
//
// Code supporting the direct import of relation attribute statistics, similar
// to what is done by the ANALYZE command.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//       src/backend/statistics/attribute_stats.c
import { heap_deform_tuple, heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { relation_close, relation_open } from '../access/common/relation.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { RecoveryInProgress } from '../access/transam/xlog.ts';
import { CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate } from '../catalog/indexing.ts';
import { RangeVarGetRelidExtended } from '../catalog/namespace.ts';
import { makeRangeVar } from '../nodes/makefuncs.ts';
import { RangeVarCallbackForStats, statatt_build_stavalues, statatt_get_elem_type, statatt_get_range_type, statatt_get_type, statatt_init_empty_tuple, statatt_set_slot, stats_check_arg_array, stats_check_arg_pair, stats_check_required_arg, stats_fill_fcinfo_from_arg_pairs } from './stat_utils.ts';
import { construct_array_builtin } from '../utils/adt/arrayfuncs.ts';
import { cstring_to_text, text_to_cstring } from '../utils/adt/varlena.ts';
import { get_attname, get_attnum, get_namespace_name, get_rel_name } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache3, SearchSysCacheExistsAttName } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { fmgr_info, pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { Float8LessOperator } from '../../include/catalog/pg_operator_d.ts';
import { Anum_pg_statistic_stadistinct, Anum_pg_statistic_stanullfrac, Anum_pg_statistic_stawidth, STATISTIC_KIND_BOUNDS_HISTOGRAM, STATISTIC_KIND_CORRELATION, STATISTIC_KIND_DECHIST, STATISTIC_KIND_HISTOGRAM, STATISTIC_KIND_MCELEM, STATISTIC_KIND_MCV, STATISTIC_KIND_RANGE_LENGTH_HISTOGRAM, StatisticRelationId } from '../../include/catalog/pg_statistic_d.ts';
import { BOOLOID, FLOAT4ARRAYOID, FLOAT4OID, FLOAT8OID, INT2OID, INT4OID, TEXTOID } from '../../include/catalog/pg_type_d.ts';
import { STATRELATTINH } from '../../include/catalog/syscache_ids.ts';
import { FmgrInfo, FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import { NullableDatum } from '../../include/postgres.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { StatsArgInfo } from '../../include/statistics/stat_utils.ts';
import { NoLock, RowExclusiveLock, ShareUpdateExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { F_ARRAY_IN } from '../../include/utils/fmgroids.ts';
import { $, Arr, Datum, Ptr, arrAt, assignAs, firstOf, newArray, padArray, readI32, scalarBox, structArray, typed } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetInt16, DatumGetPointer, Int16GetDatum, ObjectIdGetDatum, callInfo } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { TypeCacheEntry } from '../../include/utils/typcache.ts';

export type attribute_stats_argnum = number;
export const ATTRELSCHEMA_ARG: number = 0;
export const ATTRELNAME_ARG: number = 1;
export const ATTNAME_ARG: number = 2;
export const ATTNUM_ARG: number = 3;
export const INHERITED_ARG: number = 4;
export const NULL_FRAC_ARG: number = 5;
export const AVG_WIDTH_ARG: number = 6;
export const N_DISTINCT_ARG: number = 7;
export const MOST_COMMON_VALS_ARG: number = 8;
export const MOST_COMMON_FREQS_ARG: number = 9;
export const HISTOGRAM_BOUNDS_ARG: number = 10;
export const CORRELATION_ARG: number = 11;
export const MOST_COMMON_ELEMS_ARG: number = 12;
export const MOST_COMMON_ELEM_FREQS_ARG: number = 13;
export const ELEM_COUNT_HISTOGRAM_ARG: number = 14;
export const RANGE_LENGTH_HISTOGRAM_ARG: number = 15;
export const RANGE_EMPTY_FRAC_ARG: number = 16;
export const RANGE_BOUNDS_HISTOGRAM_ARG: number = 17;
export const NUM_ATTRIBUTE_STATS_ARGS: number = 18;

export type clear_attribute_stats_argnum = number;
export const C_ATTRELSCHEMA_ARG: number = 0;
export const C_ATTRELNAME_ARG: number = 1;
export const C_ATTNAME_ARG: number = 2;
export const C_INHERITED_ARG: number = 3;
export const C_NUM_ATTRIBUTE_STATS_ARGS: number = 4;

/** For error reports. */
const $c = 'attribute_stats.c';

// Positional argument numbers, names, and types for
// attribute_statistics_update() and pg_restore_attribute_stats().
export const attarginfo: StatsArgInfo[] = structArray(StatsArgInfo, 19, [{ argname: $("schemaname"), argtype: TEXTOID }, { argname: $("relname"), argtype: TEXTOID }, { argname: $("attname"), argtype: TEXTOID }, { argname: $("attnum"), argtype: INT2OID }, { argname: $("inherited"), argtype: BOOLOID }, { argname: $("null_frac"), argtype: FLOAT4OID }, { argname: $("avg_width"), argtype: INT4OID }, { argname: $("n_distinct"), argtype: FLOAT4OID }, { argname: $("most_common_vals"), argtype: TEXTOID }, { argname: $("most_common_freqs"), argtype: FLOAT4ARRAYOID }, { argname: $("histogram_bounds"), argtype: TEXTOID }, { argname: $("correlation"), argtype: FLOAT4OID }, { argname: $("most_common_elems"), argtype: TEXTOID }, { argname: $("most_common_elem_freqs"), argtype: FLOAT4ARRAYOID }, { argname: $("elem_count_histogram"), argtype: FLOAT4ARRAYOID }, { argname: $("range_length_histogram"), argtype: TEXTOID }, { argname: $("range_empty_frac"), argtype: FLOAT4OID }, { argname: $("range_bounds_histogram"), argtype: TEXTOID }, { argname: null }]);

// Positional argument numbers, names, and types for
// pg_clear_attribute_stats().
export const cleararginfo: StatsArgInfo[] = structArray(StatsArgInfo, 5, [{ argname: $("schemaname"), argtype: TEXTOID }, { argname: $("relname"), argtype: TEXTOID }, { argname: $("attname"), argtype: TEXTOID }, { argname: $("inherited"), argtype: BOOLOID }, { argname: null }]);

/**
 * Insert or Update Attribute Statistics
 *
 * See pg_statistic.h for an explanation of how each statistic kind is
 * stored. Custom statistics kinds are not supported.
 *
 * Depending on the statistics kind, we need to derive information from the
 * attribute for which we're storing the stats. For instance, the MCVs are
 * stored as an anyarray, and the representation of the array needs to store
 * the correct element type, which must be derived from the attribute.
 *
 * Major errors, such as the table not existing, the attribute not existing,
 * or a permissions failure are always reported at ERROR. Other errors, such
 * as a conversion failure on one statistic kind, are reported as a WARNING
 * and other statistic kinds may still be updated.
 */
export function attribute_statistics_update(fcinfo: FunctionCallInfoBaseData): boolean {
  let nspname: Ptr = null;
  let relname: Ptr = null;
  let reloid: Oid = 0;
  let attname: Ptr = null;
  let attnum: AttrNumber = 0;
  let inherited: boolean = false;
  const locked_table = scalarBox("u32", InvalidOid);
  stats_check_required_arg(fcinfo, firstOf(attarginfo), ATTRELSCHEMA_ARG);
  stats_check_required_arg(fcinfo, firstOf(attarginfo), ATTRELNAME_ARG);
  nspname = text_to_cstring(DatumGetPointer(fcinfo.args[ATTRELSCHEMA_ARG].value));
  relname = text_to_cstring(DatumGetPointer(fcinfo.args[ATTRELNAME_ARG].value));
  if (RecoveryInProgress()) {
    throw ereport(21, $c, 152, 'attribute_statistics_update')(errcode(325), errmsg("recovery is in progress"), errhint("Statistics cannot be modified during recovery."));
  }
  // lock before looking up attribute
  reloid = RangeVarGetRelidExtended(makeRangeVar(nspname, relname, -1), ShareUpdateExclusiveLock, 0, RangeVarCallbackForStats, typed(locked_table, "u32"));
  // user can specify either attname or attnum, but not both
  if (!fcinfo.args[ATTNAME_ARG].isnull) {
    if (!fcinfo.args[ATTNUM_ARG].isnull) {
      throw ereport(21, $c, 166, 'attribute_statistics_update')(errcode(50856066), errmsg("cannot specify both \"%s\" and \"%s\"", "attname", "attnum"));
    }
    attname = text_to_cstring(DatumGetPointer(fcinfo.args[ATTNAME_ARG].value));
    attnum = get_attnum(reloid, attname);
    // note that this test covers attisdropped cases too:
    if (attnum === InvalidAttrNumber) {
      throw ereport(21, $c, 173, 'attribute_statistics_update')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", attname, relname));
    }
  } else if (!fcinfo.args[ATTNUM_ARG].isnull) {
    attnum = DatumGetInt16(fcinfo.args[ATTNUM_ARG].value);
    attname = get_attname(reloid, attnum, true);
    // annoyingly, get_attname doesn't check attisdropped
    if (attname === null || !SearchSysCacheExistsAttName(reloid, attname)) {
      throw ereport(21, $c, 185, 'attribute_statistics_update')(errcode(50360452), errmsg("column %d of relation \"%s\" does not exist", attnum, relname));
    }
  } else {
    throw ereport(21, $c, 192, 'attribute_statistics_update')(errcode(50856066), errmsg("must specify either \"%s\" or \"%s\"", "attname", "attnum"));
    attname = null; // keep compiler quiet
    attnum = 0;
  }
  if (attnum < 0) {
    throw ereport(21, $c, 200, 'attribute_statistics_update')(errcode(1088), errmsg("cannot modify statistics on system column \"%s\"", attname));
  }
  stats_check_required_arg(fcinfo, firstOf(attarginfo), INHERITED_ARG);
  inherited = DatumGetBool(fcinfo.args[INHERITED_ARG].value);
  return attribute_statistics_update_internal(reloid, attname, attnum, inherited, fcinfo);
}

/** Workhorse function for attribute_statistics_update. */
export function attribute_statistics_update_internal(reloid: Oid, attname: Ptr, attnum: AttrNumber, inherited: boolean, fcinfo: FunctionCallInfoBaseData): boolean {
  let starel: RelationData = null;
  let targetrel: RelationData = null;
  let statup: HeapTupleData = null;
  const atttypid = [InvalidOid];
  const atttypmod = [0];
  const basetypcache = [null] as Arr<TypeCacheEntry>;
  const atttypcoll = [InvalidOid];
  const eq_opr = [InvalidOid];
  const lt_opr = [InvalidOid];
  const elemtypid = [InvalidOid];
  const elem_eq_opr = [InvalidOid];
  const bounds_typid = [InvalidOid];
  let do_mcv: boolean = !fcinfo.args[MOST_COMMON_FREQS_ARG].isnull && !fcinfo.args[MOST_COMMON_VALS_ARG].isnull;
  let do_histogram: boolean = !fcinfo.args[HISTOGRAM_BOUNDS_ARG].isnull;
  let do_correlation: boolean = !fcinfo.args[CORRELATION_ARG].isnull;
  let do_mcelem: boolean = !fcinfo.args[MOST_COMMON_ELEMS_ARG].isnull && !fcinfo.args[MOST_COMMON_ELEM_FREQS_ARG].isnull;
  let do_dechist: boolean = !fcinfo.args[ELEM_COUNT_HISTOGRAM_ARG].isnull;
  let do_bounds_histogram: boolean = !fcinfo.args[RANGE_BOUNDS_HISTOGRAM_ARG].isnull;
  let do_range_length_histogram: boolean = !fcinfo.args[RANGE_LENGTH_HISTOGRAM_ARG].isnull && !fcinfo.args[RANGE_EMPTY_FRAC_ARG].isnull;
  let result: boolean = true;
  // Check argument sanity.  If some arguments are unusable, emit a WARNING
  // and skip the corresponding statistics kind, reporting back a failure.
  if (!stats_check_arg_array(fcinfo, firstOf(attarginfo), MOST_COMMON_FREQS_ARG)) {
    do_mcv = false;
    result = false;
  }
  if (!stats_check_arg_array(fcinfo, firstOf(attarginfo), MOST_COMMON_ELEM_FREQS_ARG)) {
    do_mcelem = false;
    result = false;
  }
  if (!stats_check_arg_array(fcinfo, firstOf(attarginfo), ELEM_COUNT_HISTOGRAM_ARG)) {
    do_dechist = false;
    result = false;
  }
  if (!stats_check_arg_pair(fcinfo, firstOf(attarginfo), MOST_COMMON_VALS_ARG, MOST_COMMON_FREQS_ARG)) {
    do_mcv = false;
    result = false;
  }
  if (!stats_check_arg_pair(fcinfo, firstOf(attarginfo), MOST_COMMON_ELEMS_ARG, MOST_COMMON_ELEM_FREQS_ARG)) {
    do_mcelem = false;
    result = false;
  }
  if (!stats_check_arg_pair(fcinfo, firstOf(attarginfo), RANGE_LENGTH_HISTOGRAM_ARG, RANGE_EMPTY_FRAC_ARG)) {
    do_range_length_histogram = false;
    result = false;
  }
  // derive information from attribute
  statatt_get_type(reloid, attnum, atttypid, atttypmod, basetypcache, atttypcoll, eq_opr, lt_opr);
  // if needed, derive element type
  if (do_mcelem || do_dechist) {
    if (!statatt_get_elem_type(basetypcache[0], elemtypid, elem_eq_opr)) {
      ereport(19, $c, 311, 'attribute_statistics_update_internal')?.(errmsg("could not determine element type of column \"%s\"", attname), errdetail("Cannot set %s or %s.", "STATISTIC_KIND_MCELEM", "STATISTIC_KIND_DECHIST"));
      elemtypid[0] = InvalidOid;
      elem_eq_opr[0] = InvalidOid;
      do_mcelem = false;
      do_dechist = false;
      result = false;
    }
  }
  // histogram and correlation require less-than operator
  if ((do_histogram || do_correlation) && lt_opr[0] === 0) {
    ereport(19, $c, 327, 'attribute_statistics_update_internal')?.(errcode(50856066), errmsg("could not determine less-than operator for column \"%s\"", attname), errdetail("Cannot set %s or %s.", "STATISTIC_KIND_HISTOGRAM", "STATISTIC_KIND_CORRELATION"));
    do_histogram = false;
    do_correlation = false;
    result = false;
  }
  // only range types can have range stats
  if ((do_range_length_histogram || do_bounds_histogram) && !statatt_get_range_type(basetypcache[0], bounds_typid)) {
    ereport(19, $c, 342, 'attribute_statistics_update_internal')?.(errcode(50856066), errmsg("column \"%s\" is not a range type", attname), errdetail("Cannot set %s or %s.", "STATISTIC_KIND_RANGE_LENGTH_HISTOGRAM", "STATISTIC_KIND_BOUNDS_HISTOGRAM"));
    do_bounds_histogram = false;
    do_range_length_histogram = false;
    result = false;
  }
  // Parsing the input arrays below can run user-defined code (such as a
  // domain's CHECK constraint) that alters the column's type within our own
  // transaction, which our lock does not prevent.  Hold the relation open
  // so that such a reentrant ALTER TABLE is rejected by
  // CheckTableNotInUse().  NoLock is fine here as we already hold
  // ShareUpdateExclusiveLock on it.
  targetrel = relation_open(reloid, NoLock);
  const array_in_fn = new FmgrInfo();
  fmgr_info(F_ARRAY_IN, array_in_fn);
  starel = table_open(StatisticRelationId, RowExclusiveLock);
  statup = SearchSysCache3(STATRELATTINH, ObjectIdGetDatum(reloid), Int16GetDatum(attnum), BoolGetDatum(inherited));
  const replaces = padArray(newArray(31, false), [false]);
  const nulls = padArray(newArray(31, false), [false]);
  const values = padArray(newArray<Datum>(31, 0), [0]);
  // initialize from existing tuple if exists
  if (statup !== null) {
    heap_deform_tuple(statup, starel.rd_att, values, nulls);
  } else {
    statatt_init_empty_tuple(reloid, attnum, inherited, values, nulls, replaces);
  }
  // if specified, set to argument values
  if (!fcinfo.args[NULL_FRAC_ARG].isnull) {
    values[Anum_pg_statistic_stanullfrac - 1] = fcinfo.args[NULL_FRAC_ARG].value;
    replaces[Anum_pg_statistic_stanullfrac - 1] = true;
  }
  if (!fcinfo.args[AVG_WIDTH_ARG].isnull) {
    values[Anum_pg_statistic_stawidth - 1] = fcinfo.args[AVG_WIDTH_ARG].value;
    replaces[Anum_pg_statistic_stawidth - 1] = true;
  }
  if (!fcinfo.args[N_DISTINCT_ARG].isnull) {
    values[Anum_pg_statistic_stadistinct - 1] = fcinfo.args[N_DISTINCT_ARG].value;
    replaces[Anum_pg_statistic_stadistinct - 1] = true;
  }
  // STATISTIC_KIND_MCV
  if (do_mcv) {
    const converted = [false];
    const stanumbers: Datum = fcinfo.args[MOST_COMMON_FREQS_ARG].value;
    const stavalues: Datum = statatt_build_stavalues($("most_common_vals"), array_in_fn, fcinfo.args[MOST_COMMON_VALS_ARG].value, atttypid[0], atttypmod[0], false, converted);
    if (converted[0]) {
      const vals_arr: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(stavalues)));
      const nums_arr: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(stanumbers)));
      const nvals: number = readI32(vals_arr.$add(ArrayType.$size));
      const nnums: number = readI32(nums_arr.$add(ArrayType.$size));
      if (nvals !== nnums) {
        ereport(19, $c, 413, 'attribute_statistics_update_internal')?.(errcode(50856066), errmsg("could not parse \"%s\": incorrect number of elements (same as \"%s\" required)", "most_common_vals", "most_common_freqs"));
        result = false;
      } else {
        statatt_set_slot(values, nulls, replaces, STATISTIC_KIND_MCV, eq_opr[0], atttypcoll[0], stanumbers, false, stavalues, false);
      }
    } else {
      result = false;
    }
  }
  // STATISTIC_KIND_HISTOGRAM
  if (do_histogram) {
    let stavalues: Datum = 0;
    const converted = [false];
    stavalues = statatt_build_stavalues($("histogram_bounds"), array_in_fn, fcinfo.args[HISTOGRAM_BOUNDS_ARG].value, atttypid[0], atttypmod[0], false, converted);
    if (converted[0]) {
      statatt_set_slot(values, nulls, replaces, STATISTIC_KIND_HISTOGRAM, lt_opr[0], atttypcoll[0], 0, true, stavalues, false);
    } else {
      result = false;
    }
  }
  // STATISTIC_KIND_CORRELATION
  if (do_correlation) {
    const elems = [fcinfo.args[CORRELATION_ARG].value];
    const arry: ArrayType = construct_array_builtin(elems, 1, FLOAT4OID);
    const stanumbers: Datum = arry ?? 0;
    statatt_set_slot(values, nulls, replaces, STATISTIC_KIND_CORRELATION, lt_opr[0], atttypcoll[0], stanumbers, false, 0, true);
  }
  // STATISTIC_KIND_MCELEM
  if (do_mcelem) {
    const stanumbers: Datum = fcinfo.args[MOST_COMMON_ELEM_FREQS_ARG].value;
    const converted = [false];
    let stavalues: Datum = 0;
    stavalues = statatt_build_stavalues($("most_common_elems"), array_in_fn, fcinfo.args[MOST_COMMON_ELEMS_ARG].value, elemtypid[0], atttypmod[0], true, converted);
    if (converted[0]) {
      statatt_set_slot(values, nulls, replaces, STATISTIC_KIND_MCELEM, elem_eq_opr[0], atttypcoll[0], stanumbers, false, stavalues, false);
    } else {
      result = false;
    }
  }
  // STATISTIC_KIND_DECHIST
  if (do_dechist) {
    const stanumbers: Datum = fcinfo.args[ELEM_COUNT_HISTOGRAM_ARG].value;
    statatt_set_slot(values, nulls, replaces, STATISTIC_KIND_DECHIST, elem_eq_opr[0], atttypcoll[0], stanumbers, false, 0, true);
  }
  // STATISTIC_KIND_BOUNDS_HISTOGRAM
  //
  // This stakind appears before STATISTIC_KIND_RANGE_LENGTH_HISTOGRAM even
  // though it is numerically greater, and all other stakinds appear in
  // numerical order. We duplicate this quirk for consistency.
  if (do_bounds_histogram) {
    const converted = [false];
    let stavalues: Datum = 0;
    stavalues = statatt_build_stavalues($("range_bounds_histogram"), array_in_fn, fcinfo.args[RANGE_BOUNDS_HISTOGRAM_ARG].value, bounds_typid[0], atttypmod[0], false, converted);
    if (converted[0]) {
      statatt_set_slot(values, nulls, replaces, STATISTIC_KIND_BOUNDS_HISTOGRAM, InvalidOid, InvalidOid, 0, true, stavalues, false);
    } else {
      result = false;
    }
  }
  // STATISTIC_KIND_RANGE_LENGTH_HISTOGRAM
  if (do_range_length_histogram) {
    // The anyarray is always a float8[] for this stakind
    const elems = [fcinfo.args[RANGE_EMPTY_FRAC_ARG].value];
    const arry: ArrayType = construct_array_builtin(elems, 1, FLOAT4OID);
    const stanumbers: Datum = arry ?? 0;
    const converted = [false];
    let stavalues: Datum = 0;
    stavalues = statatt_build_stavalues($("range_length_histogram"), array_in_fn, fcinfo.args[RANGE_LENGTH_HISTOGRAM_ARG].value, FLOAT8OID, 0, true, converted);
    if (converted[0]) {
      statatt_set_slot(values, nulls, replaces, STATISTIC_KIND_RANGE_LENGTH_HISTOGRAM, Float8LessOperator, InvalidOid, stanumbers, false, stavalues, false);
    } else {
      result = false;
    }
  }
  // The user-defined code run while parsing the arrays above can also drop
  // the column itself through a dependency (e.g. DROP DOMAIN ... CASCADE),
  // which holding the relation open does not prevent.  The column must not
  // go away in the middle of restoring its statistics, so error out, which
  // also rolls back the drop.
  if (!SearchSysCacheExistsAttName(reloid, attname)) {
    throw ereport(21, $c, 569, 'attribute_statistics_update_internal')(errcode(50360452), errmsg("could not restore statistics for column \"%s\": it was dropped during the import", attname));
  }
  upsert_pg_statistic(starel, statup, values, nulls, replaces);
  if (statup !== null) {
    ReleaseSysCache(statup);
  }
  table_close(starel, RowExclusiveLock);
  relation_close(targetrel, NoLock);
  return result;
}

/** Upsert the pg_statistic record. */
export function upsert_pg_statistic(starel: RelationData, oldtup: HeapTupleData, values: Arr<Datum>, nulls: Arr<boolean>, replaces: Arr<boolean>): void {
  let newtup: HeapTupleData = null;
  if (oldtup !== null) {
    newtup = heap_modify_tuple(oldtup, starel.rd_att, values, nulls, replaces);
    CatalogTupleUpdate(starel, newtup.t_self, newtup);
  } else {
    newtup = heap_form_tuple(starel.rd_att, values, nulls);
    CatalogTupleInsert(starel, newtup);
  }
  heap_freetuple(newtup);
  CommandCounterIncrement();
}

/** Delete pg_statistic record. */
export function delete_pg_statistic(reloid: Oid, attnum: AttrNumber, stainherit: boolean): boolean {
  const sd: RelationData = table_open(StatisticRelationId, RowExclusiveLock);
  let oldtup: HeapTupleData = null;
  let result: boolean = false;
  // Is there already a pg_statistic tuple for this attribute?
  oldtup = SearchSysCache3(STATRELATTINH, ObjectIdGetDatum(reloid), Int16GetDatum(attnum), BoolGetDatum(stainherit));
  if (oldtup !== null) {
    CatalogTupleDelete(sd, oldtup.t_self);
    ReleaseSysCache(oldtup);
    result = true;
  }
  table_close(sd, RowExclusiveLock);
  CommandCounterIncrement();
  return result;
}

/** Delete statistics for the given attribute. */
export function pg_clear_attribute_stats(fcinfo: FunctionCallInfoBaseData): Datum {
  let nspname: Ptr = null;
  let relname: Ptr = null;
  let reloid: Oid = 0;
  let attname: Ptr = null;
  let attnum: AttrNumber = 0;
  let inherited: boolean = false;
  const locked_table = scalarBox("u32", InvalidOid);
  stats_check_required_arg(fcinfo, firstOf(cleararginfo), C_ATTRELSCHEMA_ARG);
  stats_check_required_arg(fcinfo, firstOf(cleararginfo), C_ATTRELNAME_ARG);
  stats_check_required_arg(fcinfo, firstOf(cleararginfo), C_ATTNAME_ARG);
  stats_check_required_arg(fcinfo, firstOf(cleararginfo), C_INHERITED_ARG);
  nspname = text_to_cstring(DatumGetPointer(fcinfo.args[C_ATTRELSCHEMA_ARG].value));
  relname = text_to_cstring(DatumGetPointer(fcinfo.args[C_ATTRELNAME_ARG].value));
  if (RecoveryInProgress()) {
    throw ereport(21, $c, 663, 'pg_clear_attribute_stats')(errcode(325), errmsg("recovery is in progress"), errhint("Statistics cannot be modified during recovery."));
  }
  reloid = RangeVarGetRelidExtended(makeRangeVar(nspname, relname, -1), ShareUpdateExclusiveLock, 0, RangeVarCallbackForStats, typed(locked_table, "u32"));
  attname = text_to_cstring(DatumGetPointer(fcinfo.args[C_ATTNAME_ARG].value));
  attnum = get_attnum(reloid, attname);
  if (attnum < 0) {
    throw ereport(21, $c, 676, 'pg_clear_attribute_stats')(errcode(1088), errmsg("cannot clear statistics on system column \"%s\"", attname));
  }
  if (attnum === InvalidAttrNumber) {
    throw ereport(21, $c, 682, 'pg_clear_attribute_stats')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", attname, get_rel_name(reloid)));
  }
  inherited = DatumGetBool(fcinfo.args[C_INHERITED_ARG].value);
  delete_pg_statistic(reloid, attnum, inherited);
  return 0;
}

/**
 * Import statistics for a given relation attribute.
 *
 * Inserts or replaces a row in pg_statistic for the given relation and
 * attribute name or number. It takes input parameters that correspond to
 * columns in the view pg_stats.
 *
 * Parameters are given in a pseudo named-attribute style: they must be
 * pairs of parameter names (as text) and values (of appropriate types).
 * We do that, rather than using regular named-parameter notation, so
 * that we can add or change parameters without fear of breaking
 * carelessly-written calls.
 *
 * Parameters null_frac, avg_width, and n_distinct all correspond to NOT NULL
 * columns in pg_statistic. The remaining parameters all belong to a specific
 * stakind. Some stakinds require multiple parameters, which must be specified
 * together (or neither specified).
 *
 * Parameters are only superficially validated. Omitting a parameter or
 * passing NULL leaves the statistic unchanged.
 *
 * Parameters corresponding to ANYARRAY columns are instead passed in as text
 * values, which is a valid input string for an array of the type or element
 * type of the attribute. Any error generated by the array_in() function will
 * in turn fail the function.
 */
export function pg_restore_attribute_stats(fcinfo: FunctionCallInfoBaseData): Datum {
  const positional_fcinfo: FunctionCallInfoBaseData = callInfo(18);
  let result: boolean = true;
  positional_fcinfo.flinfo = null;
  positional_fcinfo.context = null;
  positional_fcinfo.resultinfo = null;
  positional_fcinfo.fncollation = 0;
  positional_fcinfo.isnull = false;
  positional_fcinfo.nargs = NUM_ATTRIBUTE_STATS_ARGS;
  if (!stats_fill_fcinfo_from_arg_pairs(fcinfo, positional_fcinfo, firstOf(attarginfo))) {
    result = false;
  }
  if (!attribute_statistics_update(positional_fcinfo)) {
    result = false;
  }
  return BoolGetDatum(result);
}

/**
 * Import attribute statistics from NullableDatum inputs for all statistical
 * values.
 *
 * For now, the 'version' argument is ignored. In the future it can be used
 * to interpret older statistics properly.
 */
export function import_attribute_statistics(rel: RelationData, attnum: AttrNumber, inherited: boolean, version: NullableDatum, null_frac: NullableDatum, avg_width: NullableDatum, n_distinct: NullableDatum, most_common_vals: NullableDatum, most_common_freqs: NullableDatum, histogram_bounds: NullableDatum, correlation: NullableDatum, most_common_elems: NullableDatum, most_common_elem_freqs: NullableDatum, elem_count_histogram: NullableDatum, range_length_histogram: NullableDatum, range_empty_frac: NullableDatum, range_bounds_histogram: NullableDatum): boolean {
  const newfcinfo: FunctionCallInfoBaseData = callInfo(18);
  const reloid: Oid = rel.rd_id;
  const relname: Ptr = rel.rd_rel.relname.data;
  const attname: Ptr = get_attname(reloid, attnum, true);
  // annoyingly, get_attname doesn't check attisdropped
  if (attname === null || !SearchSysCacheExistsAttName(reloid, attname)) {
    throw ereport(21, $c, 784, 'import_attribute_statistics')(errcode(50360452), errmsg("column %d of relation \"%s\" does not exist", attnum, relname));
  }
  newfcinfo.flinfo = null;
  newfcinfo.context = null;
  newfcinfo.resultinfo = null;
  newfcinfo.fncollation = 0;
  newfcinfo.isnull = false;
  newfcinfo.nargs = NUM_ATTRIBUTE_STATS_ARGS;
  newfcinfo.args[ATTRELSCHEMA_ARG].value = cstring_to_text(get_namespace_name(rel.rd_rel.relnamespace)) ?? 0;
  newfcinfo.args[ATTRELSCHEMA_ARG].isnull = false;
  newfcinfo.args[ATTRELNAME_ARG].value = cstring_to_text(relname) ?? 0;
  newfcinfo.args[ATTRELNAME_ARG].isnull = false;
  newfcinfo.args[ATTNAME_ARG].value = cstring_to_text(attname) ?? 0;
  newfcinfo.args[ATTNAME_ARG].isnull = false;
  newfcinfo.args[ATTNUM_ARG].value = Int16GetDatum(attnum);
  newfcinfo.args[ATTNUM_ARG].isnull = false;
  newfcinfo.args[INHERITED_ARG].value = BoolGetDatum(inherited);
  newfcinfo.args[INHERITED_ARG].isnull = false;
  assignAs(NullableDatum, newfcinfo.args[NULL_FRAC_ARG], null_frac);
  assignAs(NullableDatum, newfcinfo.args[AVG_WIDTH_ARG], avg_width);
  assignAs(NullableDatum, newfcinfo.args[N_DISTINCT_ARG], n_distinct);
  assignAs(NullableDatum, newfcinfo.args[MOST_COMMON_VALS_ARG], most_common_vals);
  assignAs(NullableDatum, newfcinfo.args[MOST_COMMON_FREQS_ARG], most_common_freqs);
  assignAs(NullableDatum, newfcinfo.args[HISTOGRAM_BOUNDS_ARG], histogram_bounds);
  assignAs(NullableDatum, newfcinfo.args[CORRELATION_ARG], correlation);
  assignAs(NullableDatum, newfcinfo.args[MOST_COMMON_ELEMS_ARG], most_common_elems);
  assignAs(NullableDatum, newfcinfo.args[MOST_COMMON_ELEM_FREQS_ARG], most_common_elem_freqs);
  assignAs(NullableDatum, newfcinfo.args[ELEM_COUNT_HISTOGRAM_ARG], elem_count_histogram);
  assignAs(NullableDatum, newfcinfo.args[RANGE_LENGTH_HISTOGRAM_ARG], range_length_histogram);
  assignAs(NullableDatum, newfcinfo.args[RANGE_EMPTY_FRAC_ARG], range_empty_frac);
  assignAs(NullableDatum, newfcinfo.args[RANGE_BOUNDS_HISTOGRAM_ARG], range_bounds_histogram);
  return attribute_statistics_update_internal(reloid, attname, attnum, inherited, newfcinfo);
}

/** Delete attribute statistics. */
export function delete_attribute_statistics(rel: RelationData, attnum: AttrNumber, inherited: boolean): boolean {
  return delete_pg_statistic(rel.rd_id, attnum, inherited);
}

// extended_stats_funcs.c
//   Functions for manipulating extended statistics.
//
// This file includes the set of facilities required to support the direct
// manipulations of extended statistics objects.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/statistics/extended_stats_funcs.c
import { heap_copy_tuple_as_datum, heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { relation_close, relation_open } from '../access/common/relation.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { RecoveryInProgress } from '../access/transam/xlog.ts';
import { CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate } from '../catalog/indexing.ts';
import { RangeVarGetRelidExtended, get_namespace_oid } from '../catalog/namespace.ts';
import { makeRangeVar } from '../nodes/makefuncs.ts';
import { exprCollation, exprType, exprTypmod, fix_opfuncids } from '../nodes/nodeFuncs.ts';
import { stringToNode } from '../nodes/read.ts';
import { eval_const_expressions } from '../optimizer/util/clauses.ts';
import { statext_dependencies_deserialize, statext_dependencies_free, statext_dependencies_validate } from './dependencies.ts';
import { statext_mcv_import } from './mcv.ts';
import { statext_ndistinct_deserialize, statext_ndistinct_free, statext_ndistinct_validate } from './mvdistinct.ts';
import { RangeVarCallbackForStats, statatt_get_elem_type, statatt_get_range_type, statatt_init_empty_tuple, statatt_set_slot, stats_check_required_arg, stats_fill_fcinfo_from_arg_pairs } from './stat_utils.ts';
import { accumArrayResult, array_contains_nulls, construct_array_builtin, deconstruct_array_builtin, makeArrayResult } from '../utils/adt/arrayfuncs.ts';
import { float4in } from '../utils/adt/float.ts';
import { int4in } from '../utils/adt/int.ts';
import { JsonbIteratorInit, JsonbIteratorNext, getIthJsonbValueFromContainer, getKeyJsonValueFromContainer } from '../utils/adt/jsonb_util.ts';
import { text_to_cstring } from '../utils/adt/varlena.ts';
import { get_namespace_name, get_rel_type_id } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache2, SearchSysCacheCopy, SearchSysCacheExists, SysCacheGetAttr, SysCacheGetAttrNotNull } from '../utils/cache/syscache.ts';
import { lookup_type_cache } from '../utils/cache/typcache.ts';
import { ThrowErrorData, errcode, errhint, errmsg } from '../utils/error/elog.ts';
import { DirectInputFunctionCallSafe, InputFunctionCallSafe, fmgr_info, pg_detoast_datum, pg_detoast_datum_packed } from '../utils/fmgr/fmgr.ts';
import { CurrentMemoryContext } from '../utils/mmgr/mcxt.ts';
import { appendStringInfo, initStringInfo } from '../../common/stringinfo.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import { DEFAULT_COLLATION_OID } from '../../include/catalog/pg_collation_d.ts';
import { Float8LessOperator } from '../../include/catalog/pg_operator_d.ts';
import { Anum_pg_statistic_stadistinct, Anum_pg_statistic_stanullfrac, Anum_pg_statistic_stawidth, STATISTIC_KIND_BOUNDS_HISTOGRAM, STATISTIC_KIND_CORRELATION, STATISTIC_KIND_DECHIST, STATISTIC_KIND_HISTOGRAM, STATISTIC_KIND_MCELEM, STATISTIC_KIND_MCV, STATISTIC_KIND_RANGE_LENGTH_HISTOGRAM, StatisticRelationId } from '../../include/catalog/pg_statistic_d.ts';
import { FormData_pg_statistic_ext } from '../../include/catalog/pg_statistic_ext.ts';
import { Anum_pg_statistic_ext_stxexprs, Anum_pg_statistic_ext_stxkind, Anum_pg_statistic_ext_stxname, Anum_pg_statistic_ext_stxnamespace, STATS_EXT_DEPENDENCIES, STATS_EXT_EXPRESSIONS, STATS_EXT_MCV, STATS_EXT_NDISTINCT, StatisticExtNameIndexId, StatisticExtRelationId } from '../../include/catalog/pg_statistic_ext_d.ts';
import { Anum_pg_statistic_ext_data_stxddependencies, Anum_pg_statistic_ext_data_stxdexpr, Anum_pg_statistic_ext_data_stxdinherit, Anum_pg_statistic_ext_data_stxdmcv, Anum_pg_statistic_ext_data_stxdndistinct, Anum_pg_statistic_ext_data_stxoid, StatisticExtDataRelationId } from '../../include/catalog/pg_statistic_ext_data_d.ts';
import { BOOLOID, CHAROID, FLOAT4OID, FLOAT8ARRAYOID, FLOAT8OID, JSONBOID, PG_DEPENDENCIESOID, PG_NDISTINCTOID, TEXTARRAYOID, TEXTOID, TSVECTOROID } from '../../include/catalog/pg_type_d.ts';
import { ATTNUM, STATEXTDATASTXOID, STATEXTOID } from '../../include/catalog/syscache_ids.ts';
import { FmgrInfo, FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { ErrorSaveContext } from '../../include/nodes/miscnodes.ts';
import { T_ErrorSaveContext } from '../../include/nodes/nodes.ts';
import { list_length, list_nth } from '../../include/nodes/pg_list.inline.ts';
import { NullableDatum } from '../../include/postgres.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { StatsArgInfo } from '../../include/statistics/stat_utils.ts';
import { STATS_MCVLIST_MAX_ITEMS } from '../../include/statistics/statistics.ts';
import { NoLock, RowExclusiveLock, ShareUpdateExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { WARNING } from '../../include/utils/elog.ts';
import { F_ARRAY_IN, F_NAMEEQ, F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { JsonbValue, WJB_END_OBJECT, jbvBinary, jbvNull, jbvString } from '../../include/utils/jsonb.ts';
import { DatumGetJsonbP } from '../../include/utils/jsonb.inline.ts';
import { TYPECACHE_DOMAIN_BASE_INFO, TYPECACHE_EQ_OPR, TYPECACHE_LT_OPR } from '../../include/utils/typcache.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, alignDown, allocArray, arrAt, elemAt, firstOf, memcpy, newArray, numbers, padArray, readI32, readU32, scalarBox, struct, structArray, subArr, toInt16, typed } from '../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetPointer, Int16GetDatum, ObjectIdGetDatum, VARDATA, callInfo } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strlen, strncmp } from '../../runtime/libc.ts';
import { palloc0, pfree } from '../../runtime/memory.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { PGFunction } from '../../include/fmgr.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { MVDependencies, MVNDistinct } from '../../include/statistics/statistics.ts';
import type { ArrayBuildState } from '../../include/utils/array.ts';
import type { Jsonb, JsonbContainer, JsonbIterator, JsonbIteratorToken } from '../../include/utils/jsonb.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { TypeCacheEntry } from '../../include/utils/typcache.ts';

/** Index of the arguments for the SQL functions. */

export type extended_stats_argnum = number;
export const RELSCHEMA_ARG: number = 0;
export const RELNAME_ARG: number = 1;
export const STATSCHEMA_ARG: number = 2;
export const STATNAME_ARG: number = 3;
export const INHERITED_ARG: number = 4;
export const NDISTINCT_ARG: number = 5;
export const DEPENDENCIES_ARG: number = 6;
export const MOST_COMMON_VALS_ARG: number = 7;
export const MOST_COMMON_FREQS_ARG: number = 8;
export const MOST_COMMON_BASE_FREQS_ARG: number = 9;
export const EXPRESSIONS_ARG: number = 10;
export const NUM_EXTENDED_STATS_ARGS: number = 11;

/**
 * An index of the elements of a stxdexpr Datum, which repeat for each
 * expression in the extended statistics object.
 */

export type extended_stats_exprs_element = number;
export const NULL_FRAC_ELEM: number = 0;
export const AVG_WIDTH_ELEM: number = 1;
export const N_DISTINCT_ELEM: number = 2;
export const MOST_COMMON_VALS_ELEM: number = 3;
export const MOST_COMMON_FREQS_ELEM: number = 4;
export const HISTOGRAM_BOUNDS_ELEM: number = 5;
export const CORRELATION_ELEM: number = 6;
export const MOST_COMMON_ELEMS_ELEM: number = 7;
export const MOST_COMMON_ELEM_FREQS_ELEM: number = 8;
export const ELEM_COUNT_HISTOGRAM_ELEM: number = 9;
export const RANGE_LENGTH_HISTOGRAM_ELEM: number = 10;
export const RANGE_EMPTY_FRAC_ELEM: number = 11;
export const RANGE_BOUNDS_HISTOGRAM_ELEM: number = 12;
export const NUM_ATTRIBUTE_STATS_ELEMS: number = 13;

/**
 * Track the extended statistics kinds expected for a pg_statistic_ext
 * tuple.
 */
export class StakindFlags extends Struct {
  ndistinct: boolean = false;
  dependencies: boolean = false;
  mcv: boolean = false;
  expressions: boolean = false;
  $copy(s: any): void { this.ndistinct = s.ndistinct; this.dependencies = s.dependencies; this.mcv = s.mcv; this.expressions = s.expressions; }
  $clear(): void { this.ndistinct = false; this.dependencies = false; this.mcv = false; this.expressions = false; }
  static at(p: StakindFlags, i: number): StakindFlags { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["ndistinct", 0, "bool", 0], ["dependencies", 1, "bool", 0], ["mcv", 2, "bool", 0], ["expressions", 3, "bool", 0]];
}

/** For error reports. */
const $c = 'extended_stats_funcs.c';

// Index of the arguments for the SQL functions.
// The argument names and type OIDs of the arguments for the SQL
// functions.
export const extarginfo: StatsArgInfo[] = structArray(StatsArgInfo, 12, [{ argname: $("schemaname"), argtype: TEXTOID }, { argname: $("relname"), argtype: TEXTOID }, { argname: $("statistics_schemaname"), argtype: TEXTOID }, { argname: $("statistics_name"), argtype: TEXTOID }, { argname: $("inherited"), argtype: BOOLOID }, { argname: $("n_distinct"), argtype: PG_NDISTINCTOID }, { argname: $("dependencies"), argtype: PG_DEPENDENCIESOID }, { argname: $("most_common_vals"), argtype: TEXTARRAYOID }, { argname: $("most_common_freqs"), argtype: FLOAT8ARRAYOID }, { argname: $("most_common_base_freqs"), argtype: FLOAT8ARRAYOID }, { argname: $("exprs"), argtype: JSONBOID }, { argname: null }]);

// An index of the elements of a stxdexpr Datum, which repeat for each
// expression in the extended statistics object.
// The argument names of the repeating arguments for stxdexpr.
export const extexprargname: Arr<Ptr> = [$("null_frac"), $("avg_width"), $("n_distinct"), $("most_common_vals"), $("most_common_freqs"), $("histogram_bounds"), $("correlation"), $("most_common_elems"), $("most_common_elem_freqs"), $("elem_count_histogram"), $("range_length_histogram"), $("range_empty_frac"), $("range_bounds_histogram")];

// Track the extended statistics kinds expected for a pg_statistic_ext
// tuple.

/** Fetch a pg_statistic_ext row by name and namespace OID. */
export function get_pg_statistic_ext(pg_stext: RelationData, nspoid: Oid, stxname: Ptr): HeapTupleData {
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  let stxoid: Oid = InvalidOid;
  const key = allocArray(ScanKeyData, 2);
  ScanKeyInit(key[0], Anum_pg_statistic_ext_stxname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(stxname));
  ScanKeyInit(key[1], Anum_pg_statistic_ext_stxnamespace, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(nspoid));
  // Try to find matching pg_statistic_ext row.
  scan = systable_beginscan(pg_stext, StatisticExtNameIndexId, true, null, 2, firstOf(key));
  // Lookup is based on a unique index, so we get either 0 or 1 tuple.
  tup = systable_getnext(scan);
  if (tup !== null) {
    stxoid = FormData_pg_statistic_ext.of(GETSTRUCT(tup)).oid;
  }
  systable_endscan(scan);
  if (stxoid === 0) {
    return null;
  }
  return SearchSysCacheCopy(STATEXTOID, ObjectIdGetDatum(stxoid), 0, 0, 0);
}

/**
 * Decode the stxkind column so that we know which stats types to expect,
 * returning a StakindFlags set depending on the stats kinds expected by
 * a pg_statistic_ext tuple.
 */
export function expand_stxkind(tup: HeapTupleData, enabled: StakindFlags): void {
  let datum: Datum = 0;
  let arr: ArrayType = null;
  let kinds: Ptr = null;
  datum = SysCacheGetAttrNotNull(STATEXTOID, tup, Anum_pg_statistic_ext_stxkind);
  arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(datum)));
  if (arr.ndim !== 1 || arr.dataoffset !== 0 || arr.elemtype !== CHAROID) {
    throw elog(21, $c, 238, 'expand_stxkind')("stxkind is not a one-dimensional char array");
  }
  kinds = arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8));
  for (let i: number = 0; i < readI32(arr.$add(ArrayType.$size)); i++) {
    switch (kinds.$m.i8[kinds.$o + i]) {
      case STATS_EXT_NDISTINCT:
        enabled.ndistinct = true;
        break;
      case STATS_EXT_DEPENDENCIES:
        enabled.dependencies = true;
        break;
      case STATS_EXT_MCV:
        enabled.mcv = true;
        break;
      case STATS_EXT_EXPRESSIONS:
        enabled.expressions = true;
        break;
      default:
        throw elog(21, $c, 259, 'expand_stxkind')("incorrect stxkind %c found", kinds.$m.i8[kinds.$o + i]);
        break;
    }
  }
}

/** Perform the actual storage of a pg_statistic_ext_data tuple. */
export function upsert_pg_statistic_ext_data(values: Arr<Datum>, nulls: Arr<boolean>, replaces: Arr<boolean>): void {
  let pg_stextdata: RelationData = null;
  let stxdtup: HeapTupleData = null;
  let newtup: HeapTupleData = null;
  pg_stextdata = table_open(StatisticExtDataRelationId, RowExclusiveLock);
  stxdtup = SearchSysCache2(STATEXTDATASTXOID, values[Anum_pg_statistic_ext_data_stxoid - 1], values[Anum_pg_statistic_ext_data_stxdinherit - 1]);
  if (stxdtup !== null) {
    newtup = heap_modify_tuple(stxdtup, pg_stextdata.rd_att, values, nulls, replaces);
    CatalogTupleUpdate(pg_stextdata, newtup.t_self, newtup);
    ReleaseSysCache(stxdtup);
  } else {
    newtup = heap_form_tuple(pg_stextdata.rd_att, values, nulls);
    CatalogTupleInsert(pg_stextdata, newtup);
  }
  heap_freetuple(newtup);
  CommandCounterIncrement();
  table_close(pg_stextdata, RowExclusiveLock);
}

/**
 * Insert or update an extended statistics object.
 *
 * Major errors, such as the table not existing or permission errors, are
 * reported as ERRORs.  There are a couple of paths that generate a WARNING,
 * like when the statistics object or its schema do not exist, a conversion
 * failure on one statistic kind, or when other statistic kinds may still
 * be updated.
 */
export function extended_statistics_update(fcinfo: FunctionCallInfoBaseData): boolean {
  let relnspname: Ptr = null;
  let relname: Ptr = null;
  let nspoid: Oid = 0;
  let nspname: Ptr = null;
  let stxname: Ptr = null;
  let inherited: boolean = false;
  let pg_stext: RelationData = null;
  let targetrel: RelationData = null;
  let tup: HeapTupleData = null;
  let enabled: StakindFlags;
  let has: StakindFlags;
  let stxform: FormData_pg_statistic_ext = null;
  let values: Arr<Datum>;
  let nulls: Arr<boolean>;
  let replaces: Arr<boolean>;
  let success: boolean = false;
  let exprdatum: Datum = 0;
  let isnull = [false];
  let exprs: List = null;
  let numattnums: number = 0;
  let numexprs: number = 0;
  let numattrs: number = 0;
  let atttypids: Arr<Oid> = null;
  let atttypmods: Arr<number> = null;
  let atttypcolls: Arr<Oid> = null;
  let relid: Oid = 0;
  let locked_table = scalarBox("u32", 0);
  cleanup: {
    pg_stext = null;
    targetrel = null;
    tup = null;
    enabled = struct(StakindFlags, { ndistinct: false, dependencies: false, mcv: false, expressions: false });
    has = struct(StakindFlags, { ndistinct: false, dependencies: false, mcv: false, expressions: false });
    values = padArray(newArray<Datum>(6, 0), [0]);
    nulls = padArray(newArray(6, false), [false]);
    replaces = padArray(newArray(6, false), [false]);
    success = true;
    exprs = null;
    numattnums = 0;
    numexprs = 0;
    numattrs = 0;
    // arrays of type info, if we need them
    atttypids = null;
    atttypmods = null;
    atttypcolls = null;
    locked_table[0] = InvalidOid;
    // Fill out the StakindFlags "has" structure based on which parameters
    // were provided to the function.
    //
    // The MCV stats composite value is an array of record type, but this is
    // externally represented as three arrays that must be interleaved into
    // the array of records (pg_stats_ext stores four arrays,
    // most_common_val_nulls is built from the contents of most_common_vals).
    // Therefore, none of the three array values is meaningful unless the
    // other two are also present and in sync in terms of array length.
    has.mcv = !fcinfo.args[MOST_COMMON_VALS_ARG].isnull && !fcinfo.args[MOST_COMMON_FREQS_ARG].isnull && !fcinfo.args[MOST_COMMON_BASE_FREQS_ARG].isnull;
    has.ndistinct = !fcinfo.args[NDISTINCT_ARG].isnull;
    has.dependencies = !fcinfo.args[DEPENDENCIES_ARG].isnull;
    has.expressions = !fcinfo.args[EXPRESSIONS_ARG].isnull;
    if (RecoveryInProgress()) {
      ereport(19, $c, 370, 'extended_statistics_update')?.(errcode(325), errmsg("recovery is in progress"), errhint("Statistics cannot be modified during recovery."));
      return false;
    }
    // relation arguments
    stats_check_required_arg(fcinfo, firstOf(extarginfo), RELSCHEMA_ARG);
    relnspname = text_to_cstring(DatumGetPointer(fcinfo.args[RELSCHEMA_ARG].value));
    stats_check_required_arg(fcinfo, firstOf(extarginfo), RELNAME_ARG);
    relname = text_to_cstring(DatumGetPointer(fcinfo.args[RELNAME_ARG].value));
    // extended statistics arguments
    stats_check_required_arg(fcinfo, firstOf(extarginfo), STATSCHEMA_ARG);
    nspname = text_to_cstring(DatumGetPointer(fcinfo.args[STATSCHEMA_ARG].value));
    stats_check_required_arg(fcinfo, firstOf(extarginfo), STATNAME_ARG);
    stxname = text_to_cstring(DatumGetPointer(fcinfo.args[STATNAME_ARG].value));
    stats_check_required_arg(fcinfo, firstOf(extarginfo), INHERITED_ARG);
    inherited = DatumGetBool(fcinfo.args[INHERITED_ARG].value);
    // First open the relation where we expect to find the statistics.  This
    // is similar to relation and attribute statistics, so as ACL checks are
    // done before any locks are taken, even before any attempts related to
    // the extended stats object.
    relid = RangeVarGetRelidExtended(makeRangeVar(relnspname, relname, -1), ShareUpdateExclusiveLock, 0, RangeVarCallbackForStats, typed(locked_table, "u32"));
    // Parsing the MCV and expression inputs below can run user-defined code
    // (such as a domain's CHECK constraint) that alters a column's type
    // within our own transaction, which our lock does not prevent.  Hold the
    // relation open so that such a reentrant ALTER TABLE is rejected by
    // CheckTableNotInUse().  NoLock is fine here as we already hold
    // ShareUpdateExclusiveLock on it.
    targetrel = relation_open(relid, NoLock);
    nspoid = get_namespace_oid(nspname, true);
    if (nspoid === InvalidOid) {
      ereport(19, $c, 414, 'extended_statistics_update')?.(errcode(67137668), errmsg("could not find schema \"%s\"", nspname));
      success = false;
      break cleanup;
    }
    pg_stext = table_open(StatisticExtRelationId, RowExclusiveLock);
    tup = get_pg_statistic_ext(pg_stext, nspoid, stxname);
    if (tup === null) {
      ereport(19, $c, 426, 'extended_statistics_update')?.(errcode(67137668), errmsg("could not find extended statistics object \"%s.%s\"", nspname, stxname));
      success = false;
      break cleanup;
    }
    stxform = FormData_pg_statistic_ext.of(GETSTRUCT(tup));
    // The relation tracked by the stats object has to match with the relation
    // we have already locked.
    if (stxform.stxrelid !== relid) {
      ereport(19, $c, 442, 'extended_statistics_update')?.(errcode(50856066), errmsg("could not restore extended statistics object \"%s.%s\": incorrect relation \"%s.%s\" specified", nspname, stxname, relnspname, relname));
      success = false;
      break cleanup;
    }
    // Find out what extended statistics kinds we should expect.
    expand_stxkind(tup, enabled);
    numattnums = stxform.$m.getI32(stxform.$o + 96 /* stxkeys.dim1 */);
    // decode expression (if any)
    exprdatum = SysCacheGetAttr(STATEXTOID, tup, Anum_pg_statistic_ext_stxexprs, isnull);
    if (!isnull[0]) {
      let s: Ptr = null;
      s = text_to_cstring(DatumGetPointer(exprdatum));
      exprs = stringToNode(s);
      pfree(s);
      // Run the expressions through eval_const_expressions().  This is not
      // just an optimization, but is necessary, because the planner will be
      // comparing them to similarly-processed qual clauses, and may fail to
      // detect valid matches without this.
      //
      // We must not use canonicalize_qual(), however, since these are not
      // qual expressions.
      exprs = eval_const_expressions(null, exprs as any as Node) as any as List;
      // May as well fix opfuncids too
      fix_opfuncids(exprs as any as Node);
      // Compute the number of expression, for input validation.
      numexprs = list_length(exprs);
    }
    numattrs = numattnums + numexprs;
    // If the object cannot support ndistinct, we should not have data for it.
    if (has.ndistinct && !enabled.ndistinct) {
      ereport(19, $c, 494, 'extended_statistics_update')?.(errcode(50856066), errmsg("cannot specify parameter \"%s\"", extarginfo[NDISTINCT_ARG].argname), errhint("Extended statistics object \"%s.%s\" does not support statistics of this type.", nspname, stxname));
      has.ndistinct = false;
      success = false;
    }
    // If the object cannot support dependencies, we should not have data for
    // it.
    if (has.dependencies && !enabled.dependencies) {
      ereport(19, $c, 511, 'extended_statistics_update')?.(errcode(50856066), errmsg("cannot specify parameter \"%s\"", extarginfo[DEPENDENCIES_ARG].argname), errhint("Extended statistics object \"%s.%s\" does not support statistics of this type.", nspname, stxname));
      has.dependencies = false;
      success = false;
    }
    // If the object cannot hold an MCV value, but any of the MCV parameters
    // are set, then issue a WARNING and ensure that we do not try to load MCV
    // stats later.  In pg_stats_ext, most_common_val_nulls, most_common_freqs
    // and most_common_base_freqs are NULL if most_common_vals is NULL.
    if (!enabled.mcv) {
      if (!fcinfo.args[MOST_COMMON_VALS_ARG].isnull || !fcinfo.args[MOST_COMMON_FREQS_ARG].isnull || !fcinfo.args[MOST_COMMON_BASE_FREQS_ARG].isnull) {
        ereport(19, $c, 533, 'extended_statistics_update')?.(errcode(50856066), errmsg("cannot specify parameters \"%s\", \"%s\", or \"%s\"", extarginfo[MOST_COMMON_VALS_ARG].argname, extarginfo[MOST_COMMON_FREQS_ARG].argname, extarginfo[MOST_COMMON_BASE_FREQS_ARG].argname), errhint("Extended statistics object \"%s.%s\" does not support statistics of this type.", nspname, stxname));
        has.mcv = false;
        success = false;
      }
    } else if (!has.mcv) {
      // If we do not have all of the MCV arrays set while the extended
      // statistics object expects something, something is wrong.  This
      // issues a WARNING if a partial input has been provided.
      if (!fcinfo.args[MOST_COMMON_VALS_ARG].isnull || !fcinfo.args[MOST_COMMON_FREQS_ARG].isnull || !fcinfo.args[MOST_COMMON_BASE_FREQS_ARG].isnull) {
        ereport(19, $c, 557, 'extended_statistics_update')?.(errcode(50856066), errmsg("could not use \"%s\", \"%s\", and \"%s\": missing one or more parameters", extarginfo[MOST_COMMON_VALS_ARG].argname, extarginfo[MOST_COMMON_FREQS_ARG].argname, extarginfo[MOST_COMMON_BASE_FREQS_ARG].argname));
        success = false;
      }
    }
    // If the object cannot support expressions, we should not have data for
    // them.
    if (has.expressions && !enabled.expressions) {
      ereport(19, $c, 573, 'extended_statistics_update')?.(errcode(50856066), errmsg("cannot specify parameter \"%s\"", extarginfo[EXPRESSIONS_ARG].argname), errhint("Extended statistics object \"%s.%s\" does not support statistics of this type.", nspname, stxname));
      has.expressions = false;
      success = false;
    }
    // Either of these statistic types requires that we supply a semi-filled
    // VacAttrStatsP array.
    //
    // It is not possible to use the existing lookup_var_attr_stats() and
    // examine_attribute() because these functions will skip attributes where
    // attstattarget is 0, and we may have statistics data to import for those
    // attributes.
    if (has.mcv || has.expressions) {
      atttypids = numbers(Uint32Array, numattrs);
      atttypmods = numbers(Int32Array, numattrs);
      atttypcolls = numbers(Uint32Array, numattrs);
      // The leading stxkeys are attribute numbers up through numattnums.
      // These keys must be in ascending AttrNumber order, but we do not
      // rely on that.
      for (let i: number = 0; i < numattnums; i++) {
        const attnum: AttrNumber = stxform.stxkeys.values$at(i);
        const atup: HeapTupleData = SearchSysCache2(ATTNUM, ObjectIdGetDatum(relid), Int16GetDatum(attnum));
        let attr: FormData_pg_attribute = null;
        // Attribute not found
        if (atup === null) {
          throw elog(21, $c, 615, 'extended_statistics_update')("stxkeys references nonexistent attnum %d", attnum);
        }
        attr = FormData_pg_attribute.of(GETSTRUCT(atup));
        if (attr.attisdropped) {
          throw elog(21, $c, 620, 'extended_statistics_update')("stxkeys references dropped attnum %d", attnum);
        }
        atttypids[i] = attr.atttypid;
        atttypmods[i] = attr.atttypmod;
        atttypcolls[i] = attr.attcollation;
        ReleaseSysCache(atup);
      }
      // After all the positive number attnums in stxkeys come the negative
      // numbers (if any) which represent expressions in the order that they
      // appear in stxdexpr.  Because the expressions are always
      // monotonically decreasing from -1, there is no point in looking at
      // the values in stxkeys, it's enough to know how many of them there
      // are.
      for (let i: number = numattnums; i < numattrs; i++) {
        const expr: Node = list_nth(exprs, i - numattnums);
        atttypids[i] = exprType(expr);
        atttypmods[i] = exprTypmod(expr);
        atttypcolls[i] = exprCollation(expr);
      }
    }
    // Populate the pg_statistic_ext_data result tuple.
    // Primary Key: cannot be NULL or replaced.
    values[Anum_pg_statistic_ext_data_stxoid - 1] = ObjectIdGetDatum(stxform.oid);
    nulls[Anum_pg_statistic_ext_data_stxoid - 1] = false;
    values[Anum_pg_statistic_ext_data_stxdinherit - 1] = BoolGetDatum(inherited);
    nulls[Anum_pg_statistic_ext_data_stxdinherit - 1] = false;
    // All unspecified parameters will be left unmodified
    nulls[Anum_pg_statistic_ext_data_stxdndistinct - 1] = true;
    nulls[Anum_pg_statistic_ext_data_stxddependencies - 1] = true;
    nulls[Anum_pg_statistic_ext_data_stxdmcv - 1] = true;
    nulls[Anum_pg_statistic_ext_data_stxdexpr - 1] = true;
    // For each stats kind, deserialize the data at hand and perform a round
    // of validation.  The resulting tuple is filled with a set of updated
    // values.
    if (has.ndistinct) {
      const ndistinct_datum: Datum = fcinfo.args[NDISTINCT_ARG].value;
      const data: Ptr = pg_detoast_datum_packed(DatumGetPointer(ndistinct_datum));
      const ndistinct: MVNDistinct = statext_ndistinct_deserialize(data);
      if (statext_ndistinct_validate(ndistinct, stxform.stxkeys, numexprs, WARNING)) {
        values[Anum_pg_statistic_ext_data_stxdndistinct - 1] = ndistinct_datum;
        nulls[Anum_pg_statistic_ext_data_stxdndistinct - 1] = false;
        replaces[Anum_pg_statistic_ext_data_stxdndistinct - 1] = true;
      } else {
        success = false;
      }
      statext_ndistinct_free(ndistinct);
    }
    if (has.dependencies) {
      const dependencies_datum: Datum = fcinfo.args[DEPENDENCIES_ARG].value;
      const data: Ptr = pg_detoast_datum_packed(DatumGetPointer(dependencies_datum));
      const dependencies: MVDependencies = statext_dependencies_deserialize(data);
      if (statext_dependencies_validate(dependencies, stxform.stxkeys, numexprs, WARNING)) {
        values[Anum_pg_statistic_ext_data_stxddependencies - 1] = dependencies_datum;
        nulls[Anum_pg_statistic_ext_data_stxddependencies - 1] = false;
        replaces[Anum_pg_statistic_ext_data_stxddependencies - 1] = true;
      } else {
        success = false;
      }
      statext_dependencies_free(dependencies);
    }
    if (has.mcv) {
      let datum: Datum = 0;
      const val_ok = [false];
      datum = import_mcv(ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[MOST_COMMON_VALS_ARG].value))), ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[MOST_COMMON_FREQS_ARG].value))), ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[MOST_COMMON_BASE_FREQS_ARG].value))), atttypids, atttypmods, atttypcolls, numattrs, val_ok);
      if (val_ok[0]) {
        values[Anum_pg_statistic_ext_data_stxdmcv - 1] = datum;
        nulls[Anum_pg_statistic_ext_data_stxdmcv - 1] = false;
        replaces[Anum_pg_statistic_ext_data_stxdmcv - 1] = true;
      } else {
        success = false;
      }
    }
    if (has.expressions) {
      let datum: Datum = 0;
      let pgsd: RelationData = null;
      const ok = [false];
      pgsd = table_open(StatisticRelationId, RowExclusiveLock);
      // Generate the expressions array.
      //
      // The atttypids, atttypmods, and atttypcolls arrays have all the
      // regular attributes listed first, so we can pass those arrays with a
      // start point after the last regular attribute.  There are numexprs
      // elements remaining.
      datum = import_expressions(pgsd, numexprs, subArr(atttypids, numattnums), subArr(atttypmods, numattnums), subArr(atttypcolls, numattnums), DatumGetJsonbP(fcinfo.args[EXPRESSIONS_ARG].value), ok);
      table_close(pgsd, RowExclusiveLock);
      if (ok[0]) {
        values[Anum_pg_statistic_ext_data_stxdexpr - 1] = datum;
        replaces[Anum_pg_statistic_ext_data_stxdexpr - 1] = true;
        nulls[Anum_pg_statistic_ext_data_stxdexpr - 1] = false;
      } else {
        success = false;
      }
    }
    // The user-defined code run while parsing the inputs above can also drop
    // the statistics object itself, which holding the relation open does not
    // prevent.  The object must not go away in the middle of restoring its
    // statistics, so error out, which also rolls back the drop.
    if (!SearchSysCacheExists(STATEXTOID, ObjectIdGetDatum(stxform.oid), 0, 0, 0)) {
      throw ereport(21, $c, 771, 'extended_statistics_update')(errcode(67137668), errmsg("could not restore extended statistics object \"%s.%s\": it was dropped during the import", nspname, stxname));
    }
    upsert_pg_statistic_ext_data(values, nulls, replaces);
  }
  relation_close(targetrel, NoLock);
  if (tup !== null) {
    heap_freetuple(tup);
  }
  if (pg_stext !== null) {
    table_close(pg_stext, RowExclusiveLock);
  }
  if (atttypids !== null) {
    pfree(typed(atttypids, "u32"));
  }
  if (atttypmods !== null) {
    pfree(typed(atttypmods, "i32"));
  }
  if (atttypcolls !== null) {
    pfree(typed(atttypcolls, "u32"));
  }
  return success;
}

/**
 * Consistency checks to ensure that other mcvlist arrays are in alignment
 * with the mcv array.
 */
export function check_mcvlist_array(arr: ArrayType, argindex: number, required_ndims: number, mcv_length: number): boolean {
  if (arr.ndim !== required_ndims) {
    ereport(19, $c, 803, 'check_mcvlist_array')?.(errcode(50856066), errmsg("could not parse array \"%s\": incorrect number of dimensions (%d required)", extarginfo[argindex].argname, required_ndims));
    return false;
  }
  if (array_contains_nulls(arr)) {
    ereport(19, $c, 812, 'check_mcvlist_array')?.(errcode(50856066), errmsg("could not parse array \"%s\": NULL value found", extarginfo[argindex].argname));
    return false;
  }
  if (readI32(arr.$add(ArrayType.$size)) !== mcv_length) {
    ereport(19, $c, 821, 'check_mcvlist_array')?.(errcode(50856066), errmsg("could not parse array \"%s\": incorrect number of elements (same as \"%s\" required)", extarginfo[argindex].argname, extarginfo[MOST_COMMON_VALS_ARG].argname));
    return false;
  }
  return true;
}

/**
 * Create the stxdmcv datum from the equal-sized arrays of most common values,
 * their null flags, and the frequency and base frequency associated with
 * each value.
 */
export function import_mcv(mcv_arr: ArrayType, freqs_arr: ArrayType, base_freqs_arr: ArrayType, atttypids: Arr<Oid>, atttypmods: Arr<number>, atttypcolls: Arr<Oid>, numattrs: number, ok: Arr<boolean>): Datum {
  let nitems: number = 0;
  let mcv_elems = [null] as Arr<Arr<Datum>>;
  let mcv_nulls = [null] as Arr<Arr<boolean>>;
  let check_nummcv = [0];
  let mcv: Datum = 0;
  mcv_error: {
    mcv = 0;
    ok[0] = false;
    // mcv_arr is an array of arrays.  Each inner array must have the same
    // number of elements "numattrs".
    if (mcv_arr.ndim !== 2) {
      ereport(19, $c, 856, 'import_mcv')?.(errcode(50856066), errmsg("could not parse array \"%s\": incorrect number of dimensions (%d required)", extarginfo[MOST_COMMON_VALS_ARG].argname, 2));
      break mcv_error;
    }
    if (arrAt(mcv_arr.$add(ArrayType.$size), "i32")[1] !== numattrs) {
      ereport(19, $c, 865, 'import_mcv')?.(errcode(50856066), errmsg("could not parse array \"%s\": found %d attributes but expected %d", extarginfo[MOST_COMMON_VALS_ARG].argname, arrAt(mcv_arr.$add(ArrayType.$size), "i32")[1], numattrs));
      break mcv_error;
    }
    // "most_common_freqs" and "most_common_base_freqs" arrays must be of the
    // same length, one-dimension and cannot contain NULLs.  We use mcv_arr as
    // the reference array for determining their length.
    nitems = readI32(mcv_arr.$add(ArrayType.$size));
    // Reject a MCV list larger than what statext_mcv_deserialize() is able to
    // accept.
    if (nitems > STATS_MCVLIST_MAX_ITEMS) {
      ereport(19, $c, 886, 'import_mcv')?.(errcode(50856066), errmsg("could not parse array \"%s\": number of items (%d) exceeds maximum (%d)", extarginfo[MOST_COMMON_VALS_ARG].argname, nitems, 10000));
      break mcv_error;
    }
    if (!check_mcvlist_array(freqs_arr, MOST_COMMON_FREQS_ARG, 1, nitems) || !check_mcvlist_array(base_freqs_arr, MOST_COMMON_BASE_FREQS_ARG, 1, nitems)) {
      // inconsistent input arrays found
      break mcv_error;
    }
    // This part builds the contents for "most_common_val_nulls", based on the
    // values from "most_common_vals".
    deconstruct_array_builtin(mcv_arr, TEXTOID, mcv_elems, mcv_nulls, check_nummcv);
    mcv = statext_mcv_import(WARNING, numattrs, atttypids, atttypmods, atttypcolls, nitems, mcv_elems[0], mcv_nulls[0], arrAt(freqs_arr.$add(freqs_arr.dataoffset !== 0 ? freqs_arr.dataoffset : alignDown(ArrayType.$size + 8 * freqs_arr.ndim + 7, 8)), "f64"), arrAt(base_freqs_arr.$add(base_freqs_arr.dataoffset !== 0 ? base_freqs_arr.dataoffset : alignDown(ArrayType.$size + 8 * base_freqs_arr.ndim + 7, 8)), "f64"));
    ok[0] = mcv !== 0;
  }
  return mcv;
}

/** Check if key is found in the list of expression argnames. */
export function key_in_expr_argnames(key: JsonbValue): boolean {
  for (let i: number = 0; i < NUM_ATTRIBUTE_STATS_ELEMS; i++) {
    if (strlen(extexprargname[i]) === key.val.string.len && strncmp(extexprargname[i], key.val.string.val, key.val.string.len) === 0) {
      return true;
    }
  }
  return false;
}

/** Verify that all of the keys in the object are valid argnames. */
export function check_all_expr_argnames_valid(cont: JsonbContainer, exprnum: AttrNumber): boolean {
  let all_keys_valid: boolean = true;
  const jbit = [null] as Arr<JsonbIterator>;
  let jitok: JsonbIteratorToken = 0;
  jbit[0] = JsonbIteratorInit(cont);
  const jkey = new JsonbValue();
  // We always start off with a BEGIN OBJECT
  jitok = JsonbIteratorNext(jbit, jkey, false);
  while (true) {
    jitok = JsonbIteratorNext(jbit, jkey, false);
    // We have run of keys. This is the only condition where it is
    // memory-safe to break out of the loop.
    if (jitok === WJB_END_OBJECT) {
      break;
    }
    // We can only find keys inside an object
    const jval = new JsonbValue();
    // A value must follow the key.  Skip nested containers.
    jitok = JsonbIteratorNext(jbit, jval, true);
    // If we have already found an invalid key, there is no point in
    // looking for more, because additional WARNINGs are just clutter. We
    // must continue iterating over the json to ensure that we clean up
    // all allocated memory.
    if (!all_keys_valid) {
      continue;
    }
    if (!key_in_expr_argnames(jkey)) {
      ereport(19, $c, 988, 'check_all_expr_argnames_valid')?.(errcode(50856066), errmsg("could not import element in expression %d: invalid key name", exprnum));
      all_keys_valid = false;
    }
  }
  return all_keys_valid;
}

/** Simple conversion of jbvString to cstring */
export function jbv_string_get_cstr(jval: JsonbValue): Ptr {
  let s: Ptr = null;
  s = palloc0(jval.val.string.len + 1);
  memcpy(s, jval.val.string.val, jval.val.string.len);
  return s;
}

/** Apply a jbvString value to a safe scalar input function. */
export function jbv_to_infunc_datum(jval: JsonbValue, func: PGFunction, exprnum: AttrNumber, argname: Ptr, datum: Arr<Datum>): boolean {
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  escontext.details_wanted = true;
  const s: Ptr = jbv_string_get_cstr(jval);
  let ok: boolean = false;
  ok = DirectInputFunctionCallSafe(func, s, InvalidOid, -1, escontext as any as Node, datum);
  // If we got a type import error, use the report generated and add an
  // error hint before throwing a warning.
  if (!ok) {
    const hint_str = new StringInfoData();
    initStringInfo(hint_str);
    appendStringInfo(hint_str, "Element \"%s\" in expression %d could not be parsed.", argname, exprnum);
    escontext.error_data.elevel = WARNING;
    escontext.error_data.hint = hint_str.data;
    ThrowErrorData(escontext.error_data);
    pfree(hint_str.data);
  }
  pfree(s);
  return ok;
}

/**
 * Build an array datum with element type typid from a text datum, used as
 * value of an attribute in a pg_statistic tuple.
 *
 * If an error is encountered, capture it, and reduce the elevel to WARNING.
 *
 * The array must be one-dimensional.  If "allow_empty" is true, an empty
 * array is also accepted.
 *
 * This is an adaptation of statatt_build_stavalues().
 */
export function array_in_safe(array_in: FmgrInfo, s: Ptr, typid: Oid, typmod: number, exprnum: AttrNumber, element_name: Ptr, allow_empty: boolean, ok: Arr<boolean>): Datum {
  const result: Datum[] = [0];
  let ndim: number = 0;
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  escontext.details_wanted = true;
  ok[0] = false;
  // If the array_in function returned an error, we will want to report that
  // ERROR as a WARNING, and add some location context to the error message.
  // Overwriting the existing hint (if any) is not ideal, and an error
  // context would only work for level >= ERROR.
  if (!InputFunctionCallSafe(array_in, s, typid, typmod, escontext as any as Node, result)) {
    const hint_str = new StringInfoData();
    initStringInfo(hint_str);
    appendStringInfo(hint_str, "Element \"%s\" in expression %d could not be parsed.", element_name, exprnum);
    escontext.error_data.elevel = WARNING;
    escontext.error_data.hint = hint_str.data;
    ThrowErrorData(escontext.error_data);
    pfree(hint_str.data);
    return 0;
  }
  ndim = ArrayType.of(pg_detoast_datum(DatumGetPointer(result[0]))).ndim;
  if (ndim !== 1 && !(allow_empty && ndim === 0)) {
    if (allow_empty) {
      ereport(19, $c, 1108, 'array_in_safe')?.(errcode(50856066), errmsg("could not import element \"%s\" in expression %d: must be an empty or one-dimensional array", element_name, exprnum));
    } else {
      ereport(19, $c, 1113, 'array_in_safe')?.(errcode(50856066), errmsg("could not import element \"%s\" in expression %d: must be a one-dimensional array", element_name, exprnum));
    }
    return 0;
  }
  if (array_contains_nulls(ArrayType.of(pg_detoast_datum(DatumGetPointer(result[0]))))) {
    ereport(19, $c, 1122, 'array_in_safe')?.(errcode(50856066), errmsg("could not import element \"%s\" in expression %d: null value found", element_name, exprnum));
    return 0;
  }
  ok[0] = true;
  return result[0];
}

/**
 * Create a pg_statistic tuple from an expression JSONB container.
 *
 * The pg_statistic tuple is pre-populated with acceptable defaults, therefore
 * even if there is an issue with all of the keys in the container, we can
 * still return a legit tuple datum.
 *
 * Set pg_statistic_ok to true if all of the values found in the container
 * were imported without issue.  pg_statistic_ok is switched to "true" once
 * the full pg_statistic tuple has been built and validated.
 */
export function import_pg_statistic(pgsd: RelationData, cont: JsonbContainer, exprnum: AttrNumber, array_in_fn: FmgrInfo, typid: Oid, typmod: number, typcoll: Oid, pg_statistic_ok: Arr<boolean>): Datum {
  let argname: Ptr = null;
  let basetypcache: TypeCacheEntry = null;
  let values: Arr<Datum>;
  let nulls: Arr<boolean>;
  let replaces: Arr<boolean>;
  let pgstup: HeapTupleData = null;
  let pgstdat: Datum = 0;
  let elemtypid = [0];
  let elemeqopr = [0];
  let rtypid = [0];
  let found: Arr<boolean>;
  let val: JsonbValue[];
  pg_statistic_error: {
    argname = extarginfo[EXPRESSIONS_ARG].argname;
    values = newArray<Datum>(31, 0);
    nulls = newArray(31, false);
    replaces = newArray(31, false);
    pgstup = null;
    pgstdat = 0;
    elemtypid[0] = InvalidOid;
    elemeqopr[0] = InvalidOid;
    rtypid[0] = InvalidOid;
    found = padArray(newArray(13, false), [false]);
    val = structArray(JsonbValue, 13, [{ type: 0 }]);
    // Assume the worst by default.
    pg_statistic_ok[0] = false;
    if (!((cont.header & 0x20000000) !== 0)) {
      ereport(19, $c, 1168, 'import_pg_statistic')?.(errcode(50856066), errmsg("could not parse \"%s\": invalid element in expression %d", argname, exprnum));
      break pg_statistic_error;
    }
    // Loop through all keys that we need to look up.  If any value found is
    // neither a string nor a NULL, there is not much we can do, so just give
    // on the entire tuple for this expression.
    for (let i: number = 0; i < NUM_ATTRIBUTE_STATS_ELEMS; i++) {
      const s: Ptr = extexprargname[i];
      const len: number = strlen(s) | 0;
      if (getKeyJsonValueFromContainer(cont, s, len, val[i]) === null) {
        continue;
      }
      switch (val[i].type) {
        case jbvString:
          found[i] = true;
          break;
        case jbvNull:
          break;
        default:
          ereport(19, $c, 1198, 'import_pg_statistic')?.(errcode(50856066), errmsg("could not parse \"%s\": invalid element in expression %d", argname, exprnum), errhint("Value of element \"%s\" must be a null or a string.", s));
          break pg_statistic_error;
      }
    }
    // Look for invalid keys
    if (!check_all_expr_argnames_valid(cont, exprnum)) {
      break pg_statistic_error;
    }
    // There are three arg pairs, MCV+MCF, MCEV+MCEF, and RLH+REF.  Both
    // values must either be found or not be found.  Any disagreement is a
    // warning.  Once we have ruled out disagreeing pairs, we can use either
    // found flag as a proxy for the other.
    if (found[MOST_COMMON_VALS_ELEM] !== found[MOST_COMMON_FREQS_ELEM]) {
      ereport(19, $c, 1218, 'import_pg_statistic')?.(errcode(50856066), errmsg("could not parse \"%s\": invalid element in expression %d", argname, exprnum), errhint("\"%s\" and \"%s\" must be both either strings or nulls.", extexprargname[MOST_COMMON_VALS_ELEM], extexprargname[MOST_COMMON_FREQS_ELEM]));
      break pg_statistic_error;
    }
    if (found[MOST_COMMON_ELEMS_ELEM] !== found[MOST_COMMON_ELEM_FREQS_ELEM]) {
      ereport(19, $c, 1229, 'import_pg_statistic')?.(errcode(50856066), errmsg("could not parse \"%s\": invalid element in expression %d", argname, exprnum), errhint("\"%s\" and \"%s\" must be both either strings or nulls.", extexprargname[MOST_COMMON_ELEMS_ELEM], extexprargname[MOST_COMMON_ELEM_FREQS_ELEM]));
      break pg_statistic_error;
    }
    if (found[RANGE_LENGTH_HISTOGRAM_ELEM] !== found[RANGE_EMPTY_FRAC_ELEM]) {
      ereport(19, $c, 1241, 'import_pg_statistic')?.(errcode(50856066), errmsg("could not parse \"%s\": invalid element in expression %d", argname, exprnum), errhint("\"%s\" and \"%s\" must be both either strings or nulls.", extexprargname[RANGE_LENGTH_HISTOGRAM_ELEM], extexprargname[RANGE_EMPTY_FRAC_ELEM]));
      break pg_statistic_error;
    }
    // This finds the right operators even if atttypid is a domain
    basetypcache = lookup_type_cache(typid, TYPECACHE_LT_OPR | TYPECACHE_EQ_OPR | TYPECACHE_DOMAIN_BASE_INFO);
    if (basetypcache.domainBaseType !== 0) {
      basetypcache = lookup_type_cache(basetypcache.domainBaseType, TYPECACHE_LT_OPR | TYPECACHE_EQ_OPR);
    }
    statatt_init_empty_tuple(InvalidOid, InvalidAttrNumber, false, values, nulls, replaces);
    // Special case: collation for tsvector is DEFAULT_COLLATION_OID. See
    // compute_tsvector_stats().
    if (basetypcache.type_id === TSVECTOROID) {
      typcoll = DEFAULT_COLLATION_OID;
    }
    // We only need to fetch element type and eq operator if we have a stat of
    // type MCELEM or DECHIST, otherwise the values are unnecessary and not
    // meaningful.
    if (found[MOST_COMMON_ELEMS_ELEM] || found[ELEM_COUNT_HISTOGRAM_ELEM]) {
      if (!statatt_get_elem_type(basetypcache, elemtypid, elemeqopr)) {
        ereport(19, $c, 1279, 'import_pg_statistic')?.(errcode(50856066), errmsg("could not parse \"%s\": invalid element type in expression %d", argname, exprnum));
        break pg_statistic_error;
      }
    }
    // These three fields can only be set if dealing with a range or
    // multi-range type.
    if (found[RANGE_LENGTH_HISTOGRAM_ELEM] || found[RANGE_EMPTY_FRAC_ELEM] || found[RANGE_BOUNDS_HISTOGRAM_ELEM]) {
      if (!statatt_get_range_type(basetypcache, rtypid)) {
        ereport(19, $c, 1297, 'import_pg_statistic')?.(errcode(50856066), errmsg("could not parse \"%s\": invalid data in expression %d", argname, exprnum), errhint("\"%s\", \"%s\", and \"%s\" can only be set for a range type.", extexprargname[RANGE_LENGTH_HISTOGRAM_ELEM], extexprargname[RANGE_EMPTY_FRAC_ELEM], extexprargname[RANGE_BOUNDS_HISTOGRAM_ELEM]));
        break pg_statistic_error;
      }
    }
    // null_frac
    if (found[NULL_FRAC_ELEM]) {
      const datum: Datum[] = [0];
      if (jbv_to_infunc_datum(val[NULL_FRAC_ELEM], float4in, exprnum, extexprargname[NULL_FRAC_ELEM], datum)) {
        values[Anum_pg_statistic_stanullfrac - 1] = datum[0];
      } else {
        break pg_statistic_error;
      }
    }
    // avg_width
    if (found[AVG_WIDTH_ELEM]) {
      const datum: Datum[] = [0];
      if (jbv_to_infunc_datum(val[AVG_WIDTH_ELEM], int4in, exprnum, extexprargname[AVG_WIDTH_ELEM], datum)) {
        values[Anum_pg_statistic_stawidth - 1] = datum[0];
      } else {
        break pg_statistic_error;
      }
    }
    // n_distinct
    if (found[N_DISTINCT_ELEM]) {
      const datum: Datum[] = [0];
      if (jbv_to_infunc_datum(val[N_DISTINCT_ELEM], float4in, exprnum, extexprargname[N_DISTINCT_ELEM], datum)) {
        values[Anum_pg_statistic_stadistinct - 1] = datum[0];
      } else {
        break pg_statistic_error;
      }
    }
    // The STAKIND statistics are the same as the ones found in attribute
    // stats.  However, these are all derived from json strings, whereas the
    // ones derived for attribute stats are a mix of datatypes.  This limits
    // the opportunities for code sharing between the two.
    //
    // Some statistic kinds have both a stanumbers and a stavalues components.
    // In those cases, both values must either be NOT NULL or both NULL, and
    // if they aren't then we need to reject that stakind completely.
    // Currently we go a step further and reject the expression array
    // completely.
    if (found[MOST_COMMON_VALS_ELEM]) {
      let stavalues: Datum = 0;
      let stanumbers: Datum = 0;
      const val_ok = [false];
      const num_ok = [false];
      let s: Ptr = null;
      s = jbv_string_get_cstr(val[MOST_COMMON_VALS_ELEM]);
      stavalues = array_in_safe(array_in_fn, s, typid, typmod, exprnum, extexprargname[MOST_COMMON_VALS_ELEM], false, val_ok);
      pfree(s);
      s = jbv_string_get_cstr(val[MOST_COMMON_FREQS_ELEM]);
      stanumbers = array_in_safe(array_in_fn, s, FLOAT4OID, -1, exprnum, extexprargname[MOST_COMMON_FREQS_ELEM], false, num_ok);
      pfree(s);
      // Only set the slot if both datums have been built
      if (val_ok[0] && num_ok[0]) {
        const vals_arr: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(stavalues)));
        const nums_arr: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(stanumbers)));
        const nvals: number = readI32(vals_arr.$add(ArrayType.$size));
        const nnums: number = readI32(nums_arr.$add(ArrayType.$size));
        if (nvals !== nnums) {
          ereport(19, $c, 1389, 'import_pg_statistic')?.(errcode(50856066), errmsg("could not parse \"%s\": incorrect number of elements (same as \"%s\" required)", "most_common_vals", "most_common_freqs"));
          break pg_statistic_error;
        }
        statatt_set_slot(values, nulls, replaces, STATISTIC_KIND_MCV, basetypcache.eq_opr, typcoll, stanumbers, false, stavalues, false);
      } else {
        break pg_statistic_error;
      }
    }
    // STATISTIC_KIND_HISTOGRAM
    if (found[HISTOGRAM_BOUNDS_ELEM]) {
      let stavalues: Datum = 0;
      const val_ok = [false];
      const s: Ptr = jbv_string_get_cstr(val[HISTOGRAM_BOUNDS_ELEM]);
      stavalues = array_in_safe(array_in_fn, s, typid, typmod, exprnum, extexprargname[HISTOGRAM_BOUNDS_ELEM], false, val_ok);
      pfree(s);
      if (val_ok[0]) {
        statatt_set_slot(values, nulls, replaces, STATISTIC_KIND_HISTOGRAM, basetypcache.lt_opr, typcoll, 0, true, stavalues, false);
      } else {
        break pg_statistic_error;
      }
    }
    // STATISTIC_KIND_CORRELATION
    if (found[CORRELATION_ELEM]) {
      const corr = [0];
      if (jbv_to_infunc_datum(val[CORRELATION_ELEM], float4in, exprnum, extexprargname[CORRELATION_ELEM], corr)) {
        const arry: ArrayType = construct_array_builtin(corr, 1, FLOAT4OID);
        const stanumbers: Datum = arry ?? 0;
        statatt_set_slot(values, nulls, replaces, STATISTIC_KIND_CORRELATION, basetypcache.lt_opr, typcoll, stanumbers, false, 0, true);
      } else {
        break pg_statistic_error;
      }
    }
    // STATISTIC_KIND_MCELEM
    if (found[MOST_COMMON_ELEMS_ELEM]) {
      let stavalues: Datum = 0;
      let stanumbers: Datum = 0;
      const val_ok = [false];
      const num_ok = [false];
      let s: Ptr = null;
      s = jbv_string_get_cstr(val[MOST_COMMON_ELEMS_ELEM]);
      stavalues = array_in_safe(array_in_fn, s, elemtypid[0], typmod, exprnum, extexprargname[MOST_COMMON_ELEMS_ELEM], true, val_ok);
      pfree(s);
      s = jbv_string_get_cstr(val[MOST_COMMON_ELEM_FREQS_ELEM]);
      stanumbers = array_in_safe(array_in_fn, s, FLOAT4OID, -1, exprnum, extexprargname[MOST_COMMON_ELEM_FREQS_ELEM], false, num_ok);
      pfree(s);
      // Only set the slot if both datums have been built
      if (val_ok[0] && num_ok[0]) {
        statatt_set_slot(values, nulls, replaces, STATISTIC_KIND_MCELEM, elemeqopr[0], typcoll, stanumbers, false, stavalues, false);
      } else {
        break pg_statistic_error;
      }
    }
    // STATISTIC_KIND_DECHIST
    if (found[ELEM_COUNT_HISTOGRAM_ELEM]) {
      let stanumbers: Datum = 0;
      const num_ok = [false];
      let s: Ptr = null;
      s = jbv_string_get_cstr(val[ELEM_COUNT_HISTOGRAM_ELEM]);
      stanumbers = array_in_safe(array_in_fn, s, FLOAT4OID, -1, exprnum, extexprargname[ELEM_COUNT_HISTOGRAM_ELEM], false, num_ok);
      pfree(s);
      if (num_ok[0]) {
        statatt_set_slot(values, nulls, replaces, STATISTIC_KIND_DECHIST, elemeqopr[0], typcoll, stanumbers, false, 0, true);
      } else {
        break pg_statistic_error;
      }
    }
    // STATISTIC_KIND_BOUNDS_HISTOGRAM
    //
    // This stakind appears before STATISTIC_KIND_RANGE_LENGTH_HISTOGRAM even
    // though it is numerically greater, and all other stakinds appear in
    // numerical order.
    if (found[RANGE_BOUNDS_HISTOGRAM_ELEM]) {
      let stavalues: Datum = 0;
      const val_ok = [false];
      let s: Ptr = null;
      s = jbv_string_get_cstr(val[RANGE_BOUNDS_HISTOGRAM_ELEM]);
      stavalues = array_in_safe(array_in_fn, s, rtypid[0], typmod, exprnum, extexprargname[RANGE_BOUNDS_HISTOGRAM_ELEM], false, val_ok);
      if (val_ok[0]) {
        statatt_set_slot(values, nulls, replaces, STATISTIC_KIND_BOUNDS_HISTOGRAM, InvalidOid, InvalidOid, 0, true, stavalues, false);
      } else {
        break pg_statistic_error;
      }
    }
    // STATISTIC_KIND_RANGE_LENGTH_HISTOGRAM
    if (found[RANGE_LENGTH_HISTOGRAM_ELEM]) {
      let stavalues: Datum = 0;
      let stanumbers: Datum = 0;
      const val_ok = [false];
      let s: Ptr = null;
      const empty_frac = [0];
      if (jbv_to_infunc_datum(val[RANGE_EMPTY_FRAC_ELEM], float4in, exprnum, extexprargname[RANGE_EMPTY_FRAC_ELEM], empty_frac)) {
        const arry: ArrayType = construct_array_builtin(empty_frac, 1, FLOAT4OID);
        stanumbers = arry ?? 0;
      } else {
        break pg_statistic_error;
      }
      s = jbv_string_get_cstr(val[RANGE_LENGTH_HISTOGRAM_ELEM]);
      stavalues = array_in_safe(array_in_fn, s, FLOAT8OID, -1, exprnum, extexprargname[RANGE_LENGTH_HISTOGRAM_ELEM], true, val_ok);
      if (val_ok[0]) {
        statatt_set_slot(values, nulls, replaces, STATISTIC_KIND_RANGE_LENGTH_HISTOGRAM, Float8LessOperator, InvalidOid, stanumbers, false, stavalues, false);
      } else {
        break pg_statistic_error;
      }
    }
    pgstup = heap_form_tuple(pgsd.rd_att, values, nulls);
    pgstdat = heap_copy_tuple_as_datum(pgstup, pgsd.rd_att);
    heap_freetuple(pgstup);
    pg_statistic_ok[0] = true;
    return pgstdat;
  }
  return 0;
}

/**
 * Create the stxdexpr datum, which is an array of pg_statistic rows with all
 * of the object identification fields left at defaults, using the json array
 * of objects/nulls referenced against the datatypes for the expressions.
 *
 * The exprs_is_perfect will be set to true if all pg_statistic rows were
 * imported cleanly.  If any of them experienced a problem (and thus were
 * set as if they were null), then the expression is kept but exprs_is_perfect
 * will be marked as false.
 *
 * This datum is needed to fill out a complete pg_statistic_ext_data tuple.
 */
export function import_expressions(pgsd: RelationData, numexprs: number, atttypids: Arr<Oid>, atttypmods: Arr<number>, atttypcolls: Arr<Oid>, exprs_jsonb: Jsonb, exprs_is_perfect: Arr<boolean>): Datum {
  let argname: Ptr = null;
  let pgstypoid: Oid = 0;
  let astate: ArrayBuildState = null;
  let result: Datum = 0;
  let num_import_ok: number = 0;
  let root: JsonbContainer = null;
  let num_root_elements: number = 0;
  let array_in_fn: FmgrInfo;
  exprs_error: {
    argname = extarginfo[EXPRESSIONS_ARG].argname;
    pgstypoid = get_rel_type_id(StatisticRelationId);
    astate = null;
    result = 0;
    num_import_ok = 0;
    array_in_fn = new FmgrInfo();
    exprs_is_perfect[0] = false;
    // Json schema must be [{expr},...]
    if (!((readU32(VARDATA(exprs_jsonb)) & 0x40000000) !== 0)) {
      ereport(19, $c, 1608, 'import_expressions')?.(errcode(50856066), errmsg("could not parse \"%s\": root-level array required", argname));
      break exprs_error;
    }
    root = exprs_jsonb.root;
    // The number of elements in the array must match the number of
    // expressions in the stats object definition.
    num_root_elements = root.header & 0xfffffff | 0;
    if (numexprs !== num_root_elements) {
      ereport(19, $c, 1623, 'import_expressions')?.(errcode(50856066), errmsg("could not parse \"%s\": incorrect number of elements (%d required)", argname, numexprs));
      break exprs_error;
    }
    fmgr_info(F_ARRAY_IN, array_in_fn);
    // Iterate over each expected expression object in the array.  Some of
    // them could be null.  If the element is a completely wrong data type,
    // give a WARNING and then treat the element like a NULL element in the
    // result array.
    //
    // Each expression *MUST* have a value appended in the result pg_statistic
    // array.
    for (let i: number = 0; i < numexprs; i++) {
      let pgstdat: Datum = 0;
      let isnull: boolean = false;
      const exprattnum: AttrNumber = toInt16(-1 - i);
      const elem: JsonbValue = getIthJsonbValueFromContainer(root, i >>> 0);
      switch (elem.type) {
        case jbvBinary:
          {
            const sta_ok = [false];
            // a real stats object
            pgstdat = import_pg_statistic(pgsd, elem.val.binary.data, exprattnum, array_in_fn, atttypids[i], atttypmods[i], atttypcolls[i], sta_ok);
            // If some incorrect data has been found, assign NULL for
            // this expression as a mean to give up.
            if (sta_ok[0]) {
              num_import_ok++;
            } else {
              isnull = true;
              pgstdat = 0;
            }
          }
          break;
        case jbvNull:
          // NULL placeholder for invalid data, still fine
          isnull = true;
          num_import_ok++;
          break;
        default:
          // cannot possibly be valid
          ereport(19, $c, 1683, 'import_expressions')?.(errcode(50856066), errmsg("could not parse \"%s\": invalid element in expression %d", argname, exprattnum));
          break exprs_error;
      }
      astate = accumArrayResult(astate, pgstdat, isnull, pgstypoid, CurrentMemoryContext);
    }
    // The expressions datum is perfect *if and only if* all of the
    // pg_statistic elements were also ok, for a number of elements equal to
    // the number of expressions.  Anything else means a failure in restoring
    // the data of this statistics object.
    exprs_is_perfect[0] = num_import_ok === numexprs;
    if (astate !== null) {
      result = makeArrayResult(astate, CurrentMemoryContext);
    }
    return result;
  }
  if (astate !== null) {
    pfree(astate);
  }
  return 0;
}

/**
 * Remove an existing pg_statistic_ext_data row for a given pg_statistic_ext
 * row and "inherited" pair.
 */
export function delete_pg_statistic_ext_data(stxoid: Oid, inherited: boolean): boolean {
  const sed: RelationData = table_open(StatisticExtDataRelationId, RowExclusiveLock);
  let oldtup: HeapTupleData = null;
  let result: boolean = false;
  // Is there already a pg_statistic_ext_data tuple for this attribute?
  oldtup = SearchSysCache2(STATEXTDATASTXOID, ObjectIdGetDatum(stxoid), BoolGetDatum(inherited));
  if (oldtup !== null) {
    CatalogTupleDelete(sed, oldtup.t_self);
    ReleaseSysCache(oldtup);
    result = true;
  }
  table_close(sed, RowExclusiveLock);
  CommandCounterIncrement();
  return result;
}

/**
 * Restore (insert or replace) statistics for the given statistics object.
 *
 * This function accepts variadic arguments in key-value pairs, which are
 * given to stats_fill_fcinfo_from_arg_pairs to be mapped into positional
 * arguments.
 */
export function pg_restore_extended_stats(fcinfo: FunctionCallInfoBaseData): Datum {
  const positional_fcinfo: FunctionCallInfoBaseData = callInfo(11);
  let result: boolean = true;
  positional_fcinfo.flinfo = null;
  positional_fcinfo.context = null;
  positional_fcinfo.resultinfo = null;
  positional_fcinfo.fncollation = 0;
  positional_fcinfo.isnull = false;
  positional_fcinfo.nargs = NUM_EXTENDED_STATS_ARGS;
  if (!stats_fill_fcinfo_from_arg_pairs(fcinfo, positional_fcinfo, firstOf(extarginfo))) {
    result = false;
  }
  if (!extended_statistics_update(positional_fcinfo)) {
    result = false;
  }
  return BoolGetDatum(result);
}

/** Delete statistics for the given statistics object. */
export function pg_clear_extended_stats(fcinfo: FunctionCallInfoBaseData): Datum {
  let relnspname: Ptr = null;
  let relname: Ptr = null;
  let nspname: Ptr = null;
  let nspoid: Oid = 0;
  let relid: Oid = 0;
  let stxname: Ptr = null;
  let inherited: boolean = false;
  let pg_stext: RelationData = null;
  let tup: HeapTupleData = null;
  let stxform: FormData_pg_statistic_ext = null;
  const locked_table = scalarBox("u32", InvalidOid);
  // relation arguments
  stats_check_required_arg(fcinfo, firstOf(extarginfo), RELSCHEMA_ARG);
  relnspname = text_to_cstring(DatumGetPointer(fcinfo.args[RELSCHEMA_ARG].value));
  stats_check_required_arg(fcinfo, firstOf(extarginfo), RELNAME_ARG);
  relname = text_to_cstring(DatumGetPointer(fcinfo.args[RELNAME_ARG].value));
  // extended statistics arguments
  stats_check_required_arg(fcinfo, firstOf(extarginfo), STATSCHEMA_ARG);
  nspname = text_to_cstring(DatumGetPointer(fcinfo.args[STATSCHEMA_ARG].value));
  stats_check_required_arg(fcinfo, firstOf(extarginfo), STATNAME_ARG);
  stxname = text_to_cstring(DatumGetPointer(fcinfo.args[STATNAME_ARG].value));
  stats_check_required_arg(fcinfo, firstOf(extarginfo), INHERITED_ARG);
  inherited = DatumGetBool(fcinfo.args[INHERITED_ARG].value);
  if (RecoveryInProgress()) {
    ereport(19, $c, 1802, 'pg_clear_extended_stats')?.(errcode(325), errmsg("recovery is in progress"), errhint("Statistics cannot be modified during recovery."));
    return 0;
  }
  // First open the relation where we expect to find the statistics.  This
  // is similar to relation and attribute statistics, so as ACL checks are
  // done before any locks are taken, even before any attempts related to
  // the extended stats object.
  relid = RangeVarGetRelidExtended(makeRangeVar(relnspname, relname, -1), ShareUpdateExclusiveLock, 0, RangeVarCallbackForStats, typed(locked_table, "u32"));
  // Now check if the namespace of the stats object exists.
  nspoid = get_namespace_oid(nspname, true);
  if (nspoid === InvalidOid) {
    ereport(19, $c, 1823, 'pg_clear_extended_stats')?.(errcode(67137668), errmsg("could not find schema \"%s\"", nspname));
    return 0;
  }
  pg_stext = table_open(StatisticExtRelationId, RowExclusiveLock);
  tup = get_pg_statistic_ext(pg_stext, nspoid, stxname);
  if (tup === null) {
    table_close(pg_stext, RowExclusiveLock);
    ereport(19, $c, 1835, 'pg_clear_extended_stats')?.(errcode(67137668), errmsg("could not find extended statistics object \"%s.%s\"", nspname, stxname));
    return 0;
  }
  stxform = FormData_pg_statistic_ext.of(GETSTRUCT(tup));
  // This should be consistent, based on the lock taken on the table when we
  // started.
  if (stxform.stxrelid !== relid) {
    heap_freetuple(tup);
    table_close(pg_stext, RowExclusiveLock);
    ereport(19, $c, 1852, 'pg_clear_extended_stats')?.(errcode(50856066), errmsg("could not clear extended statistics object \"%s.%s\": incorrect relation \"%s.%s\" specified", get_namespace_name(nspoid), stxname, relnspname, relname));
    return 0;
  }
  delete_pg_statistic_ext_data(stxform.oid, inherited);
  heap_freetuple(tup);
  table_close(pg_stext, RowExclusiveLock);
  return 0;
}

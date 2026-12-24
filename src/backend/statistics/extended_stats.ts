// extended_stats.c
//   POSTGRES extended statistics
//
// Generic code supporting statistics objects created via CREATE STATISTICS.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/statistics/extended_stats.c
import { toast_raw_datum_size } from '../access/common/detoast.ts';
import { DatumGetHeapTupleHeader, heap_attisnull, heap_copy_tuple_as_datum, heap_copytuple, heap_form_tuple, heap_freetuple } from '../access/common/heaptuple.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CatalogTupleInsert } from '../catalog/indexing.ts';
import { build_statistic_tuple, default_statistics_target, std_typanalyze } from '../commands/analyze.ts';
import { RemoveStatisticsDataById } from '../commands/statscmds.ts';
import { ExecPrepareExpr, ExecPrepareExprList } from '../executor/execExpr.ts';
import { ExecDropSingleTupleTableSlot, ExecStoreHeapTuple, MakeSingleTupleTableSlot, TTSOpsHeapTuple } from '../executor/execTuples.ts';
import { CreateExecutorState, FreeExecutorState, MakePerTupleExprContext } from '../executor/execUtils.ts';
import { bms_add_member, bms_add_members, bms_free, bms_get_singleton_member, bms_is_member, bms_is_subset, bms_membership, bms_next_member, bms_num_members } from '../nodes/bitmapset.ts';
import { equal } from '../nodes/equalfuncs.ts';
import { lappend, lappend_int, list_free } from '../nodes/list.ts';
import { exprCollation, exprType, exprTypmod, fix_opfuncids } from '../nodes/nodeFuncs.ts';
import { stringToNode } from '../nodes/read.ts';
import { clause_selectivity_ext, clauselist_selectivity_ext } from '../optimizer/path/clausesel.ts';
import { eval_const_expressions } from '../optimizer/util/clauses.ts';
import { pull_varattnos } from '../optimizer/util/var.ts';
import { expand_generated_columns_in_expr } from '../rewrite/rewriteHandler.ts';
import { dependencies_clauselist_selectivity, statext_dependencies_build, statext_dependencies_serialize } from './dependencies.ts';
import { mcv_clause_selectivity_or, mcv_clauselist_selectivity, mcv_combine_selectivities, statext_mcv_build, statext_mcv_load, statext_mcv_serialize } from './mcv.ts';
import { statext_ndistinct_build, statext_ndistinct_serialize } from './mvdistinct.ts';
import { pgstat_progress_update_multi_param, pgstat_progress_update_param } from '../utils/activity/backend_progress.ts';
import { DatumGetExpandedArray, deconstruct_expanded_array } from '../utils/adt/array_expanded.ts';
import { accumArrayResult, makeArrayResult } from '../utils/adt/arrayfuncs.ts';
import { datumCopy } from '../utils/adt/datum.ts';
import { all_rows_selectable } from '../utils/adt/selfuncs.ts';
import { text_to_cstring } from '../utils/adt/varlena.ts';
import { get_attribute_options } from '../utils/cache/attoptcache.ts';
import { get_func_leakproof, get_namespace_name, get_opcode, get_oprrest, get_rel_type_id, get_typlen } from '../utils/cache/lsyscache.ts';
import { errtable } from '../utils/cache/relcache.ts';
import { ReleaseSysCache, SearchSysCache2, SearchSysCacheCopy, SysCacheGetAttr, SysCacheGetAttrNotNull } from '../utils/cache/syscache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { OidFunctionCall1Coll, pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { MyBackendType } from '../utils/init/miscinit.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset, pstrdup } from '../utils/mmgr/mcxt.ts';
import { PrepareSortSupportFromOrderingOp } from '../utils/sort/sortsupport.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { HeapTupleData } from '../../include/access/htup.ts';
import { GETSTRUCT, HeapTupleHeaderGetDatumLength, heap_getattr } from '../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../include/access/sysattr.ts';
import { STATISTIC_NUM_SLOTS } from '../../include/catalog/pg_statistic.ts';
import { StatisticRelationId } from '../../include/catalog/pg_statistic_d.ts';
import { FormData_pg_statistic_ext } from '../../include/catalog/pg_statistic_ext.ts';
import { Anum_pg_statistic_ext_stxexprs, Anum_pg_statistic_ext_stxkind, Anum_pg_statistic_ext_stxrelid, Anum_pg_statistic_ext_stxstattarget, STATS_EXT_DEPENDENCIES, STATS_EXT_EXPRESSIONS, STATS_EXT_MCV, STATS_EXT_NDISTINCT, StatisticExtRelationId, StatisticExtRelidIndexId } from '../../include/catalog/pg_statistic_ext_d.ts';
import { Anum_pg_statistic_ext_data_stxddependencies, Anum_pg_statistic_ext_data_stxdexpr, Anum_pg_statistic_ext_data_stxdinherit, Anum_pg_statistic_ext_data_stxdmcv, Anum_pg_statistic_ext_data_stxdndistinct, Anum_pg_statistic_ext_data_stxoid, StatisticExtDataRelationId } from '../../include/catalog/pg_statistic_ext_data_d.ts';
import { FormData_pg_type } from '../../include/catalog/pg_type.ts';
import { CHAROID } from '../../include/catalog/pg_type_d.ts';
import { STATEXTDATASTXOID, STATEXTOID, TYPEOID } from '../../include/catalog/syscache_ids.ts';
import { PROGRESS_ANALYZE_EXT_STATS_COMPUTED, PROGRESS_ANALYZE_EXT_STATS_TOTAL, PROGRESS_ANALYZE_PHASE, PROGRESS_ANALYZE_PHASE_COMPUTE_EXT_STATS } from '../../include/commands/progress.ts';
import { VacAttrStats } from '../../include/commands/vacuum.ts';
import { ExecEvalExpr, ExecEvalExprSwitchContext } from '../../include/executor/executor.inline.ts';
import { B_AUTOVAC_WORKER } from '../../include/miscadmin.ts';
import { BMS_SINGLETON } from '../../include/nodes/bitmapset.ts';
import { is_andclause, is_notclause, is_opclause, is_orclause } from '../../include/nodes/nodeFuncs.inline.ts';
import { T_Const, T_NullTest, T_RelabelType, T_RestrictInfo, T_ScalarArrayOpExpr, T_Var } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { MultiSortSupportData, SortItem, StatsBuildData } from '../../include/statistics/extended_stats_internal.ts';
import { STATS_MAX_DIMENSIONS } from '../../include/statistics/statistics.ts';
import { ItemPointerSetInvalid } from '../../include/storage/itemptr.inline.ts';
import { RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { F_EQSEL, F_NEQSEL, F_OIDEQ, F_SCALARGESEL, F_SCALARGTSEL, F_SCALARLESEL, F_SCALARLTSEL } from '../../include/utils/fmgroids.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { SortSupportData } from '../../include/utils/sortsupport.ts';
import { ApplySortComparator } from '../../include/utils/sortsupport.inline.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, alignDown, allocObjs, allocOf, arrAt, asObj, elemAt, fillAs, memOf, newArray, numbers, offOf, ptrTo, readI32, subArr, toInt16, toInt8 } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetInt16, DatumGetPointer, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { AllocSetContextCreateInternal, palloc, palloc0, pfree } from '../../runtime/memory.ts';
import { qsort_interruptible } from '../../runtime/sort.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleHeaderData } from '../../include/access/htup_details.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { Index } from '../../include/c.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { EState, ExprContext, ExprState } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { JoinType, Node, Selectivity } from '../../include/nodes/nodes.ts';
import type { RangeTblEntry } from '../../include/nodes/parsenodes.ts';
import type { PlannerInfo, RelOptInfo, RestrictInfo, SpecialJoinInfo, StatisticExtInfo } from '../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { BoolExpr, Const, Expr, NullTest, OpExpr, RelabelType, ScalarArrayOpExpr, Var } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { MCVList, MVDependencies, MVNDistinct } from '../../include/statistics/statistics.ts';
import type { ArrayBuildState, ExpandedArrayHeader } from '../../include/utils/array.ts';
import type { AttributeOpts } from '../../include/utils/attoptcache.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export const WIDTH_THRESHOLD = 1024;

/**
 * Used internally to refer to an individual statistics object, i.e.,
 * a pg_statistic_ext entry.
 */
export class StatExtEntry extends Struct {
  /** OID of pg_statistic_ext entry */
  statOid: Oid = 0;
  /** statistics object's schema */
  schema: Ptr = null;
  /** statistics object's name */
  name: Ptr = null;
  /** attribute numbers covered by the object */
  columns: Bitmapset = null;
  /** 'char' list of enabled statistics kinds */
  types: List = null;
  /** statistics target (-1 for default) */
  stattarget: number = 0;
  /** expressions */
  exprs: List = null;
  $copy(s: any): void { this.statOid = s.statOid; this.schema = s.schema; this.name = s.name; this.columns = s.columns; this.types = s.types; this.stattarget = s.stattarget; this.exprs = s.exprs; }
  $clear(): void { this.statOid = 0; this.schema = null; this.name = null; this.columns = null; this.types = null; this.stattarget = 0; this.exprs = null; }
  static at(p: StatExtEntry, i: number): StatExtEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["statOid", 0, "u32", 0], ["schema", 8, "ptr", 0], ["name", 16, "ptr", 0], ["columns", 24, "ptr", 0], ["types", 32, "ptr", 0], ["stattarget", 40, "i32", 0], ["exprs", 48, "ptr", 0]];
}

/** Information needed to analyze a single simple expression. */
export class AnlExprData extends Struct {
  /** expression to analyze */
  expr: Node = null;
  /** statistics attrs to analyze */
  vacattrstat: VacAttrStats = null;
  $copy(s: any): void { this.expr = s.expr; this.vacattrstat = s.vacattrstat; }
  $clear(): void { this.expr = null; this.vacattrstat = null; }
  static at(p: AnlExprData, i: number): AnlExprData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["expr", 0, "ptr", 0], ["vacattrstat", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'extended_stats.c';

// To avoid consuming too much memory during analysis and/or too much space
// in the resulting pg_statistic rows, we ignore varlena datums that are wider
// than WIDTH_THRESHOLD (after detoasting!).  This is legitimate for MCV
// and distinct-value calculations since a wide value is unlikely to be
// duplicated at all, much less be a most-common value.  For the same reason,
// ignoring wide values will not affect our estimates of histogram bin
// boundaries very much.

// Used internally to refer to an individual statistics object, i.e.,
// a pg_statistic_ext entry.

// OID of pg_statistic_ext entry

// statistics object's schema

// statistics object's name

// attribute numbers covered by the object

// 'char' list of enabled statistics kinds

// statistics target (-1 for default)

// expressions

// Information needed to analyze a single simple expression.

// expression to analyze

/** statistics attrs to analyze */
export function report_ext_stats_not_computed(onerel: RelationData, stat: StatExtEntry): void {
  if (MyBackendType !== B_AUTOVAC_WORKER) {
    ereport(19, $c, 107, 'report_ext_stats_not_computed')?.(errcode(117833860), errmsg("statistics object \"%s.%s\" could not be computed for relation \"%s.%s\"", stat.schema, stat.name, get_namespace_name(onerel.rd_rel.relnamespace), onerel.rd_rel.relname.data), errtable(onerel));
  }
}

/**
 * Compute requested extended stats, using the rows sampled for the plain
 * (single-column) stats.
 *
 * This fetches a list of stats types from pg_statistic_ext, computes the
 * requested stats, and serializes them back into the catalog.
 */
export function BuildRelationExtStatistics(onerel: RelationData, inh: boolean, totalrows: number, numrows: number, rows: Arr<HeapTupleData>, natts: number, vacattrstats: Arr<VacAttrStats>): void {
  let pg_stext: RelationData = null;
  let lc: ListCell = null;
  let statslist: List = null;
  let cxt: MemoryContextData = null;
  let oldcxt: MemoryContextData = null;
  let ext_cnt: bigint = 0n;
  // Do nothing if there are no columns to analyze.
  if (natts === 0) {
    return;
  }
  // the list of stats has to be allocated outside the memory context
  pg_stext = table_open(StatisticExtRelationId, RowExclusiveLock);
  statslist = fetch_statentries_for_relation(pg_stext, onerel);
  // memory context for building each statistics object
  cxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("BuildRelationExtStatistics"), 0, 8192, 8388608);
  oldcxt = MemoryContextSwitchTo(cxt);
  // report this phase
  if (statslist !== null) {
    const val = new BigInt64Array([4n, BigInt(list_length(statslist))]);
    const index = new Int32Array([PROGRESS_ANALYZE_PHASE, PROGRESS_ANALYZE_EXT_STATS_TOTAL]);
    pgstat_progress_update_multi_param(2, index, val);
  }
  ext_cnt = 0n;
  for (let lc__state = { l: statslist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const stat: StatExtEntry = lc.ptr_value;
    let ndistinct: MVNDistinct = null;
    let dependencies: MVDependencies = null;
    let mcv: MCVList = null;
    let exprstats: Datum = 0;
    let stats: Arr<VacAttrStats> = null;
    let lc2: ListCell = null;
    let stattarget: number = 0;
    let data: StatsBuildData = null;
    // Check if we can build these stats based on the column analyzed. If
    // not, report this fact (except in autovacuum) and move on.
    stats = lookup_var_attr_stats(stat.columns, stat.exprs, natts, vacattrstats);
    if (stats === null) {
      report_ext_stats_not_computed(onerel, stat);
      continue;
    }
    // compute statistics target for this statistics object
    stattarget = statext_compute_stattarget(stat.stattarget, bms_num_members(stat.columns), stats);
    // Don't rebuild statistics objects with statistics target set to 0
    // (we just leave the existing values around, just like we do for
    // regular per-column statistics).
    if (stattarget === 0) {
      continue;
    }
    // evaluate expressions (if the statistics object has any)
    data = make_build_data(onerel, stat, numrows, rows, stats, stattarget);
    if (data === null) {
      report_ext_stats_not_computed(onerel, stat);
      continue;
    }
    // compute statistic of each requested type
    for (let lc2__state = { l: stat.types, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const t: number = toInt8(lc2.int_value);
      if (t === STATS_EXT_NDISTINCT) {
        ndistinct = statext_ndistinct_build(totalrows, data);
      } else if (t === STATS_EXT_DEPENDENCIES) {
        dependencies = statext_dependencies_build(data);
      } else if (t === STATS_EXT_MCV) {
        mcv = statext_mcv_build(data, totalrows, stattarget);
      } else if (t === STATS_EXT_EXPRESSIONS) {
        let exprdata: AnlExprData = null;
        let nexprs: number = 0;
        // should not happen, thanks to checks when defining stats
        if (stat.exprs === null) {
          throw elog(21, $c, 228, 'BuildRelationExtStatistics')("requested expression stats, but there are no expressions");
        }
        exprdata = build_expr_data(stat.exprs, stattarget);
        if (exprdata === null) {
          report_ext_stats_not_computed(onerel, stat);
          data = null;
          break;
        }
        nexprs = list_length(stat.exprs);
        compute_expr_stats(onerel, exprdata, nexprs, rows, numrows);
        exprstats = serialize_expr_stats(exprdata, nexprs);
      }
    }
    if (data === null) {
      continue;
    }
    // store the statistics in the catalog
    statext_store(stat.statOid, inh, ndistinct, dependencies, mcv, exprstats, stats);
    // for reporting progress
    pgstat_progress_update_param(PROGRESS_ANALYZE_EXT_STATS_COMPUTED, ++ext_cnt);
    // free the data used for building this statistics object
    MemoryContextReset(cxt);
  }
  MemoryContextSwitchTo(oldcxt);
  MemoryContextDelete(cxt);
  list_free(statslist);
  table_close(pg_stext, RowExclusiveLock);
}

/** Test if the given relation has extended statistics objects. */
export function HasRelationExtStatistics(onerel: RelationData): boolean {
  let pg_statext: RelationData = null;
  let scan: SysScanDescData = null;
  let found: boolean = false;
  pg_statext = table_open(StatisticExtRelationId, RowExclusiveLock);
  const skey = new ScanKeyData();
  // Prepare to scan pg_statistic_ext for entries having stxrelid = this
  // rel.
  ScanKeyInit(skey, Anum_pg_statistic_ext_stxrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(onerel.rd_id));
  scan = systable_beginscan(pg_statext, StatisticExtRelidIndexId, true, null, 1, skey);
  found = systable_getnext(scan) !== null;
  systable_endscan(scan);
  table_close(pg_statext, RowExclusiveLock);
  return found;
}

/**
 * ComputeExtStatisticsRows
 *   Compute number of rows required by extended statistics on a table.
 *
 * Computes number of rows we need to sample to build extended statistics on a
 * table. This only looks at statistics we can actually build - for example
 * when analyzing only some of the columns, this will skip statistics objects
 * that would require additional columns.
 *
 * See statext_compute_stattarget for details about how we compute the
 * statistics target for a statistics object (from the object target,
 * attribute targets and default statistics target).
 */
export function ComputeExtStatisticsRows(onerel: RelationData, natts: number, vacattrstats: Arr<VacAttrStats>): number {
  let pg_stext: RelationData = null;
  let lc: ListCell = null;
  let lstats: List = null;
  let cxt: MemoryContextData = null;
  let oldcxt: MemoryContextData = null;
  let result: number = 0;
  // If there are no columns to analyze, just return 0.
  if (natts === 0) {
    return 0;
  }
  cxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("ComputeExtStatisticsRows"), 0, 8192, 8388608);
  oldcxt = MemoryContextSwitchTo(cxt);
  pg_stext = table_open(StatisticExtRelationId, RowExclusiveLock);
  lstats = fetch_statentries_for_relation(pg_stext, onerel);
  for (let lc__state = { l: lstats, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const stat: StatExtEntry = lc.ptr_value;
    let stattarget: number = 0;
    let stats: Arr<VacAttrStats> = null;
    const nattrs: number = bms_num_members(stat.columns);
    // Check if we can build this statistics object based on the columns
    // analyzed. If not, ignore it (don't report anything, we'll do that
    // during the actual build BuildRelationExtStatistics).
    stats = lookup_var_attr_stats(stat.columns, stat.exprs, natts, vacattrstats);
    if (stats === null) {
      continue;
    }
    // Compute statistics target, based on what's set for the statistic
    // object itself, and for its attributes.
    stattarget = statext_compute_stattarget(stat.stattarget, nattrs, stats);
    // Use the largest value for all statistics objects.
    if (stattarget > result) {
      result = stattarget;
    }
  }
  table_close(pg_stext, RowExclusiveLock);
  MemoryContextSwitchTo(oldcxt);
  MemoryContextDelete(cxt);
  // compute sample size based on the statistics target
  return 300 * result;
}

/**
 * statext_compute_stattarget
 *   compute statistics target for an extended statistic
 *
 * When computing target for extended statistics objects, we consider three
 * places where the target may be set - the statistics object itself,
 * attributes the statistics object is defined on, and then the default
 * statistics target.
 *
 * First we look at what's set for the statistics object itself, using the
 * ALTER STATISTICS ... SET STATISTICS command. If we find a valid value
 * there (i.e. not -1) we're done. Otherwise we look at targets set for any
 * of the attributes the statistic is defined on, and if there are columns
 * with defined target, we use the maximum value. We do this mostly for
 * backwards compatibility, because this is what we did before having
 * statistics target for extended statistics.
 *
 * And finally, if we still don't have a statistics target, we use the value
 * set in default_statistics_target.
 */
export function statext_compute_stattarget(stattarget: number, nattrs: number, stats: Arr<VacAttrStats>): number {
  let i: number = 0;
  // If there's statistics target set for the statistics object, use it. It
  // may be set to 0 which disables building of that statistic.
  if (stattarget >= 0) {
    return stattarget;
  }
  // The target for the statistics object is set to -1, in which case we
  // look at the maximum target set for any of the attributes the object is
  // defined on.
  for (i = 0; i < nattrs; i++) {
    // keep the maximum statistics target
    if (stats[i].attstattarget > stattarget) {
      stattarget = stats[i].attstattarget;
    }
  }
  // If the value is still negative (so neither the statistics object nor
  // any of the columns have custom statistics target set), use the global
  // default target.
  if (stattarget < 0) {
    stattarget = default_statistics_target;
  }
  // As this point we should have a valid statistics target.
  return stattarget;
}

/**
 * statext_is_kind_built
 *   Is this stat kind built in the given pg_statistic_ext_data tuple?
 */
export function statext_is_kind_built(htup: HeapTupleData, type: number): boolean {
  let attnum: AttrNumber = 0;
  switch (type) {
    case STATS_EXT_NDISTINCT:
      attnum = Anum_pg_statistic_ext_data_stxdndistinct;
      break;
    case STATS_EXT_DEPENDENCIES:
      attnum = Anum_pg_statistic_ext_data_stxddependencies;
      break;
    case STATS_EXT_MCV:
      attnum = Anum_pg_statistic_ext_data_stxdmcv;
      break;
    case STATS_EXT_EXPRESSIONS:
      attnum = Anum_pg_statistic_ext_data_stxdexpr;
      break;
    default:
      throw elog(21, $c, 463, 'statext_is_kind_built')("unexpected statistics type requested: %d", type);
  }
  return !heap_attisnull(htup, attnum, null);
}

/** Return a list (of StatExtEntry) of statistics objects for the given relation. */
export function fetch_statentries_for_relation(pg_statext: RelationData, rel: RelationData): List {
  let scan: SysScanDescData = null;
  let htup: HeapTupleData = null;
  let result: List = null;
  const relid: Oid = rel.rd_id;
  const skey = new ScanKeyData();
  // Prepare to scan pg_statistic_ext for entries having stxrelid = this
  // rel.
  ScanKeyInit(skey, Anum_pg_statistic_ext_stxrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relid));
  scan = systable_beginscan(pg_statext, StatisticExtRelidIndexId, true, null, 1, skey);
  while ((htup = systable_getnext(scan)) !== null) {
    let entry: StatExtEntry = null;
    let datum: Datum = 0;
    const isnull = [false];
    let i: number = 0;
    let arr: ArrayType = null;
    let enabled: Ptr = null;
    let staForm: FormData_pg_statistic_ext = null;
    let exprs: List = null;
    entry = new StatExtEntry();
    staForm = FormData_pg_statistic_ext.of(GETSTRUCT(htup));
    entry.statOid = staForm.oid;
    entry.schema = get_namespace_name(staForm.stxnamespace);
    entry.name = pstrdup(staForm.stxname.data);
    for (i = 0; i < staForm.$m.getI32(staForm.$o + 96 /* stxkeys.dim1 */); i++) {
      entry.columns = bms_add_member(entry.columns, staForm.stxkeys.values$at(i));
    }
    datum = SysCacheGetAttr(STATEXTOID, htup, Anum_pg_statistic_ext_stxstattarget, isnull);
    entry.stattarget = isnull[0] ? -1 : DatumGetInt16(datum);
    // decode the stxkind char array into a list of chars
    datum = SysCacheGetAttrNotNull(STATEXTOID, htup, Anum_pg_statistic_ext_stxkind);
    arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(datum)));
    if (arr.ndim !== 1 || arr.dataoffset !== 0 || arr.elemtype !== CHAROID) {
      throw elog(21, $c, 525, 'fetch_statentries_for_relation')("stxkind is not a 1-D char array");
    }
    enabled = arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8));
    for (i = 0; i < readI32(arr.$add(ArrayType.$size)); i++) {
      entry.types = lappend_int(entry.types, enabled.$m.i8[enabled.$o + i]);
    }
    // decode expression (if any)
    datum = SysCacheGetAttr(STATEXTOID, htup, Anum_pg_statistic_ext_stxexprs, isnull);
    if (!isnull[0]) {
      let exprsString: Ptr = null;
      exprsString = text_to_cstring(DatumGetPointer(datum));
      exprs = stringToNode(exprsString);
      pfree(exprsString);
      // Expand virtual generated columns in the expressions
      exprs = expand_generated_columns_in_expr(exprs as any as Node, rel, 1) as any as List;
      // Run the expressions through eval_const_expressions. This is not
      // just an optimization, but is necessary, because the planner
      // will be comparing them to similarly-processed qual clauses, and
      // may fail to detect valid matches without this.  We must not use
      // canonicalize_qual, however, since these aren't qual
      // expressions.
      exprs = eval_const_expressions(null, exprs as any as Node) as any as List;
      // May as well fix opfuncids too
      fix_opfuncids(exprs as any as Node);
    }
    entry.exprs = exprs;
    result = lappend(result, entry);
  }
  systable_endscan(scan);
  return result;
}

/**
 * examine_attribute -- pre-analysis of a single column
 *
 * Determine whether the column is analyzable; if so, create and initialize
 * a VacAttrStats struct for it.  If not, return NULL.
 */
export function examine_attribute(expr: Node): VacAttrStats {
  let typtuple: HeapTupleData = null;
  let stats: VacAttrStats = null;
  let i: number = 0;
  let ok: boolean = false;
  // Create the VacAttrStats struct.
  stats = new VacAttrStats();
  stats.attstattarget = -1;
  // When analyzing an expression, believe the expression tree's type not
  // the column datatype --- the latter might be the opckeytype storage type
  // of the opclass, which is not interesting for our purposes.  (Note: if
  // we did anything with non-expression statistics columns, we'd need to
  // figure out where to get the correct type info from, but for now that's
  // not a problem.)  It's not clear whether anyone will care about the
  // typmod, but we store that too just in case.
  stats.attrtypid = exprType(expr);
  stats.attrtypmod = exprTypmod(expr);
  stats.attrcollid = exprCollation(expr);
  typtuple = SearchSysCacheCopy(TYPEOID, ObjectIdGetDatum(stats.attrtypid), 0, 0, 0);
  if (typtuple === null) {
    throw elog(21, $c, 612, 'examine_attribute')("cache lookup failed for type %u", stats.attrtypid);
  }
  stats.attrtype = FormData_pg_type.of(GETSTRUCT(typtuple));
  // We don't actually analyze individual attributes, so no need to set the
  // memory context.
  stats.anl_context = null;
  stats.tupattnum = InvalidAttrNumber;
  // The fields describing the stats->stavalues[n] element types default to
  // the type of the data being analyzed, but the type-specific typanalyze
  // function can change them if it wants to store something else.
  for (i = 0; i < STATISTIC_NUM_SLOTS; i++) {
    stats.statypid[i] = stats.attrtypid;
    stats.statyplen[i] = stats.attrtype.typlen;
    stats.statypbyval[i] = stats.attrtype.typbyval;
    stats.statypalign.$put(i, stats.attrtype.typalign);
  }
  // Call the type-specific typanalyze function.  If none is specified, use
  // std_typanalyze().
  if (stats.attrtype.typanalyze !== 0) {
    ok = DatumGetBool(OidFunctionCall1Coll(stats.attrtype.typanalyze, 0, stats ?? 0));
  } else {
    ok = std_typanalyze(stats);
  }
  if (!ok || stats.compute_stats === null || stats.minrows <= 0) {
    heap_freetuple(typtuple);
    pfree(stats);
    return null;
  }
  return stats;
}

/**
 * examine_expression -- pre-analysis of a single expression
 *
 * Determine whether the expression is analyzable; if so, create and initialize
 * a VacAttrStats struct for it.  If not, return NULL.
 */
export function examine_expression(expr: Node, stattarget: number): VacAttrStats {
  let typtuple: HeapTupleData = null;
  let stats: VacAttrStats = null;
  let i: number = 0;
  let ok: boolean = false;
  // Create the VacAttrStats struct.
  stats = new VacAttrStats();
  // We can't have statistics target specified for the expression, so we
  // could use either the default_statistics_target, or the target computed
  // for the extended statistics. The second option seems more reasonable.
  stats.attstattarget = stattarget;
  // When analyzing an expression, believe the expression tree's type.
  stats.attrtypid = exprType(expr);
  stats.attrtypmod = exprTypmod(expr);
  // We don't allow collation to be specified in CREATE STATISTICS, so we
  // have to use the collation specified for the expression. It's possible
  // to specify the collation in the expression "(col COLLATE "en_US")" in
  // which case exprCollation() does the right thing.
  stats.attrcollid = exprCollation(expr);
  typtuple = SearchSysCacheCopy(TYPEOID, ObjectIdGetDatum(stats.attrtypid), 0, 0, 0);
  if (typtuple === null) {
    throw elog(21, $c, 700, 'examine_expression')("cache lookup failed for type %u", stats.attrtypid);
  }
  stats.attrtype = FormData_pg_type.of(GETSTRUCT(typtuple));
  stats.anl_context = CurrentMemoryContext;
  // XXX should be using
  // something else?
  stats.tupattnum = InvalidAttrNumber;
  // The fields describing the stats->stavalues[n] element types default to
  // the type of the data being analyzed, but the type-specific typanalyze
  // function can change them if it wants to store something else.
  for (i = 0; i < STATISTIC_NUM_SLOTS; i++) {
    stats.statypid[i] = stats.attrtypid;
    stats.statyplen[i] = stats.attrtype.typlen;
    stats.statypbyval[i] = stats.attrtype.typbyval;
    stats.statypalign.$put(i, stats.attrtype.typalign);
  }
  // Call the type-specific typanalyze function.  If none is specified, use
  // std_typanalyze().
  if (stats.attrtype.typanalyze !== 0) {
    ok = DatumGetBool(OidFunctionCall1Coll(stats.attrtype.typanalyze, 0, stats ?? 0));
  } else {
    ok = std_typanalyze(stats);
  }
  if (!ok || stats.compute_stats === null || stats.minrows <= 0) {
    heap_freetuple(typtuple);
    pfree(stats);
    return null;
  }
  return stats;
}

/**
 * Using 'vacatts' of size 'nvacatts' as input data, return a newly-built
 * VacAttrStats array which includes only the items corresponding to
 * attributes indicated by 'attrs'.  If we don't have all of the per-column
 * stats available to compute the extended stats, then we return NULL to
 * indicate to the caller that the stats should not be built.
 */
export function lookup_var_attr_stats(attrs: Bitmapset, exprs: List, nvacatts: number, vacatts: Arr<VacAttrStats>): Arr<VacAttrStats> {
  let i: number = 0;
  let x: number = -1;
  let natts: number = 0;
  let stats: Arr<VacAttrStats> = null;
  let lc: ListCell = null;
  natts = bms_num_members(attrs) + list_length(exprs);
  stats = newArray(natts, null);
  // lookup VacAttrStats info for the requested columns (same attnum)
  while ((x = bms_next_member(attrs, x)) >= 0) {
    let j: number = 0;
    stats[i] = null;
    for (j = 0; j < nvacatts; j++) {
      if (x === vacatts[j].tupattnum) {
        stats[i] = vacatts[j];
        break;
      }
    }
    if (stats[i] === null) {
      // Looks like stats were not gathered for one of the columns
      // required. We'll be unable to build the extended stats without
      // this column.
      pfree(stats);
      return null;
    }
    i++;
  }
  // also add info for expressions
  for (let lc__state = { l: exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const expr: Node = lc.ptr_value;
    stats[i] = examine_attribute(expr);
    // If the expression has been found as non-analyzable, give up.  We
    // will not be able to build extended stats with it.
    if (stats[i] === null) {
      pfree(stats);
      return null;
    }
    // XXX We need tuple descriptor later, and we just grab it from
    // stats[0]->tupDesc (see e.g. statext_mcv_build). But as coded
    // examine_attribute does not set that, so just grab it from the first
    // vacatts element.
    stats[i].tupDesc = vacatts[0].tupDesc;
    i++;
  }
  return stats;
}

/**
 * statext_store
 * Serializes the statistics and stores them into the pg_statistic_ext_data
 * tuple.
 */
export function statext_store(statOid: Oid, inh: boolean, ndistinct: MVNDistinct, dependencies: MVDependencies, mcv: MCVList, exprs: Datum, stats: Arr<VacAttrStats>): void {
  let pg_stextdata: RelationData = null;
  let stup: HeapTupleData = null;
  pg_stextdata = table_open(StatisticExtDataRelationId, RowExclusiveLock);
  const nulls = newArray(6, false);
  fillAs(nulls, "bool", 1, 6);
  const values = newArray<Datum>(6, 0);
  fillAs(values, "datum", 0, 48);
  // basic info
  values[Anum_pg_statistic_ext_data_stxoid - 1] = ObjectIdGetDatum(statOid);
  nulls[Anum_pg_statistic_ext_data_stxoid - 1] = false;
  values[Anum_pg_statistic_ext_data_stxdinherit - 1] = BoolGetDatum(inh);
  nulls[Anum_pg_statistic_ext_data_stxdinherit - 1] = false;
  // Construct a new pg_statistic_ext_data tuple, replacing the calculated
  // stats.
  if (ndistinct !== null) {
    const data: Ptr = statext_ndistinct_serialize(ndistinct);
    nulls[Anum_pg_statistic_ext_data_stxdndistinct - 1] = data === null;
    values[Anum_pg_statistic_ext_data_stxdndistinct - 1] = data ?? 0;
  }
  if (dependencies !== null) {
    const data: Ptr = statext_dependencies_serialize(dependencies);
    nulls[Anum_pg_statistic_ext_data_stxddependencies - 1] = data === null;
    values[Anum_pg_statistic_ext_data_stxddependencies - 1] = data ?? 0;
  }
  if (mcv !== null) {
    const data: Ptr = statext_mcv_serialize(mcv, stats);
    nulls[Anum_pg_statistic_ext_data_stxdmcv - 1] = data === null;
    values[Anum_pg_statistic_ext_data_stxdmcv - 1] = data ?? 0;
  }
  if (exprs !== 0) {
    nulls[Anum_pg_statistic_ext_data_stxdexpr - 1] = false;
    values[Anum_pg_statistic_ext_data_stxdexpr - 1] = exprs;
  }
  // Delete the old tuple if it exists, and insert a new one. It's easier
  // than trying to update or insert, based on various conditions.
  RemoveStatisticsDataById(statOid, inh);
  // form and insert a new tuple
  stup = heap_form_tuple(pg_stextdata.rd_att, values, nulls);
  CatalogTupleInsert(pg_stextdata, stup);
  heap_freetuple(stup);
  table_close(pg_stextdata, RowExclusiveLock);
}

/** initialize multi-dimensional sort */
export function multi_sort_init(ndims: number): MultiSortSupportData {
  let mss: MultiSortSupportData = null;
  mss = allocOf(MultiSortSupportData, 8 /* ssup */ + SortSupportData.$size * ndims);
  mss.ndims = ndims;
  return mss;
}

/**
 * Prepare sort support info using the given sort operator and collation
 * at the position 'sortdim'
 */
export function multi_sort_add_dimension(mss: MultiSortSupportData, sortdim: number, oper: Oid, collation: Oid): void {
  const ssup: SortSupportData = mss.ssup[sortdim];
  ssup.ssup_cxt = CurrentMemoryContext;
  ssup.ssup_collation = collation;
  ssup.ssup_nulls_first = false;
  PrepareSortSupportFromOrderingOp(oper, ssup);
}

/** compare all the dimensions in the selected order */
export function multi_sort_compare(a: any, b: any, arg: any): number {
  const mss: MultiSortSupportData = arg;
  const ia: SortItem = a;
  const ib: SortItem = b;
  let i: number = 0;
  for (i = 0; i < mss.ndims; i++) {
    let compare: number = 0;
    compare = ApplySortComparator(ia.values[i], ia.isnull[i], ib.values[i], ib.isnull[i], mss.ssup[i]);
    if (compare !== 0) {
      return compare;
    }
  }
  // equal by default
  return 0;
}

/** compare selected dimension */
export function multi_sort_compare_dim(dim: number, a: SortItem, b: SortItem, mss: MultiSortSupportData): number {
  return ApplySortComparator(a.values[dim], a.isnull[dim], b.values[dim], b.isnull[dim], mss.ssup[dim]);
}

export function multi_sort_compare_dims(start: number, end: number, a: SortItem, b: SortItem, mss: MultiSortSupportData): number {
  let dim: number = 0;
  for (dim = start; dim <= end; dim++) {
    const r: number = ApplySortComparator(a.values[dim], a.isnull[dim], b.values[dim], b.isnull[dim], mss.ssup[dim]);
    if (r !== 0) {
      return r;
    }
  }
  return 0;
}

export function compare_scalars_simple(a: any, b: any, arg: any): number {
  return compare_datums_simple(a[0], b[0], arg);
}

export function compare_datums_simple(a: Datum, b: Datum, ssup: SortSupportData): number {
  return ApplySortComparator(a, false, b, false, ssup);
}

/**
 * build_attnums_array
 *   Transforms a bitmap into an array of AttrNumber values.
 *
 * This is used for extended statistics only, so all the attributes must be
 * user-defined. That means offsetting by FirstLowInvalidHeapAttributeNumber
 * is not necessary here (and when querying the bitmap).
 */
export function build_attnums_array(attrs: Bitmapset, nexprs: number, numattrs: Arr<number>): Arr<AttrNumber> {
  let i: number = 0;
  let j: number = 0;
  let attnums: Arr<AttrNumber> = null;
  const num: number = bms_num_members(attrs);
  if (numattrs) {
    numattrs[0] = num;
  }
  // build attnums from the bitmapset
  attnums = numbers(Int16Array, num);
  i = 0;
  j = -1;
  while ((j = bms_next_member(attrs, j)) >= 0) {
    const attnum: number = j - nexprs;
    // Make sure the bitmap contains only user-defined attributes. As
    // bitmaps can't contain negative values, this can be violated in two
    // ways. Firstly, the bitmap might contain 0 as a member, and secondly
    // the integer value might be larger than MaxAttrNumber.
    attnums[i++] = toInt16(attnum);
    // protect against overflows
  }
  return attnums;
}

/**
 * build_sorted_items
 *   build a sorted array of SortItem with values from rows
 *
 * Note: All the memory is allocated in a single chunk, so that the caller
 * can simply pfree the return value to release all of it.
 */
export function build_sorted_items(data: StatsBuildData, nitems: Arr<number>, mss: MultiSortSupportData, numattrs: number, attnums: Arr<AttrNumber>): SortItem {
  let $tmp: Ptr;
  let i: number = 0;
  let j: number = 0;
  let nrows: number = 0;
  const nvalues: number = data.numrows * numattrs;
  let len: number = 0;
  let items: SortItem = null;
  let values: Arr<Datum> = null;
  let isnull: Arr<boolean> = null;
  let ptr$: Mem = null, ptr = 0;
  let typlen: Arr<number> = null;
  // Compute the total amount of memory we need (both items and values).
  len = alignDown(data.numrows * SortItem.$size + 7, 8) + nvalues * 9;
  // Allocate the memory and split it into the pieces.
  ptr$ = memOf($tmp = palloc0(len)), ptr = offOf($tmp);
  // items to sort
  items = asObj(SortItem, ptrTo(ptr$, ptr));
  // MAXALIGN ensures that the following Datums are suitably aligned
  ptr += alignDown(data.numrows * SortItem.$size + 7, 8);
  // values and null flags
  values = arrAt(ptrTo(ptr$, ptr), "datum");
  ptr += nvalues * 8;
  isnull = arrAt(ptrTo(ptr$, ptr), "bool");
  ptr += nvalues * 1;
  // make sure we consumed the whole buffer exactly
  // fix the pointers to Datum and bool arrays
  nrows = 0;
  for (i = 0; i < data.numrows; i++) {
    SortItem.at(items, nrows).values = subArr(values, nrows * numattrs);
    SortItem.at(items, nrows).isnull = subArr(isnull, nrows * numattrs);
    nrows++;
  }
  // build a local cache of typlen for all attributes
  typlen = numbers(Int32Array, data.nattnums);
  for (i = 0; i < data.nattnums; i++) {
    typlen[i] = get_typlen(data.stats[i].attrtypid);
  }
  nrows = 0;
  for (i = 0; i < data.numrows; i++) {
    let toowide: boolean = false;
    // load the values/null flags from sample rows
    for (j = 0; j < numattrs; j++) {
      let value: Datum = 0;
      let isnull: boolean = false;
      let attlen: number = 0;
      const attnum: AttrNumber = attnums[j];
      let idx: number = 0;
      // match attnum to the pre-calculated data
      for (idx = 0; idx < data.nattnums; idx++) {
        if (attnum === data.attnums[idx]) {
          break;
        }
      }
      value = data.values[idx][i];
      isnull = data.nulls[idx][i];
      attlen = typlen[idx];
      // If this is a varlena value, check if it's too wide and if yes
      // then skip the whole item. Otherwise detoast the value.
      //
      // XXX It may happen that we've already detoasted some preceding
      // values for the current item. We don't bother to cleanup those
      // on the assumption that those are small (below WIDTH_THRESHOLD)
      // and will be discarded at the end of analyze.
      if (!isnull && attlen === -1) {
        if (toast_raw_datum_size(value) > WIDTH_THRESHOLD) {
          toowide = true;
          break;
        }
        value = pg_detoast_datum(DatumGetPointer(value)) ?? 0;
      }
      SortItem.at(items, nrows).values[j] = value;
      SortItem.at(items, nrows).isnull[j] = isnull;
    }
    if (toowide) {
      continue;
    }
    nrows++;
  }
  // store the actual number of items (ignoring the too-wide ones)
  nitems[0] = nrows;
  // all items were too wide
  if (nrows === 0) {
    // everything is allocated as a single chunk
    pfree(items);
    return null;
  }
  // do the sort, using the multi-sort
  qsort_interruptible(items, nrows, SortItem.$size, multi_sort_compare, mss);
  return items;
}

/**
 * has_stats_of_kind
 *   Check whether the list contains statistic of a given kind
 */
export function has_stats_of_kind(stats: List, requiredkind: number): boolean {
  let l: ListCell = null;
  for (let l__state = { l: stats, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const stat: StatisticExtInfo = l.ptr_value;
    if (stat.kind === requiredkind) {
      return true;
    }
  }
  return false;
}

/**
 * stat_find_expression
 *   Search for an expression in statistics object's list of expressions.
 *
 * Returns the index of the expression in the statistics object's list of
 * expressions, or -1 if not found.
 */
export function stat_find_expression(stat: StatisticExtInfo, expr: Node): number {
  let lc: ListCell = null;
  let idx: number = 0;
  idx = 0;
  for (let lc__state = { l: stat.exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const stat_expr: Node = lc.ptr_value;
    if (equal(stat_expr, expr)) {
      return idx;
    }
    idx++;
  }
  // Expression not found
  return -1;
}

/**
 * stat_covers_expressions
 *     Test whether a statistics object covers all expressions in a list.
 *
 * Returns true if all expressions are covered.  If expr_idxs is non-NULL, it
 * is populated with the indexes of the expressions found.
 */
export function stat_covers_expressions(stat: StatisticExtInfo, exprs: List, expr_idxs: Arr<Bitmapset>): boolean {
  let lc: ListCell = null;
  for (let lc__state = { l: exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const expr: Node = lc.ptr_value;
    let expr_idx: number = 0;
    expr_idx = stat_find_expression(stat, expr);
    if (expr_idx === -1) {
      return false;
    }
    if (expr_idxs !== null) {
      expr_idxs[0] = bms_add_member(expr_idxs[0], expr_idx);
    }
  }
  // If we reach here, all expressions are covered
  return true;
}

/**
 * choose_best_statistics
 *   Look for and return statistics with the specified 'requiredkind' which
 *   have keys that match at least two of the given attnums.  Return NULL if
 *   there's no match.
 *
 * The current selection criteria is very simple - we choose the statistics
 * object referencing the most attributes in covered (and still unestimated
 * clauses), breaking ties in favor of objects with fewer keys overall.
 *
 * The clause_attnums is an array of bitmaps, storing attnums for individual
 * clauses. A NULL element means the clause is either incompatible or already
 * estimated.
 *
 * XXX If multiple statistics objects tie on both criteria, then which object
 * is chosen depends on the order that they appear in the stats list. Perhaps
 * further tiebreakers are needed.
 */
export function choose_best_statistics(stats: List, requiredkind: number, inh: boolean, clause_attnums: Arr<Bitmapset>, clause_exprs: Arr<List>, nclauses: number): StatisticExtInfo {
  let lc: ListCell = null;
  let best_match: StatisticExtInfo = null;
  let best_num_matched: number = 2; // goal #1: maximize
  let best_match_keys: number = STATS_MAX_DIMENSIONS + 1; // goal #2: minimize
  for (let lc__state = { l: stats, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let i: number = 0;
    const info: StatisticExtInfo = lc.ptr_value;
    let matched_attnums: Bitmapset = null;
    let matched_exprs: Bitmapset = null;
    let num_matched: number = 0;
    let numkeys: number = 0;
    // skip statistics that are not of the correct type
    if (info.kind !== requiredkind) {
      continue;
    }
    // skip statistics with mismatching inheritance flag
    if (info.inherit !== inh) {
      continue;
    }
    // Collect attributes and expressions in remaining (unestimated)
    // clauses fully covered by this statistic object.
    //
    // We know already estimated clauses have both clause_attnums and
    // clause_exprs set to NULL. We leave the pointers NULL if already
    // estimated, or we reset them to NULL after estimating the clause.
    for (i = 0; i < nclauses; i++) {
      const expr_idxs = [null] as Arr<Bitmapset>;
      // ignore incompatible/estimated clauses
      if (clause_attnums[i] === null && clause_exprs[i] === null) {
        continue;
      }
      // ignore clauses that are not covered by this object
      if (!bms_is_subset(clause_attnums[i], info.keys) || !stat_covers_expressions(info, clause_exprs[i], expr_idxs)) {
        continue;
      }
      // record attnums and indexes of expressions covered
      matched_attnums = bms_add_members(matched_attnums, clause_attnums[i]);
      matched_exprs = bms_add_members(matched_exprs, expr_idxs[0]);
    }
    num_matched = bms_num_members(matched_attnums) + bms_num_members(matched_exprs);
    bms_free(matched_attnums);
    bms_free(matched_exprs);
    // save the actual number of keys in the stats so that we can choose
    // the narrowest stats with the most matching keys.
    numkeys = bms_num_members(info.keys) + list_length(info.exprs);
    // Use this object when it increases the number of matched attributes
    // and expressions or when it matches the same number of attributes
    // and expressions but these stats have fewer keys than any previous
    // match.
    if (num_matched > best_num_matched || num_matched === best_num_matched && numkeys < best_match_keys) {
      best_match = info;
      best_num_matched = num_matched;
      best_match_keys = numkeys;
    }
  }
  return best_match;
}

/**
 * statext_is_compatible_clause_internal
 *   Determines if the clause is compatible with MCV lists.
 *
 * To be compatible, the given clause must be a combination of supported
 * clauses built from Vars or sub-expressions (where a sub-expression is
 * something that exactly matches an expression found in statistics objects).
 * This function recursively examines the clause and extracts any
 * sub-expressions that will need to be matched against statistics.
 *
 * Currently, we only support the following types of clauses:
 *
 * (a) OpExprs of the form (Var/Expr op Const), or (Const op Var/Expr), where
 * the op is one of ("=", "<", ">", ">=", "<=")
 *
 * (b) (Var/Expr IS [NOT] NULL)
 *
 * (c) combinations using AND/OR/NOT
 *
 * (d) ScalarArrayOpExprs of the form (Var/Expr op ANY (Const)) or
 * (Var/Expr op ALL (Const))
 *
 * In the future, the range of supported clauses may be expanded to more
 * complex cases, for example (Var op Var).
 *
 * Arguments:
 * clause: (sub)clause to be inspected (bare clause, not a RestrictInfo)
 * relid: rel that all Vars in clause must belong to
 * *attnums: input/output parameter collecting attribute numbers of all
 *   mentioned Vars.  Note that we do not offset the attribute numbers,
 *   so we can't cope with system columns.
 * *exprs: input/output parameter collecting primitive subclauses within
 *   the clause tree
 * *leakproof: input/output parameter recording the leakproofness of the
 *   clause tree.  This should be true initially, and will be set to false
 *   if any operator function used in an OpExpr is not leakproof.
 *
 * Returns false if there is something we definitively can't handle.
 * On true return, we can proceed to match the *exprs against statistics.
 */
export function statext_is_compatible_clause_internal(root: PlannerInfo, clause: Node, relid: Index, attnums: Arr<Bitmapset>, exprs: Arr<List>, leakproof: Arr<boolean>): boolean {
  // Look inside any binary-compatible relabeling (as in examine_variable)
  if (clause.type === T_RelabelType) {
    clause = (clause as any as RelabelType).arg as any as Node;
  }
  // plain Var references (boolean Vars or recursive checks)
  if (clause.type === T_Var) {
    const var_: Var = clause as any as Var;
    // Ensure var is from the correct relation
    if (var_.varno >>> 0 !== relid) {
      return false;
    }
    // we also better ensure the Var is from the current level
    if (var_.varlevelsup > 0) {
      return false;
    }
    // Also reject system attributes and whole-row Vars (we don't allow
    // stats on those).
    if (!(var_.varattno > 0)) {
      return false;
    }
    // OK, record the attnum for later permissions checks.
    attnums[0] = bms_add_member(attnums[0], var_.varattno);
    return true;
  }
  // (Var/Expr op Const) or (Const op Var/Expr)
  if (is_opclause(clause)) {
    const expr: OpExpr = clause as any as OpExpr;
    const clause_expr = [null] as Arr<Node>;
    // Only expressions with two arguments are considered compatible.
    if (list_length(expr.args) !== 2) {
      return false;
    }
    // Check if the expression has the right shape
    if (!examine_opclause_args(expr.args, clause_expr, null, null)) {
      return false;
    }
    // If it's not one of the supported operators ("=", "<", ">", etc.),
    // just ignore the clause, as it's not compatible with MCV lists.
    //
    // This uses the function for estimating selectivity, not the operator
    // directly (a bit awkward, but well ...).
    switch (get_oprrest(expr.opno)) {
      case F_EQSEL:
      case F_NEQSEL:
      case F_SCALARLTSEL:
      case F_SCALARLESEL:
      case F_SCALARGTSEL:
      case F_SCALARGESEL:
        // supported, will continue with inspection of the Var/Expr
        break;
      default:
        // other estimators are considered unknown/unsupported
        return false;
    }
    // Check if the operator is leakproof
    if (leakproof[0]) {
      leakproof[0] = get_func_leakproof(get_opcode(expr.opno));
    }
    // Check (Var op Const) or (Const op Var) clauses by recursing.
    if (clause_expr[0].type === T_Var) {
      return statext_is_compatible_clause_internal(root, clause_expr[0], relid, attnums, exprs, leakproof);
    }
    // Otherwise we have (Expr op Const) or (Const op Expr).
    exprs[0] = lappend(exprs[0], clause_expr[0]);
    return true;
  }
  // Var/Expr IN Array
  if (clause.type === T_ScalarArrayOpExpr) {
    const expr: ScalarArrayOpExpr = clause as any as ScalarArrayOpExpr;
    const clause_expr = [null] as Arr<Node>;
    const expronleft = [false];
    // Only expressions with two arguments are considered compatible.
    if (list_length(expr.args) !== 2) {
      return false;
    }
    // Check if the expression has the right shape (one Var, one Const)
    if (!examine_opclause_args(expr.args, clause_expr, null, expronleft)) {
      return false;
    }
    // We only support Var on left, Const on right
    if (!expronleft[0]) {
      return false;
    }
    // If it's not one of the supported operators ("=", "<", ">", etc.),
    // just ignore the clause, as it's not compatible with MCV lists.
    //
    // This uses the function for estimating selectivity, not the operator
    // directly (a bit awkward, but well ...).
    switch (get_oprrest(expr.opno)) {
      case F_EQSEL:
      case F_NEQSEL:
      case F_SCALARLTSEL:
      case F_SCALARLESEL:
      case F_SCALARGTSEL:
      case F_SCALARGESEL:
        // supported, will continue with inspection of the Var/Expr
        break;
      default:
        // other estimators are considered unknown/unsupported
        return false;
    }
    // Check if the operator is leakproof
    if (leakproof[0]) {
      leakproof[0] = get_func_leakproof(get_opcode(expr.opno));
    }
    // Check Var IN Array clauses by recursing.
    if (clause_expr[0].type === T_Var) {
      return statext_is_compatible_clause_internal(root, clause_expr[0], relid, attnums, exprs, leakproof);
    }
    // Otherwise we have Expr IN Array.
    exprs[0] = lappend(exprs[0], clause_expr[0]);
    return true;
  }
  // AND/OR/NOT clause
  if (is_andclause(clause) || is_orclause(clause) || is_notclause(clause)) {
    // AND/OR/NOT-clauses are supported if all sub-clauses are supported
    //
    // Perhaps we could improve this by handling mixed cases, when some of
    // the clauses are supported and some are not. Selectivity for the
    // supported subclauses would be computed using extended statistics,
    // and the remaining clauses would be estimated using the traditional
    // algorithm (product of selectivities).
    //
    // It however seems overly complex, and in a way we already do that
    // because if we reject the whole clause as unsupported here, it will
    // be eventually passed to clauselist_selectivity() which does exactly
    // this (split into supported/unsupported clauses etc).
    const expr: BoolExpr = clause as any as BoolExpr;
    let lc: ListCell = null;
    for (let lc__state = { l: expr.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      // If we find an incompatible clause in the arguments, treat the
      // whole clause as incompatible.
      if (!statext_is_compatible_clause_internal(root, lc.ptr_value, relid, attnums, exprs, leakproof)) {
        return false;
      }
    }
    return true;
  }
  // Var/Expr IS NULL
  if (clause.type === T_NullTest) {
    const nt: NullTest = clause as any as NullTest;
    // Check Var IS NULL clauses by recursing.
    if ((nt.arg as any as Node).type === T_Var) {
      return statext_is_compatible_clause_internal(root, nt.arg as any as Node, relid, attnums, exprs, leakproof);
    }
    // Otherwise we have Expr IS NULL.
    exprs[0] = lappend(exprs[0], nt.arg);
    return true;
  }
  // Treat any other expressions as bare expressions to be matched against
  // expressions in statistics objects.
  exprs[0] = lappend(exprs[0], clause);
  return true;
}

/**
 * statext_is_compatible_clause
 *   Determines if the clause is compatible with MCV lists.
 *
 * See statext_is_compatible_clause_internal, above, for the basic rules.
 * This layer deals with RestrictInfo superstructure and applies permissions
 * checks to verify that it's okay to examine all mentioned Vars.
 *
 * Arguments:
 * clause: clause to be inspected (in RestrictInfo form)
 * relid: rel that all Vars in clause must belong to
 * *attnums: input/output parameter collecting attribute numbers of all
 *   mentioned Vars.  Note that we do not offset the attribute numbers,
 *   so we can't cope with system columns.
 * *exprs: input/output parameter collecting primitive subclauses within
 *   the clause tree
 *
 * Returns false if there is something we definitively can't handle.
 * On true return, we can proceed to match the *exprs against statistics.
 */
export function statext_is_compatible_clause(root: PlannerInfo, clause: Node, relid: Index, attnums: Arr<Bitmapset>, exprs: Arr<List>): boolean {
  let rinfo: RestrictInfo = null;
  const clause_relid = [0];
  const leakproof = [false];
  // Special-case handling for bare BoolExpr AND clauses, because the
  // restrictinfo machinery doesn't build RestrictInfos on top of AND
  // clauses.
  if (is_andclause(clause)) {
    const expr: BoolExpr = clause as any as BoolExpr;
    let lc: ListCell = null;
    // Check that each sub-clause is compatible.  We expect these to be
    // RestrictInfos.
    for (let lc__state = { l: expr.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      if (!statext_is_compatible_clause(root, lc.ptr_value, relid, attnums, exprs)) {
        return false;
      }
    }
    return true;
  }
  // Otherwise it must be a RestrictInfo.
  if (clause.type !== T_RestrictInfo) {
    return false;
  }
  rinfo = clause as any as RestrictInfo;
  // Pseudoconstants are not really interesting here.
  if (rinfo.pseudoconstant) {
    return false;
  }
  // Clauses referencing other varnos are incompatible.
  if (!bms_get_singleton_member(rinfo.clause_relids, clause_relid) || clause_relid[0] >>> 0 !== relid) {
    return false;
  }
  // Check the clause, determine what attributes it references, and whether
  // it includes any non-leakproof operators.
  leakproof[0] = true;
  if (!statext_is_compatible_clause_internal(root, rinfo.clause as any as Node, relid, attnums, exprs, leakproof)) {
    return false;
  }
  // If the clause includes any non-leakproof operators, check that the user
  // has permission to read all required attributes, otherwise the operators
  // might reveal values from the MCV list that the user doesn't have
  // permission to see.  We require all rows to be selectable --- there must
  // be no securityQuals from security barrier views or RLS policies.  See
  // similar code in examine_variable(), examine_simple_variable(), and
  // statistic_proc_security_check().
  //
  // Note that for an inheritance child, the permission checks are performed
  // on the inheritance root parent, and whole-table select privilege on the
  // parent doesn't guarantee that the user could read all columns of the
  // child. Therefore we must check all referenced columns.
  if (!leakproof[0]) {
    const clause_attnums = [null] as Arr<Bitmapset>;
    let attnum: number = -1;
    // We have to check per-column privileges.  *attnums has the attnums
    // for individual Vars we saw, but there may also be Vars within
    // subexpressions in *exprs.  We can use pull_varattnos() to extract
    // those, but there's an impedance mismatch: attnums returned by
    // pull_varattnos() are offset by FirstLowInvalidHeapAttributeNumber,
    // while attnums within *attnums aren't.  Convert *attnums to the
    // offset style so we can combine the results.
    while ((attnum = bms_next_member(attnums[0], attnum)) >= 0) {
      clause_attnums[0] = bms_add_member(clause_attnums[0], attnum - FirstLowInvalidHeapAttributeNumber);
    }
    // Now merge attnums from *exprs into clause_attnums
    if (exprs[0] !== null) {
      pull_varattnos(exprs[0] as any as Node, relid, clause_attnums);
    }
    // Must have permission to read all rows from these columns
    if (!all_rows_selectable(root, relid, clause_attnums[0])) {
      return false;
    }
  }
  // If we reach here, the clause is OK
  return true;
}

/**
 * statext_mcv_clauselist_selectivity
 *   Estimate clauses using the best multi-column statistics.
 *
 * Applies available extended (multi-column) statistics on a table. There may
 * be multiple applicable statistics (with respect to the clauses), in which
 * case we use greedy approach. In each round we select the best statistic on
 * a table (measured by the number of attributes extracted from the clauses
 * and covered by it), and compute the selectivity for the supplied clauses.
 * We repeat this process with the remaining clauses (if any), until none of
 * the available statistics can be used.
 *
 * One of the main challenges with using MCV lists is how to extrapolate the
 * estimate to the data not covered by the MCV list. To do that, we compute
 * not only the "MCV selectivity" (selectivities for MCV items matching the
 * supplied clauses), but also the following related selectivities:
 *
 * - simple selectivity:  Computed without extended statistics, i.e. as if the
 * columns/clauses were independent.
 *
 * - base selectivity:  Similar to simple selectivity, but is computed using
 * the extended statistic by adding up the base frequencies (that we compute
 * and store for each MCV item) of matching MCV items.
 *
 * - total selectivity: Selectivity covered by the whole MCV list.
 *
 * These are passed to mcv_combine_selectivities() which combines them to
 * produce a selectivity estimate that makes use of both per-column statistics
 * and the multi-column MCV statistics.
 *
 * 'estimatedclauses' is an input/output parameter.  We set bits for the
 * 0-based 'clauses' indexes we estimate for and also skip clause items that
 * already have a bit set.
 */
export function statext_mcv_clauselist_selectivity(root: PlannerInfo, clauses: List, varRelid: number, jointype: JoinType, sjinfo: SpecialJoinInfo, rel: RelOptInfo, estimatedclauses: Arr<Bitmapset>, is_or: boolean): Selectivity {
  let l: ListCell = null;
  let list_attnums: Arr<Bitmapset> = null; // attnums extracted from the clause
  let list_exprs: Arr<List> = null; // expressions matched to any statistic
  let listidx: number = 0;
  let sel: Selectivity = is_or ? 0 : 1;
  const rte: RangeTblEntry = root.simple_rte_array ? root.simple_rte_array[rel.relid] : list_nth(root.parse.rtable, (rel.relid - 1) >>> 0 | 0);
  // check if there's any stats that might be useful for us.
  if (!has_stats_of_kind(rel.statlist, STATS_EXT_MCV)) {
    return sel;
  }
  list_attnums = newArray(list_length(clauses), null);
  // expressions extracted from complex expressions
  list_exprs = newArray(list_length(clauses), null);
  // Pre-process the clauses list to extract the attnums and expressions
  // seen in each item.  We need to determine if there are any clauses which
  // will be useful for selectivity estimations with extended stats.  Along
  // the way we'll record all of the attnums and expressions for each clause
  // in lists which we'll reference later so we don't need to repeat the
  // same work again.
  //
  // We also skip clauses that we already estimated using different types of
  // statistics (we treat them as incompatible).
  listidx = 0;
  for (let l__state = { l: clauses, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const clause: Node = l.ptr_value;
    const attnums = [null] as Arr<Bitmapset>;
    const exprs = [null] as Arr<List>;
    if (!bms_is_member(listidx, estimatedclauses[0]) && statext_is_compatible_clause(root, clause, rel.relid, attnums, exprs)) {
      list_attnums[listidx] = attnums[0];
      list_exprs[listidx] = exprs[0];
    } else {
      list_attnums[listidx] = null;
      list_exprs[listidx] = null;
    }
    listidx++;
  }
  // apply as many extended statistics as possible
  while (true) {
    let stat: StatisticExtInfo = null;
    let stat_clauses: List = null;
    let simple_clauses: Bitmapset = null;
    // find the best suited statistics object for these attnums
    stat = choose_best_statistics(rel.statlist, STATS_EXT_MCV, rte.inh, list_attnums, list_exprs, list_length(clauses));
    // if no (additional) matching stats could be found then we've nothing
    // to do
    if (stat === null) {
      break;
    }
    // Ensure choose_best_statistics produced an expected stats type.
    // now filter the clauses to be estimated using the selected MCV
    stat_clauses = null;
    // record which clauses are simple (single column or expression)
    simple_clauses = null;
    listidx = -1;
    for (let l__state = { l: clauses, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      // Increment the index before we decide if to skip the clause.
      listidx++;
      // Ignore clauses from which we did not extract any attnums or
      // expressions (this needs to be consistent with what we do in
      // choose_best_statistics).
      //
      // This also eliminates already estimated clauses - both those
      // estimated before and during applying extended statistics.
      //
      // XXX This check is needed because both bms_is_subset and
      // stat_covers_expressions return true for empty attnums and
      // expressions.
      if (list_attnums[listidx] === null && list_exprs[listidx] === null) {
        continue;
      }
      // The clause was not estimated yet, and we've extracted either
      // attnums or expressions from it. Ignore it if it's not fully
      // covered by the chosen statistics object.
      //
      // We need to check both attributes and expressions, and reject if
      // either is not covered.
      if (!bms_is_subset(list_attnums[listidx], stat.keys) || !stat_covers_expressions(stat, list_exprs[listidx], null)) {
        continue;
      }
      // Now we know the clause is compatible (we have either attnums or
      // expressions extracted from it), and was not estimated yet.
      // record simple clauses (single column or expression)
      if (list_attnums[listidx] === null && list_length(list_exprs[listidx]) === 1 || list_exprs[listidx] === null && bms_membership(list_attnums[listidx]) === BMS_SINGLETON) {
        simple_clauses = bms_add_member(simple_clauses, list_length(stat_clauses));
      }
      // add clause to list and mark it as estimated
      stat_clauses = lappend(stat_clauses, l.ptr_value);
      estimatedclauses[0] = bms_add_member(estimatedclauses[0], listidx);
      // Reset the pointers, so that choose_best_statistics knows this
      // clause was estimated and does not consider it again.
      bms_free(list_attnums[listidx]);
      list_attnums[listidx] = null;
      list_free(list_exprs[listidx]);
      list_exprs[listidx] = null;
    }
    if (is_or) {
      const or_matches = [null] as Arr<Arr<boolean>>;
      let simple_or_sel: Selectivity = 0;
      let stat_sel: Selectivity = 0;
      let mcv_list: MCVList = null;
      // Load the MCV list stored in the statistics object
      mcv_list = statext_mcv_load(stat.statOid, rte.inh);
      // Compute the selectivity of the ORed list of clauses covered by
      // this statistics object by estimating each in turn and combining
      // them using the formula P(A OR B) = P(A) + P(B) - P(A AND B).
      // This allows us to use the multivariate MCV stats to better
      // estimate the individual terms and their overlap.
      //
      // Each time we iterate this formula, the clause "A" above is
      // equal to all the clauses processed so far, combined with "OR".
      listidx = 0;
      for (let l__state = { l: stat_clauses, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        const clause: Node = l.ptr_value;
        let simple_sel: Selectivity = 0;
        let overlap_simple_sel: Selectivity = 0;
        let mcv_sel: Selectivity = 0;
        const mcv_basesel = [0];
        const overlap_mcvsel = [0];
        const overlap_basesel = [0];
        const mcv_totalsel = [0];
        let clause_sel: Selectivity = 0;
        let overlap_sel: Selectivity = 0;
        // "Simple" selectivity of the next clause and its overlap
        // with any of the previous clauses.  These are our initial
        // estimates of P(B) and P(A AND B), assuming independence of
        // columns/clauses.
        simple_sel = clause_selectivity_ext(root, clause, varRelid, jointype, sjinfo, false);
        overlap_simple_sel = simple_or_sel * simple_sel;
        // New "simple" selectivity of all clauses seen so far,
        // assuming independence.
        simple_or_sel += simple_sel - overlap_simple_sel;
        if (simple_or_sel < 0) {
          simple_or_sel = 0;
        } else if (simple_or_sel > 1) {
          simple_or_sel = 1;
        }
        // Multi-column estimate of this clause using MCV statistics,
        // along with base and total selectivities, and corresponding
        // selectivities for the overlap term P(A AND B).
        mcv_sel = mcv_clause_selectivity_or(root, stat, mcv_list, clause, or_matches, mcv_basesel, overlap_mcvsel, overlap_basesel, mcv_totalsel);
        // Combine the simple and multi-column estimates.
        //
        // If this clause is a simple single-column clause, then we
        // just use the simple selectivity estimate for it, since the
        // multi-column statistics are unlikely to improve on that
        // (and in fact could make it worse).  For the overlap, we
        // always make use of the multi-column statistics.
        if (bms_is_member(listidx, simple_clauses)) {
          clause_sel = simple_sel;
        } else {
          clause_sel = mcv_combine_selectivities(simple_sel, mcv_sel, mcv_basesel[0], mcv_totalsel[0]);
        }
        overlap_sel = mcv_combine_selectivities(overlap_simple_sel, overlap_mcvsel[0], overlap_basesel[0], mcv_totalsel[0]);
        // Factor these into the result for this statistics object
        stat_sel += clause_sel - overlap_sel;
        if (stat_sel < 0) {
          stat_sel = 0;
        } else if (stat_sel > 1) {
          stat_sel = 1;
        }
        listidx++;
      }
      // Factor the result for this statistics object into the overall
      // result.  We treat the results from each separate statistics
      // object as independent of one another.
      sel = sel + stat_sel - sel * stat_sel;
    } else {
      // Implicitly-ANDed list of clauses
      let simple_sel: Selectivity = 0;
      let mcv_sel: Selectivity = 0;
      const mcv_basesel = [0];
      const mcv_totalsel = [0];
      let stat_sel: Selectivity = 0;
      // "Simple" selectivity, i.e. without any extended statistics,
      // essentially assuming independence of the columns/clauses.
      simple_sel = clauselist_selectivity_ext(root, stat_clauses, varRelid, jointype, sjinfo, false);
      // Multi-column estimate using MCV statistics, along with base and
      // total selectivities.
      mcv_sel = mcv_clauselist_selectivity(root, stat, stat_clauses, varRelid, jointype, sjinfo, rel, mcv_basesel, mcv_totalsel);
      // Combine the simple and multi-column estimates.
      stat_sel = mcv_combine_selectivities(simple_sel, mcv_sel, mcv_basesel[0], mcv_totalsel[0]);
      // Factor this into the overall result
      sel *= stat_sel;
    }
  }
  return sel;
}

/**
 * statext_clauselist_selectivity
 *   Estimate clauses using the best multi-column statistics.
 */
export function statext_clauselist_selectivity(root: PlannerInfo, clauses: List, varRelid: number, jointype: JoinType, sjinfo: SpecialJoinInfo, rel: RelOptInfo, estimatedclauses: Arr<Bitmapset>, is_or: boolean): Selectivity {
  let sel: Selectivity = 0;
  // First, try estimating clauses using a multivariate MCV list.
  sel = statext_mcv_clauselist_selectivity(root, clauses, varRelid, jointype, sjinfo, rel, estimatedclauses, is_or);
  // Functional dependencies only work for clauses connected by AND, so for
  // OR clauses we're done.
  if (is_or) {
    return sel;
  }
  // Then, apply functional dependencies on the remaining clauses by calling
  // dependencies_clauselist_selectivity.  Pass 'estimatedclauses' so the
  // function can properly skip clauses already estimated above.
  //
  // The reasoning for applying dependencies last is that the more complex
  // stats can track more complex correlations between the attributes, and
  // so may be considered more reliable.
  //
  // For example, MCV list can give us an exact selectivity for values in
  // two columns, while functional dependencies can only provide information
  // about the overall strength of the dependency.
  sel *= dependencies_clauselist_selectivity(root, clauses, varRelid, jointype, sjinfo, rel, estimatedclauses);
  return sel;
}

/**
 * examine_opclause_args
 *   Split an operator expression's arguments into Expr and Const parts.
 *
 * Attempts to match the arguments to either (Expr op Const) or (Const op
 * Expr), possibly with a RelabelType on top. When the expression matches this
 * form, returns true, otherwise returns false.
 *
 * Optionally returns pointers to the extracted Expr/Const nodes, when passed
 * non-null pointers (exprp, cstp and expronleftp). The expronleftp flag
 * specifies on which side of the operator we found the expression node.
 */
export function examine_opclause_args(args: List, exprp: Arr<Node>, cstp: Arr<Const>, expronleftp: Arr<boolean>): boolean {
  let expr: Node = null;
  let cst: Const = null;
  let expronleft: boolean = false;
  let leftop: Node = null;
  let rightop: Node = null;
  // enforced by statext_is_compatible_clause_internal
  leftop = list_nth_cell(args, 0).ptr_value;
  rightop = list_nth_cell(args, 1).ptr_value;
  // strip RelabelType from either side of the expression
  if (leftop.type === T_RelabelType) {
    leftop = (leftop as any as RelabelType).arg as any as Node;
  }
  if (rightop.type === T_RelabelType) {
    rightop = (rightop as any as RelabelType).arg as any as Node;
  }
  if (rightop.type === T_Const) {
    expr = leftop;
    cst = rightop as any as Const;
    expronleft = true;
  } else if (leftop.type === T_Const) {
    expr = rightop;
    cst = leftop as any as Const;
    expronleft = false;
  } else {
    return false;
  }
  // return pointers to the extracted parts if requested
  if (exprp) {
    exprp[0] = expr;
  }
  if (cstp) {
    cstp[0] = cst;
  }
  if (expronleftp) {
    expronleftp[0] = expronleft;
  }
  return true;
}

/** Compute statistics about expressions of a relation. */
export function compute_expr_stats(onerel: RelationData, exprdata: AnlExprData, nexprs: number, rows: Arr<HeapTupleData>, numrows: number): void {
  let expr_context: MemoryContextData = null;
  let old_context: MemoryContextData = null;
  let ind: number = 0;
  let i: number = 0;
  expr_context = AllocSetContextCreateInternal(CurrentMemoryContext, $("Analyze Expression"), 0, 8192, 8388608);
  old_context = MemoryContextSwitchTo(expr_context);
  for (ind = 0; ind < nexprs; ind++) {
    const thisdata: AnlExprData = AnlExprData.at(exprdata, ind);
    const stats: VacAttrStats = thisdata.vacattrstat;
    const expr: Node = thisdata.expr;
    let slot: TupleTableSlot = null;
    let estate: EState = null;
    let econtext: ExprContext = null;
    let exprvals: Arr<Datum> = null;
    let exprnulls: Arr<boolean> = null;
    let exprstate: ExprState = null;
    let tcnt: number = 0;
    // Are we still in the main context?
    // Need an EState for evaluation of expressions.  Create it in the
    // per-expression context to be sure it gets cleaned up at the bottom
    // of the loop.
    estate = CreateExecutorState();
    econtext = estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate);
    // Set up expression evaluation state
    exprstate = ExecPrepareExpr(expr as any as Expr, estate);
    // Need a slot to hold the current heap tuple, too
    slot = MakeSingleTupleTableSlot(onerel.rd_att, TTSOpsHeapTuple);
    // Arrange for econtext's scan tuple to be the tuple under test
    econtext.ecxt_scantuple = slot;
    // Compute and save expression values
    exprvals = newArray<Datum>(numrows, 0);
    exprnulls = newArray(numrows, false);
    tcnt = 0;
    for (i = 0; i < numrows; i++) {
      let datum: Datum = 0;
      const isnull = [false];
      // Reset the per-tuple context each time, to reclaim any cruft
      // left behind by evaluating the statistics expressions.
      MemoryContextReset(econtext.ecxt_per_tuple_memory);
      // Set up for expression evaluation
      ExecStoreHeapTuple(rows[i], slot, false);
      // Evaluate the expression. We do this in the per-tuple context so
      // as not to leak memory, and then copy the result into the
      // context created at the beginning of this function.
      datum = ExecEvalExprSwitchContext(exprstate, estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate), isnull);
      if (isnull[0]) {
        exprvals[tcnt] = 0;
        exprnulls[tcnt] = true;
      } else {
        // Make sure we copy the data into the context.
        exprvals[tcnt] = datumCopy(datum, stats.attrtype.typbyval, stats.attrtype.typlen);
        exprnulls[tcnt] = false;
      }
      tcnt++;
    }
    // Now we can compute the statistics for the expression columns.
    //
    // XXX Unlike compute_index_stats we don't need to switch and reset
    // memory contexts here, because we're only computing stats for a
    // single expression (and not iterating over many indexes), so we just
    // do it in expr_context. Note that compute_stats copies the result
    // into stats->anl_context, so it does not disappear.
    if (tcnt > 0) {
      const aopt: AttributeOpts = get_attribute_options(onerel.rd_id, stats.tupattnum);
      stats.exprvals = exprvals;
      stats.exprnulls = exprnulls;
      stats.rowstride = 1;
      stats.compute_stats(stats, expr_fetch_func, tcnt, tcnt);
      // If the n_distinct option is specified, it overrides the above
      // computation.
      if (aopt !== null && aopt.n_distinct !== 0) {
        stats.stadistinct = Math.fround(aopt.n_distinct);
      }
    }
    // And clean up
    MemoryContextSwitchTo(expr_context);
    ExecDropSingleTupleTableSlot(slot);
    FreeExecutorState(estate);
    MemoryContextReset(expr_context);
  }
  MemoryContextSwitchTo(old_context);
  MemoryContextDelete(expr_context);
}

/**
 * Fetch function for analyzing statistics object expressions.
 *
 * We have not bothered to construct tuples from the data, instead the data
 * is just in Datum arrays.
 */
export function expr_fetch_func(stats: VacAttrStats, rownum: number, isNull: Arr<boolean>): Datum {
  let i: number = 0;
  // exprvals and exprnulls are already offset for proper column
  i = rownum * stats.rowstride;
  isNull[0] = stats.exprnulls[i];
  return stats.exprvals[i];
}

/**
 * Build analyze data for a list of expressions. As this is not tied
 * directly to a relation (table or index), we have to fake some of
 * the fields in examine_expression().
 */
export function build_expr_data(exprs: List, stattarget: number): AnlExprData {
  let idx: number = 0;
  const nexprs: number = list_length(exprs);
  let exprdata: AnlExprData = null;
  let lc: ListCell = null;
  exprdata = allocObjs(AnlExprData, nexprs);
  idx = 0;
  for (let lc__state = { l: exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const expr: Node = lc.ptr_value;
    const thisdata: AnlExprData = AnlExprData.at(exprdata, idx);
    thisdata.expr = expr;
    thisdata.vacattrstat = examine_expression(expr, stattarget);
    if (thisdata.vacattrstat === null) {
      pfree(exprdata);
      return null;
    }
    idx++;
  }
  return exprdata;
}

/** form an array of pg_statistic rows, one per expression */
export function serialize_expr_stats(exprdata: AnlExprData, nexprs: number): Datum {
  let exprno: number = 0;
  let typOid: Oid = 0;
  let sd: RelationData = null;
  let astate: ArrayBuildState = null;
  sd = table_open(StatisticRelationId, RowExclusiveLock);
  // lookup OID of composite type for pg_statistic
  typOid = get_rel_type_id(StatisticRelationId);
  if (typOid === 0) {
    throw ereport(21, $c, 2356, 'serialize_expr_stats')(errcode(151027844), errmsg("relation \"%s\" does not have a composite type", "pg_statistic"));
  }
  for (exprno = 0; exprno < nexprs; exprno++) {
    const stats: VacAttrStats = AnlExprData.at(exprdata, exprno).vacattrstat;
    let stup: HeapTupleData = null;
    if (!stats.stats_valid) {
      astate = accumArrayResult(astate, 0, true, typOid, CurrentMemoryContext);
      continue;
    }
    stup = build_statistic_tuple(InvalidOid, InvalidAttrNumber, false, stats, sd.rd_att, null);
    astate = accumArrayResult(astate, heap_copy_tuple_as_datum(stup, sd.rd_att), false, typOid, CurrentMemoryContext);
  }
  table_close(sd, RowExclusiveLock);
  return makeArrayResult(astate, CurrentMemoryContext);
}

/**
 * Loads pg_statistic record from expression statistics for expression
 * identified by the supplied index.
 *
 * Returns the pg_statistic record found, or NULL if there is no statistics
 * data to use.
 */
export function statext_expressions_load(stxoid: Oid, inh: boolean, idx: number): HeapTupleData {
  const isnull = [false];
  let value: Datum = 0;
  let htup: HeapTupleData = null;
  let eah: ExpandedArrayHeader = null;
  let td: HeapTupleHeaderData = null;
  let tup: HeapTupleData = null;
  htup = SearchSysCache2(STATEXTDATASTXOID, ObjectIdGetDatum(stxoid), BoolGetDatum(inh));
  if (htup === null) {
    throw elog(21, $c, 2413, 'statext_expressions_load')("cache lookup failed for statistics object %u", stxoid);
  }
  value = SysCacheGetAttr(STATEXTDATASTXOID, htup, Anum_pg_statistic_ext_data_stxdexpr, isnull);
  if (isnull[0]) {
    throw elog(21, $c, 2418, 'statext_expressions_load')("requested statistics kind \"%c\" is not yet built for statistics object %u", 101 /* 'e' */, stxoid);
  }
  eah = DatumGetExpandedArray(value);
  deconstruct_expanded_array(eah);
  if (eah.dnulls !== null && eah.dnulls[idx]) {
    // No data found for this expression, give up.
    ReleaseSysCache(htup);
    return null;
  }
  td = DatumGetHeapTupleHeader(eah.dvalues[idx]);
  const tmptup = new HeapTupleData();
  // Build a temporary HeapTuple control structure
  tmptup.t_len = HeapTupleHeaderGetDatumLength(td);
  ItemPointerSetInvalid(tmptup.t_self);
  tmptup.t_tableOid = InvalidOid;
  tmptup.t_data = td;
  tup = heap_copytuple(tmptup);
  ReleaseSysCache(htup);
  return tup;
}

/**
 * Evaluate the expressions, so that we can use the results to build
 * all the requested statistics types. This matters especially for
 * expensive expressions, of course.
 *
 * Returns NULL if an expression cannot be analyzed.
 */
export function make_build_data(rel: RelationData, stat: StatExtEntry, numrows: number, rows: Arr<HeapTupleData>, stats: Arr<VacAttrStats>, stattarget: number): StatsBuildData {
  let $tmp: Ptr;
  // evaluated expressions
  let result: StatsBuildData = null;
  let ptr$: Mem = null, ptr = 0;
  let len: number = 0;
  let i: number = 0;
  let k: number = 0;
  let idx: number = 0;
  let slot: TupleTableSlot = null;
  let estate: EState = null;
  let econtext: ExprContext = null;
  let exprstates: List = null;
  const nkeys: number = bms_num_members(stat.columns) + list_length(stat.exprs);
  let lc: ListCell = null;
  // allocate everything as a single chunk, so we can free it easily
  len = 40;
  len += alignDown(2 * nkeys + 7, 8); // attnums
  len += alignDown(8 * nkeys + 7, 8); // stats
  // values
  len += alignDown(8 * nkeys + 7, 8);
  len += nkeys * alignDown(8 * numrows + 7, 8);
  // nulls
  len += alignDown(8 * nkeys + 7, 8);
  len += nkeys * alignDown(1 * numrows + 7, 8);
  ptr$ = memOf($tmp = palloc(len)), ptr = offOf($tmp);
  // set the pointers
  result = asObj(StatsBuildData, ptrTo(ptr$, ptr));
  ptr += 40;
  // attnums
  result.attnums = arrAt(ptrTo(ptr$, ptr), "i16");
  ptr += alignDown(2 * nkeys + 7, 8);
  // stats
  result.stats = arrAt(ptrTo(ptr$, ptr), "ptr");
  ptr += alignDown(8 * nkeys + 7, 8);
  // values
  result.values = arrAt(ptrTo(ptr$, ptr), "ptr");
  ptr += alignDown(8 * nkeys + 7, 8);
  // nulls
  result.nulls = arrAt(ptrTo(ptr$, ptr), "ptr");
  ptr += alignDown(8 * nkeys + 7, 8);
  for (i = 0; i < nkeys; i++) {
    result.values[i] = arrAt(ptrTo(ptr$, ptr), "datum");
    ptr += alignDown(8 * numrows + 7, 8);
    result.nulls[i] = arrAt(ptrTo(ptr$, ptr), "bool");
    ptr += alignDown(1 * numrows + 7, 8);
  }
  // we have it allocated, so let's fill the values
  result.nattnums = nkeys;
  result.numrows = numrows;
  // fill the attribute info - first attributes, then expressions
  idx = 0;
  k = -1;
  while ((k = bms_next_member(stat.columns, k)) >= 0) {
    result.attnums[idx] = toInt16(k);
    result.stats[idx] = stats[idx];
    idx++;
  }
  k = -1;
  for (let lc__state = { l: stat.exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const expr: Node = lc.ptr_value;
    result.attnums[idx] = toInt16(k);
    result.stats[idx] = examine_expression(expr, stattarget);
    if (result.stats[idx] === null) {
      pfree(result);
      return null;
    }
    idx++;
    k--;
  }
  // first extract values for all the regular attributes
  for (i = 0; i < numrows; i++) {
    idx = 0;
    k = -1;
    while ((k = bms_next_member(stat.columns, k)) >= 0) {
      result.values[idx][i] = heap_getattr(rows[i], k, result.stats[idx].tupDesc, subArr(result.nulls[idx], i));
      idx++;
    }
  }
  // Need an EState for evaluation expressions.
  estate = CreateExecutorState();
  econtext = estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate);
  // Need a slot to hold the current heap tuple, too
  slot = MakeSingleTupleTableSlot(rel.rd_att, TTSOpsHeapTuple);
  // Arrange for econtext's scan tuple to be the tuple under test
  econtext.ecxt_scantuple = slot;
  // Set up expression evaluation state
  exprstates = ExecPrepareExprList(stat.exprs, estate);
  for (i = 0; i < numrows; i++) {
    // Reset the per-tuple context each time, to reclaim any cruft left
    // behind by evaluating the statistics object expressions.
    MemoryContextReset(econtext.ecxt_per_tuple_memory);
    // Set up for expression evaluation
    ExecStoreHeapTuple(rows[i], slot, false);
    idx = bms_num_members(stat.columns);
    for (let lc__state = { l: exprstates, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      let datum: Datum = 0;
      const isnull = [false];
      const exprstate: ExprState = lc.ptr_value;
      // XXX This probably leaks memory. Maybe we should use
      // ExecEvalExprSwitchContext but then we need to copy the result
      // somewhere else.
      datum = ExecEvalExpr(exprstate, estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate), isnull);
      if (isnull[0]) {
        result.values[idx][i] = 0;
        result.nulls[idx][i] = true;
      } else {
        result.values[idx][i] = datum;
        result.nulls[idx][i] = false;
      }
      idx++;
    }
  }
  ExecDropSingleTupleTableSlot(slot);
  FreeExecutorState(estate);
  return result;
}

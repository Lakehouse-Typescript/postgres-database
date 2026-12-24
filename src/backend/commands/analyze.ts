// analyze.c
//   the Postgres statistics generator
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/analyze.c
import { toast_raw_datum_size } from '../access/common/detoast.ts';
import { heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { relation_close } from '../access/common/relation.ts';
import { convert_tuples_by_name, execute_attr_map_tuple, free_conversion_map } from '../access/common/tupconvert.ts';
import { equalRowTypes } from '../access/common/tupdesc.ts';
import { visibilitymap_count } from '../access/heap/visibilitymap.ts';
import { index_vacuum_cleanup } from '../access/index/indexam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { table_slot_create } from '../access/table/tableam.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { BuildIndexInfo, FormIndexDatum } from '../catalog/index.ts';
import { CatalogCloseIndexes, CatalogOpenIndexes, CatalogTupleInsertWithInfo, CatalogTupleUpdateWithInfo } from '../catalog/indexing.ts';
import { find_all_inheritors } from '../catalog/pg_inherits.ts';
import { SetRelationHasSubclass } from './tablecmds.ts';
import { track_cost_delay_timing, vac_close_indexes, vac_open_indexes, vac_update_relstats, vacuum_delay_point, vacuum_is_permitted_for_relation, vacuum_open_relation } from './vacuum.ts';
import { ExecPrepareQual } from '../executor/execExpr.ts';
import { ExecDropSingleTupleTableSlot, ExecStoreHeapTuple, MakeSingleTupleTableSlot, TTSOpsHeapTuple } from '../executor/execTuples.ts';
import { CreateExecutorState, FreeExecutorState, MakePerTupleExprContext } from '../executor/execUtils.ts';
import { BufferUsageAccumDiff, WalUsageAccumDiff, pgBufferUsage, pgWalUsage } from '../executor/instrument.ts';
import { GetFdwRoutineForRelation } from '../foreign/foreign.ts';
import { bms_add_member, bms_is_member } from '../nodes/bitmapset.ts';
import { list_free } from '../nodes/list.ts';
import { exprCollation, exprType, exprTypmod } from '../nodes/nodeFuncs.ts';
import { get_sort_group_operators } from '../parser/parse_oper.ts';
import { attnameAttNum } from '../parser/parse_relation.ts';
import { BuildRelationExtStatistics, ComputeExtStatisticsRows } from '../statistics/extended_stats.ts';
import { read_stream_begin_relation, read_stream_end } from '../storage/aio/read_stream.ts';
import { RelationGetNumberOfBlocksInFork, track_io_timing } from '../storage/buffer/bufmgr.ts';
import { pgstat_progress_end_command, pgstat_progress_start_command, pgstat_progress_update_multi_param, pgstat_progress_update_param } from '../utils/activity/backend_progress.ts';
import { MyBEEntry } from '../utils/activity/backend_status.ts';
import { pgStatBlockReadTime, pgStatBlockWriteTime } from '../utils/activity/pgstat_database.ts';
import { pgstat_report_analyze } from '../utils/activity/pgstat_relation.ts';
import { construct_array, construct_array_builtin } from '../utils/adt/arrayfuncs.ts';
import { datumCopy } from '../utils/adt/datum.ts';
import { GetCurrentTimestamp, TimestampDifferenceExceeds, TimestampDifferenceMilliseconds } from '../utils/adt/timestamp.ts';
import { get_attribute_options } from '../utils/cache/attoptcache.ts';
import { get_database_name, get_namespace_name, get_opcode } from '../utils/cache/lsyscache.ts';
import { RelationGetIndexList } from '../utils/cache/relcache.ts';
import { ReleaseSysCache, SearchSysCache2, SearchSysCache3, SearchSysCacheCopy, SysCacheGetAttr } from '../utils/cache/syscache.ts';
import { errcode, errmsg, errmsg_internal } from '../utils/error/elog.ts';
import { FunctionCall2Coll, OidFunctionCall1Coll, fmgr_info, pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { MyDatabaseId } from '../utils/init/globals.ts';
import { GetUserIdAndSecContext, MyBackendType, SetUserIdAndSecContext } from '../utils/init/miscinit.ts';
import { AtEOXact_GUC, NewGUCNestLevel, RestrictSearchPath } from '../utils/misc/guc.ts';
import { pg_rusage_init, pg_rusage_show } from '../utils/misc/pg_rusage.ts';
import { BlockSampler_HasMore, BlockSampler_Init, BlockSampler_Next, reservoir_get_next_S, reservoir_init_selection_state, sampler_random_fract } from '../utils/misc/sampling.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset } from '../utils/mmgr/mcxt.ts';
import { PrepareSortSupportFromOrderingOp } from '../utils/sort/sortsupport.ts';
import { pg_global_prng_state, pg_prng_uint32 } from '../../common/pg_prng.ts';
import { appendStringInfo, initStringInfo } from '../../common/stringinfo.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { IndexVacuumInfo } from '../../include/access/genam.ts';
import { GETSTRUCT, heap_getattr } from '../../include/access/htup_details.inline.ts';
import { InvalidMultiXactId } from '../../include/access/multixact.ts';
import { table_beginscan_analyze, table_endscan, table_scan_analyze_next_block, table_scan_analyze_next_tuple } from '../../include/access/tableam.inline.ts';
import { InvalidTransactionId } from '../../include/access/transam.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { ATTRIBUTE_GENERATED_VIRTUAL, Anum_pg_attribute_attstattarget } from '../../include/catalog/pg_attribute_d.ts';
import { RELKIND_FOREIGN_TABLE, RELKIND_MATVIEW, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION } from '../../include/catalog/pg_class_d.ts';
import { STATISTIC_NUM_SLOTS } from '../../include/catalog/pg_statistic.ts';
import { Anum_pg_statistic_staattnum, Anum_pg_statistic_stacoll1, Anum_pg_statistic_stadistinct, Anum_pg_statistic_stainherit, Anum_pg_statistic_stakind1, Anum_pg_statistic_stanullfrac, Anum_pg_statistic_stanumbers1, Anum_pg_statistic_staop1, Anum_pg_statistic_starelid, Anum_pg_statistic_stavalues1, Anum_pg_statistic_stawidth, Natts_pg_statistic, STATISTIC_KIND_CORRELATION, STATISTIC_KIND_HISTOGRAM, STATISTIC_KIND_MCV, StatisticRelationId } from '../../include/catalog/pg_statistic_d.ts';
import { FormData_pg_type } from '../../include/catalog/pg_type.ts';
import { FLOAT4OID } from '../../include/catalog/pg_type_d.ts';
import { ATTNUM, STATRELATTINH, TYPEOID } from '../../include/catalog/syscache_ids.ts';
import { PROGRESS_ANALYZE_BLOCKS_DONE, PROGRESS_ANALYZE_BLOCKS_TOTAL, PROGRESS_ANALYZE_CHILD_TABLES_DONE, PROGRESS_ANALYZE_CHILD_TABLES_TOTAL, PROGRESS_ANALYZE_CURRENT_CHILD_TABLE_RELID, PROGRESS_ANALYZE_DELAY_TIME, PROGRESS_ANALYZE_PHASE, PROGRESS_ANALYZE_PHASE_ACQUIRE_SAMPLE_ROWS, PROGRESS_ANALYZE_PHASE_ACQUIRE_SAMPLE_ROWS_INH, PROGRESS_ANALYZE_PHASE_COMPUTE_STATS, PROGRESS_ANALYZE_PHASE_FINALIZE_ANALYZE, PROGRESS_ANALYZE_STARTED_BY, PROGRESS_ANALYZE_STARTED_BY_AUTOVACUUM, PROGRESS_ANALYZE_STARTED_BY_MANUAL } from '../../include/commands/progress.ts';
import { VACOPT_VACUUM, VACOPT_VERBOSE, VacAttrStats } from '../../include/commands/vacuum.ts';
import { MAIN_FORKNUM } from '../../include/common/relpath.ts';
import { ExecQual } from '../../include/executor/executor.inline.ts';
import { BufferUsage, WalUsage } from '../../include/executor/instrument.ts';
import { ExecCopySlotHeapTuple } from '../../include/executor/tuptable.inline.ts';
import { FmgrInfo } from '../../include/fmgr.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { B_AUTOVAC_WORKER, SECURITY_RESTRICTED_OPERATION } from '../../include/miscadmin.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_head, list_length, lnext } from '../../include/nodes/pg_list.inline.ts';
import { BLCKSZ } from '../../include/pg_config.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { ScalarItem, StdAnalyzeData } from '../../include/statistics/extended_stats_internal.ts';
import { InvalidBlockNumber } from '../../include/storage/block.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber } from '../../include/storage/itemptr.inline.ts';
import { AccessShareLock, NoLock, RowExclusiveLock, ShareUpdateExclusiveLock } from '../../include/storage/lockdefs.ts';
import { READ_STREAM_MAINTENANCE, READ_STREAM_USE_BATCHING } from '../../include/storage/read_stream.ts';
import { PROGRESS_COMMAND_ANALYZE } from '../../include/utils/backend_progress.ts';
import { DEBUG2, INFO } from '../../include/utils/elog.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { PGRUsage } from '../../include/utils/pg_rusage.ts';
import { BlockSamplerData, ReservoirStateData } from '../../include/utils/sampling.ts';
import { SortSupportData } from '../../include/utils/sortsupport.ts';
import { ApplySortComparator } from '../../include/utils/sortsupport.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocObjs, copyAs, elemAt, memset, newArray, numbers, setPlain, subArr, toInt16 } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetCString, DatumGetInt16, DatumGetPointer, Float4GetDatum, Int16GetDatum, Int32GetDatum, ObjectIdGetDatum, VARSIZE_ANY } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { ceil, floor, rint, sqrt, strlen } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import { qsort_interruptible } from '../../runtime/sort.ts';
import type { ReadStream } from '../storage/aio/read_stream.ts';
import type { BufferAccessStrategyData } from '../storage/buffer/freelist.ts';
import type { IndexBulkDeleteResult } from '../../include/access/genam.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TableScanDescData } from '../../include/access/relscan.ts';
import type { TupleConversionMap } from '../../include/access/tupconvert.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { AnalyzeAttrFetchFunc, VacuumParams } from '../../include/commands/vacuum.ts';
import type { TimestampTz } from '../../include/datatype/timestamp.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { AcquireSampleRowsFunc, FdwRoutine } from '../../include/foreign/fdwapi.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { EState, ExprContext, ExprState, IndexInfo, ResultRelInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { RangeVar } from '../../include/nodes/primnodes.ts';
import type { PgStat_Counter } from '../../include/pgstat.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { OffsetNumber } from '../../include/storage/off.ts';
import type { ArrayType } from '../../include/utils/array.ts';
import type { AttributeOpts } from '../../include/utils/attoptcache.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export const WIDTH_THRESHOLD = 1024;

/** Per-index data for ANALYZE */
export class AnlIndexData extends Struct {
  /** BuildIndexInfo result */
  indexInfo: IndexInfo = null;
  /** fraction of rows for partial index */
  tupleFract: number = 0;
  /** index attrs to analyze */
  vacattrstats: Arr<VacAttrStats> = null;
  attr_cnt: number = 0;
  $copy(s: any): void { this.indexInfo = s.indexInfo; this.tupleFract = s.tupleFract; this.vacattrstats = s.vacattrstats; this.attr_cnt = s.attr_cnt; }
  $clear(): void { this.indexInfo = null; this.tupleFract = 0; this.vacattrstats = null; this.attr_cnt = 0; }
  static at(p: AnlIndexData, i: number): AnlIndexData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["indexInfo", 0, "ptr", 0], ["tupleFract", 8, "f64", 0], ["vacattrstats", 16, "ptr", 0], ["attr_cnt", 24, "i32", 0]];
}

/** Extra information used by the default analysis routines */
export class ScalarMCVItem extends Struct {
  /** # of duplicates */
  count: number = 0;
  /** values[] index of first occurrence */
  first: number = 0;
  $copy(s: any): void { this.count = s.count; this.first = s.first; }
  $clear(): void { this.count = 0; this.first = 0; }
  static at(p: ScalarMCVItem, i: number): ScalarMCVItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["count", 0, "i32", 0], ["first", 4, "i32", 0]];
}

export class CompareScalarsContext extends Struct {
  ssup: SortSupportData = null;
  tupnoLink: Arr<number> = null;
  $copy(s: any): void { this.ssup = s.ssup; this.tupnoLink = s.tupnoLink; }
  $clear(): void { this.ssup = null; this.tupnoLink = null; }
  static at(p: CompareScalarsContext, i: number): CompareScalarsContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["ssup", 0, "ptr", 0], ["tupnoLink", 8, "ptr", 0]];
}

export class TrackItem extends Struct {
  value: Datum = 0;
  count: number = 0;
  $copy(s: any): void { this.value = s.value; this.count = s.count; }
  $clear(): void { this.value = 0; this.count = 0; }
  static at(p: TrackItem, i: number): TrackItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["value", 0, "datum", 0], ["count", 8, "i32", 0]];
}

/** For error reports. */
const $c = 'analyze.c';

// Per-index data for ANALYZE
// BuildIndexInfo result
// fraction of rows for partial index
// index attrs to analyze
// Default statistics target (GUC parameter)
export let default_statistics_target: number = 100;
export function set_default_statistics_target(v: number): number { return (default_statistics_target = v); }

// A few variables that don't seem worth passing around as parameters
export let anl_context: MemoryContextData = null;
export function set_anl_context(v: MemoryContextData): MemoryContextData { return (anl_context = v); }

export let vac_strategy: BufferAccessStrategyData = null;
export function set_vac_strategy(v: BufferAccessStrategyData): BufferAccessStrategyData { return (vac_strategy = v); }

/**
 * analyze_rel() -- analyze one relation
 *
 * relid identifies the relation to analyze.  If relation is supplied, use
 * the name therein for reporting any failure to open/lock the rel; do not
 * use it once we've successfully opened the rel, since it might be stale.
 */
export function analyze_rel(relid: Oid, relation: RangeVar, params: VacuumParams, va_cols: List, in_outer_xact: boolean, bstrategy: BufferAccessStrategyData): void {
  let onerel: RelationData = null;
  let elevel: number = 0;
  let acquirefunc = [null] as Arr<AcquireSampleRowsFunc>;
  let relpages = [0];
  let stats_imported: boolean = false;
  out: {
    acquirefunc[0] = null;
    relpages[0] = 0;
    stats_imported = false;
    // Select logging level
    if (params.options & VACOPT_VERBOSE) {
      elevel = INFO;
    } else {
      elevel = DEBUG2;
    }
    // Set up static variables
    vac_strategy = bstrategy;
    // Check for user-requested abort.
    CHECK_FOR_INTERRUPTS();
    // Open the relation, getting ShareUpdateExclusiveLock to ensure that two
    // ANALYZEs don't run on it concurrently.  (This also locks out a
    // concurrent VACUUM, which doesn't matter much at the moment but might
    // matter if we ever try to accumulate stats on dead tuples.) If the rel
    // has been dropped since we last saw it, we don't need to process it.
    //
    // Make sure to generate only logs for ANALYZE in this case.
    onerel = vacuum_open_relation(relid, relation, (params.options & 4294967294) >>> 0, params.log_analyze_min_duration >= 0, ShareUpdateExclusiveLock);
    // leave if relation could not be opened or locked
    if (onerel === null) {
      return;
    }
    // Check if relation needs to be skipped based on privileges.  This check
    // happens also when building the relation list to analyze for a manual
    // operation, and needs to be done additionally here as ANALYZE could
    // happen across multiple transactions where privileges could have changed
    // in-between.  Make sure to generate only logs for ANALYZE in this case.
    if (!vacuum_is_permitted_for_relation(onerel.rd_id, onerel.rd_rel, (params.options & 4294967294) >>> 0)) {
      relation_close(onerel, ShareUpdateExclusiveLock);
      return;
    }
    // Silently ignore tables that are temp tables of other backends ---
    // trying to analyze these is rather pointless, since their contents are
    // probably not up-to-date on disk.  (We don't throw a warning here; it
    // would just lead to chatter during a database-wide ANALYZE.)
    if (onerel.rd_rel.relpersistence === 116 /* 't' */ && !onerel.rd_islocaltemp) {
      relation_close(onerel, ShareUpdateExclusiveLock);
      return;
    }
    // We can ANALYZE any table except pg_statistic. See update_attstats
    if (onerel.rd_id === StatisticRelationId) {
      relation_close(onerel, ShareUpdateExclusiveLock);
      return;
    }
    // Check the given list of columns
    if (va_cols !== null) {
      validate_va_cols_list(onerel, va_cols);
    }
    // Initialize progress reporting before setup for regular/foreign tables.
    // (For the former, the time spent on it would be negligible, but for the
    // latter, if FDWs support statistics import or analysis, they'd do some
    // work that needs the remote access, so the time might be
    // non-negligible.)
    pgstat_progress_start_command(PROGRESS_COMMAND_ANALYZE, onerel.rd_id);
    if (MyBackendType === B_AUTOVAC_WORKER) {
      pgstat_progress_update_param(PROGRESS_ANALYZE_STARTED_BY, 2n);
    } else {
      pgstat_progress_update_param(PROGRESS_ANALYZE_STARTED_BY, 1n);
    }
    // Check that it's of an analyzable relkind, and set up appropriately.
    if (onerel.rd_rel.relkind === RELKIND_RELATION || onerel.rd_rel.relkind === RELKIND_MATVIEW) {
      // Regular table, so we'll use the regular row acquisition function
      acquirefunc[0] = acquire_sample_rows;
      // Also get regular table's size
      relpages[0] = RelationGetNumberOfBlocksInFork(onerel, MAIN_FORKNUM);
    } else if (onerel.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
      // For a foreign table, call the FDW's hook functions to see whether
      // it supports statistics import or analysis.
      let fdwroutine: FdwRoutine = null;
      fdwroutine = GetFdwRoutineForRelation(onerel, false);
      if (fdwroutine.ImportForeignStatistics !== null) {
        const save_userid = [0];
        const save_sec_context = [0];
        let save_nestlevel: number = 0;
        // Switch to the table owner's userid, as in the sampling path.
        // Also lock down security-restricted operations and arrange to
        // make GUC variable changes local to this command.
        GetUserIdAndSecContext(save_userid, save_sec_context);
        SetUserIdAndSecContext(onerel.rd_rel.relowner, save_sec_context[0] | SECURITY_RESTRICTED_OPERATION);
        save_nestlevel = NewGUCNestLevel();
        RestrictSearchPath();
        stats_imported = fdwroutine.ImportForeignStatistics(onerel, va_cols, elevel);
        AtEOXact_GUC(false, save_nestlevel);
        SetUserIdAndSecContext(save_userid[0], save_sec_context[0]);
      }
      if (!stats_imported) {
        let ok: boolean = false;
        if (fdwroutine.AnalyzeForeignTable !== null) {
          ok = fdwroutine.AnalyzeForeignTable(onerel, acquirefunc, relpages);
        }
        if (!ok) {
          ereport(19, $c, 266, 'analyze_rel')?.(errmsg("skipping \"%s\" --- cannot analyze this foreign table", onerel.rd_rel.relname.data));
          relation_close(onerel, ShareUpdateExclusiveLock);
          break out;
        }
      }
    } else if (onerel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
      // For partitioned tables, we want to do the recursive ANALYZE below.
    } else {
      // No need for a WARNING if we already complained during VACUUM
      if ((params.options & VACOPT_VACUUM) === 0) {
        ereport(19, $c, 284, 'analyze_rel')?.(errmsg("skipping \"%s\" --- cannot analyze non-tables or special system tables", onerel.rd_rel.relname.data));
      }
      relation_close(onerel, ShareUpdateExclusiveLock);
      break out;
    }
    // Do the normal non-recursive ANALYZE.  We can skip this for partitioned
    // tables, which don't contain any rows, and foreign tables that
    // successfully imported statistics.
    if (onerel.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE && !stats_imported) {
      do_analyze_rel(onerel, params, va_cols, acquirefunc[0], relpages[0], false, in_outer_xact, elevel);
    }
    // If there are child tables, do recursive ANALYZE.
    if (onerel.rd_rel.relhassubclass) {
      do_analyze_rel(onerel, params, va_cols, acquirefunc[0], relpages[0], true, in_outer_xact, elevel);
    }
    // Close source relation now, but keep lock so that no one deletes it
    // before we commit.  (If someone did, they'd fail to clean up the entries
    // we made in pg_statistic.  Also, releasing the lock before commit would
    // expose us to concurrent-update failures in update_attstats.)
    relation_close(onerel, NoLock);
  }
  pgstat_progress_end_command();
}

/**
 * do_analyze_rel() -- analyze one relation, recursively or not
 *
 * Note that "acquirefunc" is only relevant for the non-inherited case.
 * For the inherited case, acquire_inherited_sample_rows() determines the
 * appropriate acquirefunc for each child table.
 */
export function do_analyze_rel(onerel: RelationData, params: VacuumParams, va_cols: List, acquirefunc: AcquireSampleRowsFunc, relpages: BlockNumber, inh: boolean, in_outer_xact: boolean, elevel: number): void {
  let attr_cnt: number = 0;
  let tcnt: number = 0;
  let i: number = 0;
  let ind: number = 0;
  const Irel = [null] as Arr<Arr<RelationData>>;
  const nindexes = [0];
  let verbose: boolean = false;
  let instrument: boolean = false;
  let hasindex: boolean = false;
  let vacattrstats: Arr<VacAttrStats> = null;
  let indexdata: AnlIndexData = null;
  let targrows: number = 0;
  let numrows: number = 0;
  let minrows: number = 0;
  const totalrows = [0];
  const totaldeadrows = [0];
  let rows: Arr<HeapTupleData> = null;
  let starttime: TimestampTz = 0n;
  let caller_context: MemoryContextData = null;
  const save_userid = [0];
  const save_sec_context = [0];
  let save_nestlevel: number = 0;
  const startwalusage = setPlain(WalUsage.alloc(), pgWalUsage, 40);
  const startbufferusage = pgBufferUsage.$clone();
  let startreadtime: PgStat_Counter = 0;
  let startwritetime: PgStat_Counter = 0;
  verbose = (params.options & VACOPT_VERBOSE) !== 0;
  instrument = verbose || MyBackendType === B_AUTOVAC_WORKER && params.log_analyze_min_duration >= 0;
  if (inh) {
    ereport(elevel, $c, 366, 'do_analyze_rel')?.(errmsg("analyzing \"%s.%s\" inheritance tree", get_namespace_name(onerel.rd_rel.relnamespace), onerel.rd_rel.relname.data));
  } else {
    ereport(elevel, $c, 371, 'do_analyze_rel')?.(errmsg("analyzing \"%s.%s\"", get_namespace_name(onerel.rd_rel.relnamespace), onerel.rd_rel.relname.data));
  }
  // Set up a working context so that we can easily free whatever junk gets
  // created.
  anl_context = AllocSetContextCreateInternal(CurrentMemoryContext, $("Analyze"), 0, 8192, 8388608);
  caller_context = MemoryContextSwitchTo(anl_context);
  // Switch to the table owner's userid, so that any index functions are run
  // as that user.  Also lock down security-restricted operations and
  // arrange to make GUC variable changes local to this command.
  GetUserIdAndSecContext(save_userid, save_sec_context);
  SetUserIdAndSecContext(onerel.rd_rel.relowner, save_sec_context[0] | SECURITY_RESTRICTED_OPERATION);
  save_nestlevel = NewGUCNestLevel();
  RestrictSearchPath();
  const ru0 = new PGRUsage();
  // When verbose or autovacuum logging is used, initialize a resource usage
  // snapshot and optionally track I/O timing.
  if (instrument) {
    if (track_io_timing) {
      startreadtime = pgStatBlockReadTime;
      startwritetime = pgStatBlockWriteTime;
    }
    pg_rusage_init(ru0);
  }
  // Used for instrumentation and stats report
  starttime = GetCurrentTimestamp();
  // Determine which columns to analyze.
  if (va_cols !== null) {
    let le: ListCell = null;
    vacattrstats = newArray(list_length(va_cols), null);
    tcnt = 0;
    for (let le__state = { l: va_cols, i: 0 } as ForEachState; le__state.l !== null && le__state.i < le__state.l.length ? (le = ListCell.at(le__state.l.elements, le__state.i), 1) : (le = null, 0); le__state.i++) {
      const col: Ptr = le.ptr_value.sval;
      i = attnameAttNum(onerel, col, false);
      vacattrstats[tcnt] = examine_attribute(onerel, i, null);
      if (vacattrstats[tcnt] !== null) {
        tcnt++;
      }
    }
    attr_cnt = tcnt;
  } else {
    attr_cnt = onerel.rd_att.natts;
    vacattrstats = newArray(attr_cnt, null);
    tcnt = 0;
    for (i = 1; i <= attr_cnt; i++) {
      vacattrstats[tcnt] = examine_attribute(onerel, i, null);
      if (vacattrstats[tcnt] !== null) {
        tcnt++;
      }
    }
    attr_cnt = tcnt;
  }
  // Open all indexes of the relation, and see if there are any analyzable
  // columns in the indexes.  We do not analyze index columns if there was
  // an explicit column list in the ANALYZE command, however.
  //
  // If we are doing a recursive scan, we don't want to touch the parent's
  // indexes at all.  If we're processing a partitioned table, we need to
  // know if there are any indexes, but we don't want to process them.
  if (onerel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    const idxs: List = RelationGetIndexList(onerel);
    Irel[0] = null;
    nindexes[0] = 0;
    hasindex = idxs !== null;
    list_free(idxs);
  } else if (!inh) {
    vac_open_indexes(onerel, AccessShareLock, nindexes, Irel);
    hasindex = nindexes[0] > 0;
  } else {
    Irel[0] = null;
    nindexes[0] = 0;
    hasindex = false;
  }
  indexdata = null;
  if (nindexes[0] > 0) {
    indexdata = allocObjs(AnlIndexData, nindexes[0]);
    for (ind = 0; ind < nindexes[0]; ind++) {
      const thisdata: AnlIndexData = AnlIndexData.at(indexdata, ind);
      let indexInfo: IndexInfo = null;
      thisdata.indexInfo = indexInfo = BuildIndexInfo(Irel[0][ind]);
      thisdata.tupleFract = 1; // fix later if partial
      if (indexInfo.ii_Expressions !== null && va_cols === null) {
        let indexpr_item: ListCell = list_head(indexInfo.ii_Expressions);
        thisdata.vacattrstats = newArray(indexInfo.ii_NumIndexAttrs, null);
        tcnt = 0;
        for (i = 0; i < indexInfo.ii_NumIndexAttrs; i++) {
          const keycol: number = indexInfo.ii_IndexAttrNumbers[i];
          if (keycol === 0) {
            // Found an index expression
            let indexkey: Node = null;
            if (indexpr_item === null) {
              // shouldn't happen
              throw elog(21, $c, 508, 'do_analyze_rel')("too few entries in indexprs list");
            }
            indexkey = indexpr_item.ptr_value;
            indexpr_item = lnext(indexInfo.ii_Expressions, indexpr_item);
            thisdata.vacattrstats[tcnt] = examine_attribute(Irel[0][ind], i + 1, indexkey);
            if (thisdata.vacattrstats[tcnt] !== null) {
              tcnt++;
            }
          }
        }
        thisdata.attr_cnt = tcnt;
      }
    }
  }
  // Determine how many rows we need to sample, using the worst case from
  // all analyzable columns.  We use a lower bound of 100 rows to avoid
  // possible overflow in Vitter's algorithm.  (Note: that will also be the
  // target in the corner case where there are no analyzable columns.)
  targrows = 100;
  for (i = 0; i < attr_cnt; i++) {
    if (targrows < vacattrstats[i].minrows) {
      targrows = vacattrstats[i].minrows;
    }
  }
  for (ind = 0; ind < nindexes[0]; ind++) {
    const thisdata: AnlIndexData = AnlIndexData.at(indexdata, ind);
    for (i = 0; i < thisdata.attr_cnt; i++) {
      if (targrows < thisdata.vacattrstats[i].minrows) {
        targrows = thisdata.vacattrstats[i].minrows;
      }
    }
  }
  // Look at extended statistics objects too, as those may define custom
  // statistics target. So we may need to sample more rows and then build
  // the statistics with enough detail.
  minrows = ComputeExtStatisticsRows(onerel, attr_cnt, vacattrstats);
  if (targrows < minrows) {
    targrows = minrows;
  }
  // Acquire the sample rows
  rows = newArray(targrows, null);
  pgstat_progress_update_param(PROGRESS_ANALYZE_PHASE, BigInt(inh ? PROGRESS_ANALYZE_PHASE_ACQUIRE_SAMPLE_ROWS_INH : PROGRESS_ANALYZE_PHASE_ACQUIRE_SAMPLE_ROWS));
  if (inh) {
    numrows = acquire_inherited_sample_rows(onerel, elevel, rows, targrows, totalrows, totaldeadrows);
  } else {
    numrows = acquirefunc(onerel, elevel, rows, targrows, totalrows, totaldeadrows);
  }
  // Compute the statistics.  Temporary results during the calculations for
  // each column are stored in a child context.  The calc routines are
  // responsible to make sure that whatever they store into the VacAttrStats
  // structure is allocated in anl_context.
  if (numrows > 0) {
    let col_context: MemoryContextData = null;
    let old_context: MemoryContextData = null;
    pgstat_progress_update_param(PROGRESS_ANALYZE_PHASE, 3n);
    col_context = AllocSetContextCreateInternal(anl_context, $("Analyze Column"), 0, 8192, 8388608);
    old_context = MemoryContextSwitchTo(col_context);
    for (i = 0; i < attr_cnt; i++) {
      const stats: VacAttrStats = vacattrstats[i];
      let aopt: AttributeOpts = null;
      stats.rows = rows;
      stats.tupDesc = onerel.rd_att;
      stats.compute_stats(stats, std_fetch_func, numrows, totalrows[0]);
      // If the appropriate flavor of the n_distinct option is
      // specified, override with the corresponding value.
      aopt = get_attribute_options(onerel.rd_id, stats.tupattnum);
      if (aopt !== null) {
        let n_distinct: number = 0;
        n_distinct = inh ? aopt.n_distinct_inherited : aopt.n_distinct;
        if (n_distinct !== 0) {
          stats.stadistinct = Math.fround(n_distinct);
        }
      }
      MemoryContextReset(col_context);
    }
    if (nindexes[0] > 0) {
      compute_index_stats(onerel, totalrows[0], indexdata, nindexes[0], rows, numrows, col_context);
    }
    MemoryContextSwitchTo(old_context);
    MemoryContextDelete(col_context);
    // Emit the completed stats rows into pg_statistic, replacing any
    // previous statistics for the target columns.  (If there are stats in
    // pg_statistic for columns we didn't process, we leave them alone.)
    update_attstats(onerel.rd_id, inh, attr_cnt, vacattrstats);
    for (ind = 0; ind < nindexes[0]; ind++) {
      const thisdata: AnlIndexData = AnlIndexData.at(indexdata, ind);
      update_attstats(Irel[0][ind].rd_id, false, thisdata.attr_cnt, thisdata.vacattrstats);
    }
    // Build extended statistics (if there are any).
    BuildRelationExtStatistics(onerel, inh, totalrows[0], numrows, rows, attr_cnt, vacattrstats);
  }
  pgstat_progress_update_param(PROGRESS_ANALYZE_PHASE, 5n);
  // Update pages/tuples stats in pg_class ... but not if we're doing
  // inherited stats.
  //
  // We assume that VACUUM hasn't set pg_class.reltuples already, even
  // during a VACUUM ANALYZE.  Although VACUUM often updates pg_class,
  // exceptions exist.  A "VACUUM (ANALYZE, INDEX_CLEANUP OFF)" command will
  // never update pg_class entries for index relations.  It's also possible
  // that an individual index's pg_class entry won't be updated during
  // VACUUM if the index AM returns NULL from its amvacuumcleanup() routine.
  if (!inh) {
    const relallvisible = [0];
    const relallfrozen = [0];
    if (onerel.rd_rel.relkind === 114 /* 'r' */ || onerel.rd_rel.relkind === 105 /* 'i' */ || onerel.rd_rel.relkind === 83 /* 'S' */ || onerel.rd_rel.relkind === 116 /* 't' */ || onerel.rd_rel.relkind === 109 /* 'm' */) {
      visibilitymap_count(onerel, relallvisible, relallfrozen);
    }
    // Update pg_class for table relation.  CCI first, in case acquirefunc
    // updated pg_class.
    CommandCounterIncrement();
    vac_update_relstats(onerel, relpages, totalrows[0], relallvisible[0], relallfrozen[0], hasindex, InvalidTransactionId, InvalidMultiXactId, null, null, in_outer_xact);
    // Same for indexes
    for (ind = 0; ind < nindexes[0]; ind++) {
      const thisdata: AnlIndexData = AnlIndexData.at(indexdata, ind);
      let totalindexrows: number = 0;
      totalindexrows = ceil(thisdata.tupleFract * totalrows[0]);
      vac_update_relstats(Irel[0][ind], RelationGetNumberOfBlocksInFork(Irel[0][ind], MAIN_FORKNUM), totalindexrows, 0, 0, false, InvalidTransactionId, InvalidMultiXactId, null, null, in_outer_xact);
    }
  } else if (onerel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    // Partitioned tables don't have storage, so we don't set any fields
    // in their pg_class entries except for reltuples and relhasindex.
    CommandCounterIncrement();
    vac_update_relstats(onerel, 4294967295, totalrows[0], 0, 0, hasindex, InvalidTransactionId, InvalidMultiXactId, null, null, in_outer_xact);
  }
  // Now report ANALYZE to the cumulative stats system.  For regular tables,
  // we do it only if not doing inherited stats.  For partitioned tables, we
  // only do it for inherited stats. (We're never called for not-inherited
  // stats on partitioned tables anyway.)
  //
  // Reset the mod_since_analyze counter only if we analyzed all columns;
  // otherwise, there is still work for auto-analyze to do.
  if (!inh) {
    pgstat_report_analyze(onerel, Math.trunc(totalrows[0]), Math.trunc(totaldeadrows[0]), va_cols === null, starttime);
  } else if (onerel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    pgstat_report_analyze(onerel, 0, 0, va_cols === null, starttime);
  }
  // If this isn't part of VACUUM ANALYZE, let index AMs do cleanup.
  //
  // Note that most index AMs perform a no-op as a matter of policy for
  // amvacuumcleanup() when called in ANALYZE-only mode.  The only exception
  // among core index AMs is GIN/ginvacuumcleanup().
  if ((params.options & VACOPT_VACUUM) === 0) {
    for (ind = 0; ind < nindexes[0]; ind++) {
      let stats: IndexBulkDeleteResult = null;
      const ivinfo = new IndexVacuumInfo();
      ivinfo.index = Irel[0][ind];
      ivinfo.heaprel = onerel;
      ivinfo.analyze_only = true;
      ivinfo.is_autovacuum = MyBackendType === B_AUTOVAC_WORKER;
      ivinfo.estimated_count = true;
      ivinfo.message_level = elevel;
      ivinfo.num_heap_tuples = onerel.rd_rel.reltuples;
      ivinfo.strategy = vac_strategy;
      stats = index_vacuum_cleanup(ivinfo, null);
      if (stats) {
        pfree(stats);
      }
    }
  }
  // Done with indexes
  vac_close_indexes(nindexes[0], Irel[0], NoLock);
  // Log the action if appropriate
  if (instrument) {
    const endtime: TimestampTz = GetCurrentTimestamp();
    if (verbose || params.log_analyze_min_duration === 0 || TimestampDifferenceExceeds(starttime, endtime, params.log_analyze_min_duration)) {
      let delay_in_ms: number = 0;
      let read_rate: number = 0;
      let write_rate: number = 0;
      let msgfmt: Ptr = null;
      let total_blks_hit: bigint = 0n;
      let total_blks_read: bigint = 0n;
      let total_blks_dirtied: bigint = 0n;
      const bufferusage = BufferUsage.alloc();
      memset(bufferusage, 0, BufferUsage.$size);
      BufferUsageAccumDiff(bufferusage, pgBufferUsage, startbufferusage);
      const walusage = WalUsage.alloc();
      memset(walusage, 0, WalUsage.$size);
      WalUsageAccumDiff(walusage, pgWalUsage, startwalusage);
      total_blks_hit = BigInt.asIntN(64, BigInt(bufferusage.shared_blks_hit) + BigInt(bufferusage.local_blks_hit));
      total_blks_read = BigInt.asIntN(64, BigInt(bufferusage.shared_blks_read) + BigInt(bufferusage.local_blks_read));
      total_blks_dirtied = BigInt.asIntN(64, BigInt(bufferusage.shared_blks_dirtied) + BigInt(bufferusage.local_blks_dirtied));
      // We do not expect an analyze to take > 25 days and it simplifies
      // things a bit to use TimestampDifferenceMilliseconds.
      delay_in_ms = TimestampDifferenceMilliseconds(starttime, endtime);
      // Note that we are reporting these read/write rates in the same
      // manner as VACUUM does, which means that while the 'average read
      // rate' here actually corresponds to page misses and resulting
      // reads which are also picked up by track_io_timing, if enabled,
      // the 'average write rate' is actually talking about the rate of
      // pages being dirtied, not being written out, so it's typical to
      // have a non-zero 'avg write rate' while I/O timings only reports
      // reads.
      //
      // It's not clear that an ANALYZE will ever result in
      // FlushBuffer() being called, but we track and support reporting
      // on I/O write time in case that changes as it's practically free
      // to do so anyway.
      if (delay_in_ms > 0) {
        read_rate = BLCKSZ * Number(total_blks_read) / 1048576 / (delay_in_ms / 1000);
        write_rate = BLCKSZ * Number(total_blks_dirtied) / 1048576 / (delay_in_ms / 1000);
      }
      const buf = new StringInfoData();
      // We split this up so we don't emit empty I/O timing values when
      // track_io_timing isn't enabled.
      initStringInfo(buf);
      if (MyBackendType === B_AUTOVAC_WORKER) {
        msgfmt = $("automatic analyze of table \"%s.%s.%s\"\n");
      } else {
        msgfmt = $("finished analyzing table \"%s.%s.%s\"\n");
      }
      appendStringInfo(buf, msgfmt, get_database_name(MyDatabaseId), get_namespace_name(onerel.rd_rel.relnamespace), onerel.rd_rel.relname.data);
      if (track_cost_delay_timing) {
        // We bypass the changecount mechanism because this value is
        // only updated by the calling process.
        appendStringInfo(buf, "delay time: %.3f ms\n", Number(MyBEEntry.st_progress_param$at(PROGRESS_ANALYZE_DELAY_TIME)) / 1000000);
      }
      if (track_io_timing) {
        const read_ms: number = (pgStatBlockReadTime - startreadtime) / 1000;
        const write_ms: number = (pgStatBlockWriteTime - startwritetime) / 1000;
        appendStringInfo(buf, "I/O timings: read: %.3f ms, write: %.3f ms\n", read_ms, write_ms);
      }
      appendStringInfo(buf, "avg read rate: %.3f MB/s, avg write rate: %.3f MB/s\n", read_rate, write_rate);
      appendStringInfo(buf, "buffer usage: %ld hits, %ld reads, %ld dirtied\n", total_blks_hit, total_blks_read, total_blks_dirtied);
      appendStringInfo(buf, "WAL usage: %ld records, %ld full page images, %lu bytes, %lu full page image bytes, %ld buffers full\n", walusage.wal_records, walusage.wal_fpi, walusage.wal_bytes, walusage.wal_fpi_bytes, walusage.wal_buffers_full);
      appendStringInfo(buf, "system usage: %s", pg_rusage_show(ru0));
      ereport(verbose ? 17 : 15, $c, 877, 'do_analyze_rel')?.(errmsg_internal("%s", buf.data));
      pfree(buf.data);
    }
  }
  // Roll back any GUC changes executed by index functions
  AtEOXact_GUC(false, save_nestlevel);
  // Restore userid and security context
  SetUserIdAndSecContext(save_userid[0], save_sec_context[0]);
  // Restore current context and release memory
  MemoryContextSwitchTo(caller_context);
  MemoryContextDelete(anl_context);
  anl_context = null;
}

/** Compute statistics about indexes of a relation */
export function compute_index_stats(onerel: RelationData, totalrows: number, indexdata: AnlIndexData, nindexes: number, rows: Arr<HeapTupleData>, numrows: number, col_context: MemoryContextData): void {
  let ind_context: MemoryContextData = null;
  let old_context: MemoryContextData = null;
  let ind: number = 0;
  let i: number = 0;
  ind_context = AllocSetContextCreateInternal(anl_context, $("Analyze Index"), 0, 8192, 8388608);
  old_context = MemoryContextSwitchTo(ind_context);
  const isnull = newArray(32, false);
  const values = newArray<Datum>(32, 0);
  for (ind = 0; ind < nindexes; ind++) {
    const thisdata: AnlIndexData = AnlIndexData.at(indexdata, ind);
    const indexInfo: IndexInfo = thisdata.indexInfo;
    const attr_cnt: number = thisdata.attr_cnt;
    let slot: TupleTableSlot = null;
    let estate: EState = null;
    let econtext: ExprContext = null;
    let predicate: ExprState = null;
    let exprvals: Arr<Datum> = null;
    let exprnulls: Arr<boolean> = null;
    let numindexrows: number = 0;
    let tcnt: number = 0;
    let rowno: number = 0;
    let totalindexrows: number = 0;
    // Ignore index if no columns to analyze and not partial
    if (attr_cnt === 0 && indexInfo.ii_Predicate === null) {
      continue;
    }
    // Need an EState for evaluation of index expressions and
    // partial-index predicates.  Create it in the per-index context to be
    // sure it gets cleaned up at the bottom of the loop.
    estate = CreateExecutorState();
    econtext = estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate);
    // Need a slot to hold the current heap tuple, too
    slot = MakeSingleTupleTableSlot(onerel.rd_att, TTSOpsHeapTuple);
    // Arrange for econtext's scan tuple to be the tuple under test
    econtext.ecxt_scantuple = slot;
    // Set up execution state for predicate.
    predicate = ExecPrepareQual(indexInfo.ii_Predicate, estate);
    // Compute and save index expression values
    exprvals = newArray<Datum>(numrows * attr_cnt, 0);
    exprnulls = newArray(numrows * attr_cnt, false);
    numindexrows = 0;
    tcnt = 0;
    for (rowno = 0; rowno < numrows; rowno++) {
      const heapTuple: HeapTupleData = rows[rowno];
      vacuum_delay_point(true);
      // Reset the per-tuple context each time, to reclaim any cruft
      // left behind by evaluating the predicate or index expressions.
      MemoryContextReset(econtext.ecxt_per_tuple_memory);
      // Set up for predicate or expression evaluation
      ExecStoreHeapTuple(heapTuple, slot, false);
      // If index is partial, check predicate
      if (predicate !== null) {
        if (!ExecQual(predicate, econtext)) {
          continue;
        }
      }
      numindexrows++;
      if (attr_cnt > 0) {
        // Evaluate the index row to compute expression values. We
        // could do this by hand, but FormIndexDatum is convenient.
        FormIndexDatum(indexInfo, slot, estate, values, isnull);
        // Save just the columns we care about.  We copy the values
        // into ind_context from the estate's per-tuple context.
        for (i = 0; i < attr_cnt; i++) {
          const stats: VacAttrStats = thisdata.vacattrstats[i];
          const attnum: number = stats.tupattnum;
          if (isnull[attnum - 1]) {
            exprvals[tcnt] = 0;
            exprnulls[tcnt] = true;
          } else {
            exprvals[tcnt] = datumCopy(values[attnum - 1], stats.attrtype.typbyval, stats.attrtype.typlen);
            exprnulls[tcnt] = false;
          }
          tcnt++;
        }
      }
    }
    // Having counted the number of rows that pass the predicate in the
    // sample, we can estimate the total number of rows in the index.
    thisdata.tupleFract = numindexrows / numrows;
    totalindexrows = ceil(thisdata.tupleFract * totalrows);
    // Now we can compute the statistics for the expression columns.
    if (numindexrows > 0) {
      MemoryContextSwitchTo(col_context);
      for (i = 0; i < attr_cnt; i++) {
        const stats: VacAttrStats = thisdata.vacattrstats[i];
        stats.exprvals = subArr(exprvals, i);
        stats.exprnulls = subArr(exprnulls, i);
        stats.rowstride = attr_cnt;
        stats.compute_stats(stats, ind_fetch_func, numindexrows, totalindexrows);
        MemoryContextReset(col_context);
      }
    }
    // And clean up
    MemoryContextSwitchTo(ind_context);
    ExecDropSingleTupleTableSlot(slot);
    FreeExecutorState(estate);
    MemoryContextReset(ind_context);
  }
  MemoryContextSwitchTo(old_context);
  MemoryContextDelete(ind_context);
}

/**
 * validate_va_cols_list -- validate the columns list given to analyze_rel
 *
 * Note that system attributes are never analyzed, so we just reject them at
 * the lookup stage.  We also reject duplicate column mentions.  (We could
 * alternatively ignore duplicates, but analyzing a column twice won't work;
 * we'd end up making a conflicting update in pg_statistic.)
 */
export function validate_va_cols_list(onerel: RelationData, va_cols: List): void {
  let unique_cols: Bitmapset = null;
  let le: ListCell = null;
  for (let le__state = { l: va_cols, i: 0 } as ForEachState; le__state.l !== null && le__state.i < le__state.l.length ? (le = ListCell.at(le__state.l.elements, le__state.i), 1) : (le = null, 0); le__state.i++) {
    const col: Ptr = le.ptr_value.sval;
    const i: number = attnameAttNum(onerel, col, false);
    if (i === InvalidAttrNumber) {
      throw ereport(21, $c, 1082, 'validate_va_cols_list')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", col, onerel.rd_rel.relname.data));
    }
    if (bms_is_member(i, unique_cols)) {
      throw ereport(21, $c, 1087, 'validate_va_cols_list')(errcode(16806020), errmsg("column \"%s\" of relation \"%s\" appears more than once", col, onerel.rd_rel.relname.data));
    }
    unique_cols = bms_add_member(unique_cols, i);
  }
}

/**
 * examine_attribute -- pre-analysis of a single column
 *
 * Determine whether the column is analyzable; if so, create and initialize
 * a VacAttrStats struct for it.  If not, return NULL.
 *
 * If index_expr isn't NULL, then we're trying to analyze an expression index,
 * and index_expr is the expression tree representing the column's data.
 */
export function examine_attribute(onerel: RelationData, attnum: number, index_expr: Node): VacAttrStats {
  const attr: FormData_pg_attribute = TupleDescAttr(onerel.rd_att, attnum - 1);
  const attstattarget = [0];
  let typtuple: HeapTupleData = null;
  let stats: VacAttrStats = null;
  let i: number = 0;
  let ok: boolean = false;
  // Check if the column is analyzable.
  if (!attribute_is_analyzable(onerel, attnum, attr, attstattarget)) {
    return null;
  }
  // Create the VacAttrStats struct.
  stats = new VacAttrStats();
  stats.attstattarget = attstattarget[0];
  // When analyzing an expression index, believe the expression tree's type
  // not the column datatype --- the latter might be the opckeytype storage
  // type of the opclass, which is not interesting for our purposes.  (Note:
  // if we did anything with non-expression index columns, we'd need to
  // figure out where to get the correct type info from, but for now that's
  // not a problem.)  It's not clear whether anyone will care about the
  // typmod, but we store that too just in case.
  if (index_expr) {
    stats.attrtypid = exprType(index_expr);
    stats.attrtypmod = exprTypmod(index_expr);
    // If a collation has been specified for the index column, use that in
    // preference to anything else; but if not, fall back to whatever we
    // can get from the expression.
    if (onerel.rd_indcollation[attnum - 1] !== 0) {
      stats.attrcollid = onerel.rd_indcollation[attnum - 1];
    } else {
      stats.attrcollid = exprCollation(index_expr);
    }
  } else {
    stats.attrtypid = attr.atttypid;
    stats.attrtypmod = attr.atttypmod;
    stats.attrcollid = attr.attcollation;
  }
  typtuple = SearchSysCacheCopy(TYPEOID, ObjectIdGetDatum(stats.attrtypid), 0, 0, 0);
  if (typtuple === null) {
    throw elog(21, $c, 1160, 'examine_attribute')("cache lookup failed for type %u", stats.attrtypid);
  }
  stats.attrtype = FormData_pg_type.of(GETSTRUCT(typtuple));
  stats.anl_context = anl_context;
  stats.tupattnum = attnum;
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
 * Determine whether the column is analyzable.
 *
 * If the column is analyzable, return its attstattarget value, if asked to.
 */
export function attribute_is_analyzable(onerel: RelationData, attnum: number, attr: FormData_pg_attribute, p_attstattarget: Arr<number>): boolean {
  let attstattarget: number = 0;
  let atttuple: HeapTupleData = null;
  let dat: Datum = 0;
  const isnull = [false];
  // Never analyze dropped columns
  if (attr.attisdropped) {
    return false;
  }
  // Don't analyze virtual generated columns
  if (attr.attgenerated === ATTRIBUTE_GENERATED_VIRTUAL) {
    return false;
  }
  // Get attstattarget value.  Set to -1 if null.  (Analyze functions expect
  // -1 to mean use default_statistics_target; see for example
  // std_typanalyze.)
  atttuple = SearchSysCache2(ATTNUM, ObjectIdGetDatum(onerel.rd_id), Int16GetDatum(toInt16(attnum)));
  if (atttuple === null) {
    throw elog(21, $c, 1227, 'attribute_is_analyzable')("cache lookup failed for attribute %d of relation %u", attnum, onerel.rd_id);
  }
  dat = SysCacheGetAttr(ATTNUM, atttuple, Anum_pg_attribute_attstattarget, isnull);
  attstattarget = isnull[0] ? -1 : DatumGetInt16(dat);
  ReleaseSysCache(atttuple);
  // Don't analyze column if user has specified not to
  if (attstattarget === 0) {
    return false;
  }
  if (p_attstattarget) {
    p_attstattarget[0] = attstattarget;
  }
  return true;
}

/**
 * Read stream callback returning the next BlockNumber as chosen by the
 * BlockSampling algorithm.
 */
export function block_sampling_read_stream_next(stream: ReadStream, callback_private_data: any, per_buffer_data: any): BlockNumber {
  const bs: BlockSamplerData = callback_private_data;
  return BlockSampler_HasMore(bs) ? BlockSampler_Next(bs) : InvalidBlockNumber;
}

/**
 * acquire_sample_rows -- acquire a random sample of rows from the table
 *
 * Selected rows are returned in the caller-allocated array rows[], which
 * must have at least targrows entries.
 * The actual number of rows selected is returned as the function result.
 * We also estimate the total numbers of live and dead rows in the table,
 * and return them into *totalrows and *totaldeadrows, respectively.
 *
 * The returned list of tuples is in order by physical position in the table.
 * (We will rely on this later to derive correlation estimates.)
 *
 * As of May 2004 we use a new two-stage method:  Stage one selects up
 * to targrows random blocks (or all blocks, if there aren't so many).
 * Stage two scans these blocks and uses the Vitter algorithm to create
 * a random sample of targrows rows (or less, if there are less in the
 * sample of blocks).  The two stages are executed simultaneously: each
 * block is processed as soon as stage one returns its number and while
 * the rows are read stage two controls which ones are to be inserted
 * into the sample.
 *
 * Although every row has an equal chance of ending up in the final
 * sample, this sampling method is not perfect: not every possible
 * sample has an equal chance of being selected.  For large relations
 * the number of different blocks represented by the sample tends to be
 * too small.  We can live with that for now.  Improvements are welcome.
 *
 * An important property of this sampling method is that because we do
 * look at a statistically unbiased set of blocks, we should get
 * unbiased estimates of the average numbers of live and dead rows per
 * block.  The previous sampling method put too much credence in the row
 * density near the start of the table.
 */
export function acquire_sample_rows(onerel: RelationData, elevel: number, rows: Arr<HeapTupleData>, targrows: number, totalrows: Arr<number>, totaldeadrows: Arr<number>): number {
  let numrows: number = 0; // # rows now in reservoir
  let samplerows: number = 0; // total # rows collected
  const liverows = [0]; // # live rows seen
  const deadrows = [0]; // # dead rows seen
  let rowstoskip: number = -1; // -1 means not set yet
  let randseed: number = 0; // Seed for block sampler(s)
  let totalblocks: BlockNumber = 0;
  let slot: TupleTableSlot = null;
  let scan: TableScanDescData = null;
  let nblocks: BlockNumber = 0;
  let blksdone: BlockNumber = 0;
  let stream: ReadStream = null;
  totalblocks = RelationGetNumberOfBlocksInFork(onerel, MAIN_FORKNUM);
  // Prepare for sampling block numbers
  randseed = pg_prng_uint32(pg_global_prng_state);
  const bs = new BlockSamplerData();
  nblocks = BlockSampler_Init(bs, totalblocks, targrows, randseed);
  // Report sampling block numbers
  pgstat_progress_update_param(PROGRESS_ANALYZE_BLOCKS_TOTAL, BigInt(nblocks));
  const rstate = new ReservoirStateData();
  // Prepare for sampling rows
  reservoir_init_selection_state(rstate, targrows);
  scan = table_beginscan_analyze(onerel);
  slot = table_slot_create(onerel, null);
  // It is safe to use batching, as block_sampling_read_stream_next never
  // blocks.
  stream = read_stream_begin_relation(READ_STREAM_MAINTENANCE | READ_STREAM_USE_BATCHING, vac_strategy, scan.rs_rd, MAIN_FORKNUM, block_sampling_read_stream_next, bs, 0);
  // Outer loop over blocks to sample
  while (table_scan_analyze_next_block(scan, stream)) {
    while (table_scan_analyze_next_tuple(scan, liverows, deadrows, slot)) {
      // The first targrows sample rows are simply copied into the
      // reservoir. Then we start replacing tuples in the sample until
      // we reach the end of the relation.  This algorithm is from Jeff
      // Vitter's paper (see full citation in utils/misc/sampling.c). It
      // works by repeatedly computing the number of tuples to skip
      // before selecting a tuple, which replaces a randomly chosen
      // element of the reservoir (current set of tuples).  At all times
      // the reservoir is a true random sample of the tuples we've
      // passed over so far, so when we fall off the end of the relation
      // we're done.
      if (numrows < targrows) {
        rows[numrows++] = ExecCopySlotHeapTuple(slot);
      } else {
        // t in Vitter's paper is the number of records already
        // processed.  If we need to compute a new S value, we must
        // use the not-yet-incremented value of samplerows as t.
        if (rowstoskip < 0) {
          rowstoskip = reservoir_get_next_S(rstate, samplerows, targrows);
        }
        if (rowstoskip <= 0) {
          // Found a suitable tuple, so save it, replacing one old
          // tuple at random
          const k: number = Math.trunc(targrows * sampler_random_fract(rstate.randstate));
          heap_freetuple(rows[k]);
          rows[k] = ExecCopySlotHeapTuple(slot);
        }
        rowstoskip -= 1;
      }
      samplerows += 1;
    }
    pgstat_progress_update_param(PROGRESS_ANALYZE_BLOCKS_DONE, BigInt(++blksdone));
    vacuum_delay_point(true);
  }
  read_stream_end(stream);
  ExecDropSingleTupleTableSlot(slot);
  table_endscan(scan);
  // If we didn't find as many tuples as we wanted then we're done. No sort
  // is needed, since they're already in order.
  //
  // Otherwise we need to sort the collected tuples by position
  // (itempointer). It's not worth worrying about corner cases where the
  // tuples are already sorted.
  if (numrows === targrows) {
    qsort_interruptible(rows, numrows, 8, compare_rows, null);
  }
  // Estimate total numbers of live and dead rows in relation, extrapolating
  // on the assumption that the average tuple density in pages we didn't
  // scan is the same as in the pages we did scan.  Since what we scanned is
  // a random sample of the pages in the relation, this should be a good
  // assumption.
  if (bs.m > 0) {
    totalrows[0] = floor(liverows[0] / bs.m * totalblocks + 0.5);
    totaldeadrows[0] = floor(deadrows[0] / bs.m * totalblocks + 0.5);
  } else {
    totalrows[0] = 0;
    totaldeadrows[0] = 0;
  }
  // Emit some interesting relation info
  ereport(elevel, $c, 1431, 'acquire_sample_rows')?.(errmsg("\"%s\": scanned %d of %u pages, containing %.0f live rows and %.0f dead rows; %d rows in sample, %.0f estimated total rows", onerel.rd_rel.relname.data, bs.m, totalblocks, liverows[0], deadrows[0], numrows, totalrows[0]));
  return numrows;
}

/** Comparator for sorting rows[] array */
export function compare_rows(a: any, b: any, arg: any): number {
  const ha: HeapTupleData = a[0];
  const hb: HeapTupleData = b[0];
  const ba: BlockNumber = ItemPointerGetBlockNumber(ha.t_self);
  const oa: OffsetNumber = ItemPointerGetOffsetNumber(ha.t_self);
  const bb: BlockNumber = ItemPointerGetBlockNumber(hb.t_self);
  const ob: OffsetNumber = ItemPointerGetOffsetNumber(hb.t_self);
  if (ba < bb) {
    return -1;
  }
  if (ba > bb) {
    return 1;
  }
  if (oa < ob) {
    return -1;
  }
  if (oa > ob) {
    return 1;
  }
  return 0;
}

/**
 * acquire_inherited_sample_rows -- acquire sample rows from inheritance tree
 *
 * This has the same API as acquire_sample_rows, except that rows are
 * collected from all inheritance children as well as the specified table.
 * We fail and return zero if there are no inheritance children, or if all
 * children are foreign tables that don't support ANALYZE.
 */
export function acquire_inherited_sample_rows(onerel: RelationData, elevel: number, rows: Arr<HeapTupleData>, targrows: number, totalrows: Arr<number>, totaldeadrows: Arr<number>): number {
  let tableOIDs: List = null;
  let rels: Arr<RelationData> = null;
  let acquirefuncs: Arr<AcquireSampleRowsFunc> = null;
  let relblocks: Arr<number> = null;
  let totalblocks: number = 0;
  let numrows: number = 0;
  let nrels: number = 0;
  let i: number = 0;
  let lc: ListCell = null;
  let has_child: boolean = false;
  // Initialize output parameters to zero now, in case we exit early
  totalrows[0] = 0;
  totaldeadrows[0] = 0;
  // Find all members of inheritance set.  We only need AccessShareLock on
  // the children.
  tableOIDs = find_all_inheritors(onerel.rd_id, AccessShareLock, null);
  // Check that there's at least one descendant, else fail.  This could
  // happen despite analyze_rel's relhassubclass check, if table once had a
  // child but no longer does.  In that case, we can clear the
  // relhassubclass field so as not to make the same mistake again later.
  // (This is safe because we hold ShareUpdateExclusiveLock.)
  if (list_length(tableOIDs) < 2) {
    // CCI because we already updated the pg_class row in this command
    CommandCounterIncrement();
    SetRelationHasSubclass(onerel.rd_id, false);
    ereport(elevel, $c, 1515, 'acquire_inherited_sample_rows')?.(errmsg("skipping analyze of \"%s.%s\" inheritance tree --- this inheritance tree contains no child tables", get_namespace_name(onerel.rd_rel.relnamespace), onerel.rd_rel.relname.data));
    return 0;
  }
  // Identify acquirefuncs to use, and count blocks in all the relations.
  // The result could overflow BlockNumber, so we use double arithmetic.
  rels = newArray(list_length(tableOIDs), null);
  acquirefuncs = newArray(list_length(tableOIDs), null);
  relblocks = numbers(Float64Array, list_length(tableOIDs));
  totalblocks = 0;
  nrels = 0;
  has_child = false;
  for (let lc__state = { l: tableOIDs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const childOID: Oid = lc.oid_value;
    let childrel: RelationData = null;
    const acquirefunc = [null] as Arr<AcquireSampleRowsFunc>;
    const relpages = [0];
    // We already got the needed lock
    childrel = table_open(childOID, NoLock);
    // Ignore if temp table of another backend
    if (childrel.rd_rel.relpersistence === 116 /* 't' */ && !childrel.rd_islocaltemp) {
      // ... but release the lock on it
      table_close(childrel, AccessShareLock);
      continue;
    }
    // Check table type (MATVIEW can't happen, but might as well allow)
    if (childrel.rd_rel.relkind === RELKIND_RELATION || childrel.rd_rel.relkind === RELKIND_MATVIEW) {
      // Regular table, so use the regular row acquisition function
      acquirefunc[0] = acquire_sample_rows;
      relpages[0] = RelationGetNumberOfBlocksInFork(childrel, MAIN_FORKNUM);
    } else if (childrel.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
      // For a foreign table, call the FDW's hook function to see
      // whether it supports analysis.
      let fdwroutine: FdwRoutine = null;
      let ok: boolean = false;
      fdwroutine = GetFdwRoutineForRelation(childrel, false);
      if (fdwroutine.AnalyzeForeignTable !== null) {
        ok = fdwroutine.AnalyzeForeignTable(childrel, acquirefunc, relpages);
      }
      if (!ok) {
        // ignore, but release the lock on it
        table_close(childrel, AccessShareLock);
        continue;
      }
    } else {
      // ignore, but release the lock on it.  don't try to unlock the
      // passed-in relation
      if (childrel !== onerel) {
        table_close(childrel, AccessShareLock);
      } else {
        table_close(childrel, NoLock);
      }
      continue;
    }
    // OK, we'll process this child
    has_child = true;
    rels[nrels] = childrel;
    acquirefuncs[nrels] = acquirefunc[0];
    relblocks[nrels] = relpages[0];
    totalblocks += relpages[0];
    nrels++;
  }
  // If we don't have at least one child table to consider, fail.  If the
  // relation is a partitioned table, it's not counted as a child table.
  if (!has_child) {
    ereport(elevel, $c, 1613, 'acquire_inherited_sample_rows')?.(errmsg("skipping analyze of \"%s.%s\" inheritance tree --- this inheritance tree contains no analyzable child tables", get_namespace_name(onerel.rd_rel.relnamespace), onerel.rd_rel.relname.data));
    return 0;
  }
  // Now sample rows from each relation, proportionally to its fraction of
  // the total block count.  (This might be less than desirable if the child
  // rels have radically different free-space percentages, but it's not
  // clear that it's worth working harder.)
  pgstat_progress_update_param(PROGRESS_ANALYZE_CHILD_TABLES_TOTAL, BigInt(nrels));
  numrows = 0;
  for (i = 0; i < nrels; i++) {
    const childrel: RelationData = rels[i];
    const acquirefunc: AcquireSampleRowsFunc = acquirefuncs[i];
    const childblocks: number = relblocks[i];
    {
      // Report progress.  The sampling function will normally report blocks
      // done/total, but we need to reset them to 0 here, so that they don't
      // show an old value until that.
      const progress_vals = new BigInt64Array([BigInt(childrel.rd_id), 0n, 0n]);
      const progress_index = new Int32Array([PROGRESS_ANALYZE_CURRENT_CHILD_TABLE_RELID, PROGRESS_ANALYZE_BLOCKS_DONE, PROGRESS_ANALYZE_BLOCKS_TOTAL]);
      pgstat_progress_update_multi_param(3, progress_index, progress_vals);
    }
    if (childblocks > 0) {
      let childtargrows: number = 0;
      childtargrows = Math.trunc(rint(targrows * childblocks / totalblocks));
      // Make sure we don't overrun due to roundoff error
      childtargrows = childtargrows < targrows - numrows ? childtargrows : targrows - numrows;
      if (childtargrows > 0) {
        let childrows: number = 0;
        const trows = [0];
        const tdrows = [0];
        // Fetch a random sample of the child's rows
        childrows = acquirefunc(childrel, elevel, subArr(rows, numrows), childtargrows, trows, tdrows);
        // We may need to convert from child's rowtype to parent's
        if (childrows > 0 && !equalRowTypes(childrel.rd_att, onerel.rd_att)) {
          let map: TupleConversionMap = null;
          map = convert_tuples_by_name(childrel.rd_att, onerel.rd_att);
          if (map !== null) {
            let j: number = 0;
            for (j = 0; j < childrows; j++) {
              let newtup: HeapTupleData = null;
              newtup = execute_attr_map_tuple(rows[numrows + j], map);
              heap_freetuple(rows[numrows + j]);
              rows[numrows + j] = newtup;
            }
            free_conversion_map(map);
          }
        }
        // And add to counts
        numrows += childrows;
        totalrows[0] += trows[0];
        totaldeadrows[0] += tdrows[0];
      }
    }
    // Note: we cannot release the child-table locks, since we may have
    // pointers to their TOAST tables in the sampled rows.
    table_close(childrel, NoLock);
    pgstat_progress_update_param(PROGRESS_ANALYZE_CHILD_TABLES_DONE, BigInt(i + 1));
  }
  return numrows;
}

/**
 * build_statistic_tuple() -- build a pg_statistic tuple from a VacAttrStats
 *
 * relid/attnum/inh represent the primary key of the pg_statistic tuple;
 * all other fields are taken from the stats data structure.
 *
 * tupdesc must be a tuple descriptor for pg_statistic.  oldtup is the
 * existing pg_statistic tuple we intend to replace, or NULL to build
 * a new pg_statistic tuple.
 *
 * This is exported so that extended_stats.c can use it.  (In that usage,
 * the primary-key fields are meaningless.)
 */
export function build_statistic_tuple(relid: Oid, attnum: number, inh: boolean, stats: VacAttrStats, tupdesc: TupleDescData, oldtup: HeapTupleData): HeapTupleData {
  let stup: HeapTupleData = null;
  let i: number = 0;
  let k: number = 0;
  const replaces = newArray(31, false);
  const nulls = newArray(31, false);
  for (i = 0; i < Natts_pg_statistic; ++i) {
    nulls[i] = false;
    replaces[i] = true;
  }
  const values = newArray<Datum>(31, 0);
  values[Anum_pg_statistic_starelid - 1] = ObjectIdGetDatum(relid);
  values[Anum_pg_statistic_staattnum - 1] = Int16GetDatum(toInt16(attnum));
  values[Anum_pg_statistic_stainherit - 1] = BoolGetDatum(inh);
  values[Anum_pg_statistic_stanullfrac - 1] = Float4GetDatum(stats.stanullfrac);
  values[Anum_pg_statistic_stawidth - 1] = Int32GetDatum(stats.stawidth);
  values[Anum_pg_statistic_stadistinct - 1] = Float4GetDatum(stats.stadistinct);
  i = Anum_pg_statistic_stakind1 - 1;
  for (k = 0; k < STATISTIC_NUM_SLOTS; k++) {
    values[i++] = Int16GetDatum(stats.stakind[k]); // stakindN
  }
  i = Anum_pg_statistic_staop1 - 1;
  for (k = 0; k < STATISTIC_NUM_SLOTS; k++) {
    values[i++] = ObjectIdGetDatum(stats.staop[k]); // staopN
  }
  i = Anum_pg_statistic_stacoll1 - 1;
  for (k = 0; k < STATISTIC_NUM_SLOTS; k++) {
    values[i++] = ObjectIdGetDatum(stats.stacoll[k]); // stacollN
  }
  i = Anum_pg_statistic_stanumbers1 - 1;
  for (k = 0; k < STATISTIC_NUM_SLOTS; k++) {
    if (stats.stanumbers[k] !== null) {
      const nnum: number = stats.numnumbers[k];
      const numdatums: Arr<Datum> = newArray<Datum>(nnum, 0);
      let arry: ArrayType = null;
      for (let n: number = 0; n < nnum; n++) {
        numdatums[n] = Float4GetDatum(stats.stanumbers[k][n]);
      }
      arry = construct_array_builtin(numdatums, nnum, FLOAT4OID);
      values[i++] = arry ?? 0; // stanumbersN
    } else {
      nulls[i] = true;
      values[i++] = 0;
    }
  }
  i = Anum_pg_statistic_stavalues1 - 1;
  for (k = 0; k < STATISTIC_NUM_SLOTS; k++) {
    if (stats.stavalues[k] !== null) {
      let arry: ArrayType = null;
      arry = construct_array(stats.stavalues[k], stats.numvalues[k], stats.statypid[k], stats.statyplen[k], stats.statypbyval[k], stats.statypalign.$i8(k));
      values[i++] = arry ?? 0; // stavaluesN
    } else {
      nulls[i] = true;
      values[i++] = 0;
    }
  }
  // Build a replacement or all-new tuple
  if (oldtup !== null) {
    stup = heap_modify_tuple(oldtup, tupdesc, values, nulls, replaces);
  } else {
    stup = heap_form_tuple(tupdesc, values, nulls);
  }
  return stup;
}

/**
 * update_attstats() -- update attribute statistics for one relation
 *
 *   Statistics are stored in several places: the pg_class row for the
 *   relation has stats about the whole relation, and there is a
 *   pg_statistic row for each (non-system) attribute that has ever
 *   been analyzed.  The pg_class values are updated by VACUUM, not here.
 *
 *   pg_statistic rows are just added or updated normally.  This means
 *   that pg_statistic will probably contain some deleted rows at the
 *   completion of a vacuum cycle, unless it happens to get vacuumed last.
 *
 *   To keep things simple, we punt for pg_statistic, and don't try
 *   to compute or store rows for pg_statistic itself in pg_statistic.
 *   This could possibly be made to work, but it's not worth the trouble.
 *   Note analyze_rel() has seen to it that we won't come here when
 *   vacuuming pg_statistic itself.
 *
 *   Note: there would be a race condition here if two backends could
 *   ANALYZE the same table concurrently.  Presently, we lock that out
 *   by taking a self-exclusive lock on the relation in analyze_rel().
 */
export function update_attstats(relid: Oid, inh: boolean, natts: number, vacattrstats: Arr<VacAttrStats>): void {
  let sd: RelationData = null;
  let attno: number = 0;
  let indstate: ResultRelInfo = null;
  if (natts <= 0) {
    return; // nothing to do
  }
  sd = table_open(StatisticRelationId, RowExclusiveLock);
  for (attno = 0; attno < natts; attno++) {
    const stats: VacAttrStats = vacattrstats[attno];
    let stup: HeapTupleData = null;
    let oldtup: HeapTupleData = null;
    // Ignore attr if we weren't able to collect stats
    if (!stats.stats_valid) {
      continue;
    }
    // Open index information when we know we need it
    if (indstate === null) {
      indstate = CatalogOpenIndexes(sd);
    }
    // Is there already a pg_statistic tuple for this attribute?
    oldtup = SearchSysCache3(STATRELATTINH, ObjectIdGetDatum(relid), Int16GetDatum(toInt16(stats.tupattnum)), BoolGetDatum(inh));
    // Build the new or replacement tuple
    stup = build_statistic_tuple(relid, stats.tupattnum, inh, stats, sd.rd_att, oldtup);
    if (oldtup !== null) {
      // Yes, replace it
      ReleaseSysCache(oldtup);
      CatalogTupleUpdateWithInfo(sd, stup.t_self, stup, indstate);
    } else {
      // No, insert new tuple
      CatalogTupleInsertWithInfo(sd, stup, indstate);
    }
    heap_freetuple(stup);
  }
  if (indstate !== null) {
    CatalogCloseIndexes(indstate);
  }
  table_close(sd, RowExclusiveLock);
}

/**
 * Standard fetch function for use by compute_stats subroutines.
 *
 * This exists to provide some insulation between compute_stats routines
 * and the actual storage of the sample data.
 */
export function std_fetch_func(stats: VacAttrStats, rownum: number, isNull: Arr<boolean>): Datum {
  const attnum: number = stats.tupattnum;
  const tuple: HeapTupleData = stats.rows[rownum];
  const tupDesc: TupleDescData = stats.tupDesc;
  return heap_getattr(tuple, attnum, tupDesc, isNull);
}

/**
 * Fetch function for analyzing index expressions.
 *
 * We have not bothered to construct index tuples, instead the data is
 * just in Datum arrays.
 */
export function ind_fetch_func(stats: VacAttrStats, rownum: number, isNull: Arr<boolean>): Datum {
  let i: number = 0;
  // exprvals and exprnulls are already offset for proper column
  i = rownum * stats.rowstride;
  isNull[0] = stats.exprnulls[i];
  return stats.exprvals[i];
}

// Code below this point represents the "standard" type-specific statistics
// analysis algorithms.  This code can be replaced on a per-data-type basis
// by setting a nonzero value in pg_type.typanalyze.

// To avoid consuming too much memory during analysis and/or too much space
// in the resulting pg_statistic rows, we ignore varlena datums that are wider
// than WIDTH_THRESHOLD (after detoasting!).  This is legitimate for MCV
// and distinct-value calculations since a wide value is unlikely to be
// duplicated at all, much less be a most-common value.  For the same reason,
// ignoring wide values will not affect our estimates of histogram bin
// boundaries very much.

// Extra information used by the default analysis routines

// # of duplicates

// values[] index of first occurrence

/** std_typanalyze -- the default type-specific typanalyze function */
export function std_typanalyze(stats: VacAttrStats): boolean {
  const ltopr = [0];
  const eqopr = [0];
  let mystats: StdAnalyzeData = null;
  // If the attstattarget column is negative, use the default value
  if (stats.attstattarget < 0) {
    stats.attstattarget = default_statistics_target;
  }
  // Look for default "<" and "=" operators for column's type
  get_sort_group_operators(stats.attrtypid, false, false, false, ltopr, eqopr, null, null);
  // Save the operator info for compute_stats routines
  mystats = new StdAnalyzeData();
  mystats.eqopr = eqopr[0];
  mystats.eqfunc = eqopr[0] !== 0 ? get_opcode(eqopr[0]) : InvalidOid;
  mystats.ltopr = ltopr[0];
  stats.extra_data = mystats;
  // Determine which standard statistics algorithm to use
  if (eqopr[0] !== 0 && ltopr[0] !== 0) {
    // Seems to be a scalar datatype
    stats.compute_stats = compute_scalar_stats;
    // The following choice of minrows is based on the paper
    // "Random sampling for histogram construction: how much is enough?"
    // by Surajit Chaudhuri, Rajeev Motwani and Vivek Narasayya, in
    // Proceedings of ACM SIGMOD International Conference on Management
    // of Data, 1998, Pages 436-447.  Their Corollary 1 to Theorem 5
    // says that for table size n, histogram size k, maximum relative
    // error in bin size f, and error probability gamma, the minimum
    // random sample size is
    //   r = 4 * k * ln(2*n/gamma) / f^2
    // Taking f = 0.5, gamma = 0.01, n = 10^6 rows, we obtain
    //   r = 305.82 * k
    // Note that because of the log function, the dependence on n is
    // quite weak; even at n = 10^12, a 300*k sample gives <= 0.66
    // bin size error with probability 0.99.  So there's no real need to
    // scale for n, which is a good thing because we don't necessarily
    // know it at this point.
    stats.minrows = 300 * stats.attstattarget;
  } else if (eqopr[0] !== 0) {
    // We can still recognize distinct values
    stats.compute_stats = compute_distinct_stats;
    // Might as well use the same minrows as above
    stats.minrows = 300 * stats.attstattarget;
  } else {
    // Can't do much but the trivial stuff
    stats.compute_stats = compute_trivial_stats;
    // Might as well use the same minrows as above
    stats.minrows = 300 * stats.attstattarget;
  }
  return true;
}

/**
 * compute_trivial_stats() -- compute very basic column statistics
 *
 * We use this when we cannot find a hash "=" operator for the datatype.
 *
 * We determine the fraction of non-null rows and the average datum width.
 */
export function compute_trivial_stats(stats: VacAttrStats, fetchfunc: AnalyzeAttrFetchFunc, samplerows: number, totalrows: number): void {
  let i: number = 0;
  let null_cnt: number = 0;
  let nonnull_cnt: number = 0;
  let total_width: number = 0;
  const is_varlena: boolean = !stats.attrtype.typbyval && stats.attrtype.typlen === -1;
  const is_varwidth: boolean = !stats.attrtype.typbyval && stats.attrtype.typlen < 0;
  for (i = 0; i < samplerows; i++) {
    let value: Datum = 0;
    const isnull = [false];
    vacuum_delay_point(true);
    value = fetchfunc(stats, i, isnull);
    // Check for null/nonnull
    if (isnull[0]) {
      null_cnt++;
      continue;
    }
    nonnull_cnt++;
    // If it's a variable-width field, add up widths for average width
    // calculation.  Note that if the value is toasted, we use the toasted
    // width.  We don't bother with this calculation if it's a fixed-width
    // type.
    if (is_varlena) {
      total_width += VARSIZE_ANY(DatumGetPointer(value));
    } else if (is_varwidth) {
      // must be cstring
      total_width += strlen(DatumGetCString(value)) + 1;
    }
  }
  // We can only compute average width if we found some non-null values.
  if (nonnull_cnt > 0) {
    stats.stats_valid = true;
    // Do the simple null-frac and width stats
    stats.stanullfrac = Math.fround(null_cnt / samplerows);
    if (is_varwidth) {
      stats.stawidth = Math.trunc(total_width / nonnull_cnt);
    } else {
      stats.stawidth = stats.attrtype.typlen;
    }
    stats.stadistinct = Math.fround(0); // "unknown"
  } else if (null_cnt > 0) {
    // We found only nulls; assume the column is entirely null
    stats.stats_valid = true;
    stats.stanullfrac = Math.fround(1);
    if (is_varwidth) {
      stats.stawidth = 0; // "unknown"
    } else {
      stats.stawidth = stats.attrtype.typlen;
    }
    stats.stadistinct = Math.fround(0); // "unknown"
  }
}

/**
 * compute_distinct_stats() -- compute column statistics including ndistinct
 *
 * We use this when we can find only an "=" operator for the datatype.
 *
 * We determine the fraction of non-null rows, the average width, the
 * most common values, and the (estimated) number of distinct values.
 *
 * The most common values are determined by brute force: we keep a list
 * of previously seen values, ordered by number of times seen, as we scan
 * the samples.  A newly seen value is inserted just after the last
 * multiply-seen value, causing the bottommost (oldest) singly-seen value
 * to drop off the list.  The accuracy of this method, and also its cost,
 * depend mainly on the length of the list we are willing to keep.
 */
export function compute_distinct_stats(stats: VacAttrStats, fetchfunc: AnalyzeAttrFetchFunc, samplerows: number, totalrows: number): void {
  let i: number = 0;
  let null_cnt: number = 0;
  let nonnull_cnt: number = 0;
  let toowide_cnt: number = 0;
  let total_width: number = 0;
  const is_varlena: boolean = !stats.attrtype.typbyval && stats.attrtype.typlen === -1;
  const is_varwidth: boolean = !stats.attrtype.typbyval && stats.attrtype.typlen < 0;
  let track: TrackItem = null;
  let track_cnt: number = 0;
  let track_max: number = 0;
  let num_mcv: number = stats.attstattarget;
  const mystats: StdAnalyzeData = stats.extra_data;
  // We track up to 2*n values for an n-element MCV list; but at least 10
  track_max = 2 * num_mcv;
  if (track_max < 10) {
    track_max = 10;
  }
  track = allocObjs(TrackItem, track_max);
  track_cnt = 0;
  const f_cmpeq = new FmgrInfo();
  fmgr_info(mystats.eqfunc, f_cmpeq);
  for (i = 0; i < samplerows; i++) {
    let value: Datum = 0;
    const isnull = [false];
    let match: boolean = false;
    let firstcount1: number = 0;
    let j: number = 0;
    vacuum_delay_point(true);
    value = fetchfunc(stats, i, isnull);
    // Check for null/nonnull
    if (isnull[0]) {
      null_cnt++;
      continue;
    }
    nonnull_cnt++;
    // If it's a variable-width field, add up widths for average width
    // calculation.  Note that if the value is toasted, we use the toasted
    // width.  We don't bother with this calculation if it's a fixed-width
    // type.
    if (is_varlena) {
      total_width += VARSIZE_ANY(DatumGetPointer(value));
      // If the value is toasted, we want to detoast it just once to
      // avoid repeated detoastings and resultant excess memory usage
      // during the comparisons.  Also, check to see if the value is
      // excessively wide, and if so don't detoast at all --- just
      // ignore the value.
      if (toast_raw_datum_size(value) > WIDTH_THRESHOLD) {
        toowide_cnt++;
        continue;
      }
      value = pg_detoast_datum(DatumGetPointer(value)) ?? 0;
    } else if (is_varwidth) {
      // must be cstring
      total_width += strlen(DatumGetCString(value)) + 1;
    }
    // See if the value matches anything we're already tracking.
    match = false;
    firstcount1 = track_cnt;
    for (j = 0; j < track_cnt; j++) {
      if (DatumGetBool(FunctionCall2Coll(f_cmpeq, stats.attrcollid, value, TrackItem.at(track, j).value))) {
        match = true;
        break;
      }
      if (j < firstcount1 && TrackItem.at(track, j).count === 1) {
        firstcount1 = j;
      }
    }
    if (match) {
      // Found a match
      TrackItem.at(track, j).count++;
      // This value may now need to "bubble up" in the track list
      while (j > 0 && TrackItem.at(track, j).count > TrackItem.at(track, j - 1).count) {
        {
          let _tmp: Datum = 0;
          _tmp = TrackItem.at(track, j).value;
          TrackItem.at(track, j).value = TrackItem.at(track, j - 1).value;
          TrackItem.at(track, j - 1).value = _tmp;
        }
        {
          let _tmp: number = 0;
          _tmp = TrackItem.at(track, j).count;
          TrackItem.at(track, j).count = TrackItem.at(track, j - 1).count;
          TrackItem.at(track, j - 1).count = _tmp;
        }
        j--;
      }
    } else {
      // No match.  Insert at head of count-1 list
      if (track_cnt < track_max) {
        track_cnt++;
      }
      for (j = track_cnt - 1; j > firstcount1; j--) {
        TrackItem.at(track, j).value = TrackItem.at(track, j - 1).value;
        TrackItem.at(track, j).count = TrackItem.at(track, j - 1).count;
      }
      if (firstcount1 < track_cnt) {
        TrackItem.at(track, firstcount1).value = value;
        TrackItem.at(track, firstcount1).count = 1;
      }
    }
  }
  // We can only compute real stats if we found some non-null values.
  if (nonnull_cnt > 0) {
    let nmultiple: number = 0;
    let summultiple: number = 0;
    stats.stats_valid = true;
    // Do the simple null-frac and width stats
    stats.stanullfrac = Math.fround(null_cnt / samplerows);
    if (is_varwidth) {
      stats.stawidth = Math.trunc(total_width / nonnull_cnt);
    } else {
      stats.stawidth = stats.attrtype.typlen;
    }
    // Count the number of values we found multiple times
    summultiple = 0;
    for (nmultiple = 0; nmultiple < track_cnt; nmultiple++) {
      if (TrackItem.at(track, nmultiple).count === 1) {
        break;
      }
      summultiple += TrackItem.at(track, nmultiple).count;
    }
    if (nmultiple === 0) {
      // If we found no repeated non-null values, assume it's a unique
      // column; but be sure to discount for any nulls we found.
      stats.stadistinct = Math.fround(-1 * (1 - stats.stanullfrac));
    } else if (track_cnt < track_max && toowide_cnt === 0 && nmultiple === track_cnt) {
      // Our track list includes every value in the sample, and every
      // value appeared more than once.  Assume the column has just
      // these values.  (This case is meant to address columns with
      // small, fixed sets of possible values, such as boolean or enum
      // columns.  If there are any values that appear just once in the
      // sample, including too-wide values, we should assume that that's
      // not what we're dealing with.)
      stats.stadistinct = Math.fround(track_cnt);
    } else {
      // Estimate the number of distinct values using the estimator
      // proposed by Haas and Stokes in IBM Research Report RJ 10025:
      //   n*d / (n - f1 + f1*n/N)
      // where f1 is the number of distinct values that occurred
      // exactly once in our sample of n rows (from a total of N),
      // and d is the total number of distinct values in the sample.
      // This is their Duj1 estimator; the other estimators they
      // recommend are considerably more complex, and are numerically
      // very unstable when n is much smaller than N.
      //
      // In this calculation, we consider only non-nulls.  We used to
      // include rows with null values in the n and N counts, but that
      // leads to inaccurate answers in columns with many nulls, and
      // it's intuitively bogus anyway considering the desired result is
      // the number of distinct non-null values.
      //
      // We assume (not very reliably!) that all the multiply-occurring
      // values are reflected in the final track[] list, and the other
      // nonnull values all appeared but once.  (XXX this usually
      // results in a drastic overestimate of ndistinct.  Can we do
      // any better?)
      const f1: number = nonnull_cnt - summultiple;
      const d: number = f1 + nmultiple;
      const n: number = samplerows - null_cnt;
      const N: number = totalrows * (1 - stats.stanullfrac);
      let stadistinct: number = 0;
      // N == 0 shouldn't happen, but just in case ...
      if (N > 0) {
        stadistinct = n * d / (n - f1 + f1 * n / N);
      } else {
        stadistinct = 0;
      }
      // Clamp to sane range in case of roundoff error
      if (stadistinct < d) {
        stadistinct = d;
      }
      if (stadistinct > N) {
        stadistinct = N;
      }
      // And round to integer
      stats.stadistinct = Math.fround(floor(stadistinct + 0.5));
    }
    // If we estimated the number of distinct values at more than 10% of
    // the total row count (a very arbitrary limit), then assume that
    // stadistinct should scale with the row count rather than be a fixed
    // value.
    if (stats.stadistinct > 0.1 * totalrows) {
      stats.stadistinct = Math.fround(-(stats.stadistinct / totalrows));
    }
    // Decide how many values are worth storing as most-common values. If
    // we are able to generate a complete MCV list (all the values in the
    // sample will fit, and we think these are all the ones in the table),
    // then do so.  Otherwise, store only those values that are
    // significantly more common than the values not in the list.
    //
    // Note: the first of these cases is meant to address columns with
    // small, fixed sets of possible values, such as boolean or enum
    // columns.  If we can *completely* represent the column population by
    // an MCV list that will fit into the stats target, then we should do
    // so and thus provide the planner with complete information.  But if
    // the MCV list is not complete, it's generally worth being more
    // selective, and not just filling it all the way up to the stats
    // target.
    if (track_cnt < track_max && toowide_cnt === 0 && stats.stadistinct > Math.fround(0) && track_cnt <= num_mcv) {
      // Track list includes all values seen, and all will fit
      num_mcv = track_cnt;
    } else {
      let mcv_counts: Arr<number> = null;
      // Incomplete list; decide how many values are worth keeping
      if (num_mcv > track_cnt) {
        num_mcv = track_cnt;
      }
      if (num_mcv > 0) {
        mcv_counts = numbers(Int32Array, num_mcv);
        for (i = 0; i < num_mcv; i++) {
          mcv_counts[i] = TrackItem.at(track, i).count;
        }
        num_mcv = analyze_mcv_list(mcv_counts, num_mcv, stats.stadistinct, stats.stanullfrac, samplerows, totalrows);
      }
    }
    // Generate MCV slot entry
    if (num_mcv > 0) {
      let old_context: MemoryContextData = null;
      let mcv_values: Arr<Datum> = null;
      let mcv_freqs: Arr<number> = null;
      // Must copy the target values into anl_context
      old_context = MemoryContextSwitchTo(stats.anl_context);
      mcv_values = newArray<Datum>(num_mcv, 0);
      mcv_freqs = numbers(Float32Array, num_mcv);
      for (i = 0; i < num_mcv; i++) {
        mcv_values[i] = datumCopy(TrackItem.at(track, i).value, stats.attrtype.typbyval, stats.attrtype.typlen);
        mcv_freqs[i] = Math.fround(TrackItem.at(track, i).count / samplerows);
      }
      MemoryContextSwitchTo(old_context);
      stats.stakind[0] = STATISTIC_KIND_MCV;
      stats.staop[0] = mystats.eqopr;
      stats.stacoll[0] = stats.attrcollid;
      stats.stanumbers[0] = mcv_freqs;
      stats.numnumbers[0] = num_mcv;
      stats.stavalues[0] = mcv_values;
      stats.numvalues[0] = num_mcv;
      // Accept the defaults for stats->statypid and others. They have
      // been set before we were called (see vacuum.h)
    }
  } else if (null_cnt > 0) {
    // We found only nulls; assume the column is entirely null
    stats.stats_valid = true;
    stats.stanullfrac = Math.fround(1);
    if (is_varwidth) {
      stats.stawidth = 0; // "unknown"
    } else {
      stats.stawidth = stats.attrtype.typlen;
    }
    stats.stadistinct = Math.fround(0); // "unknown"
  }
  // We don't need to bother cleaning up any of our temporary palloc's
}

/**
 * compute_scalar_stats() -- compute column statistics
 *
 * We use this when we can find "=" and "<" operators for the datatype.
 *
 * We determine the fraction of non-null rows, the average width, the
 * most common values, the (estimated) number of distinct values, the
 * distribution histogram, and the correlation of physical to logical order.
 *
 * The desired stats can be determined fairly easily after sorting the
 * data values into order.
 */
export function compute_scalar_stats(stats: VacAttrStats, fetchfunc: AnalyzeAttrFetchFunc, samplerows: number, totalrows: number): void {
  let i: number = 0;
  let null_cnt: number = 0;
  let nonnull_cnt: number = 0;
  let toowide_cnt: number = 0;
  let total_width: number = 0;
  const is_varlena: boolean = !stats.attrtype.typbyval && stats.attrtype.typlen === -1;
  const is_varwidth: boolean = !stats.attrtype.typbyval && stats.attrtype.typlen < 0;
  let corr_xysum: number = 0;
  let values: ScalarItem = null;
  let values_cnt: number = 0;
  let tupnoLink: Arr<number> = null;
  let track: ScalarMCVItem = null;
  let track_cnt: number = 0;
  let num_mcv: number = stats.attstattarget;
  const num_bins: number = stats.attstattarget;
  const mystats: StdAnalyzeData = stats.extra_data;
  values = allocObjs(ScalarItem, samplerows);
  tupnoLink = numbers(Int32Array, samplerows);
  track = allocObjs(ScalarMCVItem, num_mcv);
  const ssup = new SortSupportData();
  ssup.ssup_cxt = CurrentMemoryContext;
  ssup.ssup_collation = stats.attrcollid;
  ssup.ssup_nulls_first = false;
  // For now, don't perform abbreviated key conversion, because full values
  // are required for MCV slot generation.  Supporting that optimization
  // would necessitate teaching compare_scalars() to call a tie-breaker.
  ssup.abbreviate = false;
  PrepareSortSupportFromOrderingOp(mystats.ltopr, ssup);
  // Initial scan to find sortable values
  for (i = 0; i < samplerows; i++) {
    let value: Datum = 0;
    const isnull = [false];
    vacuum_delay_point(true);
    value = fetchfunc(stats, i, isnull);
    // Check for null/nonnull
    if (isnull[0]) {
      null_cnt++;
      continue;
    }
    nonnull_cnt++;
    // If it's a variable-width field, add up widths for average width
    // calculation.  Note that if the value is toasted, we use the toasted
    // width.  We don't bother with this calculation if it's a fixed-width
    // type.
    if (is_varlena) {
      total_width += VARSIZE_ANY(DatumGetPointer(value));
      // If the value is toasted, we want to detoast it just once to
      // avoid repeated detoastings and resultant excess memory usage
      // during the comparisons.  Also, check to see if the value is
      // excessively wide, and if so don't detoast at all --- just
      // ignore the value.
      if (toast_raw_datum_size(value) > WIDTH_THRESHOLD) {
        toowide_cnt++;
        continue;
      }
      value = pg_detoast_datum(DatumGetPointer(value)) ?? 0;
    } else if (is_varwidth) {
      // must be cstring
      total_width += strlen(DatumGetCString(value)) + 1;
    }
    // Add it to the list to be sorted
    ScalarItem.at(values, values_cnt).value = value;
    ScalarItem.at(values, values_cnt).tupno = values_cnt;
    tupnoLink[values_cnt] = values_cnt;
    values_cnt++;
  }
  // We can only compute real stats if we found some sortable values.
  if (values_cnt > 0) {
    let ndistinct: number = 0;
    let nmultiple: number = 0;
    let num_hist: number = 0;
    let dups_cnt: number = 0;
    // # distinct values in sample
    // # that appear multiple times
    let slot_idx: number = 0;
    const cxt = new CompareScalarsContext();
    // Sort the collected values
    cxt.ssup = ssup;
    cxt.tupnoLink = tupnoLink;
    qsort_interruptible(values, values_cnt, ScalarItem.$size, compare_scalars, cxt);
    // Now scan the values in order, find the most common ones, and also
    // accumulate ordering-correlation statistics.
    //
    // To determine which are most common, we first have to count the
    // number of duplicates of each value.  The duplicates are adjacent in
    // the sorted list, so a brute-force approach is to compare successive
    // datum values until we find two that are not equal. However, that
    // requires N-1 invocations of the datum comparison routine, which are
    // completely redundant with work that was done during the sort.  (The
    // sort algorithm must at some point have compared each pair of items
    // that are adjacent in the sorted order; otherwise it could not know
    // that it's ordered the pair correctly.) We exploit this by having
    // compare_scalars remember the highest tupno index that each
    // ScalarItem has been found equal to.  At the end of the sort, a
    // ScalarItem's tupnoLink will still point to itself if and only if it
    // is the last item of its group of duplicates (since the group will
    // be ordered by tupno).
    corr_xysum = 0;
    ndistinct = 0;
    nmultiple = 0;
    dups_cnt = 0;
    for (i = 0; i < values_cnt; i++) {
      const tupno: number = ScalarItem.at(values, i).tupno;
      corr_xysum += i * tupno;
      dups_cnt++;
      if (tupnoLink[tupno] === tupno) {
        // Reached end of duplicates of this value
        ndistinct++;
        if (dups_cnt > 1) {
          nmultiple++;
          if (track_cnt < num_mcv || dups_cnt > ScalarMCVItem.at(track, track_cnt - 1).count) {
            // Found a new item for the mcv list; find its
            // position, bubbling down old items if needed. Loop
            // invariant is that j points at an empty/ replaceable
            // slot.
            let j: number = 0;
            if (track_cnt < num_mcv) {
              track_cnt++;
            }
            for (j = track_cnt - 1; j > 0; j--) {
              if (dups_cnt <= ScalarMCVItem.at(track, j - 1).count) {
                break;
              }
              ScalarMCVItem.at(track, j).count = ScalarMCVItem.at(track, j - 1).count;
              ScalarMCVItem.at(track, j).first = ScalarMCVItem.at(track, j - 1).first;
            }
            ScalarMCVItem.at(track, j).count = dups_cnt;
            ScalarMCVItem.at(track, j).first = i + 1 - dups_cnt;
          }
        }
        dups_cnt = 0;
      }
    }
    stats.stats_valid = true;
    // Do the simple null-frac and width stats
    stats.stanullfrac = Math.fround(null_cnt / samplerows);
    if (is_varwidth) {
      stats.stawidth = Math.trunc(total_width / nonnull_cnt);
    } else {
      stats.stawidth = stats.attrtype.typlen;
    }
    if (nmultiple === 0) {
      // If we found no repeated non-null values, assume it's a unique
      // column; but be sure to discount for any nulls we found.
      stats.stadistinct = Math.fround(-1 * (1 - stats.stanullfrac));
    } else if (toowide_cnt === 0 && nmultiple === ndistinct) {
      // Every value in the sample appeared more than once.  Assume the
      // column has just these values.  (This case is meant to address
      // columns with small, fixed sets of possible values, such as
      // boolean or enum columns.  If there are any values that appear
      // just once in the sample, including too-wide values, we should
      // assume that that's not what we're dealing with.)
      stats.stadistinct = Math.fround(ndistinct);
    } else {
      // Estimate the number of distinct values using the estimator
      // proposed by Haas and Stokes in IBM Research Report RJ 10025:
      //   n*d / (n - f1 + f1*n/N)
      // where f1 is the number of distinct values that occurred
      // exactly once in our sample of n rows (from a total of N),
      // and d is the total number of distinct values in the sample.
      // This is their Duj1 estimator; the other estimators they
      // recommend are considerably more complex, and are numerically
      // very unstable when n is much smaller than N.
      //
      // In this calculation, we consider only non-nulls.  We used to
      // include rows with null values in the n and N counts, but that
      // leads to inaccurate answers in columns with many nulls, and
      // it's intuitively bogus anyway considering the desired result is
      // the number of distinct non-null values.
      //
      // Overwidth values are assumed to have been distinct.
      const f1: number = ndistinct - nmultiple + toowide_cnt;
      const d: number = f1 + nmultiple;
      const n: number = samplerows - null_cnt;
      const N: number = totalrows * (1 - stats.stanullfrac);
      let stadistinct: number = 0;
      // N == 0 shouldn't happen, but just in case ...
      if (N > 0) {
        stadistinct = n * d / (n - f1 + f1 * n / N);
      } else {
        stadistinct = 0;
      }
      // Clamp to sane range in case of roundoff error
      if (stadistinct < d) {
        stadistinct = d;
      }
      if (stadistinct > N) {
        stadistinct = N;
      }
      // And round to integer
      stats.stadistinct = Math.fround(floor(stadistinct + 0.5));
    }
    // If we estimated the number of distinct values at more than 10% of
    // the total row count (a very arbitrary limit), then assume that
    // stadistinct should scale with the row count rather than be a fixed
    // value.
    if (stats.stadistinct > 0.1 * totalrows) {
      stats.stadistinct = Math.fround(-(stats.stadistinct / totalrows));
    }
    // Decide how many values are worth storing as most-common values. If
    // we are able to generate a complete MCV list (all the values in the
    // sample will fit, and we think these are all the ones in the table),
    // then do so.  Otherwise, store only those values that are
    // significantly more common than the values not in the list.
    //
    // Note: the first of these cases is meant to address columns with
    // small, fixed sets of possible values, such as boolean or enum
    // columns.  If we can *completely* represent the column population by
    // an MCV list that will fit into the stats target, then we should do
    // so and thus provide the planner with complete information.  But if
    // the MCV list is not complete, it's generally worth being more
    // selective, and not just filling it all the way up to the stats
    // target.
    if (track_cnt === ndistinct && toowide_cnt === 0 && stats.stadistinct > Math.fround(0) && track_cnt <= num_mcv) {
      // Track list includes all values seen, and all will fit
      num_mcv = track_cnt;
    } else {
      let mcv_counts: Arr<number> = null;
      // Incomplete list; decide how many values are worth keeping
      if (num_mcv > track_cnt) {
        num_mcv = track_cnt;
      }
      if (num_mcv > 0) {
        mcv_counts = numbers(Int32Array, num_mcv);
        for (i = 0; i < num_mcv; i++) {
          mcv_counts[i] = ScalarMCVItem.at(track, i).count;
        }
        num_mcv = analyze_mcv_list(mcv_counts, num_mcv, stats.stadistinct, stats.stanullfrac, samplerows, totalrows);
      }
    }
    // Generate MCV slot entry
    if (num_mcv > 0) {
      let old_context: MemoryContextData = null;
      let mcv_values: Arr<Datum> = null;
      let mcv_freqs: Arr<number> = null;
      // Must copy the target values into anl_context
      old_context = MemoryContextSwitchTo(stats.anl_context);
      mcv_values = newArray<Datum>(num_mcv, 0);
      mcv_freqs = numbers(Float32Array, num_mcv);
      for (i = 0; i < num_mcv; i++) {
        mcv_values[i] = datumCopy(ScalarItem.at(values, ScalarMCVItem.at(track, i).first).value, stats.attrtype.typbyval, stats.attrtype.typlen);
        mcv_freqs[i] = Math.fround(ScalarMCVItem.at(track, i).count / samplerows);
      }
      MemoryContextSwitchTo(old_context);
      stats.stakind[slot_idx] = STATISTIC_KIND_MCV;
      stats.staop[slot_idx] = mystats.eqopr;
      stats.stacoll[slot_idx] = stats.attrcollid;
      stats.stanumbers[slot_idx] = mcv_freqs;
      stats.numnumbers[slot_idx] = num_mcv;
      stats.stavalues[slot_idx] = mcv_values;
      stats.numvalues[slot_idx] = num_mcv;
      // Accept the defaults for stats->statypid and others. They have
      // been set before we were called (see vacuum.h)
      slot_idx++;
    }
    // Generate a histogram slot entry if there are at least two distinct
    // values not accounted for in the MCV list.  (This ensures the
    // histogram won't collapse to empty or a singleton.)
    num_hist = ndistinct - num_mcv;
    if (num_hist > num_bins) {
      num_hist = num_bins + 1;
    }
    if (num_hist >= 2) {
      let old_context: MemoryContextData = null;
      let hist_values: Arr<Datum> = null;
      let nvals: number = 0;
      let pos: number = 0;
      let posfrac: number = 0;
      let delta: number = 0;
      let deltafrac: number = 0;
      // Sort the MCV items into position order to speed next loop
      qsort_interruptible(track, num_mcv, ScalarMCVItem.$size, compare_mcvs, null);
      // Collapse out the MCV items from the values[] array.
      //
      // Note we destroy the values[] array here... but we don't need it
      // for anything more.  We do, however, still need values_cnt.
      // nvals will be the number of remaining entries in values[].
      if (num_mcv > 0) {
        let src: number = 0;
        let dest: number = 0;
        let j: number = 0;
        src = dest = 0;
        j = 0; // index of next interesting MCV item
        while (src < values_cnt) {
          let ncopy: number = 0;
          if (j < num_mcv) {
            const first: number = ScalarMCVItem.at(track, j).first;
            if (src >= first) {
              // advance past this MCV item
              src = first + ScalarMCVItem.at(track, j).count;
              j++;
              continue;
            }
            ncopy = first - src;
          } else {
            ncopy = values_cnt - src;
          }
          copyAs(ScalarItem.at(values, dest), "obj", ScalarItem.at(values, src), "obj", ncopy * ScalarItem.$size);
          src += ncopy;
          dest += ncopy;
        }
        nvals = dest;
      } else {
        nvals = values_cnt;
      }
      // Must copy the target values into anl_context
      old_context = MemoryContextSwitchTo(stats.anl_context);
      hist_values = newArray<Datum>(num_hist, 0);
      // The object of this loop is to copy the first and last values[]
      // entries along with evenly-spaced values in between.  So the
      // i'th value is values[(i * (nvals - 1)) / (num_hist - 1)].  But
      // computing that subscript directly risks integer overflow when
      // the stats target is more than a couple thousand.  Instead we
      // add (nvals - 1) / (num_hist - 1) to pos at each step, tracking
      // the integral and fractional parts of the sum separately.
      delta = Math.trunc((nvals - 1) / (num_hist - 1));
      deltafrac = (nvals - 1) % (num_hist - 1);
      pos = posfrac = 0;
      for (i = 0; i < num_hist; i++) {
        hist_values[i] = datumCopy(ScalarItem.at(values, pos).value, stats.attrtype.typbyval, stats.attrtype.typlen);
        pos += delta;
        posfrac += deltafrac;
        if (posfrac >= num_hist - 1) {
          // fractional part exceeds 1, carry to integer part
          pos++;
          posfrac -= num_hist - 1;
        }
      }
      MemoryContextSwitchTo(old_context);
      stats.stakind[slot_idx] = STATISTIC_KIND_HISTOGRAM;
      stats.staop[slot_idx] = mystats.ltopr;
      stats.stacoll[slot_idx] = stats.attrcollid;
      stats.stavalues[slot_idx] = hist_values;
      stats.numvalues[slot_idx] = num_hist;
      // Accept the defaults for stats->statypid and others. They have
      // been set before we were called (see vacuum.h)
      slot_idx++;
    }
    // Generate a correlation entry if there are multiple values
    if (values_cnt > 1) {
      let old_context: MemoryContextData = null;
      let corrs: Arr<number> = null;
      let corr_xsum: number = 0;
      let corr_x2sum: number = 0;
      // Must copy the target values into anl_context
      old_context = MemoryContextSwitchTo(stats.anl_context);
      corrs = numbers(Float32Array, 1);
      MemoryContextSwitchTo(old_context);
      // Since we know the x and y value sets are both
      //   0, 1, ..., values_cnt-1
      // we have sum(x) = sum(y) =
      //   (values_cnt-1)*values_cnt / 2
      // and sum(x^2) = sum(y^2) =
      //   (values_cnt-1)*values_cnt*(2*values_cnt-1) / 6.
      corr_xsum = (values_cnt - 1) * values_cnt / 2;
      corr_x2sum = (values_cnt - 1) * values_cnt * (2 * values_cnt - 1) / 6;
      // And the correlation coefficient reduces to
      corrs[0] = Math.fround((values_cnt * corr_xysum - corr_xsum * corr_xsum) / (values_cnt * corr_x2sum - corr_xsum * corr_xsum));
      stats.stakind[slot_idx] = STATISTIC_KIND_CORRELATION;
      stats.staop[slot_idx] = mystats.ltopr;
      stats.stacoll[slot_idx] = stats.attrcollid;
      stats.stanumbers[slot_idx] = corrs;
      stats.numnumbers[slot_idx] = 1;
      slot_idx++;
    }
  } else if (nonnull_cnt > 0) {
    // We found some non-null values, but they were all too wide
    stats.stats_valid = true;
    // Do the simple null-frac and width stats
    stats.stanullfrac = Math.fround(null_cnt / samplerows);
    if (is_varwidth) {
      stats.stawidth = Math.trunc(total_width / nonnull_cnt);
    } else {
      stats.stawidth = stats.attrtype.typlen;
    }
    // Assume all too-wide values are distinct, so it's a unique column
    stats.stadistinct = Math.fround(-1 * (1 - stats.stanullfrac));
  } else if (null_cnt > 0) {
    // We found only nulls; assume the column is entirely null
    stats.stats_valid = true;
    stats.stanullfrac = Math.fround(1);
    if (is_varwidth) {
      stats.stawidth = 0; // "unknown"
    } else {
      stats.stawidth = stats.attrtype.typlen;
    }
    stats.stadistinct = Math.fround(0); // "unknown"
  }
  // We don't need to bother cleaning up any of our temporary palloc's
}

/**
 * Comparator for sorting ScalarItems
 *
 * Aside from sorting the items, we update the tupnoLink[] array
 * whenever two ScalarItems are found to contain equal datums.  The array
 * is indexed by tupno; for each ScalarItem, it contains the highest
 * tupno that that item's datum has been found to be equal to.  This allows
 * us to avoid additional comparisons in compute_scalar_stats().
 */
export function compare_scalars(a: any, b: any, arg: any): number {
  const da: Datum = a.value;
  const ta: number = a.tupno;
  const db: Datum = b.value;
  const tb: number = b.tupno;
  const cxt: CompareScalarsContext = arg;
  let compare: number = 0;
  compare = ApplySortComparator(da, false, db, false, cxt.ssup);
  if (compare !== 0) {
    return compare;
  }
  // The two datums are equal, so update cxt->tupnoLink[].
  if (cxt.tupnoLink[ta] < tb) {
    cxt.tupnoLink[ta] = tb;
  }
  if (cxt.tupnoLink[tb] < ta) {
    cxt.tupnoLink[tb] = ta;
  }
  // For equal datums, sort by tupno
  return ta - tb;
}

/** Comparator for sorting ScalarMCVItems by position */
export function compare_mcvs(a: any, b: any, arg: any): number {
  const da: number = a.first;
  const db: number = b.first;
  return da - db;
}

/**
 * Analyze the list of common values in the sample and decide how many are
 * worth storing in the table's MCV list.
 *
 * mcv_counts is assumed to be a list of the counts of the most common values
 * seen in the sample, starting with the most common.  The return value is the
 * number that are significantly more common than the values not in the list,
 * and which are therefore deemed worth storing in the table's MCV list.
 */
export function analyze_mcv_list(mcv_counts: Arr<number>, num_mcv: number, stadistinct: number, stanullfrac: number, samplerows: number, totalrows: number): number {
  let ndistinct_table: number = 0;
  let sumcount: number = 0;
  let i: number = 0;
  // If the entire table was sampled, keep the whole list.  This also
  // protects us against division by zero in the code below.
  if (samplerows === totalrows || totalrows <= 1) {
    return num_mcv;
  }
  // Re-extract the estimated number of distinct nonnull values in table
  ndistinct_table = stadistinct;
  if (ndistinct_table < 0) {
    ndistinct_table = -ndistinct_table * totalrows;
  }
  // Exclude the least common values from the MCV list, if they are not
  // significantly more common than the estimated selectivity they would
  // have if they weren't in the list.  All non-MCV values are assumed to be
  // equally common, after taking into account the frequencies of all the
  // values in the MCV list and the number of nulls (c.f. eqsel()).
  //
  // Here sumcount tracks the total count of all but the last (least common)
  // value in the MCV list, allowing us to determine the effect of excluding
  // that value from the list.
  //
  // Note that we deliberately do this by removing values from the full
  // list, rather than starting with an empty list and adding values,
  // because the latter approach can fail to add any values if all the most
  // common values have around the same frequency and make up the majority
  // of the table, so that the overall average frequency of all values is
  // roughly the same as that of the common values.  This would lead to any
  // uncommon values being significantly overestimated.
  sumcount = 0;
  for (i = 0; i < num_mcv - 1; i++) {
    sumcount += mcv_counts[i];
  }
  while (num_mcv > 0) {
    let selec: number = 0;
    let otherdistinct: number = 0;
    let N: number = 0;
    let n: number = 0;
    let K: number = 0;
    let variance: number = 0;
    let stddev: number = 0;
    // Estimated selectivity the least common value would have if it
    // wasn't in the MCV list (c.f. eqsel()).
    selec = 1 - sumcount / samplerows - stanullfrac;
    if (selec < 0) {
      selec = 0;
    }
    if (selec > 1) {
      selec = 1;
    }
    otherdistinct = ndistinct_table - (num_mcv - 1);
    if (otherdistinct > 1) {
      selec /= otherdistinct;
    }
    // If the value is kept in the MCV list, its population frequency is
    // assumed to equal its sample frequency.  We use the lower end of a
    // textbook continuity-corrected Wald-type confidence interval to
    // determine if that is significantly more common than the non-MCV
    // frequency --- specifically we assume the population frequency is
    // highly likely to be within around 2 standard errors of the sample
    // frequency, which equates to an interval of 2 standard deviations
    // either side of the sample count, plus an additional 0.5 for the
    // continuity correction.  Since we are sampling without replacement,
    // this is a hypergeometric distribution.
    //
    // XXX: Empirically, this approach seems to work quite well, but it
    // may be worth considering more advanced techniques for estimating
    // the confidence interval of the hypergeometric distribution.
    N = totalrows;
    n = samplerows;
    K = N * mcv_counts[num_mcv - 1] / n;
    variance = n * K * (N - K) * (N - n) / (N * N * (N - 1));
    stddev = sqrt(variance);
    if (mcv_counts[num_mcv - 1] > selec * samplerows + 2 * stddev + 0.5) {
      // The value is significantly more common than the non-MCV
      // selectivity would suggest.  Keep it, and all the other more
      // common values in the list.
      break;
    } else {
      // Discard this value and consider the next least common value
      num_mcv--;
      if (num_mcv === 0) {
        break;
      }
      sumcount -= mcv_counts[num_mcv - 1];
    }
  }
  return num_mcv;
}

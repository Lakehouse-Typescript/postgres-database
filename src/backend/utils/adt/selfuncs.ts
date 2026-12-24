// selfuncs.c
//   Selectivity functions and index cost estimation functions for
//   standard operators and index access methods.
//
//   Selectivity routines are registered in the pg_operator catalog
//   in the "oprrest" and "oprjoin" attributes.
//
//   Index cost functions are located via the index AM's API struct,
//   which is obtained from the handler function registered in pg_am.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/selfuncs.c
import { brinGetStats } from '../../access/brin/brin.ts';
import { index_deform_tuple } from '../../access/common/indextuple.ts';
import { ScanKeyEntryInitialize } from '../../access/common/scankey.ts';
import { ginGetStats } from '../../access/gin/ginutil.ts';
import { visibilitymap_get_status } from '../../access/heap/visibilitymap.ts';
import { IndexAmTranslateCompareType, IndexAmTranslateStrategy } from '../../access/index/amapi.ts';
import { index_beginscan, index_close, index_endscan, index_fetch_heap, index_getnext_tid, index_open, index_rescan } from '../../access/index/indexam.ts';
import { table_close, table_open } from '../../access/table/table.ts';
import { table_slot_create } from '../../access/table/tableam.ts';
import { pg_attribute_aclcheck, pg_attribute_aclcheck_all, pg_class_aclcheck } from '../../catalog/aclchk.ts';
import { ExecDropSingleTupleTableSlot } from '../../executor/execTuples.ts';
import { hash_agg_entry_size } from '../../executor/nodeAgg.ts';
import { bms_add_member, bms_difference, bms_free, bms_get_singleton_member, bms_is_member, bms_is_subset, bms_make_singleton, bms_next_member, bms_num_members, bms_overlap } from '../../nodes/bitmapset.ts';
import { equal } from '../../nodes/equalfuncs.ts';
import { lappend, list_concat, list_copy, list_delete_nth_cell, list_free, list_free_deep, list_make1_impl, list_make2_impl, list_member_int, list_member_ptr } from '../../nodes/list.ts';
import { makeConst } from '../../nodes/makefuncs.ts';
import { exprCollation, exprType, exprTypmod, expression_tree_mutator_impl, expression_tree_walker_impl } from '../../nodes/nodeFuncs.ts';
import { clause_selectivity, clauselist_selectivity } from '../../optimizer/path/clausesel.ts';
import { clamp_row_est, cost_qual_eval_node, cpu_index_tuple_cost, cpu_operator_cost, index_pages_fetched } from '../../optimizer/path/costsize.ts';
import { exprs_known_equal } from '../../optimizer/path/equivclass.ts';
import { match_index_to_operand } from '../../optimizer/path/indxpath.ts';
import { NumRelids, contain_volatile_functions, estimate_expression_value, expression_returns_set_rows } from '../../optimizer/util/clauses.ts';
import { has_unique_index, join_selectivity, restriction_selectivity } from '../../optimizer/util/plancat.ts';
import { predicate_implied_by } from '../../optimizer/util/predtest.ts';
import { find_base_rel, find_base_rel_noerr, find_join_rel } from '../../optimizer/util/relnode.ts';
import { pull_var_clause, pull_varnos } from '../../optimizer/util/var.ts';
import { targetIsInSortList } from '../../parser/parse_clause.ts';
import { getRTEPermissionInfo, get_tle_by_resno } from '../../parser/parse_relation.ts';
import { remove_nulling_relids } from '../../rewrite/rewriteManip.ts';
import { statext_expressions_load } from '../../statistics/extended_stats.ts';
import { statext_ndistinct_load } from '../../statistics/mvdistinct.ts';
import { ReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { GlobalVisTestFor } from '../../storage/ipc/procarray.ts';
import { scalararraysel_containment } from './array_selfuncs.ts';
import { array_contains_nulls, deconstruct_array } from './arrayfuncs.ts';
import { ArrayGetNItems } from './arrayutils.ts';
import { date2timestamp_no_overflow } from './date.ts';
import { datumCopy, datum_image_eq } from './datum.ts';
import { convert_network_to_scalar } from './network.ts';
import { numeric_float8_no_overflow } from './numeric.ts';
import { pg_newlocale_from_collation, pg_strxfrm } from './pg_locale.ts';
import { text_to_cstring } from './varlena.ts';
import { comparison_ops_are_compatible, free_attstatsslot, get_attstatsslot, get_base_element_type, get_commutator, get_func_leakproof, get_func_name, get_negator, get_op_hash_functions_ext, get_op_opfamily_properties, get_op_opfamily_strategy, get_opcode, get_opfamily_member, get_opfamily_method, get_opfamily_proc, get_oprjoin, get_oprrest, get_rel_name, get_typlenbyval, get_typlenbyvalalign } from '../cache/lsyscache.ts';
import { get_tablespace_page_costs } from '../cache/spccache.ts';
import { ReleaseSysCache, SearchSysCache3 } from '../cache/syscache.ts';
import { lookup_type_cache } from '../cache/typcache.ts';
import { errmsg_internal } from '../error/elog.ts';
import { DirectFunctionCall1Coll, DirectFunctionCall5Coll, FunctionCall2Coll, FunctionCall4Coll, FunctionCall5Coll, FunctionCall7Coll, fmgr_info, pg_detoast_datum, pg_detoast_datum_packed, set_fn_opclass_options } from '../fmgr/fmgr.ts';
import { GetUserId } from '../init/miscinit.ts';
import { CurrentMemoryContext, MemoryContextDelete, pstrdup } from '../mmgr/mcxt.ts';
import { InvalidAttrNumber } from '../../../include/access/attnum.ts';
import { BRIN_DEFAULT_PAGES_PER_RANGE, BrinStatsData } from '../../../include/access/brin.ts';
import { REVMAP_PAGE_MAXITEMS } from '../../../include/access/brin_page.ts';
import { COMPARE_GE, COMPARE_GT, COMPARE_LE, COMPARE_LT } from '../../../include/access/cmptype.ts';
import { GIN_EXTRACTQUERY_PROC, GIN_SEARCH_MODE_DEFAULT, GIN_SEARCH_MODE_INCLUDE_EMPTY, GinStatsData } from '../../../include/access/gin.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { BackwardScanDirection, ForwardScanDirection } from '../../../include/access/sdir.ts';
import { SK_ISNULL, SK_SEARCHNOTNULL, ScanKeyData } from '../../../include/access/skey.ts';
import { BTEqualStrategyNumber, BTLessStrategyNumber, InvalidStrategy } from '../../../include/access/stratnum.ts';
import { FirstLowInvalidHeapAttributeNumber, SelfItemPointerAttributeNumber, TableOidAttributeNumber } from '../../../include/access/sysattr.ts';
import { SO_NONE } from '../../../include/access/tableam.ts';
import { NameData } from '../../../include/c.ts';
import { RELKIND_FOREIGN_TABLE, RELKIND_MATVIEW, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION } from '../../../include/catalog/pg_class_d.ts';
import { DEFAULT_COLLATION_OID } from '../../../include/catalog/pg_collation_d.ts';
import { BooleanEqualOperator } from '../../../include/catalog/pg_operator_d.ts';
import { FormData_pg_statistic } from '../../../include/catalog/pg_statistic.ts';
import { STATISTIC_KIND_CORRELATION, STATISTIC_KIND_DECHIST, STATISTIC_KIND_HISTOGRAM, STATISTIC_KIND_MCV } from '../../../include/catalog/pg_statistic_d.ts';
import { STATS_EXT_EXPRESSIONS, STATS_EXT_NDISTINCT } from '../../../include/catalog/pg_statistic_ext_d.ts';
import { BOOLOID, BPCHAROID, BYTEAOID, CHAROID, CIDROID, DATEOID, FLOAT4OID, FLOAT8OID, INETOID, INT2OID, INT4OID, INT8OID, INTERVALOID, MACADDR8OID, MACADDROID, NAMEOID, NUMERICOID, OIDOID, REGCLASSOID, REGCOLLATIONOID, REGCONFIGOID, REGDATABASEOID, REGDICTIONARYOID, REGNAMESPACEOID, REGOPERATOROID, REGOPEROID, REGPROCEDUREOID, REGPROCOID, REGROLEOID, REGTYPEOID, TEXTOID, TIDOID, TIMEOID, TIMESTAMPOID, TIMESTAMPTZOID, TIMETZOID, VARCHAROID } from '../../../include/catalog/pg_type_d.ts';
import { STATRELATTINH } from '../../../include/catalog/syscache_ids.ts';
import { DAYS_PER_YEAR, MONTHS_PER_YEAR, USECS_PER_DAY } from '../../../include/datatype/timestamp.ts';
import { ExecClearTuple } from '../../../include/executor/tuptable.inline.ts';
import { FmgrInfo, FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import { MCVHashTable_hash } from '../../../include/lib/generated_types.ts';
import { get_leftop, get_rightop, is_funcclause, is_opclause } from '../../../include/nodes/nodeFuncs.inline.ts';
import { JOIN_ANTI, JOIN_FULL, JOIN_INNER, JOIN_LEFT, JOIN_SEMI, T_ArrayCoerceExpr, T_ArrayExpr, T_CaseTestExpr, T_Const, T_List, T_NullTest, T_OpExpr, T_PlaceHolderVar, T_RelabelType, T_RestrictInfo, T_RowCompareExpr, T_ScalarArrayOpExpr, T_Var } from '../../../include/nodes/nodes.ts';
import { ACL_SELECT, RTE_CTE, RTE_RELATION, RTE_SUBQUERY, RTE_VALUES } from '../../../include/nodes/parsenodes.ts';
import { QualCost } from '../../../include/nodes/pathnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { for_each_from_setup, list_head, list_length, list_make_ptr_cell, list_nth, list_nth_cell, list_nth_int, lnext } from '../../../include/nodes/pg_list.inline.ts';
import { CaseTestExpr, IS_FALSE, IS_NOT_FALSE, IS_NOT_NULL, IS_NOT_TRUE, IS_NOT_UNKNOWN, IS_NULL, IS_TRUE, IS_UNKNOWN } from '../../../include/nodes/primnodes.ts';
import { PVC_RECURSE_AGGREGATES, PVC_RECURSE_PLACEHOLDERS, PVC_RECURSE_WINDOWFUNCS } from '../../../include/optimizer/optimizer.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { pg_nextpower2_64 } from '../../../include/port/pg_bitutils.inline.ts';
import { NullableDatum } from '../../../include/postgres.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetBlockNumberNoCheck, ItemPointerGetOffsetNumberNoCheck } from '../../../include/storage/itemptr.inline.ts';
import { NoLock } from '../../../include/storage/lockdefs.ts';
import { ACLCHECK_OK, ACLMASK_ALL } from '../../../include/utils/acl.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { DatumGetDateADT, DatumGetTimeADT, DatumGetTimeTzADTP } from '../../../include/utils/date.inline.ts';
import { F_EQJOINSEL, F_EQSEL, F_NEQJOINSEL, F_NEQSEL } from '../../../include/utils/fmgroids.ts';
import { ATTSTATSSLOT_NUMBERS, ATTSTATSSLOT_VALUES, AttStatsSlot } from '../../../include/utils/lsyscache.ts';
import { MCXT_ALLOC_HUGE, MCXT_ALLOC_ZERO } from '../../../include/utils/palloc.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { DEFAULT_EQ_SEL, DEFAULT_INEQ_SEL, DEFAULT_MATCHING_SEL, DEFAULT_NOT_UNK_SEL, DEFAULT_NUM_DISTINCT, DEFAULT_RANGE_INEQ_SEL, DEFAULT_UNK_SEL, EstimationInfo, GenericCosts, SELFLAG_USED_DEFAULT, VariableStatData } from '../../../include/utils/selfuncs.ts';
import { SNAPSHOT_NON_VACUUMABLE, SnapshotData } from '../../../include/utils/snapshot.ts';
import { DatumGetIntervalP, DatumGetTimestamp, DatumGetTimestampTz } from '../../../include/utils/timestamp.inline.ts';
import { TYPECACHE_EQ_OPR } from '../../../include/utils/typcache.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, allocArray, allocObjs, arrAt, byteBox, elemAt, fieldBox, fillAs, firstOf, makeNode, memOf, newArray, offOf, ptrTo, setArr, subArr, toInt16, typed, zeroArr } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetChar, DatumGetFloat4, DatumGetFloat8, DatumGetInt16, DatumGetInt32, DatumGetInt64, DatumGetObjectId, DatumGetPointer, DatumGetUInt32, Float8GetDatum, Int16GetDatum, Int32GetDatum, ObjectIdGetDatum, UInt16GetDatum, VARDATA_ANY, VARSIZE_ANY_EXHDR, callInfo } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { ceil, fabs, floor, log, pow, rint, strcmp, strlen } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, MemoryContextAllocExtended, palloc, pfree } from '../../../runtime/memory.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { CompareType } from '../../../include/access/cmptype.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { IndexScanDescData } from '../../../include/access/relscan.ts';
import type { ScanDirection } from '../../../include/access/sdir.ts';
import type { StrategyNumber } from '../../../include/access/stratnum.ts';
import type { Index, RegProcedure } from '../../../include/c.ts';
import type { Interval } from '../../../include/datatype/timestamp.ts';
import type { TupleTableSlot } from '../../../include/executor/tuptable.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Cost, JoinType, Node, Selectivity } from '../../../include/nodes/nodes.ts';
import type { CommonTableExpr, Query, RTEPermissionInfo, RangeTblEntry } from '../../../include/nodes/parsenodes.ts';
import type { AggClauseCosts, AppendRelInfo, IndexClause, IndexOptInfo, IndexPath, Path, PlaceHolderVar, PlannerInfo, RelOptInfo, RestrictInfo, SpecialJoinInfo, StatisticExtInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForBothState, ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { ArrayCoerceExpr, ArrayExpr, BoolTestType, Const, Expr, NullTest, NullTestType, OpExpr, RelabelType, RowCompareExpr, ScalarArrayOpExpr, TargetEntry, Var } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { MVNDistinct, MVNDistinctItem } from '../../../include/statistics/statistics.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { TimeTzADT } from '../../../include/utils/date.ts';
import type { pg_locale_struct } from '../../../include/utils/pg_locale.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { get_index_stats_hook_type, get_relation_stats_hook_type } from '../../../include/utils/selfuncs.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';

export const EQJOINSEL_MCV_HASH_THRESHOLD = 200;
export const VISITED_PAGES_LIMIT = 100;
export const DEFAULT_PAGE_CPU_MULTIPLIER = 50;
export const SH_MAX_SIZE = 4294967296;
export const SH_MAX_FILLFACTOR = 0.98;
export const SH_FILLFACTOR = 0.9;
export const SH_STATUS_EMPTY = 0;
export const SH_STATUS_IN_USE = 1;
export const SH_GROW_MIN_FILLFACTOR = 0.1;

/** Entries in the simplehash hash table used by eqjoinsel_find_matches */
export class MCVHashEntry extends Struct {
  /** the value represented by this entry */
  value: Datum = 0;
  /** its index in the relevant AttStatsSlot */
  index: number = 0;
  /** hash code for the Datum */
  hash: number = 0;
  /** status code used by simplehash.h */
  status: number = 0;
  $copy(s: any): void { this.value = s.value; this.index = s.index; this.hash = s.hash; this.status = s.status; }
  $clear(): void { this.value = 0; this.index = 0; this.hash = 0; this.status = 0; }
  static at(p: MCVHashEntry, i: number): MCVHashEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["value", 0, "datum", 0], ["index", 8, "i32", 0], ["hash", 12, "u32", 0], ["status", 16, "i8", 0]];
}

/** private_data for the simplehash hash table */
export class MCVHashContext extends Struct {
  /** the equality join operator */
  equal_fcinfo: FunctionCallInfoBaseData = null;
  /** the hash function to use */
  hash_fcinfo: FunctionCallInfoBaseData = null;
  /** equality compares hash type to probe type */
  op_is_reversed: boolean = false;
  /** doing inserts or lookups? */
  insert_mode: boolean = false;
  /** typbyval of hashed data type */
  hash_typbyval$v: boolean = false;
  hash_typbyval$p: Arr<boolean> = null;
  get hash_typbyval(): boolean { const p = this.hash_typbyval$p; return p === null ? this.hash_typbyval$v : p[0]; }
  set hash_typbyval(v: boolean) { const p = this.hash_typbyval$p; if (p === null) this.hash_typbyval$v = v; else p[0] = v; }
  get hash_typbyval$(): Arr<boolean> { return (this.hash_typbyval$p ??= fieldBox(this.hash_typbyval$v, "bool")); }
  /** typlen of hashed data type */
  hash_typlen$v: number = 0;
  hash_typlen$p: Arr<number> = null;
  get hash_typlen(): number { const p = this.hash_typlen$p; return p === null ? this.hash_typlen$v : p[0]; }
  set hash_typlen(v: number) { const p = this.hash_typlen$p; if (p === null) this.hash_typlen$v = v; else p[0] = v; }
  get hash_typlen$(): Arr<number> { return (this.hash_typlen$p ??= fieldBox(this.hash_typlen$v, "i16")); }
  $copy(s: any): void { this.equal_fcinfo = s.equal_fcinfo; this.hash_fcinfo = s.hash_fcinfo; this.op_is_reversed = s.op_is_reversed; this.insert_mode = s.insert_mode; this.hash_typbyval = s.hash_typbyval; this.hash_typlen = s.hash_typlen; }
  $clear(): void { this.equal_fcinfo = null; this.hash_fcinfo = null; this.op_is_reversed = false; this.insert_mode = false; this.hash_typbyval = false; this.hash_typlen = 0; }
  static at(p: MCVHashContext, i: number): MCVHashContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["equal_fcinfo", 0, "ptr", 0], ["hash_fcinfo", 8, "ptr", 0], ["op_is_reversed", 16, "bool", 0], ["insert_mode", 17, "bool", 0], ["hash_typbyval", 18, "bool", 0], ["hash_typlen", 20, "i16", 0]];
}

/**
 * Helper routine for estimate_num_groups: add an item to a list of
 * GroupVarInfos, but only if it's not known equal to any of the existing
 * entries.
 */
export class GroupVarInfo extends Struct {
  /** might be an expression, not just a Var */
  var: Node = null;
  /** relation it belongs to */
  rel: RelOptInfo = null;
  /** # distinct values */
  ndistinct: number = 0;
  /** true if DEFAULT_NUM_DISTINCT was used */
  isdefault: boolean = false;
  $copy(s: any): void { this.var = s.var; this.rel = s.rel; this.ndistinct = s.ndistinct; this.isdefault = s.isdefault; }
  $clear(): void { this.var = null; this.rel = null; this.ndistinct = 0; this.isdefault = false; }
  static at(p: GroupVarInfo, i: number): GroupVarInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["var", 0, "ptr", 0], ["rel", 8, "ptr", 0], ["ndistinct", 16, "f64", 0], ["isdefault", 24, "bool", 0]];
}

export class GinQualCounts extends Struct {
  attHasFullScan: Arr<boolean> = newArray(32, false);
  attHasNormalScan: Arr<boolean> = newArray(32, false);
  partialEntries: number = 0;
  exactEntries: number = 0;
  searchEntries: number = 0;
  arrayScans: number = 0;
  $copy(s: any): void { setArr(this.attHasFullScan, s.attHasFullScan, 32); setArr(this.attHasNormalScan, s.attHasNormalScan, 32); this.partialEntries = s.partialEntries; this.exactEntries = s.exactEntries; this.searchEntries = s.searchEntries; this.arrayScans = s.arrayScans; }
  $clear(): void { zeroArr(this.attHasFullScan, "bool", 32, null); zeroArr(this.attHasNormalScan, "bool", 32, null); this.partialEntries = 0; this.exactEntries = 0; this.searchEntries = 0; this.arrayScans = 0; }
  static at(p: GinQualCounts, i: number): GinQualCounts { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["attHasFullScan", 0, "bool[]", 32], ["attHasNormalScan", 32, "bool[]", 32], ["partialEntries", 64, "f64", 0], ["exactEntries", 72, "f64", 0], ["searchEntries", 80, "f64", 0], ["arrayScans", 88, "f64", 0]];
}

/** For error reports. */
const $c = 'selfuncs.c';

export function MCVHashTable_compute_size(newsize: bigint): bigint {
  let size: bigint = 0n;
  size = newsize > 2n ? newsize : 2n;
  size = pg_nextpower2_64(size);
  if (BigInt.asUintN(64, 24n * size) >= 9223372036854775807n) {
    throw elog(21, 'simplehash.h', 332, 'MCVHashTable_compute_size')("hash table too large");
  }
  return size;
}

export function MCVHashTable_update_parameters(tb: MCVHashTable_hash, newsize: bigint): void {
  const size: bigint = MCVHashTable_compute_size(newsize);
  tb.size = size;
  tb.sizemask = Number(BigInt.asUintN(32, BigInt.asUintN(64, size - 1n)));
  if (tb.size === 4294967296n) {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_MAX_FILLFACTOR) >>> 0;
  } else {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_FILLFACTOR) >>> 0;
  }
}

export function MCVHashTable_initial_bucket(tb: MCVHashTable_hash, hash: number): number {
  return (hash & tb.sizemask) >>> 0;
}

export function MCVHashTable_next(tb: MCVHashTable_hash, curelem: number, startelem: number): number {
  curelem = ((curelem + 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function MCVHashTable_prev(tb: MCVHashTable_hash, curelem: number, startelem: number): number {
  curelem = ((curelem - 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function MCVHashTable_distance(tb: MCVHashTable_hash, optimal: number, bucket: number): number {
  if (optimal <= bucket) {
    return (bucket - optimal) >>> 0;
  } else {
    return Number(BigInt.asUintN(32, BigInt.asUintN(64, BigInt.asUintN(64, tb.size + BigInt(bucket)) - BigInt(optimal))));
  }
}

export function MCVHashTable_entry_hash(tb: MCVHashTable_hash, entry: MCVHashEntry): number {
  return entry.hash;
}

export function MCVHashTable_allocate(type: MCVHashTable_hash, size: number): any {
  return MemoryContextAllocExtended(type.ctx, size, MCXT_ALLOC_HUGE | MCXT_ALLOC_ZERO);
}

export function MCVHashTable_free(type: MCVHashTable_hash, pointer: any): void {
  pfree(pointer);
}

export function MCVHashTable_create(ctx: MemoryContextData, nelements: number, private_data: any): MCVHashTable_hash {
  let tb: MCVHashTable_hash = null;
  let size: bigint = 0n;
  tb = new MCVHashTable_hash();
  tb.ctx = ctx;
  tb.private_data = private_data;
  size = BigInt(Math.trunc(4294967296 < nelements / 0.9 ? 4294967296 : nelements / 0.9));
  size = MCVHashTable_compute_size(size);
  tb.data = allocObjs(MCVHashEntry, Number(size));
  MCVHashTable_update_parameters(tb, size);
  return tb;
}

export function MCVHashTable_destroy(tb: MCVHashTable_hash): void {
  MCVHashTable_free(tb, tb.data);
  pfree(tb);
}

export function MCVHashTable_grow(tb: MCVHashTable_hash, newsize: bigint): void {
  const oldsize: bigint = tb.size;
  const olddata: MCVHashEntry = tb.data;
  let newdata: MCVHashEntry = null;
  let i: number = 0;
  let startelem: number = 0;
  let copyelem: number = 0;
  newsize = MCVHashTable_compute_size(newsize);
  tb.data = allocObjs(MCVHashEntry, Number(newsize));
  MCVHashTable_update_parameters(tb, newsize);
  newdata = tb.data;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: MCVHashEntry = MCVHashEntry.at(olddata, i);
    let hash: number = 0;
    let optimal: number = 0;
    if (oldentry.status !== SH_STATUS_IN_USE) {
      startelem = i;
      break;
    }
    hash = MCVHashTable_entry_hash(tb, oldentry);
    optimal = MCVHashTable_initial_bucket(tb, hash);
    if (optimal === i) {
      startelem = i;
      break;
    }
  }
  copyelem = startelem;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: MCVHashEntry = MCVHashEntry.at(olddata, copyelem);
    if (oldentry.status === SH_STATUS_IN_USE) {
      let hash: number = 0;
      let startelem2: number = 0;
      let curelem: number = 0;
      let newentry: MCVHashEntry = null;
      hash = MCVHashTable_entry_hash(tb, oldentry);
      startelem2 = MCVHashTable_initial_bucket(tb, hash);
      curelem = startelem2;
      while (true) {
        newentry = MCVHashEntry.at(newdata, curelem);
        if (newentry.status === SH_STATUS_EMPTY) {
          break;
        }
        curelem = MCVHashTable_next(tb, curelem, startelem2);
      }
      newentry.$set(oldentry);
    }
    copyelem = (copyelem + 1) >>> 0;
    if (BigInt(copyelem) >= oldsize) {
      copyelem = 0;
    }
  }
  MCVHashTable_free(tb, olddata);
}

export function MCVHashTable_insert_hash_internal(tb: MCVHashTable_hash, key: Datum, hash: number, found: Arr<boolean>): MCVHashEntry {
  let startelem: number = 0;
  let curelem: number = 0;
  let data: MCVHashEntry = null;
  let insertdist: number = 0;
  restart$again: for (;;) {
    insertdist = 0;
    if (tb.members >= tb.grow_threshold) {
      if (tb.size === 4294967296n) {
        throw elog(21, 'simplehash.h', 635, 'MCVHashTable_insert_hash_internal')("hash table size exceeded");
      }
      MCVHashTable_grow(tb, BigInt.asUintN(64, tb.size * 2n));
    }
    data = tb.data;
    startelem = MCVHashTable_initial_bucket(tb, hash);
    curelem = startelem;
    while (true) {
      let curdist: number = 0;
      let curhash: number = 0;
      let curoptimal: number = 0;
      const entry: MCVHashEntry = MCVHashEntry.at(data, curelem);
      if (entry.status === SH_STATUS_EMPTY) {
        tb.members = (tb.members + 1) >>> 0;
        entry.value = key;
        entry.hash = hash;
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      if (hash === entry.hash && mcvs_equal(tb, entry.value, key)) {
        found[0] = true;
        return entry;
      }
      curhash = MCVHashTable_entry_hash(tb, entry);
      curoptimal = MCVHashTable_initial_bucket(tb, curhash);
      curdist = MCVHashTable_distance(tb, curoptimal, curelem);
      if (insertdist > curdist) {
        let lastentry: MCVHashEntry = entry;
        let emptyelem: number = curelem;
        let moveelem: number = 0;
        let emptydist: number = 0;
        while (true) {
          let emptyentry: MCVHashEntry = null;
          emptyelem = MCVHashTable_next(tb, emptyelem, startelem);
          emptyentry = MCVHashEntry.at(data, emptyelem);
          if (emptyentry.status === SH_STATUS_EMPTY) {
            lastentry = emptyentry;
            break;
          }
          if (++emptydist > 150 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
            tb.grow_threshold = 0;
            continue restart$again;
          }
        }
        moveelem = emptyelem;
        while (moveelem !== curelem) {
          let moveentry: MCVHashEntry = null;
          moveelem = MCVHashTable_prev(tb, moveelem, startelem);
          moveentry = MCVHashEntry.at(data, moveelem);
          lastentry.$set(moveentry);
          lastentry = moveentry;
        }
        tb.members = (tb.members + 1) >>> 0;
        entry.value = key;
        entry.hash = hash;
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      curelem = MCVHashTable_next(tb, curelem, startelem);
      insertdist = (insertdist + 1) >>> 0;
      if (insertdist > 25 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
        tb.grow_threshold = 0;
        continue restart$again;
      }
    }
    break;
  }
}

export function MCVHashTable_insert(tb: MCVHashTable_hash, key: Datum, found: Arr<boolean>): MCVHashEntry {
  const hash: number = hash_mcv(tb, key);
  return MCVHashTable_insert_hash_internal(tb, key, hash, found);
}

export function MCVHashTable_lookup_hash_internal(tb: MCVHashTable_hash, key: Datum, hash: number): MCVHashEntry {
  const startelem: number = MCVHashTable_initial_bucket(tb, hash);
  let curelem: number = startelem;
  while (true) {
    const entry: MCVHashEntry = MCVHashEntry.at(tb.data, curelem);
    if (entry.status === SH_STATUS_EMPTY) {
      return null;
    }
    if (hash === entry.hash && mcvs_equal(tb, entry.value, key)) {
      return entry;
    }
    curelem = MCVHashTable_next(tb, curelem, startelem);
  }
}

export function MCVHashTable_lookup(tb: MCVHashTable_hash, key: Datum): MCVHashEntry {
  const hash: number = hash_mcv(tb, key);
  return MCVHashTable_lookup_hash_internal(tb, key, hash);
}

// Operator selectivity estimation functions are called to estimate the
// selectivity of WHERE clauses whose top-level operator is their operator.
// We divide the problem into two cases:
//   Restriction clause estimation: the clause involves vars of just
//     one relation.
//   Join clause estimation: the clause involves vars of multiple rels.
// Join selectivity estimation is far more difficult and usually less accurate
// than restriction estimation.
//
// When dealing with the inner scan of a nestloop join, we consider the
// join's joinclauses as restriction clauses for the inner relation, and
// treat vars of the outer relation as parameters (a/k/a constants of unknown
// values).  So, restriction estimators need to be able to accept an argument
// telling which relation is to be treated as the variable.
//
// The call convention for a restriction estimator (oprrest function) is
//
//   Selectivity oprrest (PlannerInfo *root,
//              Oid operator,
//              List *args,
//              int varRelid);
//
// root: general information about the query (rtable and RelOptInfo lists
// are particularly important for the estimator).
// operator: OID of the specific operator in question.
// args: argument list from the operator clause.
// varRelid: if not zero, the relid (rtable index) of the relation to
// be treated as the variable relation.  May be zero if the args list
// is known to contain vars of only one relation.
//
// This is represented at the SQL level (in pg_proc) as
//
//   float8 oprrest (internal, oid, internal, int4);
//
// The result is a selectivity, that is, a fraction (0 to 1) of the rows
// of the relation that are expected to produce a TRUE result for the
// given operator.
//
// The call convention for a join estimator (oprjoin function) is similar
// except that varRelid is not needed, and instead join information is
// supplied:
//
//   Selectivity oprjoin (PlannerInfo *root,
//              Oid operator,
//              List *args,
//              JoinType jointype,
//              SpecialJoinInfo *sjinfo);
//
//   float8 oprjoin (internal, oid, internal, int2, internal);
//
// (Before Postgres 8.4, join estimators had only the first four of these
// parameters.  That signature is still allowed, but deprecated.)  The
// relationship between jointype and sjinfo is explained in the comments for
// clause_selectivity() --- the short version is that jointype is usually
// best ignored in favor of examining sjinfo.
//
// Join selectivity for regular inner and outer joins is defined as the
// fraction (0 to 1) of the cross product of the relations that is expected
// to produce a TRUE result for the given operator.  For both semi and anti
// joins, however, the selectivity is defined as the fraction of the left-hand
// side relation's rows that are expected to have a match (ie, at least one
// row with a TRUE result) in the right-hand side.
//
// For both oprrest and oprjoin functions, the operator's input collation OID
// (if any) is passed using the standard fmgr mechanism, so that the estimator
// function can fetch it with PG_GET_COLLATION().  Note, however, that all
// statistics in pg_statistic are currently built using the relevant column's
// collation.
// In production builds, switch to hash-based MCV matching when the lists are
// large enough to amortize hash setup cost.  (This threshold is compared to
// the sum of the lengths of the two MCV lists.  This is simplistic but seems
// to work well enough.)  In debug builds, we use a smaller threshold so that
// the regression tests cover both paths well.
// Entries in the simplehash hash table used by eqjoinsel_find_matches
// the value represented by this entry
// its index in the relevant AttStatsSlot
// hash code for the Datum
// status code used by simplehash.h
// private_data for the simplehash hash table
// the equality join operator
// the hash function to use
// equality compares hash type to probe type
// doing inserts or lookups?
// typbyval of hashed data type
// typlen of hashed data type
// forward reference
// Hooks for plugins to get control when we ask for stats
export let get_relation_stats_hook: get_relation_stats_hook_type = null;
export function set_get_relation_stats_hook(v: get_relation_stats_hook_type): get_relation_stats_hook_type { return (get_relation_stats_hook = v); }

export let get_index_stats_hook: get_index_stats_hook_type = null;
export function set_get_index_stats_hook(v: get_index_stats_hook_type): get_index_stats_hook_type { return (get_index_stats_hook = v); }

// Define support routines for MCV hash tables

/**
 *   eqsel      - Selectivity of "=" for any data types.
 *
 * Note: this routine is also used to estimate selectivity for some
 * operators that are not "=" but have comparable selectivity behavior,
 * such as "~=" (geometric approximate-match).  Even for "=", we must
 * keep in mind that the left and right datatypes may differ.
 */
export function eqsel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(eqsel_internal(fcinfo, false));
}

/** Common code for eqsel() and neqsel() */
export function eqsel_internal(fcinfo: FunctionCallInfoBaseData, negate: boolean): number {
  const root: PlannerInfo = DatumGetPointer(fcinfo.args[0].value);
  let operator: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const args: List = DatumGetPointer(fcinfo.args[2].value);
  const varRelid: number = DatumGetInt32(fcinfo.args[3].value);
  const collation: Oid = fcinfo.fncollation;
  const other = [null] as Arr<Node>;
  const varonleft = [false];
  let selec: number = 0;
  // When asked about <>, we do the estimation using the corresponding =
  // operator, then convert to <> via "1.0 - eq_selectivity - nullfrac".
  if (negate) {
    operator = get_negator(operator);
    if (operator === 0) {
      // Use default selectivity (should we raise an error instead?)
      return 1 - DEFAULT_EQ_SEL;
    }
  }
  const vardata = new VariableStatData();
  // If expression is not variable = something or something = variable, then
  // punt and return a default estimate.
  if (!get_restriction_variable(root, args, varRelid, vardata, other, varonleft)) {
    return negate ? 1 - DEFAULT_EQ_SEL : DEFAULT_EQ_SEL;
  }
  // We can do a lot better if the something is a constant.  (Note: the
  // Const might result from estimation rather than being a simple constant
  // in the query.)
  if (other[0].type === T_Const) {
    selec = var_eq_const(vardata, operator, collation, (other[0] as any as Const).constvalue, (other[0] as any as Const).constisnull, varonleft[0], negate);
  } else {
    selec = var_eq_non_const(vardata, operator, collation, other[0], varonleft[0], negate);
  }
  if (vardata.statsTuple !== null) {
    vardata.freefunc(vardata.statsTuple);
  }
  return selec;
}

/**
 * var_eq_const --- eqsel for var = const case
 *
 * This is exported so that some other estimation functions can use it.
 */
export function var_eq_const(vardata: VariableStatData, oproid: Oid, collation: Oid, constval: Datum, constisnull: boolean, varonleft: boolean, negate: boolean): number {
  let selec: number = 0;
  let nullfrac: number = 0;
  const isdefault = [false];
  let opfuncoid: Oid = 0;
  // If the constant is NULL, assume operator is strict and return zero, ie,
  // operator will never return TRUE.  (It's zero even for a negator op.)
  if (constisnull) {
    return 0;
  }
  // Grab the nullfrac for use below.  Note we allow use of nullfrac
  // regardless of security check.
  if (vardata.statsTuple !== null) {
    let stats: FormData_pg_statistic = null;
    stats = FormData_pg_statistic.of(GETSTRUCT(vardata.statsTuple));
    nullfrac = stats.stanullfrac;
  }
  // If we matched the var to a unique index, DISTINCT or GROUP-BY clause,
  // assume there is exactly one match regardless of anything else.  (This
  // is slightly bogus, since the index or clause's equality operator might
  // be different from ours, but it's much more likely to be right than
  // ignoring the information.)
  if (vardata.isunique && vardata.rel !== null && vardata.rel.tuples >= 1) {
    selec = 1 / vardata.rel.tuples;
  } else if (vardata.statsTuple !== null && statistic_proc_security_check(vardata, opfuncoid = get_opcode(oproid))) {
    let match: boolean = false;
    let i: number = 0;
    const sslot = new AttStatsSlot();
    // Is the constant "=" to any of the column's most common values?
    // (Although the given operator may not really be "=", we will assume
    // that seeing whether it returns TRUE is an appropriate test.  If you
    // don't like this, maybe you shouldn't be using eqsel for your
    // operator...)
    if (get_attstatsslot(sslot, vardata.statsTuple, STATISTIC_KIND_MCV, InvalidOid, ATTSTATSSLOT_VALUES | ATTSTATSSLOT_NUMBERS)) {
      const fcinfo: FunctionCallInfoBaseData = callInfo(2);
      const eqproc = new FmgrInfo();
      fmgr_info(opfuncoid, eqproc);
      // Save a few cycles by setting up the fcinfo struct just once.
      // Using FunctionCallInvoke directly also avoids failure if the
      // eqproc returns NULL, though really equality functions should
      // never do that.
      fcinfo.flinfo = eqproc;
      fcinfo.context = null;
      fcinfo.resultinfo = null;
      fcinfo.fncollation = collation;
      fcinfo.isnull = false;
      fcinfo.nargs = 2;
      fcinfo.args[0].isnull = false;
      fcinfo.args[1].isnull = false;
      // be careful to apply operator right way 'round
      if (varonleft) {
        fcinfo.args[1].value = constval;
      } else {
        fcinfo.args[0].value = constval;
      }
      for (i = 0; i < sslot.nvalues; i++) {
        let fresult: Datum = 0;
        if (varonleft) {
          fcinfo.args[0].value = sslot.values[i];
        } else {
          fcinfo.args[1].value = sslot.values[i];
        }
        fcinfo.isnull = false;
        fresult = fcinfo.flinfo.fn_addr(fcinfo);
        if (!fcinfo.isnull && DatumGetBool(fresult)) {
          match = true;
          break;
        }
      }
    } else {
      // no most-common-value info available
      i = 0; // keep compiler quiet
    }
    if (match) {
      // Constant is "=" to this common value.  We know selectivity
      // exactly (or as exactly as ANALYZE could calculate it, anyway).
      selec = sslot.numbers[i];
    } else {
      // Comparison is against a constant that is neither NULL nor any
      // of the common values.  Its selectivity cannot be more than
      // this:
      let sumcommon: number = 0;
      let otherdistinct: number = 0;
      for (i = 0; i < sslot.nnumbers; i++) {
        sumcommon += sslot.numbers[i];
      }
      selec = 1 - sumcommon - nullfrac;
      if (selec < 0) {
        selec = 0;
      } else if (selec > 1) {
        selec = 1;
      }
      // and in fact it's probably a good deal less. We approximate that
      // all the not-common values share this remaining fraction
      // equally, so we divide by the number of other distinct values.
      otherdistinct = get_variable_numdistinct(vardata, isdefault) - sslot.nnumbers;
      if (otherdistinct > 1) {
        selec /= otherdistinct;
      }
      // Another cross-check: selectivity shouldn't be estimated as more
      // than the least common "most common value".
      if (sslot.nnumbers > 0 && selec > sslot.numbers[sslot.nnumbers - 1]) {
        selec = sslot.numbers[sslot.nnumbers - 1];
      }
    }
    free_attstatsslot(sslot);
  } else {
    // No ANALYZE stats available, so make a guess using estimated number
    // of distinct values and assuming they are equally common. (The guess
    // is unlikely to be very good, but we do know a few special cases.)
    selec = 1 / get_variable_numdistinct(vardata, isdefault);
  }
  // now adjust if we wanted <> rather than =
  if (negate) {
    selec = 1 - selec - nullfrac;
  }
  // result should be in range, but make sure...
  if (selec < 0) {
    selec = 0;
  } else if (selec > 1) {
    selec = 1;
  }
  return selec;
}

/**
 * var_eq_non_const --- eqsel for var = something-other-than-const case
 *
 * This is exported so that some other estimation functions can use it.
 */
export function var_eq_non_const(vardata: VariableStatData, oproid: Oid, collation: Oid, other: Node, varonleft: boolean, negate: boolean): number {
  let selec: number = 0;
  let nullfrac: number = 0;
  const isdefault = [false];
  // Grab the nullfrac for use below.
  if (vardata.statsTuple !== null) {
    let stats: FormData_pg_statistic = null;
    stats = FormData_pg_statistic.of(GETSTRUCT(vardata.statsTuple));
    nullfrac = stats.stanullfrac;
  }
  // If we matched the var to a unique index, DISTINCT or GROUP-BY clause,
  // assume there is exactly one match regardless of anything else.  (This
  // is slightly bogus, since the index or clause's equality operator might
  // be different from ours, but it's much more likely to be right than
  // ignoring the information.)
  if (vardata.isunique && vardata.rel !== null && vardata.rel.tuples >= 1) {
    selec = 1 / vardata.rel.tuples;
  } else if (vardata.statsTuple !== null) {
    let ndistinct: number = 0;
    // Search is for a value that we do not know a priori, but we will
    // assume it is not NULL.  Estimate the selectivity as non-null
    // fraction divided by number of distinct values, so that we get a
    // result averaged over all possible values whether common or
    // uncommon.  (Essentially, we are assuming that the not-yet-known
    // comparison value is equally likely to be any of the possible
    // values, regardless of their frequency in the table.  Is that a good
    // idea?)
    selec = 1 - nullfrac;
    ndistinct = get_variable_numdistinct(vardata, isdefault);
    if (ndistinct > 1) {
      selec /= ndistinct;
    }
    const sslot = new AttStatsSlot();
    // Cross-check: selectivity should never be estimated as more than the
    // most common value's.
    if (get_attstatsslot(sslot, vardata.statsTuple, STATISTIC_KIND_MCV, InvalidOid, ATTSTATSSLOT_NUMBERS)) {
      if (sslot.nnumbers > 0 && selec > sslot.numbers[0]) {
        selec = sslot.numbers[0];
      }
      free_attstatsslot(sslot);
    }
  } else {
    // No ANALYZE stats available, so make a guess using estimated number
    // of distinct values and assuming they are equally common. (The guess
    // is unlikely to be very good, but we do know a few special cases.)
    selec = 1 / get_variable_numdistinct(vardata, isdefault);
  }
  // now adjust if we wanted <> rather than =
  if (negate) {
    selec = 1 - selec - nullfrac;
  }
  // result should be in range, but make sure...
  if (selec < 0) {
    selec = 0;
  } else if (selec > 1) {
    selec = 1;
  }
  return selec;
}

/**
 *   neqsel      - Selectivity of "!=" for any data types.
 *
 * This routine is also used for some operators that are not "!="
 * but have comparable selectivity behavior.  See above comments
 * for eqsel().
 */
export function neqsel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(eqsel_internal(fcinfo, true));
}

/**
 * scalarineqsel    - Selectivity of "<", "<=", ">", ">=" for scalars.
 *
 * This is the guts of scalarltsel/scalarlesel/scalargtsel/scalargesel.
 * The isgt and iseq flags distinguish which of the four cases apply.
 *
 * The caller has commuted the clause, if necessary, so that we can treat
 * the variable as being on the left.  The caller must also make sure that
 * the other side of the clause is a non-null Const, and dissect that into
 * a value and datatype.  (This definition simplifies some callers that
 * want to estimate against a computed value instead of a Const node.)
 *
 * This routine works for any datatype (or pair of datatypes) known to
 * convert_to_scalar().  If it is applied to some other datatype,
 * it will return an approximate estimate based on assuming that the constant
 * value falls in the middle of the bin identified by binary search.
 */
export function scalarineqsel(root: PlannerInfo, operator: Oid, isgt: boolean, iseq: boolean, collation: Oid, vardata: VariableStatData, constval: Datum, consttype: Oid): number {
  let stats: FormData_pg_statistic = null;
  let mcv_selec: number = 0;
  let hist_selec: number = 0;
  const sumcommon = [0];
  let selec: number = 0;
  if (vardata.statsTuple === null) {
    // No stats are available.  Typically this means we have to fall back
    // on the default estimate; but if the variable is CTID then we can
    // make an estimate based on comparing the constant to the table size.
    if (vardata.var !== null && vardata.var.type === T_Var && (vardata.var as any as Var).varattno === SelfItemPointerAttributeNumber && consttype === TIDOID) {
      let itemptr: ItemPointerData = null;
      let block: number = 0;
      let density: number = 0;
      // If the relation's empty, we're going to include all of it.
      // (This is mostly to avoid divide-by-zero below.)
      if (vardata.rel.pages === 0) {
        return 1;
      }
      itemptr = ItemPointerData.of(DatumGetPointer(constval));
      block = ItemPointerGetBlockNumberNoCheck(itemptr);
      // Determine the average number of tuples per page (density).
      //
      // Since the last page will, on average, be only half full, we can
      // estimate it to have half as many tuples as earlier pages.  So
      // give it half the weight of a regular page.
      density = vardata.rel.tuples / (vardata.rel.pages - 0.5);
      // If target is the last page, use half the density.
      if (block >= (vardata.rel.pages - 1) >>> 0) {
        density *= 0.5;
      }
      // Using the average tuples per page, calculate how far into the
      // page the itemptr is likely to be and adjust block accordingly,
      // by adding that fraction of a whole block (but never more than a
      // whole block, no matter how high the itemptr's offset is).  Here
      // we are ignoring the possibility of dead-tuple line pointers,
      // which is fairly bogus, but we lack the info to do better.
      if (density > 0) {
        const offset: OffsetNumber = ItemPointerGetOffsetNumberNoCheck(itemptr);
        block += offset / density < 1 ? offset / density : 1;
      }
      // Convert relative block number to selectivity.  Again, the last
      // page has only half weight.
      selec = block / (vardata.rel.pages - 0.5);
      // The calculation so far gave us a selectivity for the "<=" case.
      // We'll have one fewer tuple for "<" and one additional tuple for
      // ">=", the latter of which we'll reverse the selectivity for
      // below, so we can simply subtract one tuple for both cases.  The
      // cases that need this adjustment can be identified by iseq being
      // equal to isgt.
      if (iseq === isgt && vardata.rel.tuples >= 1) {
        selec -= 1 / vardata.rel.tuples;
      }
      // Finally, reverse the selectivity for the ">", ">=" cases.
      if (isgt) {
        selec = 1 - selec;
      }
      if (selec < 0) {
        selec = 0;
      } else if (selec > 1) {
        selec = 1;
      }
      return selec;
    }
    // no stats available, so default result
    return DEFAULT_INEQ_SEL;
  }
  stats = FormData_pg_statistic.of(GETSTRUCT(vardata.statsTuple));
  const opproc = new FmgrInfo();
  fmgr_info(get_opcode(operator), opproc);
  // If we have most-common-values info, add up the fractions of the MCV
  // entries that satisfy MCV OP CONST.  These fractions contribute directly
  // to the result selectivity.  Also add up the total fraction represented
  // by MCV entries.
  mcv_selec = mcv_selectivity(vardata, opproc, collation, constval, true, sumcommon);
  // If there is a histogram, determine which bin the constant falls in, and
  // compute the resulting contribution to selectivity.
  hist_selec = ineq_histogram_selectivity(root, vardata, operator, opproc, isgt, iseq, collation, constval, consttype);
  // Now merge the results from the MCV and histogram calculations,
  // realizing that the histogram covers only the non-null values that are
  // not listed in MCV.
  selec = 1 - stats.stanullfrac - sumcommon[0];
  if (hist_selec >= 0) {
    selec *= hist_selec;
  } else {
    // If no histogram but there are values not accounted for by MCV,
    // arbitrarily assume half of them will match.
    selec *= 0.5;
  }
  selec += mcv_selec;
  // result should be in range, but make sure...
  if (selec < 0) {
    selec = 0;
  } else if (selec > 1) {
    selec = 1;
  }
  return selec;
}

/**
 * mcv_selectivity      - Examine the MCV list for selectivity estimates
 *
 * Determine the fraction of the variable's MCV population that satisfies
 * the predicate (VAR OP CONST), or (CONST OP VAR) if !varonleft.  Also
 * compute the fraction of the total column population represented by the MCV
 * list.  This code will work for any boolean-returning predicate operator.
 *
 * The function result is the MCV selectivity, and the fraction of the
 * total population is returned into *sumcommonp.  Zeroes are returned
 * if there is no MCV list.
 */
export function mcv_selectivity(vardata: VariableStatData, opproc: FmgrInfo, collation: Oid, constval: Datum, varonleft: boolean, sumcommonp: Arr<number>): number {
  let mcv_selec: number = 0;
  let sumcommon: number = 0;
  let i: number = 0;
  mcv_selec = 0;
  sumcommon = 0;
  const sslot = new AttStatsSlot();
  if (vardata.statsTuple !== null && statistic_proc_security_check(vardata, opproc.fn_oid) && get_attstatsslot(sslot, vardata.statsTuple, STATISTIC_KIND_MCV, InvalidOid, ATTSTATSSLOT_VALUES | ATTSTATSSLOT_NUMBERS)) {
    const fcinfo: FunctionCallInfoBaseData = callInfo(2);
    // We invoke the opproc "by hand" so that we won't fail on NULL
    // results.  Such cases won't arise for normal comparison functions,
    // but generic_restriction_selectivity could perhaps be used with
    // operators that can return NULL.  A small side benefit is to not
    // need to re-initialize the fcinfo struct from scratch each time.
    fcinfo.flinfo = opproc;
    fcinfo.context = null;
    fcinfo.resultinfo = null;
    fcinfo.fncollation = collation;
    fcinfo.isnull = false;
    fcinfo.nargs = 2;
    fcinfo.args[0].isnull = false;
    fcinfo.args[1].isnull = false;
    // be careful to apply operator right way 'round
    if (varonleft) {
      fcinfo.args[1].value = constval;
    } else {
      fcinfo.args[0].value = constval;
    }
    for (i = 0; i < sslot.nvalues; i++) {
      let fresult: Datum = 0;
      if (varonleft) {
        fcinfo.args[0].value = sslot.values[i];
      } else {
        fcinfo.args[1].value = sslot.values[i];
      }
      fcinfo.isnull = false;
      fresult = fcinfo.flinfo.fn_addr(fcinfo);
      if (!fcinfo.isnull && DatumGetBool(fresult)) {
        mcv_selec += sslot.numbers[i];
      }
      sumcommon += sslot.numbers[i];
    }
    free_attstatsslot(sslot);
  }
  sumcommonp[0] = sumcommon;
  return mcv_selec;
}

/**
 * histogram_selectivity  - Examine the histogram for selectivity estimates
 *
 * Determine the fraction of the variable's histogram entries that satisfy
 * the predicate (VAR OP CONST), or (CONST OP VAR) if !varonleft.
 *
 * This code will work for any boolean-returning predicate operator, whether
 * or not it has anything to do with the histogram sort operator.  We are
 * essentially using the histogram just as a representative sample.  However,
 * small histograms are unlikely to be all that representative, so the caller
 * should be prepared to fall back on some other estimation approach when the
 * histogram is missing or very small.  It may also be prudent to combine this
 * approach with another one when the histogram is small.
 *
 * If the actual histogram size is not at least min_hist_size, we won't bother
 * to do the calculation at all.  Also, if the n_skip parameter is > 0, we
 * ignore the first and last n_skip histogram elements, on the grounds that
 * they are outliers and hence not very representative.  Typical values for
 * these parameters are 10 and 1.
 *
 * The function result is the selectivity, or -1 if there is no histogram
 * or it's smaller than min_hist_size.
 *
 * The output parameter *hist_size receives the actual histogram size,
 * or zero if no histogram.  Callers may use this number to decide how
 * much faith to put in the function result.
 *
 * Note that the result disregards both the most-common-values (if any) and
 * null entries.  The caller is expected to combine this result with
 * statistics for those portions of the column population.  It may also be
 * prudent to clamp the result range, ie, disbelieve exact 0 or 1 outputs.
 */
export function histogram_selectivity(vardata: VariableStatData, opproc: FmgrInfo, collation: Oid, constval: Datum, varonleft: boolean, min_hist_size: number, n_skip: number, hist_size: Arr<number>): number {
  let result: number = 0;
  // check sanity of parameters
  const sslot = new AttStatsSlot();
  if (vardata.statsTuple !== null && statistic_proc_security_check(vardata, opproc.fn_oid) && get_attstatsslot(sslot, vardata.statsTuple, STATISTIC_KIND_HISTOGRAM, InvalidOid, ATTSTATSSLOT_VALUES)) {
    hist_size[0] = sslot.nvalues;
    if (sslot.nvalues >= min_hist_size) {
      const fcinfo: FunctionCallInfoBaseData = callInfo(2);
      let nmatch: number = 0;
      let i: number = 0;
      // We invoke the opproc "by hand" so that we won't fail on NULL
      // results.  Such cases won't arise for normal comparison
      // functions, but generic_restriction_selectivity could perhaps be
      // used with operators that can return NULL.  A small side benefit
      // is to not need to re-initialize the fcinfo struct from scratch
      // each time.
      fcinfo.flinfo = opproc;
      fcinfo.context = null;
      fcinfo.resultinfo = null;
      fcinfo.fncollation = collation;
      fcinfo.isnull = false;
      fcinfo.nargs = 2;
      fcinfo.args[0].isnull = false;
      fcinfo.args[1].isnull = false;
      // be careful to apply operator right way 'round
      if (varonleft) {
        fcinfo.args[1].value = constval;
      } else {
        fcinfo.args[0].value = constval;
      }
      for (i = n_skip; i < sslot.nvalues - n_skip; i++) {
        let fresult: Datum = 0;
        if (varonleft) {
          fcinfo.args[0].value = sslot.values[i];
        } else {
          fcinfo.args[1].value = sslot.values[i];
        }
        fcinfo.isnull = false;
        fresult = fcinfo.flinfo.fn_addr(fcinfo);
        if (!fcinfo.isnull && DatumGetBool(fresult)) {
          nmatch++;
        }
      }
      result = nmatch / (sslot.nvalues - 2 * n_skip);
    } else {
      result = -1;
    }
    free_attstatsslot(sslot);
  } else {
    hist_size[0] = 0;
    result = -1;
  }
  return result;
}

/**
 * generic_restriction_selectivity    - Selectivity for almost anything
 *
 * This function estimates selectivity for operators that we don't have any
 * special knowledge about, but are on data types that we collect standard
 * MCV and/or histogram statistics for.  (Additional assumptions are that
 * the operator is strict and immutable, or at least stable.)
 *
 * If we have "VAR OP CONST" or "CONST OP VAR", selectivity is estimated by
 * applying the operator to each element of the column's MCV and/or histogram
 * stats, and merging the results using the assumption that the histogram is
 * a reasonable random sample of the column's non-MCV population.  Note that
 * if the operator's semantics are related to the histogram ordering, this
 * might not be such a great assumption; other functions such as
 * scalarineqsel() are probably a better match in such cases.
 *
 * Otherwise, fall back to the default selectivity provided by the caller.
 */
export function generic_restriction_selectivity(root: PlannerInfo, oproid: Oid, collation: Oid, args: List, varRelid: number, default_selectivity: number): number {
  let selec: number = 0;
  const other = [null] as Arr<Node>;
  const varonleft = [false];
  const vardata = new VariableStatData();
  // If expression is not variable OP something or something OP variable,
  // then punt and return the default estimate.
  if (!get_restriction_variable(root, args, varRelid, vardata, other, varonleft)) {
    return default_selectivity;
  }
  // If the something is a NULL constant, assume operator is strict and
  // return zero, ie, operator will never return TRUE.
  if (other[0].type === T_Const && (other[0] as any as Const).constisnull) {
    if (vardata.statsTuple !== null) {
      vardata.freefunc(vardata.statsTuple);
    }
    return 0;
  }
  if (other[0].type === T_Const) {
    // Variable is being compared to a known non-null constant
    const constval: Datum = (other[0] as any as Const).constvalue;
    const mcvsum = [0];
    let mcvsel: number = 0;
    let nullfrac: number = 0;
    const hist_size = [0];
    const opproc = new FmgrInfo();
    fmgr_info(get_opcode(oproid), opproc);
    // Calculate the selectivity for the column's most common values.
    mcvsel = mcv_selectivity(vardata, opproc, collation, constval, varonleft[0], mcvsum);
    // If the histogram is large enough, see what fraction of it matches
    // the query, and assume that's representative of the non-MCV
    // population.  Otherwise use the default selectivity for the non-MCV
    // population.
    selec = histogram_selectivity(vardata, opproc, collation, constval, varonleft[0], 10, 1, hist_size);
    if (selec < 0) {
      // Nope, fall back on default
      selec = default_selectivity;
    } else if (hist_size[0] < 100) {
      // For histogram sizes from 10 to 100, we combine the histogram
      // and default selectivities, putting increasingly more trust in
      // the histogram for larger sizes.
      const hist_weight: number = hist_size[0] / 100;
      selec = selec * hist_weight + default_selectivity * (1 - hist_weight);
    }
    // In any case, don't believe extremely small or large estimates.
    if (selec < 0.0001) {
      selec = 0.0001;
    } else if (selec > 0.9999) {
      selec = 0.9999;
    }
    // Don't forget to account for nulls.
    if (vardata.statsTuple !== null) {
      nullfrac = FormData_pg_statistic.of(GETSTRUCT(vardata.statsTuple)).stanullfrac;
    } else {
      nullfrac = 0;
    }
    // Now merge the results from the MCV and histogram calculations,
    // realizing that the histogram covers only the non-null values that
    // are not listed in MCV.
    selec *= 1 - nullfrac - mcvsum[0];
    selec += mcvsel;
  } else {
    // Comparison value is not constant, so we can't do anything
    selec = default_selectivity;
  }
  if (vardata.statsTuple !== null) {
    vardata.freefunc(vardata.statsTuple);
  }
  // result should be in range, but make sure...
  if (selec < 0) {
    selec = 0;
  } else if (selec > 1) {
    selec = 1;
  }
  return selec;
}

/**
 * ineq_histogram_selectivity  - Examine the histogram for scalarineqsel
 *
 * Determine the fraction of the variable's histogram population that
 * satisfies the inequality condition, ie, VAR < (or <=, >, >=) CONST.
 * The isgt and iseq flags distinguish which of the four cases apply.
 *
 * While opproc could be looked up from the operator OID, common callers
 * also need to call it separately, so we make the caller pass both.
 *
 * Returns -1 if there is no histogram (valid results will always be >= 0).
 *
 * Note that the result disregards both the most-common-values (if any) and
 * null entries.  The caller is expected to combine this result with
 * statistics for those portions of the column population.
 *
 * This is exported so that some other estimation functions can use it.
 */
export function ineq_histogram_selectivity(root: PlannerInfo, vardata: VariableStatData, opoid: Oid, opproc: FmgrInfo, isgt: boolean, iseq: boolean, collation: Oid, constval: Datum, consttype: Oid): number {
  let hist_selec: number = 0;
  hist_selec = -1;
  const sslot = new AttStatsSlot();
  // Someday, ANALYZE might store more than one histogram per rel/att,
  // corresponding to more than one possible sort ordering defined for the
  // column type.  Right now, we know there is only one, so just grab it and
  // see if it matches the query.
  //
  // Note that we can't use opoid as search argument; the staop appearing in
  // pg_statistic will be for the relevant '<' operator, but what we have
  // might be some other inequality operator such as '>='.  (Even if opoid
  // is a '<' operator, it could be cross-type.)  Hence we must use
  // comparison_ops_are_compatible() to see if the operators match.
  if (vardata.statsTuple !== null && statistic_proc_security_check(vardata, opproc.fn_oid) && get_attstatsslot(sslot, vardata.statsTuple, STATISTIC_KIND_HISTOGRAM, InvalidOid, ATTSTATSSLOT_VALUES)) {
    if (sslot.nvalues > 1 && sslot.stacoll === collation && comparison_ops_are_compatible(sslot.staop, opoid)) {
      // Use binary search to find the desired location, namely the
      // right end of the histogram bin containing the comparison value,
      // which is the leftmost entry for which the comparison operator
      // succeeds (if isgt) or fails (if !isgt).
      //
      // In this loop, we pay no attention to whether the operator iseq
      // or not; that detail will be mopped up below.  (We cannot tell,
      // anyway, whether the operator thinks the values are equal.)
      //
      // If the binary search accesses the first or last histogram
      // entry, we try to replace that endpoint with the true column min
      // or max as found by get_actual_variable_range().  This
      // ameliorates misestimates when the min or max is moving as a
      // result of changes since the last ANALYZE.  Note that this could
      // result in effectively including MCVs into the histogram that
      // weren't there before, but we don't try to correct for that.
      let histfrac: number = 0;
      let lobound: number = 0; // first possible slot to search
      let hibound: number = sslot.nvalues; // last+1 slot to search
      let have_end: boolean = false;
      // If there are only two histogram entries, we'll want up-to-date
      // values for both.  (If there are more than two, we need at most
      // one of them to be updated, so we deal with that within the
      // loop.)
      if (sslot.nvalues === 2) {
        have_end = get_actual_variable_range(root, vardata, sslot.staop, collation, sslot.values, subArr(sslot.values, 1));
      }
      while (lobound < hibound) {
        const probe: number = Math.trunc((lobound + hibound) / 2);
        let ltcmp: boolean = false;
        // If we find ourselves about to compare to the first or last
        // histogram entry, first try to replace it with the actual
        // current min or max (unless we already did so above).
        if (probe === 0 && sslot.nvalues > 2) {
          have_end = get_actual_variable_range(root, vardata, sslot.staop, collation, sslot.values, null);
        } else if (probe === sslot.nvalues - 1 && sslot.nvalues > 2) {
          have_end = get_actual_variable_range(root, vardata, sslot.staop, collation, null, subArr(sslot.values, probe));
        }
        ltcmp = DatumGetBool(FunctionCall2Coll(opproc, collation, sslot.values[probe], constval));
        if (isgt) {
          ltcmp = !ltcmp;
        }
        if (ltcmp) {
          lobound = probe + 1;
        } else {
          hibound = probe;
        }
      }
      if (lobound <= 0) {
        // Constant is below lower histogram boundary.  More
        // precisely, we have found that no entry in the histogram
        // satisfies the inequality clause (if !isgt) or they all do
        // (if isgt).  We estimate that that's true of the entire
        // table, so set histfrac to 0.0 (which we'll flip to 1.0
        // below, if isgt).
        histfrac = 0;
      } else if (lobound >= sslot.nvalues) {
        // Inverse case: constant is above upper histogram boundary.
        histfrac = 1;
      } else {
        // We have values[i-1] <= constant <= values[i].
        const i: number = lobound;
        let eq_selec: number = 0;
        const val = [0];
        const high = [0];
        const low = [0];
        let binfrac: number = 0;
        // In the cases where we'll need it below, obtain an estimate
        // of the selectivity of "x = constval".  We use a calculation
        // similar to what var_eq_const() does for a non-MCV constant,
        // ie, estimate that all distinct non-MCV values occur equally
        // often.  But multiplication by "1.0 - sumcommon - nullfrac"
        // will be done by our caller, so we shouldn't do that here.
        // Therefore we can't try to clamp the estimate by reference
        // to the least common MCV; the result would be too small.
        //
        // Note: since this is effectively assuming that constval
        // isn't an MCV, it's logically dubious if constval in fact is
        // one.  But we have to apply *some* correction for equality,
        // and anyway we cannot tell if constval is an MCV, since we
        // don't have a suitable equality operator at hand.
        if (i === 1 || isgt === iseq) {
          let otherdistinct: number = 0;
          const isdefault = [false];
          // Get estimated number of distinct values
          otherdistinct = get_variable_numdistinct(vardata, isdefault);
          const mcvslot = new AttStatsSlot();
          // Subtract off the number of known MCVs
          if (get_attstatsslot(mcvslot, vardata.statsTuple, STATISTIC_KIND_MCV, InvalidOid, ATTSTATSSLOT_NUMBERS)) {
            otherdistinct -= mcvslot.nnumbers;
            free_attstatsslot(mcvslot);
          }
          // If result doesn't seem sane, leave eq_selec at 0
          if (otherdistinct > 1) {
            eq_selec = 1 / otherdistinct;
          }
        }
        // Convert the constant and the two nearest bin boundary
        // values to a uniform comparison scale, and do a linear
        // interpolation within this bin.
        if (convert_to_scalar(constval, consttype, collation, val, sslot.values[i - 1], sslot.values[i], vardata.vartype, low, high)) {
          if (high[0] <= low[0]) {
            // cope if bin boundaries appear identical
            binfrac = 0.5;
          } else if (val[0] <= low[0]) {
            binfrac = 0;
          } else if (val[0] >= high[0]) {
            binfrac = 1;
          } else {
            binfrac = (val[0] - low[0]) / (high[0] - low[0]);
            // Watch out for the possibility that we got a NaN or
            // Infinity from the division.  This can happen
            // despite the previous checks, if for example "low"
            // is -Infinity.
            if (Number.isNaN(binfrac) || binfrac < 0 || binfrac > 1) {
              binfrac = 0.5;
            }
          }
        } else {
          // Ideally we'd produce an error here, on the grounds that
          // the given operator shouldn't have scalarXXsel
          // registered as its selectivity func unless we can deal
          // with its operand types.  But currently, all manner of
          // stuff is invoking scalarXXsel, so give a default
          // estimate until that can be fixed.
          binfrac = 0.5;
        }
        // Now, compute the overall selectivity across the values
        // represented by the histogram.  We have i-1 full bins and
        // binfrac partial bin below the constant.
        histfrac = i - 1 + binfrac;
        histfrac /= sslot.nvalues - 1;
        // At this point, histfrac is an estimate of the fraction of
        // the population represented by the histogram that satisfies
        // "x <= constval".  Somewhat remarkably, this statement is
        // true regardless of which operator we were doing the probes
        // with, so long as convert_to_scalar() delivers reasonable
        // results.  If the probe constant is equal to some histogram
        // entry, we would have considered the bin to the left of that
        // entry if probing with "<" or ">=", or the bin to the right
        // if probing with "<=" or ">"; but binfrac would have come
        // out as 1.0 in the first case and 0.0 in the second, leading
        // to the same histfrac in either case.  For probe constants
        // between histogram entries, we find the same bin and get the
        // same estimate with any operator.
        //
        // The fact that the estimate corresponds to "x <= constval"
        // and not "x < constval" is because of the way that ANALYZE
        // constructs the histogram: each entry is, effectively, the
        // rightmost value in its sample bucket.  So selectivity
        // values that are exact multiples of 1/(histogram_size-1)
        // should be understood as estimates including a histogram
        // entry plus everything to its left.
        //
        // However, that breaks down for the first histogram entry,
        // which necessarily is the leftmost value in its sample
        // bucket.  That means the first histogram bin is slightly
        // narrower than the rest, by an amount equal to eq_selec.
        // Another way to say that is that we want "x <= leftmost" to
        // be estimated as eq_selec not zero.  So, if we're dealing
        // with the first bin (i==1), rescale to make that true while
        // adjusting the rest of that bin linearly.
        if (i === 1) {
          histfrac += eq_selec * (1 - binfrac);
        }
        // "x <= constval" is good if we want an estimate for "<=" or
        // ">", but if we are estimating for "<" or ">=", we now need
        // to decrease the estimate by eq_selec.
        if (isgt === iseq) {
          histfrac -= eq_selec;
        }
      }
      // Now the estimate is finished for "<" and "<=" cases.  If we are
      // estimating for ">" or ">=", flip it.
      hist_selec = isgt ? 1 - histfrac : histfrac;
      // The histogram boundaries are only approximate to begin with,
      // and may well be out of date anyway.  Therefore, don't believe
      // extremely small or large selectivity estimates --- unless we
      // got actual current endpoint values from the table, in which
      // case just do the usual sanity clamp.  Somewhat arbitrarily, we
      // set the cutoff for other cases at a hundredth of the histogram
      // resolution.
      if (have_end) {
        if (hist_selec < 0) {
          hist_selec = 0;
        } else if (hist_selec > 1) {
          hist_selec = 1;
        }
      } else {
        const cutoff: number = 0.01 / (sslot.nvalues - 1);
        if (hist_selec < cutoff) {
          hist_selec = cutoff;
        } else if (hist_selec > 1 - cutoff) {
          hist_selec = 1 - cutoff;
        }
      }
    } else if (sslot.nvalues > 1) {
      // If we get here, we have a histogram but it's not sorted the way
      // we want.  Do a brute-force search to see how many of the
      // entries satisfy the comparison condition, and take that
      // fraction as our estimate.  (This is identical to the inner loop
      // of histogram_selectivity; maybe share code?)
      const fcinfo: FunctionCallInfoBaseData = callInfo(2);
      let nmatch: number = 0;
      fcinfo.flinfo = opproc;
      fcinfo.context = null;
      fcinfo.resultinfo = null;
      fcinfo.fncollation = collation;
      fcinfo.isnull = false;
      fcinfo.nargs = 2;
      fcinfo.args[0].isnull = false;
      fcinfo.args[1].isnull = false;
      fcinfo.args[1].value = constval;
      for (let i: number = 0; i < sslot.nvalues; i++) {
        let fresult: Datum = 0;
        fcinfo.args[0].value = sslot.values[i];
        fcinfo.isnull = false;
        fresult = fcinfo.flinfo.fn_addr(fcinfo);
        if (!fcinfo.isnull && DatumGetBool(fresult)) {
          nmatch++;
        }
      }
      hist_selec = nmatch / sslot.nvalues;
      {
        // As above, clamp to a hundredth of the histogram resolution.
        // This case is surely even less trustworthy than the normal one,
        // so we shouldn't believe exact 0 or 1 selectivity.  (Maybe the
        // clamp should be more restrictive in this case?)
        const cutoff: number = 0.01 / (sslot.nvalues - 1);
        if (hist_selec < cutoff) {
          hist_selec = cutoff;
        } else if (hist_selec > 1 - cutoff) {
          hist_selec = 1 - cutoff;
        }
      }
    }
    free_attstatsslot(sslot);
  }
  return hist_selec;
}

/**
 * Common wrapper function for the selectivity estimators that simply
 * invoke scalarineqsel().
 */
export function scalarineqsel_wrapper(fcinfo: FunctionCallInfoBaseData, isgt: boolean, iseq: boolean): Datum {
  const root: PlannerInfo = DatumGetPointer(fcinfo.args[0].value);
  let operator: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const args: List = DatumGetPointer(fcinfo.args[2].value);
  const varRelid: number = DatumGetInt32(fcinfo.args[3].value);
  const collation: Oid = fcinfo.fncollation;
  const other = [null] as Arr<Node>;
  const varonleft = [false];
  let constval: Datum = 0;
  let consttype: Oid = 0;
  let selec: number = 0;
  const vardata = new VariableStatData();
  // If expression is not variable op something or something op variable,
  // then punt and return a default estimate.
  if (!get_restriction_variable(root, args, varRelid, vardata, other, varonleft)) {
    return Float8GetDatum(0.3333333333333333);
  }
  // Can't do anything useful if the something is not a constant, either.
  if (other[0].type !== T_Const) {
    if (vardata.statsTuple !== null) {
      vardata.freefunc(vardata.statsTuple);
    }
    return Float8GetDatum(0.3333333333333333);
  }
  // If the constant is NULL, assume operator is strict and return zero, ie,
  // operator will never return TRUE.
  if ((other[0] as any as Const).constisnull) {
    if (vardata.statsTuple !== null) {
      vardata.freefunc(vardata.statsTuple);
    }
    return Float8GetDatum(0);
  }
  constval = (other[0] as any as Const).constvalue;
  consttype = (other[0] as any as Const).consttype;
  // Force the var to be on the left to simplify logic in scalarineqsel.
  if (!varonleft[0]) {
    operator = get_commutator(operator);
    if (operator === 0) {
      // Use default selectivity (should we raise an error instead?)
      if (vardata.statsTuple !== null) {
        vardata.freefunc(vardata.statsTuple);
      }
      return Float8GetDatum(0.3333333333333333);
    }
    isgt = !isgt;
  }
  // The rest of the work is done by scalarineqsel().
  selec = scalarineqsel(root, operator, isgt, iseq, collation, vardata, constval, consttype);
  if (vardata.statsTuple !== null) {
    vardata.freefunc(vardata.statsTuple);
  }
  return Float8GetDatum(selec);
}

/** scalarltsel    - Selectivity of "<" for scalars. */
export function scalarltsel(fcinfo: FunctionCallInfoBaseData): Datum {
  return scalarineqsel_wrapper(fcinfo, false, false);
}

/** scalarlesel    - Selectivity of "<=" for scalars. */
export function scalarlesel(fcinfo: FunctionCallInfoBaseData): Datum {
  return scalarineqsel_wrapper(fcinfo, false, true);
}

/** scalargtsel    - Selectivity of ">" for scalars. */
export function scalargtsel(fcinfo: FunctionCallInfoBaseData): Datum {
  return scalarineqsel_wrapper(fcinfo, true, false);
}

/** scalargesel    - Selectivity of ">=" for scalars. */
export function scalargesel(fcinfo: FunctionCallInfoBaseData): Datum {
  return scalarineqsel_wrapper(fcinfo, true, true);
}

/**
 *   boolvarsel    - Selectivity of Boolean variable.
 *
 * This can actually be called on any boolean-valued expression.  If it
 * involves only Vars of the specified relation, and if there are statistics
 * about the Var or expression (the latter is possible if it's indexed) then
 * we'll produce a real estimate; otherwise it's just a default.
 */
export function boolvarsel(root: PlannerInfo, arg: Node, varRelid: number): Selectivity {
  let selec: number = 0;
  const vardata = new VariableStatData();
  examine_variable(root, arg, varRelid, vardata);
  if (vardata.statsTuple !== null) {
    // A boolean variable V is equivalent to the clause V = 't', so we
    // compute the selectivity as if that is what we have.
    selec = var_eq_const(vardata, BooleanEqualOperator, InvalidOid, BoolGetDatum(true), false, true, false);
  } else if (is_funcclause(arg)) {
    // If we have no stats and it's a function call, estimate 0.3333333.
    // This seems a pretty unprincipled choice, but Postgres has been
    // using that estimate for function calls since 1992.  The hoariness
    // of this behavior suggests that we should not be in too much hurry
    // to use another value.
    selec = 0.3333333;
  } else {
    // Otherwise, the default estimate is 0.5
    selec = 0.5;
  }
  if (vardata.statsTuple !== null) {
    vardata.freefunc(vardata.statsTuple);
  }
  return selec;
}

/** booltestsel    - Selectivity of BooleanTest Node. */
export function booltestsel(root: PlannerInfo, booltesttype: BoolTestType, arg: Node, varRelid: number, jointype: JoinType, sjinfo: SpecialJoinInfo): Selectivity {
  let selec: number = 0;
  const vardata = new VariableStatData();
  examine_variable(root, arg, varRelid, vardata);
  if (vardata.statsTuple !== null) {
    let stats: FormData_pg_statistic = null;
    let freq_null: number = 0;
    stats = FormData_pg_statistic.of(GETSTRUCT(vardata.statsTuple));
    freq_null = stats.stanullfrac;
    const sslot = new AttStatsSlot();
    if (get_attstatsslot(sslot, vardata.statsTuple, STATISTIC_KIND_MCV, InvalidOid, ATTSTATSSLOT_VALUES | ATTSTATSSLOT_NUMBERS) && sslot.nnumbers > 0) {
      let freq_true: number = 0;
      let freq_false: number = 0;
      // Get first MCV frequency and derive frequency for true.
      if (DatumGetBool(sslot.values[0])) {
        freq_true = sslot.numbers[0];
      } else {
        freq_true = 1 - sslot.numbers[0] - freq_null;
      }
      // Next derive frequency for false. Then use these as appropriate
      // to derive frequency for each case.
      freq_false = 1 - freq_true - freq_null;
      switch (booltesttype) {
        case IS_UNKNOWN:
          // select only NULL values
          selec = freq_null;
          break;
        case IS_NOT_UNKNOWN:
          // select non-NULL values
          selec = 1 - freq_null;
          break;
        case IS_TRUE:
          // select only TRUE values
          selec = freq_true;
          break;
        case IS_NOT_TRUE:
          // select non-TRUE values
          selec = 1 - freq_true;
          break;
        case IS_FALSE:
          // select only FALSE values
          selec = freq_false;
          break;
        case IS_NOT_FALSE:
          // select non-FALSE values
          selec = 1 - freq_false;
          break;
        default:
          throw elog(21, $c, 1691, 'booltestsel')("unrecognized booltesttype: %d", booltesttype | 0);
          selec = 0; // Keep compiler quiet
          break;
      }
      free_attstatsslot(sslot);
    } else {
      // No most-common-value info available. Still have null fraction
      // information, so use it for IS [NOT] UNKNOWN. Otherwise adjust
      // for null fraction and assume a 50-50 split of TRUE and FALSE.
      switch (booltesttype) {
        case IS_UNKNOWN:
          // select only NULL values
          selec = freq_null;
          break;
        case IS_NOT_UNKNOWN:
          // select non-NULL values
          selec = 1 - freq_null;
          break;
        case IS_TRUE:
        case IS_FALSE:
          // Assume we select half of the non-NULL values
          selec = (1 - freq_null) / 2;
          break;
        case IS_NOT_TRUE:
        case IS_NOT_FALSE:
          // Assume we select NULLs plus half of the non-NULLs
          // equiv. to freq_null + (1.0 - freq_null) / 2.0
          selec = (freq_null + 1) / 2;
          break;
        default:
          throw elog(21, $c, 1728, 'booltestsel')("unrecognized booltesttype: %d", booltesttype | 0);
          selec = 0; // Keep compiler quiet
          break;
      }
    }
  } else {
    // If we can't get variable statistics for the argument, perhaps
    // clause_selectivity can do something with it.  We ignore the
    // possibility of a NULL value when using clause_selectivity, and just
    // assume the value is either TRUE or FALSE.
    switch (booltesttype) {
      case IS_UNKNOWN:
        selec = DEFAULT_UNK_SEL;
        break;
      case IS_NOT_UNKNOWN:
        selec = DEFAULT_NOT_UNK_SEL;
        break;
      case IS_TRUE:
      case IS_NOT_FALSE:
        selec = clause_selectivity(root, arg, varRelid, jointype, sjinfo);
        break;
      case IS_FALSE:
      case IS_NOT_TRUE:
        selec = 1 - clause_selectivity(root, arg, varRelid, jointype, sjinfo);
        break;
      default:
        throw elog(21, $c, 1764, 'booltestsel')("unrecognized booltesttype: %d", booltesttype | 0);
        selec = 0; // Keep compiler quiet
        break;
    }
  }
  if (vardata.statsTuple !== null) {
    vardata.freefunc(vardata.statsTuple);
  }
  // result should be in range, but make sure...
  if (selec < 0) {
    selec = 0;
  } else if (selec > 1) {
    selec = 1;
  }
  return selec;
}

/** nulltestsel    - Selectivity of NullTest Node. */
export function nulltestsel(root: PlannerInfo, nulltesttype: NullTestType, arg: Node, varRelid: number, jointype: JoinType, sjinfo: SpecialJoinInfo): Selectivity {
  let selec: number = 0;
  const vardata = new VariableStatData();
  examine_variable(root, arg, varRelid, vardata);
  if (vardata.statsTuple !== null) {
    let stats: FormData_pg_statistic = null;
    let freq_null: number = 0;
    stats = FormData_pg_statistic.of(GETSTRUCT(vardata.statsTuple));
    freq_null = stats.stanullfrac;
    switch (nulltesttype) {
      case IS_NULL:
        // Use freq_null directly.
        selec = freq_null;
        break;
      case IS_NOT_NULL:
        // Select not unknown (not null) values. Calculate from
        // freq_null.
        selec = 1 - freq_null;
        break;
      default:
        throw elog(21, $c, 1817, 'nulltestsel')("unrecognized nulltesttype: %d", nulltesttype | 0);
        return 0; // keep compiler quiet
    }
  } else if (vardata.var !== null && vardata.var.type === T_Var && (vardata.var as any as Var).varattno < 0) {
    // There are no stats for system columns, but we know they are never
    // NULL.
    selec = nulltesttype === IS_NULL ? 0 : 1;
  } else {
    // No ANALYZE stats available, so make a guess
    switch (nulltesttype) {
      case IS_NULL:
        selec = DEFAULT_UNK_SEL;
        break;
      case IS_NOT_NULL:
        selec = DEFAULT_NOT_UNK_SEL;
        break;
      default:
        throw elog(21, $c, 1845, 'nulltestsel')("unrecognized nulltesttype: %d", nulltesttype | 0);
        return 0; // keep compiler quiet
    }
  }
  if (vardata.statsTuple !== null) {
    vardata.freefunc(vardata.statsTuple);
  }
  // result should be in range, but make sure...
  if (selec < 0) {
    selec = 0;
  } else if (selec > 1) {
    selec = 1;
  }
  return selec;
}

/**
 * strip_array_coercion - strip binary-compatible relabeling from an array expr
 *
 * For array values, the parser normally generates ArrayCoerceExpr conversions,
 * but it seems possible that RelabelType might show up.  Also, the planner
 * is not currently tense about collapsing stacked ArrayCoerceExpr nodes,
 * so we need to be ready to deal with more than one level.
 */
export function strip_array_coercion(node: Node): Node {
  for (;;) {
    if (node !== null && node.type === T_ArrayCoerceExpr) {
      const acoerce: ArrayCoerceExpr = node as any as ArrayCoerceExpr;
      // If the per-element expression is just a RelabelType on top of
      // CaseTestExpr, then we know it's a binary-compatible relabeling.
      if ((acoerce.elemexpr as any as Node).type === T_RelabelType && ((acoerce.elemexpr as any as RelabelType).arg as any as Node).type === T_CaseTestExpr) {
        node = acoerce.arg as any as Node;
      } else {
        break;
      }
    } else if (node !== null && node.type === T_RelabelType) {
      // We don't really expect this case, but may as well cope
      node = (node as any as RelabelType).arg as any as Node;
    } else {
      break;
    }
  }
  return node;
}

/** scalararraysel    - Selectivity of ScalarArrayOpExpr Node. */
export function scalararraysel(root: PlannerInfo, clause: ScalarArrayOpExpr, is_join_clause: boolean, varRelid: number, jointype: JoinType, sjinfo: SpecialJoinInfo): Selectivity {
  const operator: Oid = clause.opno;
  const useOr: boolean = clause.useOr;
  let isEquality: boolean = false;
  let isInequality: boolean = false;
  let leftop: Node = null;
  let rightop: Node = null;
  let nominal_element_type: Oid = 0;
  let nominal_element_collation: Oid = 0;
  let typentry: TypeCacheEntry = null;
  let oprsel: RegProcedure = 0;
  let s1: Selectivity = 0;
  let s1disjoint: Selectivity = 0;
  // First, deconstruct the expression
  leftop = list_nth_cell(clause.args, 0).ptr_value;
  rightop = list_nth_cell(clause.args, 1).ptr_value;
  // aggressively reduce both sides to constants
  leftop = estimate_expression_value(root, leftop);
  rightop = estimate_expression_value(root, rightop);
  // get nominal (after relabeling) element type of rightop
  nominal_element_type = get_base_element_type(exprType(rightop));
  if (nominal_element_type === 0) {
    return 0.5; // probably shouldn't happen
  }
  // get nominal collation, too, for generating constants
  nominal_element_collation = exprCollation(rightop);
  // look through any binary-compatible relabeling of rightop
  rightop = strip_array_coercion(rightop);
  // Detect whether the operator is the default equality or inequality
  // operator of the array element type.
  typentry = lookup_type_cache(nominal_element_type, TYPECACHE_EQ_OPR);
  if (typentry.eq_opr !== 0) {
    if (operator === typentry.eq_opr) {
      isEquality = true;
    } else if (get_negator(operator) === typentry.eq_opr) {
      isInequality = true;
    }
  }
  // If it is equality or inequality, we might be able to estimate this as a
  // form of array containment; for instance "const = ANY(column)" can be
  // treated as "ARRAY[const] <@ column".  scalararraysel_containment tries
  // that, and returns the selectivity estimate if successful, or -1 if not.
  if ((isEquality || isInequality) && !is_join_clause) {
    s1 = scalararraysel_containment(root, leftop, rightop, nominal_element_type, isEquality, useOr, varRelid);
    if (s1 >= 0) {
      return s1;
    }
  }
  // Look up the underlying operator's selectivity estimator. Punt if it
  // hasn't got one.
  if (is_join_clause) {
    oprsel = get_oprjoin(operator);
  } else {
    oprsel = get_oprrest(operator);
  }
  if (oprsel === 0) {
    return 0.5;
  }
  const oprselproc = new FmgrInfo();
  fmgr_info(oprsel, oprselproc);
  // In the array-containment check above, we must only believe that an
  // operator is equality or inequality if it is the default btree equality
  // operator (or its negator) for the element type, since those are the
  // operators that array containment will use.  But in what follows, we can
  // be a little laxer, and also believe that any operators using eqsel() or
  // neqsel() as selectivity estimator act like equality or inequality.
  if (oprsel === F_EQSEL || oprsel === F_EQJOINSEL) {
    isEquality = true;
  } else if (oprsel === F_NEQSEL || oprsel === F_NEQJOINSEL) {
    isInequality = true;
  }
  // We consider three cases:
  //
  // 1. rightop is an Array constant: deconstruct the array, apply the
  // operator's selectivity function for each array element, and merge the
  // results in the same way that clausesel.c does for AND/OR combinations.
  //
  // 2. rightop is an ARRAY[] construct: apply the operator's selectivity
  // function for each element of the ARRAY[] construct, and merge.
  //
  // 3. otherwise, make a guess ...
  if (rightop !== null && rightop.type === T_Const) {
    const arraydatum: Datum = (rightop as any as Const).constvalue;
    const arrayisnull: boolean = (rightop as any as Const).constisnull;
    let arrayval: ArrayType = null;
    const elmlen = [0];
    const elmbyval = [false];
    const elmalign = byteBox(0);
    const num_elems = [0];
    const elem_values = [null] as Arr<Arr<Datum>>;
    const elem_nulls = [null] as Arr<Arr<boolean>>;
    let i: number = 0;
    if (arrayisnull) { // qual can't succeed if null array
      return 0;
    }
    arrayval = ArrayType.of(pg_detoast_datum(DatumGetPointer(arraydatum)));
    // When the array contains a NULL constant, same as var_eq_const, we
    // assume the operator is strict and nothing will match, thus return
    // 0.0.
    if (!useOr && array_contains_nulls(arrayval)) {
      return 0;
    }
    get_typlenbyvalalign(arrayval.elemtype, elmlen, elmbyval, elmalign);
    deconstruct_array(arrayval, arrayval.elemtype, elmlen[0], elmbyval[0], elmalign.$m.i8[elmalign.$o], elem_values, elem_nulls, num_elems);
    // For generic operators, we assume the probability of success is
    // independent for each array element.  But for "= ANY" or "<> ALL",
    // if the array elements are distinct (which'd typically be the case)
    // then the probabilities are disjoint, and we should just sum them.
    //
    // If we were being really tense we would try to confirm that the
    // elements are all distinct, but that would be expensive and it
    // doesn't seem to be worth the cycles; it would amount to penalizing
    // well-written queries in favor of poorly-written ones.  However, we
    // do protect ourselves a little bit by checking whether the
    // disjointness assumption leads to an impossible (out of range)
    // probability; if so, we fall back to the normal calculation.
    s1 = s1disjoint = useOr ? 0 : 1;
    for (i = 0; i < num_elems[0]; i++) {
      let args: List = null;
      let s2: Selectivity = 0;
      args = list_make2_impl(T_List, list_make_ptr_cell(leftop), list_make_ptr_cell(makeConst(nominal_element_type, -1, nominal_element_collation, elmlen[0], elem_values[0][i], elem_nulls[0][i], elmbyval[0])));
      if (is_join_clause) {
        s2 = DatumGetFloat8(FunctionCall5Coll(oprselproc, clause.inputcollid, root ?? 0, ObjectIdGetDatum(operator), args ?? 0, Int16GetDatum(toInt16(jointype)), sjinfo ?? 0));
      } else {
        s2 = DatumGetFloat8(FunctionCall4Coll(oprselproc, clause.inputcollid, root ?? 0, ObjectIdGetDatum(operator), args ?? 0, Int32GetDatum(varRelid)));
      }
      if (useOr) {
        s1 = s1 + s2 - s1 * s2;
        if (isEquality) {
          s1disjoint += s2;
        }
      } else {
        s1 = s1 * s2;
        if (isInequality) {
          s1disjoint += s2 - 1;
        }
      }
    }
    // accept disjoint-probability estimate if in range
    if ((useOr ? isEquality : isInequality) && s1disjoint >= 0 && s1disjoint <= 1) {
      s1 = s1disjoint;
    }
  } else if (rightop !== null && rightop.type === T_ArrayExpr && !(rightop as any as ArrayExpr).multidims) {
    const arrayexpr: ArrayExpr = rightop as any as ArrayExpr;
    const elmlen = [0];
    const elmbyval = [false];
    let l: ListCell = null;
    get_typlenbyval(arrayexpr.element_typeid, elmlen, elmbyval);
    // We use the assumption of disjoint probabilities here too, although
    // the odds of equal array elements are rather higher if the elements
    // are not all constants (which they won't be, else constant folding
    // would have reduced the ArrayExpr to a Const).  In this path it's
    // critical to have the sanity check on the s1disjoint estimate.
    s1 = s1disjoint = useOr ? 0 : 1;
    for (let l__state = { l: arrayexpr.elements, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const elem: Node = l.ptr_value;
      let args: List = null;
      let s2: Selectivity = 0;
      // When the array contains a NULL constant, same as var_eq_const,
      // we assume the operator is strict and nothing will match, thus
      // return 0.0.
      if (!useOr && elem.type === T_Const && (elem as any as Const).constisnull) {
        return 0;
      }
      // Theoretically, if elem isn't of nominal_element_type we should
      // insert a RelabelType, but it seems unlikely that any operator
      // estimation function would really care ...
      args = list_make2_impl(T_List, list_make_ptr_cell(leftop), list_make_ptr_cell(elem));
      if (is_join_clause) {
        s2 = DatumGetFloat8(FunctionCall5Coll(oprselproc, clause.inputcollid, root ?? 0, ObjectIdGetDatum(operator), args ?? 0, Int16GetDatum(toInt16(jointype)), sjinfo ?? 0));
      } else {
        s2 = DatumGetFloat8(FunctionCall4Coll(oprselproc, clause.inputcollid, root ?? 0, ObjectIdGetDatum(operator), args ?? 0, Int32GetDatum(varRelid)));
      }
      if (useOr) {
        s1 = s1 + s2 - s1 * s2;
        if (isEquality) {
          s1disjoint += s2;
        }
      } else {
        s1 = s1 * s2;
        if (isInequality) {
          s1disjoint += s2 - 1;
        }
      }
    }
    // accept disjoint-probability estimate if in range
    if ((useOr ? isEquality : isInequality) && s1disjoint >= 0 && s1disjoint <= 1) {
      s1 = s1disjoint;
    }
  } else {
    let dummyexpr: CaseTestExpr = null;
    let args: List = null;
    let s2: Selectivity = 0;
    let i: number = 0;
    // We need a dummy rightop to pass to the operator selectivity
    // routine.  It can be pretty much anything that doesn't look like a
    // constant; CaseTestExpr is a convenient choice.
    dummyexpr = makeNode(CaseTestExpr, T_CaseTestExpr);
    dummyexpr.typeId = nominal_element_type;
    dummyexpr.typeMod = -1;
    dummyexpr.collation = clause.inputcollid;
    args = list_make2_impl(T_List, list_make_ptr_cell(leftop), list_make_ptr_cell(dummyexpr));
    if (is_join_clause) {
      s2 = DatumGetFloat8(FunctionCall5Coll(oprselproc, clause.inputcollid, root ?? 0, ObjectIdGetDatum(operator), args ?? 0, Int16GetDatum(toInt16(jointype)), sjinfo ?? 0));
    } else {
      s2 = DatumGetFloat8(FunctionCall4Coll(oprselproc, clause.inputcollid, root ?? 0, ObjectIdGetDatum(operator), args ?? 0, Int32GetDatum(varRelid)));
    }
    s1 = useOr ? 0 : 1;
    // Arbitrarily assume 10 elements in the eventual array value (see
    // also estimate_array_length).  We don't risk an assumption of
    // disjoint probabilities here.
    for (i = 0; i < 10; i++) {
      if (useOr) {
        s1 = s1 + s2 - s1 * s2;
      } else {
        s1 = s1 * s2;
      }
    }
  }
  // result should be in range, but make sure...
  if (s1 < 0) {
    s1 = 0;
  } else if (s1 > 1) {
    s1 = 1;
  }
  return s1;
}

/**
 * Estimate number of elements in the array yielded by an expression.
 *
 * Note: the result is integral, but we use "double" to avoid overflow
 * concerns.  Most callers will use it in double-type expressions anyway.
 *
 * Note: in some code paths root can be passed as NULL, resulting in
 * slightly worse estimates.
 */
export function estimate_array_length(root: PlannerInfo, arrayexpr: Node): number {
  // look through any binary-compatible relabeling of arrayexpr
  arrayexpr = strip_array_coercion(arrayexpr);
  if (arrayexpr !== null && arrayexpr.type === T_Const) {
    const arraydatum: Datum = (arrayexpr as any as Const).constvalue;
    const arrayisnull: boolean = (arrayexpr as any as Const).constisnull;
    let arrayval: ArrayType = null;
    if (arrayisnull) {
      return 0;
    }
    arrayval = ArrayType.of(pg_detoast_datum(DatumGetPointer(arraydatum)));
    return ArrayGetNItems(arrayval.ndim, arrAt(arrayval.$add(ArrayType.$size), "i32"));
  } else if (arrayexpr !== null && arrayexpr.type === T_ArrayExpr && !(arrayexpr as any as ArrayExpr).multidims) {
    return list_length((arrayexpr as any as ArrayExpr).elements);
  } else if (arrayexpr !== null && root !== null) {
    // See if we can find any statistics about it
    let nelem: number = 0;
    // Skip calling examine_variable for Var with varno 0, which has no
    // valid relation entry and would error in find_base_rel.  Such a Var
    // can appear when a nested set operation's output type doesn't match
    // the parent's expected type, because recurse_set_operations builds a
    // projection target list using generate_setop_tlist with varno 0, and
    // if the required type coercion involves an ArrayCoerceExpr, we can
    // be called on that Var.
    if (arrayexpr.type === T_Var && (arrayexpr as any as Var).varno === 0) {
      return 10; // default guess, should match scalararraysel
    }
    const vardata = new VariableStatData();
    examine_variable(root, arrayexpr, 0, vardata);
    if (vardata.statsTuple !== null) {
      const sslot = new AttStatsSlot();
      // Found stats, so use the average element count, which is stored
      // in the last stanumbers element of the DECHIST statistics.
      // Actually that is the average count of *distinct* elements;
      // perhaps we should scale it up somewhat?
      if (get_attstatsslot(sslot, vardata.statsTuple, STATISTIC_KIND_DECHIST, InvalidOid, ATTSTATSSLOT_NUMBERS)) {
        if (sslot.nnumbers > 0) {
          nelem = clamp_row_est(sslot.numbers[sslot.nnumbers - 1]);
        }
        free_attstatsslot(sslot);
      }
    }
    if (vardata.statsTuple !== null) {
      vardata.freefunc(vardata.statsTuple);
    }
    if (nelem > 0) {
      return nelem;
    }
  }
  // Else use a default guess --- this should match scalararraysel
  return 10;
}

/**
 *   rowcomparesel    - Selectivity of RowCompareExpr Node.
 *
 * We estimate RowCompare selectivity by considering just the first (high
 * order) columns, which makes it equivalent to an ordinary OpExpr.  While
 * this estimate could be refined by considering additional columns, it
 * seems unlikely that we could do a lot better without multi-column
 * statistics.
 */
export function rowcomparesel(root: PlannerInfo, clause: RowCompareExpr, varRelid: number, jointype: JoinType, sjinfo: SpecialJoinInfo): Selectivity {
  let s1: Selectivity = 0;
  const opno: Oid = list_nth_cell(clause.opnos, 0).oid_value;
  const inputcollid: Oid = list_nth_cell(clause.inputcollids, 0).oid_value;
  let opargs: List = null;
  let is_join_clause: boolean = false;
  // Build equivalent arg list for single operator
  opargs = list_make2_impl(T_List, list_make_ptr_cell(list_nth_cell(clause.largs, 0).ptr_value), list_make_ptr_cell(list_nth_cell(clause.rargs, 0).ptr_value));
  // Decide if it's a join clause.  This should match clausesel.c's
  // treat_as_join_clause(), except that we intentionally consider only the
  // leading columns and not the rest of the clause.
  if (varRelid !== 0) {
    // Caller is forcing restriction mode (eg, because we are examining an
    // inner indexscan qual).
    is_join_clause = false;
  } else if (sjinfo === null) {
    // It must be a restriction clause, since it's being evaluated at a
    // scan node.
    is_join_clause = false;
  } else {
    // Otherwise, it's a join if there's more than one base relation used.
    is_join_clause = NumRelids(root, opargs as any as Node) > 1;
  }
  if (is_join_clause) {
    // Estimate selectivity for a join clause.
    s1 = join_selectivity(root, opno, opargs, inputcollid, jointype, sjinfo);
  } else {
    // Estimate selectivity for a restriction clause.
    s1 = restriction_selectivity(root, opno, opargs, inputcollid, varRelid);
  }
  return s1;
}

/** eqjoinsel    - Join selectivity of "=" */
export function eqjoinsel(fcinfo: FunctionCallInfoBaseData): Datum {
  const root: PlannerInfo = DatumGetPointer(fcinfo.args[0].value);
  const operator: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const args: List = DatumGetPointer(fcinfo.args[2].value);
  const sjinfo: SpecialJoinInfo = DatumGetPointer(fcinfo.args[4].value);
  const collation: Oid = fcinfo.fncollation;
  let selec: number = 0;
  let selec_inner: number = 0;
  let nd1: number = 0;
  let nd2: number = 0;
  const isdefault1 = [false];
  const isdefault2 = [false];
  let opfuncoid: Oid = 0;
  const hashLeft = [InvalidOid];
  const hashRight = [InvalidOid];
  let stats1: FormData_pg_statistic = null;
  let stats2: FormData_pg_statistic = null;
  let have_mcvs1: boolean = false;
  let have_mcvs2: boolean = false;
  let hasmatch1: Arr<boolean> = null;
  let hasmatch2: Arr<boolean> = null;
  const nmatches = [0];
  let get_mcv_stats: boolean = false;
  const join_is_reversed = [false];
  let inner_rel: RelOptInfo = null;
  const vardata2 = new VariableStatData();
  const vardata1 = new VariableStatData();
  get_join_variables(root, args, sjinfo, vardata1, vardata2, join_is_reversed);
  nd1 = get_variable_numdistinct(vardata1, isdefault1);
  nd2 = get_variable_numdistinct(vardata2, isdefault2);
  opfuncoid = get_opcode(operator);
  const sslot1 = new AttStatsSlot();
  const sslot2 = new AttStatsSlot();
  // There is no use in fetching one side's MCVs if we lack MCVs for the
  // other side, so do a quick check to verify that both stats exist.
  get_mcv_stats = vardata1.statsTuple !== null && vardata2.statsTuple !== null && get_attstatsslot(sslot1, vardata1.statsTuple, STATISTIC_KIND_MCV, InvalidOid, 0) && get_attstatsslot(sslot2, vardata2.statsTuple, STATISTIC_KIND_MCV, InvalidOid, 0);
  if (vardata1.statsTuple !== null) {
    // note we allow use of nullfrac regardless of security check
    stats1 = FormData_pg_statistic.of(GETSTRUCT(vardata1.statsTuple));
    if (get_mcv_stats && statistic_proc_security_check(vardata1, opfuncoid)) {
      have_mcvs1 = get_attstatsslot(sslot1, vardata1.statsTuple, STATISTIC_KIND_MCV, InvalidOid, ATTSTATSSLOT_VALUES | ATTSTATSSLOT_NUMBERS);
    }
  }
  if (vardata2.statsTuple !== null) {
    // note we allow use of nullfrac regardless of security check
    stats2 = FormData_pg_statistic.of(GETSTRUCT(vardata2.statsTuple));
    if (get_mcv_stats && statistic_proc_security_check(vardata2, opfuncoid)) {
      have_mcvs2 = get_attstatsslot(sslot2, vardata2.statsTuple, STATISTIC_KIND_MCV, InvalidOid, ATTSTATSSLOT_VALUES | ATTSTATSSLOT_NUMBERS);
    }
  }
  const eqproc = new FmgrInfo();
  // Prepare info usable by both eqjoinsel_inner and eqjoinsel_semi
  if (have_mcvs1 && have_mcvs2) {
    fmgr_info(opfuncoid, eqproc);
    hasmatch1 = newArray(sslot1.nvalues, false);
    hasmatch2 = newArray(sslot2.nvalues, false);
    // If the MCV lists are long enough to justify hashing, try to look up
    // hash functions for the join operator.
    if (sslot1.nvalues + sslot2.nvalues >= EQJOINSEL_MCV_HASH_THRESHOLD) {
      get_op_hash_functions_ext(operator, exprType(list_nth_cell(args, 0).ptr_value), hashLeft, hashRight);
    }
  } else {
    eqproc.$zero(); // silence uninit-var warnings
  }
  // We need to compute the inner-join selectivity in all cases
  selec_inner = eqjoinsel_inner(eqproc, collation, hashLeft[0], hashRight[0], vardata1, vardata2, nd1, nd2, isdefault1[0], isdefault2[0], sslot1, sslot2, stats1, stats2, have_mcvs1, have_mcvs2, hasmatch1, hasmatch2, nmatches);
  switch (sjinfo.jointype) {
    case JOIN_INNER:
    case JOIN_LEFT:
    case JOIN_FULL:
      selec = selec_inner;
      break;
    case JOIN_SEMI:
    case JOIN_ANTI:
      // Look up the join's inner relation.  min_righthand is sufficient
      // information because neither SEMI nor ANTI joins permit any
      // reassociation into or out of their RHS, so the righthand will
      // always be exactly that set of rels.
      inner_rel = find_join_input_rel(root, sjinfo.min_righthand);
      if (!join_is_reversed[0]) {
        selec = eqjoinsel_semi(eqproc, collation, hashLeft[0], hashRight[0], false, vardata1, vardata2, nd1, nd2, isdefault1[0], isdefault2[0], sslot1, sslot2, stats1, stats2, have_mcvs1, have_mcvs2, hasmatch1, hasmatch2, nmatches, inner_rel);
      } else {
        selec = eqjoinsel_semi(eqproc, collation, hashLeft[0], hashRight[0], true, vardata2, vardata1, nd2, nd1, isdefault2[0], isdefault1[0], sslot2, sslot1, stats2, stats1, have_mcvs2, have_mcvs1, hasmatch2, hasmatch1, nmatches, inner_rel);
      }
      // We should never estimate the output of a semijoin to be more
      // rows than we estimate for an inner join with the same input
      // rels and join condition; it's obviously impossible for that to
      // happen.  The former estimate is N1 * Ssemi while the latter is
      // N1 * N2 * Sinner, so we may clamp Ssemi <= N2 * Sinner.  Doing
      // this is worthwhile because of the shakier estimation rules we
      // use in eqjoinsel_semi, particularly in cases where it has to
      // punt entirely.
      selec = selec < inner_rel.rows * selec_inner ? selec : inner_rel.rows * selec_inner;
      break;
    default:
      // other values not expected here
      throw elog(21, $c, 2558, 'eqjoinsel')("unrecognized join type: %d", sjinfo.jointype | 0);
      selec = 0; // keep compiler quiet
      break;
  }
  free_attstatsslot(sslot1);
  free_attstatsslot(sslot2);
  if (vardata1.statsTuple !== null) {
    vardata1.freefunc(vardata1.statsTuple);
  }
  if (vardata2.statsTuple !== null) {
    vardata2.freefunc(vardata2.statsTuple);
  }
  if (hasmatch1) {
    pfree(typed(hasmatch1, "bool"));
  }
  if (hasmatch2) {
    pfree(typed(hasmatch2, "bool"));
  }
  if (selec < 0) {
    selec = 0;
  } else if (selec > 1) {
    selec = 1;
  }
  return Float8GetDatum(selec);
}

/**
 * eqjoinsel_inner --- eqjoinsel for normal inner join
 *
 * In addition to computing the selectivity estimate, this will fill
 * hasmatch1[], hasmatch2[], and *p_nmatches (if have_mcvs1 && have_mcvs2).
 * We may be able to re-use that data in eqjoinsel_semi.
 *
 * We also use this for LEFT/FULL outer joins; it's not presently clear
 * that it's worth trying to distinguish them here.
 */
export function eqjoinsel_inner(eqproc: FmgrInfo, collation: Oid, hashLeft: Oid, hashRight: Oid, vardata1: VariableStatData, vardata2: VariableStatData, nd1: number, nd2: number, isdefault1: boolean, isdefault2: boolean, sslot1: AttStatsSlot, sslot2: AttStatsSlot, stats1: FormData_pg_statistic, stats2: FormData_pg_statistic, have_mcvs1: boolean, have_mcvs2: boolean, hasmatch1: Arr<boolean>, hasmatch2: Arr<boolean>, p_nmatches: Arr<number>): number {
  let selec: number = 0;
  if (have_mcvs1 && have_mcvs2) {
    // We have most-common-value lists for both relations.  Run through
    // the lists to see which MCVs actually join to each other with the
    // given operator.  This allows us to determine the exact join
    // selectivity for the portion of the relations represented by the MCV
    // lists.  We still have to estimate for the remaining population, but
    // in a skewed distribution this gives us a big leg up in accuracy.
    // For motivation see the analysis in Y. Ioannidis and S.
    // Christodoulakis, "On the propagation of errors in the size of join
    // results", Technical Report 1018, Computer Science Dept., University
    // of Wisconsin, Madison, March 1991 (available from ftp.cs.wisc.edu).
    const nullfrac1: number = stats1.stanullfrac;
    const nullfrac2: number = stats2.stanullfrac;
    const matchprodfreq = [0];
    let matchfreq1: number = 0;
    let matchfreq2: number = 0;
    let unmatchfreq1: number = 0;
    let unmatchfreq2: number = 0;
    let otherfreq1: number = 0;
    let otherfreq2: number = 0;
    let totalsel1: number = 0;
    let totalsel2: number = 0;
    let i: number = 0;
    let nmatches: number = 0;
    // Fill the match arrays
    eqjoinsel_find_matches(eqproc, collation, hashLeft, hashRight, false, sslot1, sslot2, sslot1.nvalues, sslot2.nvalues, hasmatch1, hasmatch2, p_nmatches, matchprodfreq);
    nmatches = p_nmatches[0];
    if (matchprodfreq[0] < 0) {
      matchprodfreq[0] = 0;
    } else if (matchprodfreq[0] > 1) {
      matchprodfreq[0] = 1;
    }
    // Sum up frequencies of matched and unmatched MCVs
    matchfreq1 = unmatchfreq1 = 0;
    for (i = 0; i < sslot1.nvalues; i++) {
      if (hasmatch1[i]) {
        matchfreq1 += sslot1.numbers[i];
      } else {
        unmatchfreq1 += sslot1.numbers[i];
      }
    }
    if (matchfreq1 < 0) {
      matchfreq1 = 0;
    } else if (matchfreq1 > 1) {
      matchfreq1 = 1;
    }
    if (unmatchfreq1 < 0) {
      unmatchfreq1 = 0;
    } else if (unmatchfreq1 > 1) {
      unmatchfreq1 = 1;
    }
    matchfreq2 = unmatchfreq2 = 0;
    for (i = 0; i < sslot2.nvalues; i++) {
      if (hasmatch2[i]) {
        matchfreq2 += sslot2.numbers[i];
      } else {
        unmatchfreq2 += sslot2.numbers[i];
      }
    }
    if (matchfreq2 < 0) {
      matchfreq2 = 0;
    } else if (matchfreq2 > 1) {
      matchfreq2 = 1;
    }
    if (unmatchfreq2 < 0) {
      unmatchfreq2 = 0;
    } else if (unmatchfreq2 > 1) {
      unmatchfreq2 = 1;
    }
    // Compute total frequency of non-null values that are not in the MCV
    // lists.
    otherfreq1 = 1 - nullfrac1 - matchfreq1 - unmatchfreq1;
    otherfreq2 = 1 - nullfrac2 - matchfreq2 - unmatchfreq2;
    if (otherfreq1 < 0) {
      otherfreq1 = 0;
    } else if (otherfreq1 > 1) {
      otherfreq1 = 1;
    }
    if (otherfreq2 < 0) {
      otherfreq2 = 0;
    } else if (otherfreq2 > 1) {
      otherfreq2 = 1;
    }
    // We can estimate the total selectivity from the point of view of
    // relation 1 as: the known selectivity for matched MCVs, plus
    // unmatched MCVs that are assumed to match against random members of
    // relation 2's non-MCV population, plus non-MCV values that are
    // assumed to match against random members of relation 2's unmatched
    // MCVs plus non-MCV values.
    totalsel1 = matchprodfreq[0];
    if (nd2 > sslot2.nvalues) {
      totalsel1 += unmatchfreq1 * otherfreq2 / (nd2 - sslot2.nvalues);
    }
    if (nd2 > nmatches) {
      totalsel1 += otherfreq1 * (otherfreq2 + unmatchfreq2) / (nd2 - nmatches);
    }
    // Same estimate from the point of view of relation 2.
    totalsel2 = matchprodfreq[0];
    if (nd1 > sslot1.nvalues) {
      totalsel2 += unmatchfreq2 * otherfreq1 / (nd1 - sslot1.nvalues);
    }
    if (nd1 > nmatches) {
      totalsel2 += otherfreq2 * (otherfreq1 + unmatchfreq1) / (nd1 - nmatches);
    }
    // Use the smaller of the two estimates.  This can be justified in
    // essentially the same terms as given below for the no-stats case: to
    // a first approximation, we are estimating from the point of view of
    // the relation with smaller nd.
    selec = totalsel1 < totalsel2 ? totalsel1 : totalsel2;
  } else {
    // We do not have MCV lists for both sides.  Estimate the join
    // selectivity as MIN(1/nd1,1/nd2)*(1-nullfrac1)*(1-nullfrac2). This
    // is plausible if we assume that the join operator is strict and the
    // non-null values are about equally distributed: a given non-null
    // tuple of rel1 will join to either zero or N2*(1-nullfrac2)/nd2 rows
    // of rel2, so total join rows are at most
    // N1*(1-nullfrac1)*N2*(1-nullfrac2)/nd2 giving a join selectivity of
    // not more than (1-nullfrac1)*(1-nullfrac2)/nd2. By the same logic it
    // is not more than (1-nullfrac1)*(1-nullfrac2)/nd1, so the expression
    // with MIN() is an upper bound.  Using the MIN() means we estimate
    // from the point of view of the relation with smaller nd (since the
    // larger nd is determining the MIN).  It is reasonable to assume that
    // most tuples in this rel will have join partners, so the bound is
    // probably reasonably tight and should be taken as-is.
    //
    // XXX Can we be smarter if we have an MCV list for just one side? It
    // seems that if we assume equal distribution for the other side, we
    // end up with the same answer anyway.
    const nullfrac1: number = stats1 ? stats1.stanullfrac : 0;
    const nullfrac2: number = stats2 ? stats2.stanullfrac : 0;
    selec = (1 - nullfrac1) * (1 - nullfrac2);
    if (nd1 > nd2) {
      selec /= nd1;
    } else {
      selec /= nd2;
    }
  }
  return selec;
}

/**
 * eqjoinsel_semi --- eqjoinsel for semi join
 *
 * (Also used for anti join, which we are supposed to estimate the same way.)
 * Caller has ensured that vardata1 is the LHS variable; however, eqproc
 * is for the original join operator, which might now need to have the inputs
 * swapped in order to apply correctly.  Also, if have_mcvs1 && have_mcvs2
 * then hasmatch1[], hasmatch2[], and *p_nmatches were filled by
 * eqjoinsel_inner.
 */
export function eqjoinsel_semi(eqproc: FmgrInfo, collation: Oid, hashLeft: Oid, hashRight: Oid, op_is_reversed: boolean, vardata1: VariableStatData, vardata2: VariableStatData, nd1: number, nd2: number, isdefault1: boolean, isdefault2: boolean, sslot1: AttStatsSlot, sslot2: AttStatsSlot, stats1: FormData_pg_statistic, stats2: FormData_pg_statistic, have_mcvs1: boolean, have_mcvs2: boolean, hasmatch1: Arr<boolean>, hasmatch2: Arr<boolean>, p_nmatches: Arr<number>, inner_rel: RelOptInfo): number {
  let selec: number = 0;
  // We clamp nd2 to be not more than what we estimate the inner relation's
  // size to be.  This is intuitively somewhat reasonable since obviously
  // there can't be more than that many distinct values coming from the
  // inner rel.  The reason for the asymmetry (ie, that we don't clamp nd1
  // likewise) is that this is the only pathway by which restriction clauses
  // applied to the inner rel will affect the join result size estimate,
  // since set_joinrel_size_estimates will multiply SEMI/ANTI selectivity by
  // only the outer rel's size.  If we clamped nd1 we'd be double-counting
  // the selectivity of outer-rel restrictions.
  //
  // We can apply this clamping both with respect to the base relation from
  // which the join variable comes (if there is just one), and to the
  // immediate inner input relation of the current join.
  //
  // If we clamp, we can treat nd2 as being a non-default estimate; it's not
  // great, maybe, but it didn't come out of nowhere either.  This is most
  // helpful when the inner relation is empty and consequently has no stats.
  if (vardata2.rel) {
    if (nd2 >= vardata2.rel.rows) {
      nd2 = vardata2.rel.rows;
      isdefault2 = false;
    }
  }
  if (nd2 >= inner_rel.rows) {
    nd2 = inner_rel.rows;
    isdefault2 = false;
  }
  if (have_mcvs1 && have_mcvs2) {
    // We have most-common-value lists for both relations.  Run through
    // the lists to see which MCVs actually join to each other with the
    // given operator.  This allows us to determine the exact join
    // selectivity for the portion of the relations represented by the MCV
    // lists.  We still have to estimate for the remaining population, but
    // in a skewed distribution this gives us a big leg up in accuracy.
    const nullfrac1: number = stats1.stanullfrac;
    const matchprodfreq = [0];
    let matchfreq1: number = 0;
    let uncertainfrac: number = 0;
    let uncertain: number = 0;
    let i: number = 0;
    let nmatches: number = 0;
    let clamped_nvalues2: number = 0;
    // The clamping above could have resulted in nd2 being less than
    // sslot2->nvalues; in which case, we assume that precisely the nd2
    // most common values in the relation will appear in the join input,
    // and so compare to only the first nd2 members of the MCV list.  Of
    // course this is frequently wrong, but it's the best bet we can make.
    clamped_nvalues2 = Math.trunc(sslot2.nvalues < nd2 ? sslot2.nvalues : nd2);
    // If we did not set clamped_nvalues2 to less than sslot2->nvalues,
    // then the hasmatch1[] and hasmatch2[] match flags computed by
    // eqjoinsel_inner are still perfectly applicable, so we need not
    // re-do the matching work.  Note that it does not matter if
    // op_is_reversed: we'd get the same answers.
    //
    // If we did clamp, then a different set of sslot2 values is to be
    // compared, so we have to re-do the matching.
    if (clamped_nvalues2 !== sslot2.nvalues) {
      // Must re-zero the arrays
      fillAs(hasmatch1, "bool", 0, sslot1.nvalues * 1);
      fillAs(hasmatch2, "bool", 0, clamped_nvalues2 * 1);
      // Re-fill the match arrays
      eqjoinsel_find_matches(eqproc, collation, hashLeft, hashRight, op_is_reversed, sslot1, sslot2, sslot1.nvalues, clamped_nvalues2, hasmatch1, hasmatch2, p_nmatches, matchprodfreq);
    }
    nmatches = p_nmatches[0];
    // Sum up frequencies of matched MCVs
    matchfreq1 = 0;
    for (i = 0; i < sslot1.nvalues; i++) {
      if (hasmatch1[i]) {
        matchfreq1 += sslot1.numbers[i];
      }
    }
    if (matchfreq1 < 0) {
      matchfreq1 = 0;
    } else if (matchfreq1 > 1) {
      matchfreq1 = 1;
    }
    // Now we need to estimate the fraction of relation 1 that has at
    // least one join partner.  We know for certain that the matched MCVs
    // do, so that gives us a lower bound, but we're really in the dark
    // about everything else.  Our crude approach is: if nd1 <= nd2 then
    // assume all non-null rel1 rows have join partners, else assume for
    // the uncertain rows that a fraction nd2/nd1 have join partners. We
    // can discount the known-matched MCVs from the distinct-values counts
    // before doing the division.
    //
    // Crude as the above is, it's completely useless if we don't have
    // reliable ndistinct values for both sides.  Hence, if either nd1 or
    // nd2 is default, punt and assume half of the uncertain rows have
    // join partners.
    if (!isdefault1 && !isdefault2) {
      nd1 -= nmatches;
      nd2 -= nmatches;
      if (nd1 <= nd2 || nd2 < 0) {
        uncertainfrac = 1;
      } else {
        uncertainfrac = nd2 / nd1;
      }
    } else {
      uncertainfrac = 0.5;
    }
    uncertain = 1 - matchfreq1 - nullfrac1;
    if (uncertain < 0) {
      uncertain = 0;
    } else if (uncertain > 1) {
      uncertain = 1;
    }
    selec = matchfreq1 + uncertainfrac * uncertain;
  } else {
    // Without MCV lists for both sides, we can only use the heuristic
    // about nd1 vs nd2.
    const nullfrac1: number = stats1 ? stats1.stanullfrac : 0;
    if (!isdefault1 && !isdefault2) {
      if (nd1 <= nd2 || nd2 < 0) {
        selec = 1 - nullfrac1;
      } else {
        selec = nd2 / nd1 * (1 - nullfrac1);
      }
    } else {
      selec = 0.5 * (1 - nullfrac1);
    }
  }
  return selec;
}

/**
 * Identify matching MCVs for eqjoinsel_inner or eqjoinsel_semi.
 *
 * Inputs:
 * eqproc: FmgrInfo for equality function to use (might be reversed)
 * collation: OID of collation to use
 * hashLeft, hashRight: OIDs of hash functions associated with equality op,
 *   or InvalidOid if we're not to use hashing
 * op_is_reversed: indicates that eqproc compares right type to left type
 * sslot1, sslot2: MCV values for the lefthand and righthand inputs
 * nvalues1, nvalues2: number of values to be considered (can be less than
 *   sslotN->nvalues, but not more)
 * Outputs:
 * hasmatch1[], hasmatch2[]: pre-zeroed arrays of lengths nvalues1, nvalues2;
 *   entries are set to true if that MCV has a match on the other side
 * *p_nmatches: receives number of MCV pairs that match
 * *p_matchprodfreq: receives sum(sslot1->numbers[i] * sslot2->numbers[j])
 *   for matching MCVs
 *
 * Note that hashLeft is for the eqproc's left-hand input type, hashRight
 * for its right, regardless of op_is_reversed.
 *
 * Note we assume that each MCV will match at most one member of the other
 * MCV list.  If the operator isn't really equality, there could be multiple
 * matches --- but we don't look for them, both for speed and because the
 * math wouldn't add up...
 */
export function eqjoinsel_find_matches(eqproc: FmgrInfo, collation: Oid, hashLeft: Oid, hashRight: Oid, op_is_reversed: boolean, sslot1: AttStatsSlot, sslot2: AttStatsSlot, nvalues1: number, nvalues2: number, hasmatch1: Arr<boolean>, hasmatch2: Arr<boolean>, p_nmatches: Arr<number>, p_matchprodfreq: Arr<number>): void {
  const fcinfo: FunctionCallInfoBaseData = callInfo(2);
  let matchprodfreq: number = 0;
  let nmatches: number = 0;
  // Save a few cycles by setting up the fcinfo struct just once.  Using
  // FunctionCallInvoke directly also avoids failure if the eqproc returns
  // NULL, though really equality functions should never do that.
  fcinfo.flinfo = eqproc;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 2;
  fcinfo.args[0].isnull = false;
  fcinfo.args[1].isnull = false;
  if (hashLeft !== 0 && hashRight !== 0) {
    // Use a hash table to speed up the matching
    const hash_fcinfo: FunctionCallInfoBaseData = callInfo(1);
    let hashTable: MCVHashTable_hash = null;
    let statsProbe: AttStatsSlot = null;
    let statsHash: AttStatsSlot = null;
    let hasMatchProbe: Arr<boolean> = null;
    let hasMatchHash: Arr<boolean> = null;
    let nvaluesProbe: number = 0;
    let nvaluesHash: number = 0;
    // Make sure we build the hash table on the smaller array.
    if (sslot1.nvalues >= sslot2.nvalues) {
      statsProbe = sslot1;
      statsHash = sslot2;
      hasMatchProbe = hasmatch1;
      hasMatchHash = hasmatch2;
      nvaluesProbe = nvalues1;
      nvaluesHash = nvalues2;
    } else {
      // We'll have to reverse the direction of use of the operator.
      op_is_reversed = !op_is_reversed;
      statsProbe = sslot2;
      statsHash = sslot1;
      hasMatchProbe = hasmatch2;
      hasMatchHash = hasmatch1;
      nvaluesProbe = nvalues2;
      nvaluesHash = nvalues1;
    }
    const hash_proc = new FmgrInfo();
    // Build the hash table on the smaller array, using the appropriate
    // hash function for its data type.
    fmgr_info(op_is_reversed ? hashLeft : hashRight, hash_proc);
    hash_fcinfo.flinfo = hash_proc;
    hash_fcinfo.context = null;
    hash_fcinfo.resultinfo = null;
    hash_fcinfo.fncollation = collation;
    hash_fcinfo.isnull = false;
    hash_fcinfo.nargs = 1;
    hash_fcinfo.args[0].isnull = false;
    const hashContext = new MCVHashContext();
    hashContext.equal_fcinfo = fcinfo;
    hashContext.hash_fcinfo = hash_fcinfo;
    hashContext.op_is_reversed = op_is_reversed;
    hashContext.insert_mode = true;
    get_typlenbyval(statsHash.valuetype, hashContext.hash_typlen$, hashContext.hash_typbyval$);
    hashTable = MCVHashTable_create(CurrentMemoryContext, nvaluesHash >>> 0, hashContext);
    for (let i: number = 0; i < nvaluesHash; i++) {
      const found = [false];
      const entry: MCVHashEntry = MCVHashTable_insert(hashTable, statsHash.values[i], found);
      // MCVHashTable_insert will only report "found" if the new value
      // is equal to some previous one per datum_image_eq().  That
      // probably shouldn't happen, since we're not expecting duplicates
      // in the MCV list.  If we do find a dup, just ignore it, leaving
      // the hash entry's index pointing at the first occurrence.  That
      // matches the behavior that the non-hashed code path would have.
      if (!found[0]) {
        entry.index = i;
      }
    }
    // Prepare to probe the hash table.  If the probe values are of a
    // different data type, then we need to change hash functions.  (This
    // code relies on the assumption that since we defined SH_STORE_HASH,
    // simplehash.h will never need to compute hash values for existing
    // hash table entries.)
    hashContext.insert_mode = false;
    if (hashLeft !== hashRight) {
      fmgr_info(op_is_reversed ? hashRight : hashLeft, hash_proc);
      // Resetting hash_fcinfo is probably unnecessary, but be safe
      hash_fcinfo.flinfo = hash_proc;
      hash_fcinfo.context = null;
      hash_fcinfo.resultinfo = null;
      hash_fcinfo.fncollation = collation;
      hash_fcinfo.isnull = false;
      hash_fcinfo.nargs = 1;
      hash_fcinfo.args[0].isnull = false;
    }
    // Look up each probe value in turn.
    for (let i: number = 0; i < nvaluesProbe; i++) {
      const entry: MCVHashEntry = MCVHashTable_lookup(hashTable, statsProbe.values[i]);
      // As in the other code path, skip already-matched hash entries
      if (entry !== null && !hasMatchHash[entry.index]) {
        hasMatchHash[entry.index] = hasMatchProbe[i] = true;
        nmatches++;
        matchprodfreq += Math.fround(statsHash.numbers[entry.index] * statsProbe.numbers[i]);
      }
    }
    MCVHashTable_destroy(hashTable);
  } else {
    // We're not to use hashing, so do it the O(N^2) way
    let index1: number = 0;
    let index2: number = 0;
    // Set up to supply the values in the order the operator expects
    if (op_is_reversed) {
      index1 = 1;
      index2 = 0;
    } else {
      index1 = 0;
      index2 = 1;
    }
    for (let i: number = 0; i < nvalues1; i++) {
      fcinfo.args[index1].value = sslot1.values[i];
      for (let j: number = 0; j < nvalues2; j++) {
        let fresult: Datum = 0;
        if (hasmatch2[j]) {
          continue;
        }
        fcinfo.args[index2].value = sslot2.values[j];
        fcinfo.isnull = false;
        fresult = fcinfo.flinfo.fn_addr(fcinfo);
        if (!fcinfo.isnull && DatumGetBool(fresult)) {
          hasmatch1[i] = hasmatch2[j] = true;
          matchprodfreq += Math.fround(sslot1.numbers[i] * sslot2.numbers[j]);
          nmatches++;
          break;
        }
      }
    }
  }
  p_nmatches[0] = nmatches;
  p_matchprodfreq[0] = matchprodfreq;
}

/** Support functions for the hash tables used by eqjoinsel_find_matches */
export function hash_mcv(tab: MCVHashTable_hash, key: Datum): number {
  const context: MCVHashContext = tab.private_data;
  const fcinfo: FunctionCallInfoBaseData = context.hash_fcinfo;
  let fresult: Datum = 0;
  fcinfo.args[0].value = key;
  fcinfo.isnull = false;
  fresult = fcinfo.flinfo.fn_addr(fcinfo);
  return DatumGetUInt32(fresult);
}

export function mcvs_equal(tab: MCVHashTable_hash, key0: Datum, key1: Datum): boolean {
  const context: MCVHashContext = tab.private_data;
  if (context.insert_mode) {
    // During the insertion step, any comparisons will be between two
    // Datums of the hash table's data type, so if the given operator is
    // cross-type it will be the wrong thing to use.  Fortunately, we can
    // use datum_image_eq instead.  The MCV values should all be distinct
    // anyway, so it's mostly pro-forma to compare them at all.
    return datum_image_eq(key0, key1, context.hash_typbyval, context.hash_typlen);
  } else {
    const fcinfo: FunctionCallInfoBaseData = context.equal_fcinfo;
    let fresult: Datum = 0;
    // Apply the operator the correct way around.  Although simplehash.h
    // doesn't document this explicitly, during lookups key0 is from the
    // hash table while key1 is the probe value, so we should compare them
    // in that order only if op_is_reversed.
    if (context.op_is_reversed) {
      fcinfo.args[0].value = key0;
      fcinfo.args[1].value = key1;
    } else {
      fcinfo.args[0].value = key1;
      fcinfo.args[1].value = key0;
    }
    fcinfo.isnull = false;
    fresult = fcinfo.flinfo.fn_addr(fcinfo);
    return !fcinfo.isnull && DatumGetBool(fresult);
  }
}

/** neqjoinsel    - Join selectivity of "!=" */
export function neqjoinsel(fcinfo: FunctionCallInfoBaseData): Datum {
  const root: PlannerInfo = DatumGetPointer(fcinfo.args[0].value);
  const operator: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const args: List = DatumGetPointer(fcinfo.args[2].value);
  const jointype: JoinType = DatumGetInt16(fcinfo.args[3].value) >>> 0;
  const sjinfo: SpecialJoinInfo = DatumGetPointer(fcinfo.args[4].value);
  const collation: Oid = fcinfo.fncollation;
  let result: number = 0;
  if (jointype === JOIN_SEMI || jointype === JOIN_ANTI) {
    // For semi-joins, if there is more than one distinct value in the RHS
    // relation then every non-null LHS row must find a row to join since
    // it can only be equal to one of them.  We'll assume that there is
    // always more than one distinct RHS value for the sake of stability,
    // though in theory we could have special cases for empty RHS
    // (selectivity = 0) and single-distinct-value RHS (selectivity =
    // fraction of LHS that has the same value as the single RHS value).
    //
    // For anti-joins, if we use the same assumption that there is more
    // than one distinct key in the RHS relation, then every non-null LHS
    // row must be suppressed by the anti-join.
    //
    // So either way, the selectivity estimate should be 1 - nullfrac.
    const reversed = [false];
    let statsTuple: HeapTupleData = null;
    let nullfrac: number = 0;
    const rightvar = new VariableStatData();
    const leftvar = new VariableStatData();
    get_join_variables(root, args, sjinfo, leftvar, rightvar, reversed);
    statsTuple = reversed[0] ? rightvar.statsTuple : leftvar.statsTuple;
    if (statsTuple !== null) {
      nullfrac = FormData_pg_statistic.of(GETSTRUCT(statsTuple)).stanullfrac;
    } else {
      nullfrac = 0;
    }
    if (leftvar.statsTuple !== null) {
      leftvar.freefunc(leftvar.statsTuple);
    }
    if (rightvar.statsTuple !== null) {
      rightvar.freefunc(rightvar.statsTuple);
    }
    result = 1 - nullfrac;
  } else {
    // We want 1 - eqjoinsel() where the equality operator is the one
    // associated with this != operator, that is, its negator.
    const eqop: Oid = get_negator(operator);
    if (eqop) {
      result = DatumGetFloat8(DirectFunctionCall5Coll(eqjoinsel, collation, root ?? 0, ObjectIdGetDatum(eqop), args ?? 0, Int16GetDatum(toInt16(jointype)), sjinfo ?? 0));
    } else {
      // Use default selectivity (should we raise an error instead?)
      result = DEFAULT_EQ_SEL;
    }
    result = 1 - result;
  }
  return Float8GetDatum(result);
}

/** scalarltjoinsel - Join selectivity of "<" for scalars */
export function scalarltjoinsel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(0.3333333333333333);
}

/** scalarlejoinsel - Join selectivity of "<=" for scalars */
export function scalarlejoinsel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(0.3333333333333333);
}

/** scalargtjoinsel - Join selectivity of ">" for scalars */
export function scalargtjoinsel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(0.3333333333333333);
}

/** scalargejoinsel - Join selectivity of ">=" for scalars */
export function scalargejoinsel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(0.3333333333333333);
}

/**
 * mergejoinscansel      - Scan selectivity of merge join.
 *
 * A merge join will stop as soon as it exhausts either input stream.
 * Therefore, if we can estimate the ranges of both input variables,
 * we can estimate how much of the input will actually be read.  This
 * can have a considerable impact on the cost when using indexscans.
 *
 * Also, we can estimate how much of each input has to be read before the
 * first join pair is found, which will affect the join's startup time.
 *
 * clause should be a clause already known to be mergejoinable.  opfamily,
 * cmptype, and nulls_first specify the sort ordering being used.
 *
 * The outputs are:
 *   *leftstart is set to the fraction of the left-hand variable expected
 *    to be scanned before the first join pair is found (0 to 1).
 *   *leftend is set to the fraction of the left-hand variable expected
 *    to be scanned before the join terminates (0 to 1).
 *   *rightstart, *rightend similarly for the right-hand variable.
 */
export function mergejoinscansel(root: PlannerInfo, clause: Node, opfamily: Oid, cmptype: CompareType, nulls_first: boolean, leftstart: Arr<Selectivity>, leftend: Arr<Selectivity>, rightstart: Arr<Selectivity>, rightend: Arr<Selectivity>): void {
  let left: Node = null;
  let right: Node = null;
  let leftvar: VariableStatData;
  let rightvar: VariableStatData;
  let opmethod: Oid = 0;
  let op_strategy = [0];
  let op_lefttype = [0];
  let op_righttype = [0];
  let opno: Oid = 0;
  let collation: Oid = 0;
  let lsortop: Oid = 0;
  let rsortop: Oid = 0;
  let lstatop: Oid = 0;
  let rstatop: Oid = 0;
  let ltop: Oid = 0;
  let leop: Oid = 0;
  let revltop: Oid = 0;
  let revleop: Oid = 0;
  let ltstrat: StrategyNumber = 0;
  let lestrat: StrategyNumber = 0;
  let gtstrat: StrategyNumber = 0;
  let gestrat: StrategyNumber = 0;
  let isgt: boolean = false;
  let leftmin: Datum[] = [0];
  let leftmax: Datum[] = [0];
  let rightmin: Datum[] = [0];
  let rightmax: Datum[] = [0];
  let selec: number = 0;
  fail: {
    leftvar = new VariableStatData();
    rightvar = new VariableStatData();
    // Set default results if we can't figure anything out.
    // XXX should default "start" fraction be a bit more than 0?
    leftstart[0] = rightstart[0] = 0;
    leftend[0] = rightend[0] = 1;
    // Deconstruct the merge clause
    if (!is_opclause(clause)) {
      return; // shouldn't happen
    }
    opno = (clause as any as OpExpr).opno;
    collation = (clause as any as OpExpr).inputcollid;
    left = get_leftop(clause as any as Expr);
    right = get_rightop(clause as any as Expr);
    if (right === null) {
      return; // shouldn't happen
    }
    // Look for stats for the inputs
    examine_variable(root, left, 0, leftvar);
    examine_variable(root, right, 0, rightvar);
    opmethod = get_opfamily_method(opfamily);
    // Extract the operator's declared left/right datatypes
    get_op_opfamily_properties(opno, opfamily, false, op_strategy, op_lefttype, op_righttype);
    // Look up the various operators we need.  If we don't find them all, it
    // probably means the opfamily is broken, but we just fail silently.
    //
    // Note: we expect that pg_statistic histograms will be sorted by the '<'
    // operator, regardless of which sort direction we are considering.
    switch (cmptype) {
      case COMPARE_LT:
        isgt = false;
        ltstrat = IndexAmTranslateCompareType(COMPARE_LT, opmethod, opfamily, true);
        lestrat = IndexAmTranslateCompareType(COMPARE_LE, opmethod, opfamily, true);
        if (op_lefttype[0] === op_righttype[0]) {
          // easy case
          ltop = get_opfamily_member(opfamily, op_lefttype[0], op_righttype[0], toInt16(ltstrat));
          leop = get_opfamily_member(opfamily, op_lefttype[0], op_righttype[0], toInt16(lestrat));
          lsortop = ltop;
          rsortop = ltop;
          lstatop = lsortop;
          rstatop = rsortop;
          revltop = ltop;
          revleop = leop;
        } else {
          ltop = get_opfamily_member(opfamily, op_lefttype[0], op_righttype[0], toInt16(ltstrat));
          leop = get_opfamily_member(opfamily, op_lefttype[0], op_righttype[0], toInt16(lestrat));
          lsortop = get_opfamily_member(opfamily, op_lefttype[0], op_lefttype[0], toInt16(ltstrat));
          rsortop = get_opfamily_member(opfamily, op_righttype[0], op_righttype[0], toInt16(ltstrat));
          lstatop = lsortop;
          rstatop = rsortop;
          revltop = get_opfamily_member(opfamily, op_righttype[0], op_lefttype[0], toInt16(ltstrat));
          revleop = get_opfamily_member(opfamily, op_righttype[0], op_lefttype[0], toInt16(lestrat));
        }
        break;
      case COMPARE_GT:
        // descending-order case
        isgt = true;
        ltstrat = IndexAmTranslateCompareType(COMPARE_LT, opmethod, opfamily, true);
        gtstrat = IndexAmTranslateCompareType(COMPARE_GT, opmethod, opfamily, true);
        gestrat = IndexAmTranslateCompareType(COMPARE_GE, opmethod, opfamily, true);
        if (op_lefttype[0] === op_righttype[0]) {
          // easy case
          ltop = get_opfamily_member(opfamily, op_lefttype[0], op_righttype[0], toInt16(gtstrat));
          leop = get_opfamily_member(opfamily, op_lefttype[0], op_righttype[0], toInt16(gestrat));
          lsortop = ltop;
          rsortop = ltop;
          lstatop = get_opfamily_member(opfamily, op_lefttype[0], op_lefttype[0], toInt16(ltstrat));
          rstatop = lstatop;
          revltop = ltop;
          revleop = leop;
        } else {
          ltop = get_opfamily_member(opfamily, op_lefttype[0], op_righttype[0], toInt16(gtstrat));
          leop = get_opfamily_member(opfamily, op_lefttype[0], op_righttype[0], toInt16(gestrat));
          lsortop = get_opfamily_member(opfamily, op_lefttype[0], op_lefttype[0], toInt16(gtstrat));
          rsortop = get_opfamily_member(opfamily, op_righttype[0], op_righttype[0], toInt16(gtstrat));
          lstatop = get_opfamily_member(opfamily, op_lefttype[0], op_lefttype[0], toInt16(ltstrat));
          rstatop = get_opfamily_member(opfamily, op_righttype[0], op_righttype[0], toInt16(ltstrat));
          revltop = get_opfamily_member(opfamily, op_righttype[0], op_lefttype[0], toInt16(gtstrat));
          revleop = get_opfamily_member(opfamily, op_righttype[0], op_lefttype[0], toInt16(gestrat));
        }
        break;
      default:
        break fail;
    }
    // shouldn't get here
    if (lsortop === 0 || rsortop === 0 || lstatop === 0 || rstatop === 0 || ltop === 0 || leop === 0 || revltop === 0 || revleop === 0) {
      break fail;
    }
    // insufficient info in catalogs
    // Try to get ranges of both inputs
    if (!isgt) {
      if (!get_variable_range(root, leftvar, lstatop, collation, leftmin, leftmax)) {
        break fail;
      }
      // no range available from stats
      if (!get_variable_range(root, rightvar, rstatop, collation, rightmin, rightmax)) {
        break fail;
      }
      // no range available from stats
    } else {
      // need to swap the max and min
      if (!get_variable_range(root, leftvar, lstatop, collation, leftmax, leftmin)) {
        break fail;
      }
      // no range available from stats
      if (!get_variable_range(root, rightvar, rstatop, collation, rightmax, rightmin)) {
        break fail;
      }
      // no range available from stats
    }
    // Now, the fraction of the left variable that will be scanned is the
    // fraction that's <= the right-side maximum value.  But only believe
    // non-default estimates, else stick with our 1.0.
    selec = scalarineqsel(root, leop, isgt, true, collation, leftvar, rightmax[0], op_righttype[0]);
    if (selec !== DEFAULT_INEQ_SEL) {
      leftend[0] = selec;
    }
    // And similarly for the right variable.
    selec = scalarineqsel(root, revleop, isgt, true, collation, rightvar, leftmax[0], op_lefttype[0]);
    if (selec !== DEFAULT_INEQ_SEL) {
      rightend[0] = selec;
    }
    // Only one of the two "end" fractions can really be less than 1.0;
    // believe the smaller estimate and reset the other one to exactly 1.0. If
    // we get exactly equal estimates (as can easily happen with self-joins),
    // believe neither.
    if (leftend[0] > rightend[0]) {
      leftend[0] = 1;
    } else if (leftend[0] < rightend[0]) {
      rightend[0] = 1;
    } else {
      leftend[0] = rightend[0] = 1;
    }
    // Also, the fraction of the left variable that will be scanned before the
    // first join pair is found is the fraction that's < the right-side
    // minimum value.  But only believe non-default estimates, else stick with
    // our own default.
    selec = scalarineqsel(root, ltop, isgt, false, collation, leftvar, rightmin[0], op_righttype[0]);
    if (selec !== DEFAULT_INEQ_SEL) {
      leftstart[0] = selec;
    }
    // And similarly for the right variable.
    selec = scalarineqsel(root, revltop, isgt, false, collation, rightvar, leftmin[0], op_lefttype[0]);
    if (selec !== DEFAULT_INEQ_SEL) {
      rightstart[0] = selec;
    }
    // Only one of the two "start" fractions can really be more than zero;
    // believe the larger estimate and reset the other one to exactly 0.0. If
    // we get exactly equal estimates (as can easily happen with self-joins),
    // believe neither.
    if (leftstart[0] < rightstart[0]) {
      leftstart[0] = 0;
    } else if (leftstart[0] > rightstart[0]) {
      rightstart[0] = 0;
    } else {
      leftstart[0] = rightstart[0] = 0;
    }
    // If the sort order is nulls-first, we're going to have to skip over any
    // nulls too.  These would not have been counted by scalarineqsel, and we
    // can safely add in this fraction regardless of whether we believe
    // scalarineqsel's results or not.  But be sure to clamp the sum to 1.0!
    if (nulls_first) {
      let stats: FormData_pg_statistic = null;
      if (leftvar.statsTuple !== null) {
        stats = FormData_pg_statistic.of(GETSTRUCT(leftvar.statsTuple));
        leftstart[0] += stats.stanullfrac;
        if (leftstart[0] < 0) {
          leftstart[0] = 0;
        } else if (leftstart[0] > 1) {
          leftstart[0] = 1;
        }
        leftend[0] += stats.stanullfrac;
        if (leftend[0] < 0) {
          leftend[0] = 0;
        } else if (leftend[0] > 1) {
          leftend[0] = 1;
        }
      }
      if (rightvar.statsTuple !== null) {
        stats = FormData_pg_statistic.of(GETSTRUCT(rightvar.statsTuple));
        rightstart[0] += stats.stanullfrac;
        if (rightstart[0] < 0) {
          rightstart[0] = 0;
        } else if (rightstart[0] > 1) {
          rightstart[0] = 1;
        }
        rightend[0] += stats.stanullfrac;
        if (rightend[0] < 0) {
          rightend[0] = 0;
        } else if (rightend[0] > 1) {
          rightend[0] = 1;
        }
      }
    }
    // Disbelieve start >= end, just in case that can happen
    if (leftstart[0] >= leftend[0]) {
      leftstart[0] = 0;
      leftend[0] = 1;
    }
    if (rightstart[0] >= rightend[0]) {
      rightstart[0] = 0;
      rightend[0] = 1;
    }
  }
  if (leftvar.statsTuple !== null) {
    leftvar.freefunc(leftvar.statsTuple);
  }
  if (rightvar.statsTuple !== null) {
    rightvar.freefunc(rightvar.statsTuple);
  }
}

/**
 * matchingsel -- generic matching-operator selectivity support
 *
 * Use these for any operators that (a) are on data types for which we collect
 * standard statistics, and (b) have behavior for which the default estimate
 * (twice DEFAULT_EQ_SEL) is sane.  Typically that is good for match-like
 * operators.
 */
export function matchingsel(fcinfo: FunctionCallInfoBaseData): Datum {
  const root: PlannerInfo = DatumGetPointer(fcinfo.args[0].value);
  const operator: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const args: List = DatumGetPointer(fcinfo.args[2].value);
  const varRelid: number = DatumGetInt32(fcinfo.args[3].value);
  const collation: Oid = fcinfo.fncollation;
  let selec: number = 0;
  // Use generic restriction selectivity logic.
  selec = generic_restriction_selectivity(root, operator, collation, args, varRelid, DEFAULT_MATCHING_SEL);
  return Float8GetDatum(selec);
}

export function matchingjoinsel(fcinfo: FunctionCallInfoBaseData): Datum {
  // Just punt, for the moment.
  return Float8GetDatum(0.01);
}

// Helper routine for estimate_num_groups: add an item to a list of
// GroupVarInfos, but only if it's not known equal to any of the existing
// entries.

// might be an expression, not just a Var

// relation it belongs to

// # distinct values

/** true if DEFAULT_NUM_DISTINCT was used */
export function add_unique_group_var(root: PlannerInfo, varinfos: List, var_: Node, vardata: VariableStatData): List {
  let varinfo: GroupVarInfo = null;
  let ndistinct: number = 0;
  const isdefault = [false];
  let lc: ListCell = null;
  ndistinct = get_variable_numdistinct(vardata, isdefault);
  // The nullingrels bits within the var could cause the same var to be
  // counted multiple times if it's marked with different nullingrels.  They
  // could also prevent us from matching the var to the expressions in
  // extended statistics (see estimate_multivariate_ndistinct).  So strip
  // them out first.
  var_ = remove_nulling_relids(var_, root.outer_join_rels, null);
  for (let lc__state = { l: varinfos, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    varinfo = lc.ptr_value;
    // Drop exact duplicates
    if (equal(var_, varinfo.var)) {
      return varinfos;
    }
    // Drop known-equal vars, but only if they belong to different
    // relations (see comments for estimate_num_groups).  We aren't too
    // fussy about the semantics of "equal" here.
    if (vardata.rel !== varinfo.rel && exprs_known_equal(root, var_, varinfo.var, InvalidOid)) {
      if (varinfo.ndistinct <= ndistinct) {
        // Keep older item, forget new one
        return varinfos;
      } else {
        // Delete the older item
        varinfos = lc__state.l = list_delete_nth_cell(varinfos, lc__state.i--);
      }
    }
  }
  varinfo = new GroupVarInfo();
  varinfo.var = var_;
  varinfo.rel = vardata.rel;
  varinfo.ndistinct = ndistinct;
  varinfo.isdefault = isdefault[0];
  varinfos = lappend(varinfos, varinfo);
  return varinfos;
}

/**
 * estimate_num_groups    - Estimate number of groups in a grouped query
 *
 * Given a query having a GROUP BY clause, estimate how many groups there
 * will be --- ie, the number of distinct combinations of the GROUP BY
 * expressions.
 *
 * This routine is also used to estimate the number of rows emitted by
 * a DISTINCT filtering step; that is an isomorphic problem.  (Note:
 * actually, we only use it for DISTINCT when there's no grouping or
 * aggregation ahead of the DISTINCT.)
 *
 * Inputs:
 * root - the query
 * groupExprs - list of expressions being grouped by
 * input_rows - number of rows estimated to arrive at the group/unique
 *   filter step
 * pgset - NULL, or a List** pointing to a grouping set to filter the
 *   groupExprs against
 *
 * Outputs:
 * estinfo - When passed as non-NULL, the function will set bits in the
 *   "flags" field in order to provide callers with additional information
 *   about the estimation.  Currently, we only set the SELFLAG_USED_DEFAULT
 *   bit if we used any default values in the estimation.
 *
 * Given the lack of any cross-correlation statistics in the system, it's
 * impossible to do anything really trustworthy with GROUP BY conditions
 * involving multiple Vars.  We should however avoid assuming the worst
 * case (all possible cross-product terms actually appear as groups) since
 * very often the grouped-by Vars are highly correlated.  Our current approach
 * is as follows:
 * 1.  Expressions yielding boolean are assumed to contribute two groups,
 *   independently of their content, and are ignored in the subsequent
 *   steps.  This is mainly because tests like "col IS NULL" break the
 *   heuristic used in step 2 especially badly.
 * 2.  Reduce the given expressions to a list of unique Vars used.  For
 *   example, GROUP BY a, a + b is treated the same as GROUP BY a, b.
 *   It is clearly correct not to count the same Var more than once.
 *   It is also reasonable to treat f(x) the same as x: f() cannot
 *   increase the number of distinct values (unless it is volatile,
 *   which we consider unlikely for grouping), but it probably won't
 *   reduce the number of distinct values much either.
 *   As a special case, if a GROUP BY expression can be matched to an
 *   expressional index for which we have statistics, then we treat the
 *   whole expression as though it were just a Var.
 * 3.  If the list contains Vars of different relations that are known equal
 *   due to equivalence classes, then drop all but one of the Vars from each
 *   known-equal set, keeping the one with smallest estimated # of values
 *   (since the extra values of the others can't appear in joined rows).
 *   Note the reason we only consider Vars of different relations is that
 *   if we considered ones of the same rel, we'd be double-counting the
 *   restriction selectivity of the equality in the next step.
 * 4.  For Vars within a single source rel, we multiply together the numbers
 *   of values, clamp to the number of rows in the rel (divided by 10 if
 *   more than one Var), and then multiply by a factor based on the
 *   selectivity of the restriction clauses for that rel.  When there's
 *   more than one Var, the initial product is probably too high (it's the
 *   worst case) but clamping to a fraction of the rel's rows seems to be a
 *   helpful heuristic for not letting the estimate get out of hand.  (The
 *   factor of 10 is derived from pre-Postgres-7.4 practice.)  The factor
 *   we multiply by to adjust for the restriction selectivity assumes that
 *   the restriction clauses are independent of the grouping, which may not
 *   be a valid assumption, but it's hard to do better.
 * 5.  If there are Vars from multiple rels, we repeat step 4 for each such
 *   rel, and multiply the results together.
 * Note that rels not containing grouped Vars are ignored completely, as are
 * join clauses.  Such rels cannot increase the number of groups, and we
 * assume such clauses do not reduce the number either (somewhat bogus,
 * but we don't have the info to do better).
 */
export function estimate_num_groups(root: PlannerInfo, groupExprs: List, input_rows: number, pgset: Arr<List>, estinfo: EstimationInfo): number {
  let varinfos: List = null;
  let srf_multiplier: number = 1;
  let numdistinct: number = 0;
  let l: ListCell = null;
  let i: number = 0;
  // Zero the estinfo output parameter, if non-NULL
  if (estinfo !== null) {
    estinfo.$zero();
  }
  // We don't ever want to return an estimate of zero groups, as that tends
  // to lead to division-by-zero and other unpleasantness.  The input_rows
  // estimate is usually already at least 1, but clamp it just in case it
  // isn't.
  input_rows = clamp_row_est(input_rows);
  // If no grouping columns, there's exactly one group.  (This can't happen
  // for normal cases with GROUP BY or DISTINCT, but it is possible for
  // corner cases with set operations.)
  if (groupExprs === null || pgset !== null && pgset[0] === null) {
    return 1;
  }
  // Count groups derived from boolean grouping expressions.  For other
  // expressions, find the unique Vars used, treating an expression as a Var
  // if we can find stats for it.  For each one, record the statistical
  // estimate of number of distinct values (total in its table, without
  // regard for filtering).
  numdistinct = 1;
  i = 0;
  for (let l__state = { l: groupExprs, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const groupexpr: Node = l.ptr_value;
    let this_srf_multiplier: number = 0;
    let varshere: List = null;
    let l2: ListCell = null;
    // is expression in this grouping set?
    if (pgset !== null && !list_member_int(pgset[0], i++)) {
      continue;
    }
    // Set-returning functions in grouping columns are a bit problematic.
    // The code below will effectively ignore their SRF nature and come up
    // with a numdistinct estimate as though they were scalar functions.
    // We compensate by scaling up the end result by the largest SRF
    // rowcount estimate.  (This will be an overestimate if the SRF
    // produces multiple copies of any output value, but it seems best to
    // assume the SRF's outputs are distinct.  In any case, it's probably
    // pointless to worry too much about this without much better
    // estimates for SRF output rowcounts than we have today.)
    this_srf_multiplier = expression_returns_set_rows(root, groupexpr);
    if (srf_multiplier < this_srf_multiplier) {
      srf_multiplier = this_srf_multiplier;
    }
    // Short-circuit for expressions returning boolean
    if (exprType(groupexpr) === BOOLOID) {
      numdistinct *= 2;
      continue;
    }
    const vardata = new VariableStatData();
    // If examine_variable is able to deduce anything about the GROUP BY
    // expression, treat it as a single variable even if it's really more
    // complicated.
    //
    // XXX This has the consequence that if there's a statistics object on
    // the expression, we don't split it into individual Vars. This
    // affects our selection of statistics in
    // estimate_multivariate_ndistinct, because it's probably better to
    // use more accurate estimate for each expression and treat them as
    // independent, than to combine estimates for the extracted variables
    // when we don't know how that relates to the expressions.
    examine_variable(root, groupexpr, 0, vardata);
    if (vardata.statsTuple !== null || vardata.isunique) {
      varinfos = add_unique_group_var(root, varinfos, groupexpr, vardata);
      if (vardata.statsTuple !== null) {
        vardata.freefunc(vardata.statsTuple);
      }
      continue;
    }
    if (vardata.statsTuple !== null) {
      vardata.freefunc(vardata.statsTuple);
    }
    // Else pull out the component Vars.  Handle PlaceHolderVars by
    // recursing into their arguments (effectively assuming that the
    // PlaceHolderVar doesn't change the number of groups, which boils
    // down to ignoring the possible addition of nulls to the result set).
    varshere = pull_var_clause(groupexpr, PVC_RECURSE_AGGREGATES | PVC_RECURSE_WINDOWFUNCS | PVC_RECURSE_PLACEHOLDERS);
    // If we find any variable-free GROUP BY item, then either it is a
    // constant (and we can ignore it) or it contains a volatile function;
    // in the latter case we punt and assume that each input row will
    // yield a distinct group.
    if (varshere === null) {
      if (contain_volatile_functions(groupexpr)) {
        return input_rows;
      }
      continue;
    }
    // Else add variables to varinfos list
    for (let l2__state = { l: varshere, i: 0 } as ForEachState; l2__state.l !== null && l2__state.i < l2__state.l.length ? (l2 = ListCell.at(l2__state.l.elements, l2__state.i), 1) : (l2 = null, 0); l2__state.i++) {
      const var_: Node = l2.ptr_value;
      examine_variable(root, var_, 0, vardata);
      varinfos = add_unique_group_var(root, varinfos, var_, vardata);
      if (vardata.statsTuple !== null) {
        vardata.freefunc(vardata.statsTuple);
      }
    }
  }
  // If now no Vars, we must have an all-constant or all-boolean GROUP BY
  // list.
  if (varinfos === null) {
    // Apply SRF multiplier as we would do in the long path
    numdistinct *= srf_multiplier;
    // Round off
    numdistinct = ceil(numdistinct);
    // Guard against out-of-range answers
    if (numdistinct > input_rows) {
      numdistinct = input_rows;
    }
    if (numdistinct < 1) {
      numdistinct = 1;
    }
    return numdistinct;
  }
  // Group Vars by relation and estimate total numdistinct.
  //
  // For each iteration of the outer loop, we process the frontmost Var in
  // varinfos, plus all other Vars in the same relation.  We remove these
  // Vars from the newvarinfos list for the next iteration. This is the
  // easiest way to group Vars of same rel together.
  do {
    const varinfo1: GroupVarInfo = list_nth_cell(varinfos, 0).ptr_value;
    const rel: RelOptInfo = varinfo1.rel;
    let reldistinct: number = 1;
    let relmaxndistinct: number = reldistinct;
    let relvarcount: number = 0;
    let newvarinfos: List = null;
    const relvarinfos = [null] as Arr<List>;
    // Split the list of varinfos in two - one for the current rel, one
    // for remaining Vars on other rels.
    relvarinfos[0] = lappend(relvarinfos[0], varinfo1);
    for (let l__state = for_each_from_setup(varinfos, 1); l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const varinfo2: GroupVarInfo = l.ptr_value;
      if (varinfo2.rel === varinfo1.rel) {
        // varinfos on current rel
        relvarinfos[0] = lappend(relvarinfos[0], varinfo2);
      } else {
        // not time to process varinfo2 yet
        newvarinfos = lappend(newvarinfos, varinfo2);
      }
    }
    // Get the numdistinct estimate for the Vars of this rel.  We
    // iteratively search for multivariate n-distinct with maximum number
    // of vars; assuming that each var group is independent of the others,
    // we multiply them together.  Any remaining relvarinfos after no more
    // multivariate matches are found are assumed independent too, so
    // their individual ndistinct estimates are multiplied also.
    //
    // While iterating, count how many separate numdistinct values we
    // apply.  We apply a fudge factor below, but only if we multiplied
    // more than one such values.
    while (relvarinfos[0]) {
      const mvndistinct = [0];
      if (estimate_multivariate_ndistinct(root, rel, relvarinfos, mvndistinct)) {
        reldistinct *= mvndistinct[0];
        if (relmaxndistinct < mvndistinct[0]) {
          relmaxndistinct = mvndistinct[0];
        }
        relvarcount++;
      } else {
        for (let l__state = { l: relvarinfos[0], i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          const varinfo2: GroupVarInfo = l.ptr_value;
          reldistinct *= varinfo2.ndistinct;
          if (relmaxndistinct < varinfo2.ndistinct) {
            relmaxndistinct = varinfo2.ndistinct;
          }
          relvarcount++;
          // When varinfo2's isdefault is set then we'd better set
          // the SELFLAG_USED_DEFAULT bit in the EstimationInfo.
          if (estinfo !== null && varinfo2.isdefault) {
            estinfo.flags = (estinfo.flags | SELFLAG_USED_DEFAULT) >>> 0;
          }
        }
        // we're done with this relation
        relvarinfos[0] = null;
      }
    }
    // Sanity check --- don't divide by zero if empty relation.
    if (rel.tuples > 0) {
      // Clamp to size of rel, or size of rel / 10 if multiple Vars. The
      // fudge factor is because the Vars are probably correlated but we
      // don't know by how much.  We should never clamp to less than the
      // largest ndistinct value for any of the Vars, though, since
      // there will surely be at least that many groups.
      let clamp: number = rel.tuples;
      if (relvarcount > 1) {
        clamp *= 0.1;
        if (clamp < relmaxndistinct) {
          clamp = relmaxndistinct;
          // for sanity in case some ndistinct is too large:
          if (clamp > rel.tuples) {
            clamp = rel.tuples;
          }
        }
      }
      if (reldistinct > clamp) {
        reldistinct = clamp;
      }
      // Update the estimate based on the restriction selectivity,
      // guarding against division by zero when reldistinct is zero.
      // Also skip this if we know that we are returning all rows.
      if (reldistinct > 0 && rel.rows < rel.tuples) {
        // Given a table containing N rows with n distinct values in a
        // uniform distribution, if we select p rows at random then
        // the expected number of distinct values selected is
        //
        // n * (1 - product((N-N/n-i)/(N-i), i=0..p-1))
        //
        // = n * (1 - (N-N/n)! / (N-N/n-p)! * (N-p)! / N!)
        //
        // See "Approximating block accesses in database
        // organizations", S. B. Yao, Communications of the ACM,
        // Volume 20 Issue 4, April 1977 Pages 260-261.
        //
        // Alternatively, re-arranging the terms from the factorials,
        // this may be written as
        //
        // n * (1 - product((N-p-i)/(N-i), i=0..N/n-1))
        //
        // This form of the formula is more efficient to compute in
        // the common case where p is larger than N/n.  Additionally,
        // as pointed out by Dell'Era, if i << N for all terms in the
        // product, it can be approximated by
        //
        // n * (1 - ((N-p)/N)^(N/n))
        //
        // See "Expected distinct values when selecting from a bag
        // without replacement", Alberto Dell'Era,
        // http://www.adellera.it/investigations/distinct_balls/.
        //
        // The condition i << N is equivalent to n >> 1, so this is a
        // good approximation when the number of distinct values in
        // the table is large.  It turns out that this formula also
        // works well even when n is small.
        reldistinct *= 1 - pow((rel.tuples - rel.rows) / rel.tuples, rel.tuples / reldistinct);
      }
      reldistinct = clamp_row_est(reldistinct);
      // Update estimate of total distinct groups.
      numdistinct *= reldistinct;
    }
    varinfos = newvarinfos;
  } while (varinfos !== null);
  // Now we can account for the effects of any SRFs
  numdistinct *= srf_multiplier;
  // Round off
  numdistinct = ceil(numdistinct);
  // Guard against out-of-range answers
  if (numdistinct > input_rows) {
    numdistinct = input_rows;
  }
  if (numdistinct < 1) {
    numdistinct = 1;
  }
  return numdistinct;
}

/**
 * Try to estimate the bucket size of the hash join inner side when the join
 * condition contains two or more clauses by employing extended statistics.
 *
 * The main idea of this approach is that the distinct value generated by
 * multivariate estimation on two or more columns would provide less bucket size
 * than estimation on one separate column.
 *
 * IMPORTANT: It is crucial to synchronize the approach of combining different
 * estimations with the caller's method.
 *
 * Return a list of clauses that didn't fetch any extended statistics.
 */
export function estimate_multivariate_bucketsize(root: PlannerInfo, inner: RelOptInfo, hashclauses: List, innerbucketsize: Arr<Selectivity>): List {
  let clauses: List = null;
  let otherclauses: List = null;
  let ndistinct: number = 0;
  if (list_length(hashclauses) <= 1) {
    // Nothing to do for a single clause.  Could we employ univariate
    // extended stat here?
    return hashclauses;
  }
  // "clauses" is the list of hashclauses we've not dealt with yet
  clauses = list_copy(hashclauses);
  // "otherclauses" holds clauses we are going to return to caller
  otherclauses = null;
  // current estimate of ndistinct
  ndistinct = 1;
  while (clauses !== null) {
    let lc: ListCell = null;
    const relid = [-1];
    const varinfos = [null] as Arr<List>;
    let origin_rinfos: List = null;
    const mvndistinct = [0];
    let origin_varinfos: List = null;
    let group_relid: number = -1;
    let group_rel: RelOptInfo = null;
    let lc1: ListCell = null;
    let lc2: ListCell = null;
    // Find clauses, referencing the same single base relation and try to
    // estimate such a group with extended statistics.  Create varinfo for
    // an approved clause, push it to otherclauses, if it can't be
    // estimated here or ignore to process at the next iteration.
    for (let lc__state = { l: clauses, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const rinfo: RestrictInfo = lc.ptr_value;
      let expr: Node = null;
      let relids: Bitmapset = null;
      let varinfo: GroupVarInfo = null;
      // Find the inner side of the join, which we need to estimate the
      // number of buckets.  Use outer_is_left because the
      // clause_sides_match_join routine has called on hash clauses.
      relids = rinfo.outer_is_left ? rinfo.right_relids : rinfo.left_relids;
      expr = rinfo.outer_is_left ? get_rightop(rinfo.clause) : get_leftop(rinfo.clause);
      if (bms_get_singleton_member(relids, relid) && root.simple_rel_array[relid[0]].statlist !== null) {
        let is_duplicate: boolean = false;
        // This inner-side expression references only one relation.
        // Extended statistics on this clause can exist.
        if (group_relid < 0) {
          const rte: RangeTblEntry = root.simple_rte_array[relid[0]];
          if (rte === null || rte.relkind !== RELKIND_RELATION && rte.relkind !== RELKIND_MATVIEW && rte.relkind !== RELKIND_FOREIGN_TABLE && rte.relkind !== RELKIND_PARTITIONED_TABLE) {
            // Extended statistics can't exist in principle
            otherclauses = lappend(otherclauses, rinfo);
            clauses = lc__state.l = list_delete_nth_cell(clauses, lc__state.i--);
            continue;
          }
          group_relid = relid[0];
          group_rel = root.simple_rel_array[relid[0]];
        } else if (group_relid !== relid[0]) {
          // Being in the group forming state we don't need other
          // clauses.
          continue;
        }
        // We're going to add the new clause to the varinfos list.  We
        // might re-use add_unique_group_var(), but we don't do so for
        // two reasons.
        //
        // 1) We must keep the origin_rinfos list ordered exactly the
        // same way as varinfos.
        //
        // 2) add_unique_group_var() is designed for
        // estimate_num_groups(), where a larger number of groups is
        // worse.   While estimating the number of hash buckets, we
        // have the opposite: a lesser number of groups is worse.
        // Therefore, we don't have to remove "known equal" vars: the
        // removed var may valuably contribute to the multivariate
        // statistics to grow the number of groups.
        // Clear nullingrels to correctly match hash keys.  See
        // add_unique_group_var()'s comment for details.
        expr = remove_nulling_relids(expr, root.outer_join_rels, null);
        // Detect and exclude exact duplicates from the list of hash
        // keys (like add_unique_group_var does).
        for (let lc1__state = { l: varinfos[0], i: 0 } as ForEachState; lc1__state.l !== null && lc1__state.i < lc1__state.l.length ? (lc1 = ListCell.at(lc1__state.l.elements, lc1__state.i), 1) : (lc1 = null, 0); lc1__state.i++) {
          varinfo = lc1.ptr_value;
          if (!equal(expr, varinfo.var)) {
            continue;
          }
          is_duplicate = true;
          break;
        }
        if (is_duplicate) {
          // Skip exact duplicates. Adding them to the otherclauses
          // list also doesn't make sense.
          continue;
        }
        // Initialize GroupVarInfo.  We only use it to call
        // estimate_multivariate_ndistinct(), which doesn't care about
        // ndistinct and isdefault fields.  Thus, skip these fields.
        varinfo = new GroupVarInfo();
        varinfo.var = expr;
        varinfo.rel = root.simple_rel_array[relid[0]];
        varinfos[0] = lappend(varinfos[0], varinfo);
        // Remember the link to RestrictInfo for the case the clause
        // is failed to be estimated.
        origin_rinfos = lappend(origin_rinfos, rinfo);
      } else {
        // This clause can't be estimated with extended statistics
        otherclauses = lappend(otherclauses, rinfo);
      }
      clauses = lc__state.l = list_delete_nth_cell(clauses, lc__state.i--);
    }
    if (list_length(varinfos[0]) < 2) {
      // Multivariate statistics doesn't apply to single columns except
      // for expressions, but it has not been implemented yet.
      otherclauses = list_concat(otherclauses, origin_rinfos);
      list_free_deep(varinfos[0]);
      list_free(origin_rinfos);
      continue;
    }
    // Employ the extended statistics.
    origin_varinfos = varinfos[0];
    for (;;) {
      const estimated: boolean = estimate_multivariate_ndistinct(root, group_rel, varinfos, mvndistinct);
      if (!estimated) {
        break;
      }
      // We've got an estimation.  Use ndistinct value in a consistent
      // way - according to the caller's logic (see
      // final_cost_hashjoin).
      if (ndistinct < mvndistinct[0]) {
        ndistinct = mvndistinct[0];
      }
    }
    // Collect unmatched clauses as otherclauses.
    for (let lc1__state = { l1: origin_varinfos, l2: origin_rinfos, i: 0 } as ForBothState; (lc1 = lc1__state.l1 !== null && lc1__state.i < lc1__state.l1.length ? ListCell.at(lc1__state.l1.elements, lc1__state.i) : null, lc2 = lc1__state.l2 !== null && lc1__state.i < lc1__state.l2.length ? ListCell.at(lc1__state.l2.elements, lc1__state.i) : null, lc1 !== null && lc2 !== null); lc1__state.i++) {
      const vinfo: GroupVarInfo = lc1.ptr_value;
      if (!list_member_ptr(varinfos[0], vinfo)) {
        // Already estimated
        continue;
      }
      // Can't be estimated here - push to the returning list
      otherclauses = lappend(otherclauses, lc2.ptr_value);
    }
  }
  innerbucketsize[0] = 1 / ndistinct;
  return otherclauses;
}

/**
 * Estimate hash bucket statistics when the specified expression is used
 * as a hash key for the given number of buckets.
 *
 * This attempts to determine two values:
 *
 * 1. The frequency of the most common value of the expression (returns
 * zero into *mcv_freq if we can't get that).  This will be frequency
 * relative to the entire underlying table.
 *
 * 2. The "bucketsize fraction", ie, average number of entries in a bucket
 * divided by total number of tuples to be hashed.
 *
 * XXX This is really pretty bogus since we're effectively assuming that the
 * distribution of hash keys will be the same after applying restriction
 * clauses as it was in the underlying relation.  However, we are not nearly
 * smart enough to figure out how the restrict clauses might change the
 * distribution, so this will have to do for now.
 *
 * We are passed the number of buckets the executor will use for the given
 * input relation.  If the data were perfectly distributed, with the same
 * number of tuples going into each available bucket, then the bucketsize
 * fraction would be 1/nbuckets.  But this happy state of affairs will occur
 * only if (a) there are at least nbuckets distinct data values, and (b)
 * we have a not-too-skewed data distribution.  Otherwise the buckets will
 * be nonuniformly occupied.  If the other relation in the join has a key
 * distribution similar to this one's, then the most-loaded buckets are
 * exactly those that will be probed most often.  Therefore, the "average"
 * bucket size for costing purposes should really be taken as something close
 * to the "worst case" bucket size.  We try to estimate this by adjusting the
 * fraction if there are too few distinct data values, and then clamping to
 * at least the bucket size implied by the most common value's frequency.
 *
 * If no statistics are available, use a default estimate of 0.1.  This will
 * discourage use of a hash rather strongly if the inner relation is large,
 * which is what we want.  We do not want to hash unless we know that the
 * inner rel is well-dispersed (or the alternatives seem much worse).
 *
 * The caller should also check that the mcv_freq is not so large that the
 * most common value would by itself require an impractically large bucket.
 * In a hash join, the executor can split buckets if they get too big, but
 * obviously that doesn't help for a bucket that contains many duplicates of
 * the same value.
 */
export function estimate_hash_bucket_stats(root: PlannerInfo, hashkey: Node, nbuckets: number, mcv_freq: Arr<Selectivity>, bucketsize_frac: Arr<Selectivity>): void {
  let estfract: number = 0;
  let ndistinct: number = 0;
  const isdefault = [false];
  const vardata = new VariableStatData();
  examine_variable(root, hashkey, 0, vardata);
  // Initialize *mcv_freq to "unknown"
  mcv_freq[0] = 0;
  // Look up the frequency of the most common value, if available
  if (vardata.statsTuple !== null) {
    const sslot = new AttStatsSlot();
    if (get_attstatsslot(sslot, vardata.statsTuple, STATISTIC_KIND_MCV, InvalidOid, ATTSTATSSLOT_NUMBERS)) {
      // The first MCV stat is for the most common value.
      if (sslot.nnumbers > 0) {
        mcv_freq[0] = sslot.numbers[0];
      }
      free_attstatsslot(sslot);
    } else if (get_attstatsslot(sslot, vardata.statsTuple, STATISTIC_KIND_HISTOGRAM, InvalidOid, 0)) {
      // If there are no recorded MCVs, but we do have a histogram, then
      // assume that ANALYZE determined that the column is unique.
      if (vardata.rel !== null && vardata.rel.tuples > 0) {
        mcv_freq[0] = 1 / vardata.rel.tuples;
      }
    }
  }
  // Get number of distinct values
  ndistinct = get_variable_numdistinct(vardata, isdefault);
  // If ndistinct isn't real, punt.  We normally return 0.1, but if the
  // mcv_freq is known to be even higher than that, use it instead.
  if (isdefault[0]) {
    bucketsize_frac[0] = 0.1 > mcv_freq[0] ? 0.1 : mcv_freq[0];
    if (vardata.statsTuple !== null) {
      vardata.freefunc(vardata.statsTuple);
    }
    return;
  }
  // Adjust ndistinct to account for restriction clauses.  Observe we are
  // assuming that the data distribution is affected uniformly by the
  // restriction clauses!
  //
  // XXX Possibly better way, but much more expensive: multiply by
  // selectivity of rel's restriction clauses that mention the target Var.
  if (vardata.rel !== null && vardata.rel.tuples > 0) {
    ndistinct *= vardata.rel.rows / vardata.rel.tuples;
    ndistinct = clamp_row_est(ndistinct);
  }
  // Initial estimate of bucketsize fraction is 1/nbuckets as long as the
  // number of buckets is less than the expected number of distinct values;
  // otherwise it is 1/ndistinct.
  if (ndistinct > nbuckets) {
    estfract = 1 / nbuckets;
  } else {
    estfract = 1 / ndistinct;
  }
  // Clamp the bucketsize fraction to be not less than the MCV frequency,
  // since whichever bucket the MCV values end up in will have at least that
  // size.  This has no effect if *mcv_freq is still zero.
  estfract = estfract > mcv_freq[0] ? estfract : mcv_freq[0];
  bucketsize_frac[0] = estfract;
  if (vardata.statsTuple !== null) {
    vardata.freefunc(vardata.statsTuple);
  }
}

/**
 * estimate_hashagg_tablesize
 *   estimate the number of bytes that a hash aggregate hashtable will
 *   require based on the agg_costs, path width and number of groups.
 *
 * We return the result as "double" to forestall any possible overflow
 * problem in the multiplication by dNumGroups.
 *
 * XXX this may be over-estimating the size now that hashagg knows to omit
 * unneeded columns from the hashtable.  Also for mixed-mode grouping sets,
 * grouping columns not in the hashed set are counted here even though hashagg
 * won't store them.  Is this a problem?
 */
export function estimate_hashagg_tablesize(root: PlannerInfo, path: Path, agg_costs: AggClauseCosts, dNumGroups: number): number {
  let hashentrysize: number = 0;
  hashentrysize = hash_agg_entry_size(list_length(root.aggtransinfos), path.pathtarget.width, agg_costs.transitionSpace);
  // Note that this disregards the effect of fill-factor and growth policy
  // of the hash table.  That's probably ok, given that the default
  // fill-factor is relatively high.  It'd be hard to meaningfully factor in
  // "double-in-size" growth policies here.
  return hashentrysize * dNumGroups;
}

// Support routines

/**
 * Find the best matching ndistinct extended statistics for the given list of
 * GroupVarInfos.
 *
 * Callers must ensure that the given GroupVarInfos all belong to 'rel' and
 * the GroupVarInfos list does not contain any duplicate Vars or expressions.
 *
 * When statistics are found that match > 1 of the given GroupVarInfo, the
 * *ndistinct parameter is set according to the ndistinct estimate and a new
 * list is built with the matching GroupVarInfos removed, which is output via
 * the *varinfos parameter before returning true.  When no matching stats are
 * found, false is returned and the *varinfos and *ndistinct parameters are
 * left untouched.
 */
export function estimate_multivariate_ndistinct(root: PlannerInfo, rel: RelOptInfo, varinfos: Arr<List>, ndistinct: Arr<number>): boolean {
  let lc: ListCell = null;
  let nmatches_vars: number = 0;
  let nmatches_exprs: number = 0;
  let statOid: Oid = InvalidOid;
  let stats: MVNDistinct = null;
  let matched_info: StatisticExtInfo = null;
  const rte: RangeTblEntry = root.simple_rte_array ? root.simple_rte_array[rel.relid] : list_nth(root.parse.rtable, (rel.relid - 1) >>> 0 | 0);
  // bail out immediately if the table has no extended statistics
  if (rel.statlist === null) {
    return false;
  }
  // look for the ndistinct statistics object matching the most vars
  nmatches_vars = 0; // we require at least two matches
  nmatches_exprs = 0;
  for (let lc__state = { l: rel.statlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let lc2: ListCell = null;
    const info: StatisticExtInfo = lc.ptr_value;
    let nshared_vars: number = 0;
    let nshared_exprs: number = 0;
    // skip statistics of other kinds
    if (info.kind !== STATS_EXT_NDISTINCT) {
      continue;
    }
    // skip statistics with mismatching stxdinherit value
    if (info.inherit !== rte.inh) {
      continue;
    }
    // Determine how many expressions (and variables in non-matched
    // expressions) match. We'll then use these numbers to pick the
    // statistics object that best matches the clauses.
    for (let lc2__state = { l: varinfos[0], i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      let lc3: ListCell = null;
      const varinfo: GroupVarInfo = lc2.ptr_value;
      let attnum: AttrNumber = 0;
      // simple Var, search in statistics keys directly
      if (varinfo.var.type === T_Var) {
        attnum = (varinfo.var as any as Var).varattno;
        // Ignore system attributes - we don't support statistics on
        // them, so can't match them (and it'd fail as the values are
        // negative).
        if (!(attnum > 0)) {
          continue;
        }
        if (bms_is_member(attnum, info.keys)) {
          nshared_vars++;
        }
        continue;
      }
      // expression - see if it's in the statistics object
      for (let lc3__state = { l: info.exprs, i: 0 } as ForEachState; lc3__state.l !== null && lc3__state.i < lc3__state.l.length ? (lc3 = ListCell.at(lc3__state.l.elements, lc3__state.i), 1) : (lc3 = null, 0); lc3__state.i++) {
        const expr: Node = lc3.ptr_value;
        if (equal(varinfo.var, expr)) {
          nshared_exprs++;
          break;
        }
      }
    }
    // The ndistinct extended statistics contain estimates for a minimum
    // of pairs of columns which the statistics are defined on and
    // certainly not single columns.  Here we skip unless we managed to
    // match to at least two columns.
    if (nshared_vars + nshared_exprs < 2) {
      continue;
    }
    // Check if these statistics are a better match than the previous best
    // match and if so, take note of the StatisticExtInfo.
    //
    // The statslist is sorted by statOid, so the StatisticExtInfo we
    // select as the best match is deterministic even when multiple sets
    // of statistics match equally as well.
    if (nshared_exprs > nmatches_exprs || nshared_exprs === nmatches_exprs && nshared_vars > nmatches_vars) {
      statOid = info.statOid;
      nmatches_vars = nshared_vars;
      nmatches_exprs = nshared_exprs;
      matched_info = info;
    }
  }
  // No match?
  if (statOid === InvalidOid) {
    return false;
  }
  stats = statext_ndistinct_load(statOid, rte.inh);
  // If we have a match, search it for the specific item that matches (there
  // must be one), and construct the output values.
  if (stats) {
    let i: number = 0;
    let newlist: List = null;
    let item: MVNDistinctItem = null;
    let lc2: ListCell = null;
    let matched: Bitmapset = null;
    let attnum_offset: AttrNumber = 0;
    // How much we need to offset the attnums? If there are no
    // expressions, no offset is needed. Otherwise offset enough to move
    // the lowest one (which is equal to number of expressions) to 1.
    if (matched_info.exprs) {
      attnum_offset = toInt16(list_length(matched_info.exprs) + 1);
    } else {
      attnum_offset = 0;
    }
    // see what actually matched
    for (let lc2__state = { l: varinfos[0], i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      let lc3: ListCell = null;
      let idx: number = 0;
      let found: boolean = false;
      const varinfo: GroupVarInfo = lc2.ptr_value;
      // Process a simple Var expression, by matching it to keys
      // directly. If there's a matching expression, we'll try matching
      // it later.
      if (varinfo.var.type === T_Var) {
        let attnum: AttrNumber = (varinfo.var as any as Var).varattno;
        // Ignore expressions on system attributes. Can't rely on the
        // bms check for negative values.
        if (!(attnum > 0)) {
          continue;
        }
        // Is the variable covered by the statistics object?
        if (!bms_is_member(attnum, matched_info.keys)) {
          continue;
        }
        attnum = toInt16(attnum + attnum_offset);
        // ensure sufficient offset
        matched = bms_add_member(matched, attnum);
        found = true;
      }
      // XXX Maybe we should allow searching the expressions even if we
      // found an attribute matching the expression? That would handle
      // trivial expressions like "(a)" but it seems fairly useless.
      if (found) {
        continue;
      }
      // expression - see if it's in the statistics object
      idx = 0;
      for (let lc3__state = { l: matched_info.exprs, i: 0 } as ForEachState; lc3__state.l !== null && lc3__state.i < lc3__state.l.length ? (lc3 = ListCell.at(lc3__state.l.elements, lc3__state.i), 1) : (lc3 = null, 0); lc3__state.i++) {
        const expr: Node = lc3.ptr_value;
        if (equal(varinfo.var, expr)) {
          let attnum: AttrNumber = toInt16(-(idx + 1));
          attnum = toInt16(attnum + attnum_offset);
          // ensure sufficient offset
          matched = bms_add_member(matched, attnum);
          // there should be just one matching expression
          break;
        }
        idx++;
      }
    }
    // Find the specific item that exactly matches the combination
    for (i = 0; i >>> 0 < stats.nitems; i++) {
      let j: number = 0;
      const tmpitem: MVNDistinctItem = stats.items[i];
      if (tmpitem.nattributes !== bms_num_members(matched)) {
        continue;
      }
      // assume it's the right item
      item = tmpitem;
      // check that all item attributes/expressions fit the match
      for (j = 0; j < tmpitem.nattributes; j++) {
        let attnum: AttrNumber = tmpitem.attributes[j];
        // Thanks to how we constructed the matched bitmap above, we
        // can just offset all attnums the same way.
        attnum = toInt16(attnum + attnum_offset);
        if (!bms_is_member(attnum, matched)) {
          // nah, it's not this item
          item = null;
          break;
        }
      }
      // If the item has all the matched attributes, we know it's the
      // right one - there can't be a better one. matching more.
      if (item) {
        break;
      }
    }
    // Make sure we found an item. There has to be one, because ndistinct
    // statistics includes all combinations of attributes.
    if (item === null) {
      throw elog(21, $c, 4822, 'estimate_multivariate_ndistinct')("corrupt MVNDistinct entry");
    }
    // Form the output varinfo list, keeping only unmatched ones
    for (let lc__state = { l: varinfos[0], i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const varinfo: GroupVarInfo = lc.ptr_value;
      let lc3: ListCell = null;
      let found: boolean = false;
      // Let's look at plain variables first, because it's the most
      // common case and the check is quite cheap. We can simply get the
      // attnum and check (with an offset) matched bitmap.
      if (varinfo.var.type === T_Var) {
        let attnum: AttrNumber = (varinfo.var as any as Var).varattno;
        // If it's a system attribute, we're done. We don't support
        // extended statistics on system attributes, so it's clearly
        // not matched. Just keep the expression and continue.
        if (!(attnum > 0)) {
          newlist = lappend(newlist, varinfo);
          continue;
        }
        // apply the same offset as above
        attnum = toInt16(attnum + attnum_offset);
        // if it's not matched, keep the varinfo
        if (!bms_is_member(attnum, matched)) {
          newlist = lappend(newlist, varinfo);
        }
        // The rest of the loop deals with complex expressions.
        continue;
      }
      // Process complex expressions, not just simple Vars.
      //
      // First, we search for an exact match of an expression. If we
      // find one, we can just discard the whole GroupVarInfo, with all
      // the variables we extracted from it.
      //
      // Otherwise we inspect the individual vars, and try matching it
      // to variables in the item.
      for (let lc3__state = { l: matched_info.exprs, i: 0 } as ForEachState; lc3__state.l !== null && lc3__state.i < lc3__state.l.length ? (lc3 = ListCell.at(lc3__state.l.elements, lc3__state.i), 1) : (lc3 = null, 0); lc3__state.i++) {
        const expr: Node = lc3.ptr_value;
        if (equal(varinfo.var, expr)) {
          found = true;
          break;
        }
      }
      // found exact match, skip
      if (found) {
        continue;
      }
      newlist = lappend(newlist, varinfo);
    }
    varinfos[0] = newlist;
    ndistinct[0] = item.ndistinct;
    return true;
  }
  return false;
}

/**
 * convert_to_scalar
 *   Convert non-NULL values of the indicated types to the comparison
 *   scale needed by scalarineqsel().
 *   Returns "true" if successful.
 *
 * XXX this routine is a hack: ideally we should look up the conversion
 * subroutines in pg_type.
 *
 * All numeric datatypes are simply converted to their equivalent
 * "double" values.  (NUMERIC values that are outside the range of "double"
 * are clamped to +/- HUGE_VAL.)
 *
 * String datatypes are converted by convert_string_to_scalar(),
 * which is explained below.  The reason why this routine deals with
 * three values at a time, not just one, is that we need it for strings.
 *
 * The bytea datatype is just enough different from strings that it has
 * to be treated separately.
 *
 * The several datatypes representing absolute times are all converted
 * to Timestamp, which is actually an int64, and then we promote that to
 * a double.  Note this will give correct results even for the "special"
 * values of Timestamp, since those are chosen to compare correctly;
 * see timestamp_cmp.
 *
 * The several datatypes representing relative times (intervals) are all
 * converted to measurements expressed in seconds.
 */
export function convert_to_scalar(value: Datum, valuetypid: Oid, collid: Oid, scaledvalue: Arr<number>, lobound: Datum, hibound: Datum, boundstypid: Oid, scaledlobound: Arr<number>, scaledhibound: Arr<number>): boolean {
  const failure = [false];
  // Both the valuetypid and the boundstypid should exactly match the
  // declared input type(s) of the operator we are invoked for.  However,
  // extensions might try to use scalarineqsel as estimator for operators
  // with input type(s) we don't handle here; in such cases, we want to
  // return false, not fail.  In any case, we mustn't assume that valuetypid
  // and boundstypid are identical.
  //
  // XXX The histogram we are interpolating between points of could belong
  // to a column that's only binary-compatible with the declared type. In
  // essence we are assuming that the semantics of binary-compatible types
  // are enough alike that we can use a histogram generated with one type's
  // operators to estimate selectivity for the other's.  This is outright
  // wrong in some cases --- in particular signed versus unsigned
  // interpretation could trip us up.  But it's useful enough in the
  // majority of cases that we do it anyway.  Should think about more
  // rigorous ways to do it.
  switch (valuetypid) {
    // Built-in numeric types
    case BOOLOID:
    case INT2OID:
    case INT4OID:
    case INT8OID:
    case FLOAT4OID:
    case FLOAT8OID:
    case NUMERICOID:
    case OIDOID:
    case REGPROCOID:
    case REGPROCEDUREOID:
    case REGOPEROID:
    case REGOPERATOROID:
    case REGCLASSOID:
    case REGTYPEOID:
    case REGCOLLATIONOID:
    case REGCONFIGOID:
    case REGDICTIONARYOID:
    case REGROLEOID:
    case REGNAMESPACEOID:
    case REGDATABASEOID:
      scaledvalue[0] = convert_numeric_to_scalar(value, valuetypid, failure);
      scaledlobound[0] = convert_numeric_to_scalar(lobound, boundstypid, failure);
      scaledhibound[0] = convert_numeric_to_scalar(hibound, boundstypid, failure);
      return !failure[0];
    // Built-in string types
    case CHAROID:
    case BPCHAROID:
    case VARCHAROID:
    case TEXTOID:
    case NAMEOID:
      {
        const valstr: Ptr = convert_string_datum(value, valuetypid, collid, failure);
        const lostr: Ptr = convert_string_datum(lobound, boundstypid, collid, failure);
        const histr: Ptr = convert_string_datum(hibound, boundstypid, collid, failure);
        // Bail out if any of the values is not of string type.  We
        // might leak converted strings for the other value(s), but
        // that's not worth troubling over.
        if (failure[0]) {
          return false;
        }
        convert_string_to_scalar(valstr, scaledvalue, lostr, scaledlobound, histr, scaledhibound);
        pfree(valstr);
        pfree(lostr);
        pfree(histr);
        return true;
      }
    // Built-in bytea type
    case BYTEAOID:
      {
        // We only support bytea vs bytea comparison
        if (boundstypid !== BYTEAOID) {
          return false;
        }
        convert_bytea_to_scalar(value, scaledvalue, lobound, scaledlobound, hibound, scaledhibound);
        return true;
      }
    // Built-in time types
    case TIMESTAMPOID:
    case TIMESTAMPTZOID:
    case DATEOID:
    case INTERVALOID:
    case TIMEOID:
    case TIMETZOID:
      scaledvalue[0] = convert_timevalue_to_scalar(value, valuetypid, failure);
      scaledlobound[0] = convert_timevalue_to_scalar(lobound, boundstypid, failure);
      scaledhibound[0] = convert_timevalue_to_scalar(hibound, boundstypid, failure);
      return !failure[0];
    // Built-in network types
    case INETOID:
    case CIDROID:
    case MACADDROID:
    case MACADDR8OID:
      scaledvalue[0] = convert_network_to_scalar(value, valuetypid, failure);
      scaledlobound[0] = convert_network_to_scalar(lobound, boundstypid, failure);
      scaledhibound[0] = convert_network_to_scalar(hibound, boundstypid, failure);
      return !failure[0];
  }
  // Don't know how to convert
  scaledvalue[0] = scaledlobound[0] = scaledhibound[0] = 0;
  return false;
}

/**
 * Do convert_to_scalar()'s work for any numeric data type.
 *
 * On failure (e.g., unsupported typid), set *failure to true;
 * otherwise, that variable is not changed.
 */
export function convert_numeric_to_scalar(value: Datum, typid: Oid, failure: Arr<boolean>): number {
  switch (typid) {
    case BOOLOID:
      return +DatumGetBool(value);
    case INT2OID:
      return DatumGetInt16(value);
    case INT4OID:
      return DatumGetInt32(value);
    case INT8OID:
      return Number(DatumGetInt64(value));
    case FLOAT4OID:
      return DatumGetFloat4(value);
    case FLOAT8OID:
      return DatumGetFloat8(value);
    case NUMERICOID:
      // Note: out-of-range values will be clamped to +-HUGE_VAL
      return DatumGetFloat8(DirectFunctionCall1Coll(numeric_float8_no_overflow, 0, value));
    case OIDOID:
    case REGPROCOID:
    case REGPROCEDUREOID:
    case REGOPEROID:
    case REGOPERATOROID:
    case REGCLASSOID:
    case REGTYPEOID:
    case REGCOLLATIONOID:
    case REGCONFIGOID:
    case REGDICTIONARYOID:
    case REGROLEOID:
    case REGNAMESPACEOID:
    case REGDATABASEOID:
      // we can treat OIDs as integers...
      return DatumGetObjectId(value);
  }
  failure[0] = true;
  return 0;
}

/**
 * Do convert_to_scalar()'s work for any character-string data type.
 *
 * String datatypes are converted to a scale that ranges from 0 to 1,
 * where we visualize the bytes of the string as fractional digits.
 *
 * We do not want the base to be 256, however, since that tends to
 * generate inflated selectivity estimates; few databases will have
 * occurrences of all 256 possible byte values at each position.
 * Instead, use the smallest and largest byte values seen in the bounds
 * as the estimated range for each byte, after some fudging to deal with
 * the fact that we probably aren't going to see the full range that way.
 *
 * An additional refinement is that we discard any common prefix of the
 * three strings before computing the scaled values.  This allows us to
 * "zoom in" when we encounter a narrow data range.  An example is a phone
 * number database where all the values begin with the same area code.
 * (Actually, the bounds will be adjacent histogram-bin-boundary values,
 * so this is more likely to happen than you might think.)
 */
export function convert_string_to_scalar(value_in: Ptr, scaledvalue: Arr<number>, lobound_in: Ptr, scaledlobound: Arr<number>, hibound_in: Ptr, scaledhibound: Arr<number>): void {
  let value$ = memOf(value_in), value = offOf(value_in);
  let lobound$ = memOf(lobound_in), lobound = offOf(lobound_in);
  let hibound$ = memOf(hibound_in), hibound = offOf(hibound_in);
  let rangelo: number = 0;
  let rangehi: number = 0;
  let sptr$: Mem = null, sptr = 0;
  rangelo = rangehi = hibound$.i8[hibound] & 0xff;
  for (sptr$ = lobound$, sptr = lobound; sptr$.i8[sptr]; ptrTo(sptr$, sptr++)) {
    if (rangelo > (sptr$.i8[sptr] & 0xff)) {
      rangelo = sptr$.i8[sptr] & 0xff;
    }
    if (rangehi < (sptr$.i8[sptr] & 0xff)) {
      rangehi = sptr$.i8[sptr] & 0xff;
    }
  }
  for (sptr$ = hibound$, sptr = hibound; sptr$.i8[sptr]; ptrTo(sptr$, sptr++)) {
    if (rangelo > (sptr$.i8[sptr] & 0xff)) {
      rangelo = sptr$.i8[sptr] & 0xff;
    }
    if (rangehi < (sptr$.i8[sptr] & 0xff)) {
      rangehi = sptr$.i8[sptr] & 0xff;
    }
  }
  // If range includes any upper-case ASCII chars, make it include all
  if (rangelo <= 90 /* 'Z' */ && rangehi >= 65 /* 'A' */) {
    if (rangelo > 65 /* 'A' */) {
      rangelo = 65 /* 'A' */;
    }
    if (rangehi < 90 /* 'Z' */) {
      rangehi = 90 /* 'Z' */;
    }
  }
  // Ditto lower-case
  if (rangelo <= 122 /* 'z' */ && rangehi >= 97 /* 'a' */) {
    if (rangelo > 97 /* 'a' */) {
      rangelo = 97 /* 'a' */;
    }
    if (rangehi < 122 /* 'z' */) {
      rangehi = 122 /* 'z' */;
    }
  }
  // Ditto digits
  if (rangelo <= 57 /* '9' */ && rangehi >= 48 /* '0' */) {
    if (rangelo > 48 /* '0' */) {
      rangelo = 48 /* '0' */;
    }
    if (rangehi < 57 /* '9' */) {
      rangehi = 57 /* '9' */;
    }
  }
  // If range includes less than 10 chars, assume we have not got enough
  // data, and make it include regular ASCII set.
  if (rangehi - rangelo < 9) {
    rangelo = 32 /* ' ' */;
    rangehi = 127;
  }
  // Now strip any common prefix of the three strings.
  while (lobound$.i8[lobound]) {
    if (lobound$.i8[lobound] !== hibound$.i8[hibound] || lobound$.i8[lobound] !== value$.i8[value]) {
      break;
    }
    lobound++, hibound++, value++;
  }
  // Now we can do the conversions.
  scaledvalue[0] = convert_one_string_to_scalar(ptrTo(value$, value), rangelo, rangehi);
  scaledlobound[0] = convert_one_string_to_scalar(ptrTo(lobound$, lobound), rangelo, rangehi);
  scaledhibound[0] = convert_one_string_to_scalar(ptrTo(hibound$, hibound), rangelo, rangehi);
}

export function convert_one_string_to_scalar(value_in: Ptr, rangelo: number, rangehi: number): number {
  let value$ = memOf(value_in), value = offOf(value_in);
  let slen: number = strlen(ptrTo(value$, value)) | 0;
  let num: number = 0;
  let denom: number = 0;
  let base: number = 0;
  if (slen <= 0) {
    return 0; // empty string has scalar value 0
  }
  // There seems little point in considering more than a dozen bytes from
  // the string.  Since base is at least 10, that will give us nominal
  // resolution of at least 12 decimal digits, which is surely far more
  // precision than this estimation technique has got anyway (especially in
  // non-C locales).  Also, even with the maximum possible base of 256, this
  // ensures denom cannot grow larger than 256^13 = 2.03e31, which will not
  // overflow on any known machine.
  if (slen > 12) {
    slen = 12;
  }
  // Convert initial characters to fraction
  base = rangehi - rangelo + 1;
  num = 0;
  denom = base;
  while (slen-- > 0) {
    let ch: number = value$.i8[value++] & 0xff;
    if (ch < rangelo) {
      ch = rangelo - 1;
    } else if (ch > rangehi) {
      ch = rangehi + 1;
    }
    num += (ch - rangelo) / denom;
    denom *= base;
  }
  return num;
}

/**
 * Convert a string-type Datum into a palloc'd, null-terminated string.
 *
 * On failure (e.g., unsupported typid), set *failure to true;
 * otherwise, that variable is not changed.  (We'll return NULL on failure.)
 *
 * When using a non-C locale, we must pass the string through pg_strxfrm()
 * before continuing, so as to generate correct locale-specific results.
 */
export function convert_string_datum(value: Datum, typid: Oid, collid: Oid, failure: Arr<boolean>): Ptr {
  let val: Ptr = null;
  let mylocale: pg_locale_struct = null;
  switch (typid) {
    case CHAROID:
      val = palloc(2);
      val.$m.i8[val.$o] = DatumGetChar(value);
      val.$m.i8[val.$o + 1] = 0 /* \x0 */;
      break;
    case BPCHAROID:
    case VARCHAROID:
    case TEXTOID:
      val = text_to_cstring(DatumGetPointer(value));
      break;
    case NAMEOID:
      {
        const nm: NameData = NameData.of(DatumGetPointer(value));
        val = pstrdup(nm.data);
        break;
      }
    default:
      failure[0] = true;
      return null;
  }
  // If we don't have a collation, act as though it's "C".  This would
  // normally happen only for the "char" type, but perhaps there are other
  // cases.
  if (collid === 0) {
    return val;
  }
  mylocale = pg_newlocale_from_collation(collid);
  if (!mylocale.collate_is_c) {
    let xfrmstr: Ptr = null;
    let xfrmlen: number = 0;
    let xfrmlen2: number = 0;
    // XXX: We could guess at a suitable output buffer size and only call
    // pg_strxfrm() twice if our guess is too small.
    //
    // XXX: strxfrm doesn't support UTF-8 encoding on Win32, it can return
    // bogus data or set an error. This is not really a problem unless it
    // crashes since it will only give an estimation error and nothing
    // fatal.
    //
    // XXX: we do not check pg_strxfrm_enabled(). On some platforms and in
    // some cases, libc strxfrm() may return the wrong results, but that
    // will only lead to an estimation error.
    xfrmlen = pg_strxfrm(null, val, 0, mylocale);
    xfrmstr = palloc(xfrmlen + 1);
    xfrmlen2 = pg_strxfrm(xfrmstr, val, xfrmlen + 1, mylocale);
    // Some systems (e.g., glibc) can return a smaller value from the
    // second call than the first; thus the Assert must be <= not ==.
    pfree(val);
    val = xfrmstr;
  }
  return val;
}

/**
 * Do convert_to_scalar()'s work for any bytea data type.
 *
 * Very similar to convert_string_to_scalar except we can't assume
 * null-termination and therefore pass explicit lengths around.
 *
 * Also, assumptions about likely "normal" ranges of characters have been
 * removed - a data range of 0..255 is always used, for now.  (Perhaps
 * someday we will add information about actual byte data range to
 * pg_statistic.)
 */
export function convert_bytea_to_scalar(value: Datum, scaledvalue: Arr<number>, lobound: Datum, scaledlobound: Arr<number>, hibound: Datum, scaledhibound: Arr<number>): void {
  let $tmp: Ptr;
  const valuep: Ptr = pg_detoast_datum_packed(DatumGetPointer(value));
  const loboundp: Ptr = pg_detoast_datum_packed(DatumGetPointer(lobound));
  const hiboundp: Ptr = pg_detoast_datum_packed(DatumGetPointer(hibound));
  let rangelo: number = 0;
  let rangehi: number = 0;
  let valuelen: number = VARSIZE_ANY_EXHDR(valuep) | 0;
  let loboundlen: number = VARSIZE_ANY_EXHDR(loboundp) | 0;
  let hiboundlen: number = VARSIZE_ANY_EXHDR(hiboundp) | 0;
  let i: number = 0;
  let minlen: number = 0;
  let valstr$: Mem = memOf($tmp = VARDATA_ANY(valuep)), valstr = offOf($tmp);
  let lostr$: Mem = memOf($tmp = VARDATA_ANY(loboundp)), lostr = offOf($tmp);
  let histr$: Mem = memOf($tmp = VARDATA_ANY(hiboundp)), histr = offOf($tmp);
  // Assume bytea data is uniformly distributed across all byte values.
  rangelo = 0;
  rangehi = 255;
  // Now strip any common prefix of the three strings.
  minlen = (valuelen < loboundlen ? valuelen : loboundlen) < hiboundlen ? valuelen < loboundlen ? valuelen : loboundlen : hiboundlen;
  for (i = 0; i < minlen; i++) {
    if (lostr$.u8[lostr] !== histr$.u8[histr] || lostr$.u8[lostr] !== valstr$.u8[valstr]) {
      break;
    }
    lostr++, histr++, valstr++;
    loboundlen--, hiboundlen--, valuelen--;
  }
  // Now we can do the conversions.
  scaledvalue[0] = convert_one_bytea_to_scalar(ptrTo(valstr$, valstr), valuelen, rangelo, rangehi);
  scaledlobound[0] = convert_one_bytea_to_scalar(ptrTo(lostr$, lostr), loboundlen, rangelo, rangehi);
  scaledhibound[0] = convert_one_bytea_to_scalar(ptrTo(histr$, histr), hiboundlen, rangelo, rangehi);
}

export function convert_one_bytea_to_scalar(value_in: Ptr, valuelen: number, rangelo: number, rangehi: number): number {
  let value$ = memOf(value_in), value = offOf(value_in);
  let num: number = 0;
  let denom: number = 0;
  let base: number = 0;
  if (valuelen <= 0) {
    return 0; // empty string has scalar value 0
  }
  // Since base is 256, need not consider more than about 10 chars (even
  // this many seems like overkill)
  if (valuelen > 10) {
    valuelen = 10;
  }
  // Convert initial characters to fraction
  base = rangehi - rangelo + 1;
  num = 0;
  denom = base;
  while (valuelen-- > 0) {
    let ch: number = value$.u8[value++];
    if (ch < rangelo) {
      ch = rangelo - 1;
    } else if (ch > rangehi) {
      ch = rangehi + 1;
    }
    num += (ch - rangelo) / denom;
    denom *= base;
  }
  return num;
}

/**
 * Do convert_to_scalar()'s work for any timevalue data type.
 *
 * On failure (e.g., unsupported typid), set *failure to true;
 * otherwise, that variable is not changed.
 */
export function convert_timevalue_to_scalar(value: Datum, typid: Oid, failure: Arr<boolean>): number {
  switch (typid) {
    case TIMESTAMPOID:
      return Number(DatumGetTimestamp(value));
    case TIMESTAMPTZOID:
      return Number(DatumGetTimestampTz(value));
    case DATEOID:
      return date2timestamp_no_overflow(DatumGetDateADT(value));
    case INTERVALOID:
      {
        const interval: Interval = DatumGetIntervalP(value);
        // Convert the month part of Interval to days using assumed
        // average month length of 365.25/12.0 days.  Not too
        // accurate, but plenty good enough for our purposes.
        //
        // This also works for infinite intervals, which just have all
        // fields set to INT_MIN/INT_MAX, and so will produce a result
        // smaller/larger than any finite interval.
        return Number(interval.time) + interval.day * USECS_PER_DAY + interval.month * (DAYS_PER_YEAR / MONTHS_PER_YEAR * USECS_PER_DAY);
      }
    case TIMEOID:
      return Number(DatumGetTimeADT(value));
    case TIMETZOID:
      {
        const timetz: TimeTzADT = DatumGetTimeTzADTP(value);
        // use GMT-equivalent time
        return Number(timetz.time) + timetz.zone * 1000000;
      }
  }
  failure[0] = true;
  return 0;
}

/**
 * get_restriction_variable
 *   Examine the args of a restriction clause to see if it's of the
 *   form (variable op pseudoconstant) or (pseudoconstant op variable),
 *   where "variable" could be either a Var or an expression in vars of a
 *   single relation.  If so, extract information about the variable,
 *   and also indicate which side it was on and the other argument.
 *
 * Inputs:
 * root: the planner info
 * args: clause argument list
 * varRelid: see specs for restriction selectivity functions
 *
 * Outputs: (these are valid only if true is returned)
 * *vardata: gets information about variable (see examine_variable)
 * *other: gets other clause argument, aggressively reduced to a constant
 * *varonleft: set true if variable is on the left, false if on the right
 *
 * Returns true if a variable is identified, otherwise false.
 *
 * Note: if there are Vars on both sides of the clause, we must fail, because
 * callers are expecting that the other side will act like a pseudoconstant.
 */
export function get_restriction_variable(root: PlannerInfo, args: List, varRelid: number, vardata: VariableStatData, other: Arr<Node>, varonleft: Arr<boolean>): boolean {
  let left: Node = null;
  let right: Node = null;
  // Fail if not a binary opclause (probably shouldn't happen)
  if (list_length(args) !== 2) {
    return false;
  }
  left = list_nth_cell(args, 0).ptr_value;
  right = list_nth_cell(args, 1).ptr_value;
  // Examine both sides.  Note that when varRelid is nonzero, Vars of other
  // relations will be treated as pseudoconstants.
  examine_variable(root, left, varRelid, vardata);
  const rdata = new VariableStatData();
  examine_variable(root, right, varRelid, rdata);
  // If one side is a variable and the other not, we win.
  if (vardata.rel !== null && rdata.rel === null) {
    varonleft[0] = true;
    other[0] = estimate_expression_value(root, rdata.var);
    // Assume we need no ReleaseVariableStats(rdata) here
    return true;
  }
  if (vardata.rel === null && rdata.rel !== null) {
    varonleft[0] = false;
    other[0] = estimate_expression_value(root, vardata.var);
    // Assume we need no ReleaseVariableStats(*vardata) here
    vardata.$set(rdata);
    return true;
  }
  // Oops, clause has wrong structure (probably var op var)
  if (vardata.statsTuple !== null) {
    vardata.freefunc(vardata.statsTuple);
  }
  if (rdata.statsTuple !== null) {
    rdata.freefunc(rdata.statsTuple);
  }
  return false;
}

/**
 * get_join_variables
 *   Apply examine_variable() to each side of a join clause.
 *   Also, attempt to identify whether the join clause has the same
 *   or reversed sense compared to the SpecialJoinInfo.
 *
 * We consider the join clause "normal" if it is "lhs_var OP rhs_var",
 * or "reversed" if it is "rhs_var OP lhs_var".  In complicated cases
 * where we can't tell for sure, we default to assuming it's normal.
 */
export function get_join_variables(root: PlannerInfo, args: List, sjinfo: SpecialJoinInfo, vardata1: VariableStatData, vardata2: VariableStatData, join_is_reversed: Arr<boolean>): void {
  let left: Node = null;
  let right: Node = null;
  if (list_length(args) !== 2) {
    throw elog(21, $c, 5591, 'get_join_variables')("join operator should take two arguments");
  }
  left = list_nth_cell(args, 0).ptr_value;
  right = list_nth_cell(args, 1).ptr_value;
  examine_variable(root, left, 0, vardata1);
  examine_variable(root, right, 0, vardata2);
  if (vardata1.rel !== null && bms_is_subset(vardata1.rel.relids, sjinfo.syn_righthand)) {
    join_is_reversed[0] = true; // var1 is on RHS
  } else if (vardata2.rel !== null && bms_is_subset(vardata2.rel.relids, sjinfo.syn_lefthand)) {
    join_is_reversed[0] = true; // var2 is on LHS
  } else {
    join_is_reversed[0] = false;
  }
}

/** statext_expressions_load copies the tuple, so just pfree it. */
export function ReleaseDummy(tuple: HeapTupleData): void {
  pfree(tuple);
}

/**
 * examine_variable
 *   Try to look up statistical data about an expression.
 *   Fill in a VariableStatData struct to describe the expression.
 *
 * Inputs:
 * root: the planner info
 * node: the expression tree to examine
 * varRelid: see specs for restriction selectivity functions
 *
 * Outputs: *vardata is filled as follows:
 * var: the input expression (with any phvs or binary relabeling stripped,
 *   if it is or contains a variable; but otherwise unchanged)
 * rel: RelOptInfo for relation containing variable; NULL if expression
 *   contains no Vars (NOTE this could point to a RelOptInfo of a
 *   subquery, not one in the current query).
 * statsTuple: the pg_statistic entry for the variable, if one exists;
 *   otherwise NULL.
 * freefunc: pointer to a function to release statsTuple with.
 * vartype: exposed type of the expression; this should always match
 *   the declared input type of the operator we are estimating for.
 * atttype, atttypmod: actual type/typmod of the "var" expression.  This is
 *   commonly the same as the exposed type of the variable argument,
 *   but can be different in binary-compatible-type cases.
 * isunique: true if we were able to match the var to a unique index, a
 *   single-column DISTINCT or GROUP-BY clause, implying its values are
 *   unique for this query.  (Caution: this should be trusted for
 *   statistical purposes only, since we do not check indimmediate nor
 *   verify that the exact same definition of equality applies.)
 * acl_ok: true if current user has permission to read all table rows from
 *   the column(s) underlying the pg_statistic entry.  This is consulted by
 *   statistic_proc_security_check().
 *
 * Caller is responsible for doing ReleaseVariableStats() before exiting.
 */
export function examine_variable(root: PlannerInfo, node: Node, varRelid: number, vardata: VariableStatData): void {
  let basenode: Node = null;
  let varnos: Bitmapset = null;
  let basevarnos: Bitmapset = null;
  let onerel: RelOptInfo = null;
  // Make sure we don't return dangling pointers in vardata
  vardata.$zero();
  // Save the exposed type of the expression
  vardata.vartype = exprType(node);
  // PlaceHolderVars are transparent for the purpose of statistics lookup;
  // they do not alter the value distribution of the underlying expression.
  // However, they can obscure the structure, preventing us from recognizing
  // matches to base columns, index expressions, or extended statistics.  So
  // strip them out first.
  basenode = strip_all_phvs_deep(root, node);
  // Look inside any binary-compatible relabeling.  We need to handle nested
  // RelabelType nodes here, because the prior stripping of PlaceHolderVars
  // may have brought separate RelabelTypes into adjacency.
  while (basenode.type === T_RelabelType) {
    basenode = (basenode as any as RelabelType).arg as any as Node;
  }
  // Fast path for a simple Var
  if (basenode.type === T_Var && (varRelid === 0 || varRelid === (basenode as any as Var).varno)) {
    const var_: Var = basenode as any as Var;
    // Set up result fields other than the stats tuple
    vardata.var = basenode; // return Var without phvs or relabeling
    vardata.rel = find_base_rel(root, var_.varno);
    vardata.atttype = var_.vartype;
    vardata.atttypmod = var_.vartypmod;
    vardata.isunique = has_unique_index(vardata.rel, var_.varattno);
    // Try to locate some stats
    examine_simple_variable(root, var_, vardata);
    return;
  }
  // Okay, it's a more complicated expression.  Determine variable
  // membership.  Note that when varRelid isn't zero, only vars of that
  // relation are considered "real" vars.
  varnos = pull_varnos(root, basenode);
  basevarnos = bms_difference(varnos, root.outer_join_rels);
  onerel = null;
  if (basevarnos === null) {
    // No Vars at all ... must be pseudo-constant clause
  } else {
    const relid = [0];
    // Check if the expression is in vars of a single base relation
    if (bms_get_singleton_member(basevarnos, relid)) {
      if (varRelid === 0 || varRelid === relid[0]) {
        onerel = find_base_rel(root, relid[0]);
        vardata.rel = onerel;
        node = basenode; // strip any phvs or relabeling
      }
      // else treat it as a constant
    } else {
      // varnos has multiple relids
      if (varRelid === 0) {
        // treat it as a variable of a join relation
        vardata.rel = find_join_rel(root, varnos);
        node = basenode; // strip any phvs or relabeling
      } else if (bms_is_member(varRelid, varnos)) {
        // ignore the vars belonging to other relations
        vardata.rel = find_base_rel(root, varRelid);
        node = basenode; // strip any phvs or relabeling
        // note: no point in expressional-index search here
      }
      // else treat it as a constant
    }
  }
  bms_free(basevarnos);
  vardata.var = node;
  vardata.atttype = exprType(node);
  vardata.atttypmod = exprTypmod(node);
  if (onerel) {
    // We have an expression in vars of a single relation.  Try to match
    // it to expressional index columns, in hopes of finding some
    // statistics.
    //
    // Note that we consider all index columns including INCLUDE columns,
    // since there could be stats for such columns.  But the test for
    // uniqueness needs to be warier.
    //
    // XXX it's conceivable that there are multiple matches with different
    // index opfamilies; if so, we need to pick one that matches the
    // operator we are estimating for.  FIXME later.
    let ilist: ListCell = null;
    let slist: ListCell = null;
    // The nullingrels bits within the expression could prevent us from
    // matching it to expressional index columns or to the expressions in
    // extended statistics.  So strip them out first.
    if (bms_overlap(varnos, root.outer_join_rels)) {
      node = remove_nulling_relids(node, root.outer_join_rels, null);
    }
    for (let ilist__state = { l: onerel.indexlist, i: 0 } as ForEachState; ilist__state.l !== null && ilist__state.i < ilist__state.l.length ? (ilist = ListCell.at(ilist__state.l.elements, ilist__state.i), 1) : (ilist = null, 0); ilist__state.i++) {
      const index: IndexOptInfo = ilist.ptr_value;
      let indexpr_item: ListCell = null;
      let pos: number = 0;
      indexpr_item = list_head(index.indexprs);
      if (indexpr_item === null) {
        continue;
      }
      // no expressions here...
      for (pos = 0; pos < index.ncolumns; pos++) {
        if (index.indexkeys[pos] === 0) {
          let indexkey: Node = null;
          if (indexpr_item === null) {
            throw elog(21, $c, 5800, 'examine_variable')("too few entries in indexprs list");
          }
          indexkey = indexpr_item.ptr_value;
          if (indexkey !== null && indexkey.type === T_RelabelType) {
            indexkey = (indexkey as any as RelabelType).arg as any as Node;
          }
          if (equal(node, indexkey)) {
            // Found a match ... is it a unique index? Tests here
            // should match has_unique_index().
            if (index.unique && index.nkeycolumns === 1 && pos === 0 && (index.indpred === null || index.predOK)) {
              vardata.isunique = true;
            }
            // Has it got stats?  We only consider stats for
            // non-partial indexes, since partial indexes probably
            // don't reflect whole-relation statistics; the above
            // check for uniqueness is the only info we take from
            // a partial index.
            //
            // An index stats hook, however, must make its own
            // decisions about what to do with partial indexes.
            if (get_index_stats_hook !== null && get_index_stats_hook(root, index.indexoid, toInt16(pos + 1), vardata)) {
              // The hook took control of acquiring a stats
              // tuple.  If it did supply a tuple, it'd better
              // have supplied a freefunc.
              if (vardata.statsTuple !== null && vardata.freefunc === null) {
                throw elog(21, $c, 5837, 'examine_variable')("no function provided to release variable stats with");
              }
            } else if (index.indpred === null) {
              vardata.statsTuple = SearchSysCache3(STATRELATTINH, ObjectIdGetDatum(index.indexoid), Int16GetDatum(toInt16(pos + 1)), BoolGetDatum(false));
              vardata.freefunc = ReleaseSysCache;
              if (vardata.statsTuple !== null) {
                // Test if user has permission to access all
                // rows from the index's table.
                //
                // For simplicity, we insist on the whole
                // table being selectable, rather than trying
                // to identify which column(s) the index
                // depends on.
                //
                // Note that for an inheritance child,
                // permissions are checked on the inheritance
                // root parent, and whole-table select
                // privilege on the parent doesn't quite
                // guarantee that the user could read all
                // columns of the child.  But in practice it's
                // unlikely that any interesting security
                // violation could result from allowing access
                // to the expression index's stats, so we
                // allow it anyway.  See similar code in
                // examine_simple_variable() for additional
                // comments.
                vardata.acl_ok = all_rows_selectable(root, index.rel.relid, null);
              } else {
                // suppress leakproofness checks later
                vardata.acl_ok = true;
              }
            }
            if (vardata.statsTuple) {
              break;
            }
          }
          indexpr_item = lnext(index.indexprs, indexpr_item);
        }
      }
      if (vardata.statsTuple) {
        break;
      }
    }
    // Search extended statistics for one with a matching expression.
    // There might be multiple ones, so just grab the first one. In the
    // future, we might consider the statistics target (and pick the most
    // accurate statistics) and maybe some other parameters.
    for (let slist__state = { l: onerel.statlist, i: 0 } as ForEachState; slist__state.l !== null && slist__state.i < slist__state.l.length ? (slist = ListCell.at(slist__state.l.elements, slist__state.i), 1) : (slist = null, 0); slist__state.i++) {
      const info: StatisticExtInfo = slist.ptr_value;
      const rte: RangeTblEntry = root.simple_rte_array ? root.simple_rte_array[onerel.relid] : list_nth(root.parse.rtable, (onerel.relid - 1) >>> 0 | 0);
      let expr_item: ListCell = null;
      let pos: number = 0;
      // Stop once we've found statistics for the expression (either
      // from extended stats, or for an index in the preceding loop).
      if (vardata.statsTuple) {
        break;
      }
      // skip stats without per-expression stats
      if (info.kind !== STATS_EXT_EXPRESSIONS) {
        continue;
      }
      // skip stats with mismatching stxdinherit value
      if (info.inherit !== rte.inh) {
        continue;
      }
      pos = 0;
      for (let expr_item__state = { l: info.exprs, i: 0 } as ForEachState; expr_item__state.l !== null && expr_item__state.i < expr_item__state.l.length ? (expr_item = ListCell.at(expr_item__state.l.elements, expr_item__state.i), 1) : (expr_item = null, 0); expr_item__state.i++) {
        let expr: Node = expr_item.ptr_value;
        // strip RelabelType before comparing it
        if (expr !== null && expr.type === T_RelabelType) {
          expr = (expr as any as RelabelType).arg as any as Node;
        }
        // found a match, see if we can extract pg_statistic row
        if (equal(node, expr)) {
          // XXX Not sure if we should cache the tuple somewhere.
          // Now we just create a new copy every time.
          vardata.statsTuple = statext_expressions_load(info.statOid, rte.inh, pos);
          // Nothing to release if no data found
          if (vardata.statsTuple !== null) {
            vardata.freefunc = ReleaseDummy;
          }
          // Test if user has permission to access all rows from the
          // table.
          //
          // For simplicity, we insist on the whole table being
          // selectable, rather than trying to identify which
          // column(s) the statistics object depends on.
          //
          // Note that for an inheritance child, permissions are
          // checked on the inheritance root parent, and whole-table
          // select privilege on the parent doesn't quite guarantee
          // that the user could read all columns of the child.  But
          // in practice it's unlikely that any interesting security
          // violation could result from allowing access to the
          // expression stats, so we allow it anyway.  See similar
          // code in examine_simple_variable() for additional
          // comments.
          vardata.acl_ok = all_rows_selectable(root, onerel.relid, null);
          break;
        }
        pos++;
      }
    }
  }
  bms_free(varnos);
}

/**
 * strip_all_phvs_deep
 *   Deeply strip all PlaceHolderVars in an expression.
 *
 * As a performance optimization, we first use a lightweight walker to check
 * for the presence of any PlaceHolderVars.  The expensive mutator is invoked
 * only if a PlaceHolderVar is found, avoiding unnecessary memory allocation
 * and tree copying in the common case where no PlaceHolderVars are present.
 */
export function strip_all_phvs_deep(root: PlannerInfo, node: Node): Node {
  // If there are no PHVs anywhere, we needn't work hard
  if (root.glob.lastPHId === 0) {
    return node;
  }
  if (!contain_placeholder_walker(node, null)) {
    return node;
  }
  return strip_all_phvs_mutator(node, null);
}

/**
 * contain_placeholder_walker
 *   Lightweight walker to check if an expression contains any
 *   PlaceHolderVars
 */
export function contain_placeholder_walker(node: Node, context: any): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_PlaceHolderVar) {
    return true;
  }
  return expression_tree_walker_impl(node, contain_placeholder_walker, context);
}

/**
 * strip_all_phvs_mutator
 *   Mutator to deeply strip all PlaceHolderVars
 */
export function strip_all_phvs_mutator(node: Node, context: any): Node {
  if (node === null) {
    return null;
  }
  if (node.type === T_PlaceHolderVar) {
    // Strip it and recurse into its contained expression
    const phv: PlaceHolderVar = node as any as PlaceHolderVar;
    return strip_all_phvs_mutator(phv.phexpr as any as Node, context);
  }
  return expression_tree_mutator_impl(node, strip_all_phvs_mutator, context);
}

/**
 * examine_simple_variable
 *   Handle a simple Var for examine_variable
 *
 * This is split out as a subroutine so that we can recurse to deal with
 * Vars referencing subqueries (either sub-SELECT-in-FROM or CTE style).
 *
 * We already filled in all the fields of *vardata except for the stats tuple.
 */
export function examine_simple_variable(root: PlannerInfo, var_: Var, vardata: VariableStatData): void {
  const rte: RangeTblEntry = root.simple_rte_array[var_.varno];
  if (get_relation_stats_hook !== null && get_relation_stats_hook(root, rte, var_.varattno, vardata)) {
    // The hook took control of acquiring a stats tuple.  If it did supply
    // a tuple, it'd better have supplied a freefunc.
    if (vardata.statsTuple !== null && vardata.freefunc === null) {
      throw elog(21, $c, 6064, 'examine_simple_variable')("no function provided to release variable stats with");
    }
  } else if (rte.rtekind === RTE_RELATION) {
    // Plain table or parent of an inheritance appendrel, so look up the
    // column in pg_statistic
    vardata.statsTuple = SearchSysCache3(STATRELATTINH, ObjectIdGetDatum(rte.relid), Int16GetDatum(var_.varattno), BoolGetDatum(rte.inh));
    vardata.freefunc = ReleaseSysCache;
    if (vardata.statsTuple !== null) {
      // Test if user has permission to read all rows from this column.
      //
      // This requires that the user has the appropriate SELECT
      // privileges and that there are no securityQuals from security
      // barrier views or RLS policies.  If that's not the case, then we
      // only permit leakproof functions to be passed pg_statistic data
      // in vardata, otherwise the functions might reveal data that the
      // user doesn't have permission to see --- see
      // statistic_proc_security_check().
      vardata.acl_ok = all_rows_selectable(root, var_.varno >>> 0, bms_make_singleton(var_.varattno - FirstLowInvalidHeapAttributeNumber));
    } else {
      // suppress any possible leakproofness checks later
      vardata.acl_ok = true;
    }
  } else if (rte.rtekind === RTE_SUBQUERY && !rte.inh || rte.rtekind === RTE_CTE && !rte.self_reference) {
    // Plain subquery (not one that was converted to an appendrel) or
    // non-recursive CTE.  In either case, we can try to find out what the
    // Var refers to within the subquery.  We skip this for appendrel and
    // recursive-CTE cases because any column stats we did find would
    // likely not be very relevant.
    let subroot: PlannerInfo = null;
    let subquery: Query = null;
    let subtlist: List = null;
    let ste: TargetEntry = null;
    // Punt if it's a whole-row var rather than a plain column reference.
    if (var_.varattno === InvalidAttrNumber) {
      return;
    }
    // Otherwise, find the subquery's planner subroot.
    if (rte.rtekind === RTE_SUBQUERY) {
      let rel: RelOptInfo = null;
      // Fetch RelOptInfo for subquery.  Note that we don't change the
      // rel returned in vardata, since caller expects it to be a rel of
      // the caller's query level.  Because we might already be
      // recursing, we can't use that rel pointer either, but have to
      // look up the Var's rel afresh.
      rel = find_base_rel(root, var_.varno);
      subroot = rel.subroot;
    } else {
      // CTE case is more difficult
      let cteroot: PlannerInfo = null;
      let levelsup: Index = 0;
      let ndx: number = 0;
      let plan_id: number = 0;
      let lc: ListCell = null;
      // Find the referenced CTE, and locate the subroot previously made
      // for it.
      levelsup = rte.ctelevelsup;
      cteroot = root;
      while (levelsup-- > 0) {
        cteroot = cteroot.parent_root;
        if (cteroot === null) { // shouldn't happen
          throw elog(21, $c, 6159, 'examine_simple_variable')("bad levelsup for CTE \"%s\"", rte.ctename);
        }
      }
      // Note: cte_plan_ids can be shorter than cteList, if we are still
      // working on planning the CTEs (ie, this is a side-reference from
      // another CTE).  So we mustn't use forboth here.
      ndx = 0;
      for (let lc__state = { l: cteroot.parse.cteList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const cte: CommonTableExpr = lc.ptr_value;
        if (strcmp(cte.ctename, rte.ctename) === 0) {
          break;
        }
        ndx++;
      }
      if (lc === null) {
        // shouldn't happen
        throw elog(21, $c, 6177, 'examine_simple_variable')("could not find CTE \"%s\"", rte.ctename);
      }
      if (ndx >= list_length(cteroot.cte_plan_ids)) {
        throw elog(21, $c, 6179, 'examine_simple_variable')("could not find plan for CTE \"%s\"", rte.ctename);
      }
      plan_id = list_nth_int(cteroot.cte_plan_ids, ndx);
      if (plan_id <= 0) {
        throw elog(21, $c, 6182, 'examine_simple_variable')("no plan was made for CTE \"%s\"", rte.ctename);
      }
      subroot = list_nth(root.glob.subroots, plan_id - 1);
    }
    // If the subquery hasn't been planned yet, we have to punt
    if (subroot === null) {
      return;
    }
    // We must use the subquery parsetree as mangled by the planner, not
    // the raw version from the RTE, because we need a Var that will refer
    // to the subroot's live RelOptInfos.  For instance, if any subquery
    // pullup happened during planning, Vars in the targetlist might have
    // gotten replaced, and we need to see the replacement expressions.
    subquery = subroot.parse;
    // Punt if subquery uses set operations or grouping sets, as these
    // will mash underlying columns' stats beyond recognition.  (Set ops
    // are particularly nasty; if we forged ahead, we would return stats
    // relevant to only the leftmost subselect...)  DISTINCT is also
    // problematic, but we check that later because there is a possibility
    // of learning something even with it.
    if (subquery.setOperations !== null || subquery.groupingSets !== null) {
      return;
    }
    // Get the subquery output expression referenced by the upper Var
    if (subquery.returningList) {
      subtlist = subquery.returningList;
    } else {
      subtlist = subquery.targetList;
    }
    ste = get_tle_by_resno(subtlist, var_.varattno);
    if (ste === null || ste.resjunk) {
      throw elog(21, $c, 6220, 'examine_simple_variable')("subquery %s does not have attribute %d", rte.eref.aliasname, var_.varattno);
    }
    var_ = ste.expr as any as Var;
    // If subquery uses DISTINCT, we can't make use of any stats for the
    // variable ... but, if it's the only DISTINCT column, we are entitled
    // to consider it unique.  We do the test this way so that it works
    // for cases involving DISTINCT ON.
    if (subquery.distinctClause) {
      if (list_length(subquery.distinctClause) === 1 && targetIsInSortList(ste, InvalidOid, subquery.distinctClause)) {
        vardata.isunique = true;
      }
      // cannot go further
      return;
    }
    // The same idea as with DISTINCT clause works for a GROUP-BY too
    if (subquery.groupClause) {
      if (list_length(subquery.groupClause) === 1 && targetIsInSortList(ste, InvalidOid, subquery.groupClause)) {
        vardata.isunique = true;
      }
      // cannot go further
      return;
    }
    // If the sub-query originated from a view with the security_barrier
    // attribute, we must not look at the variable's statistics, though it
    // seems all right to notice the existence of a DISTINCT clause. So
    // stop here.
    //
    // This is probably a harsher restriction than necessary; it's
    // certainly OK for the selectivity estimator (which is a C function,
    // and therefore omnipotent anyway) to look at the statistics.  But
    // many selectivity estimators will happily *invoke the operator
    // function* to try to work out a good estimate - and that's not OK.
    // So for now, don't dig down for stats.
    if (rte.security_barrier) {
      return;
    }
    // Can only handle a simple Var of subquery's query level
    if (var_ !== null && (var_ as any as Node).type === T_Var && var_.varlevelsup === 0) {
      // OK, recurse into the subquery.  Note that the original setting
      // of vardata->isunique (which will surely be false) is left
      // unchanged in this situation.  That's what we want, since even
      // if the underlying column is unique, the subquery may have
      // joined to other tables in a way that creates duplicates.
      examine_simple_variable(subroot, var_, vardata);
    }
  }
  // Otherwise, the Var comes from a FUNCTION or VALUES RTE.  (We won't
  // see RTE_JOIN here because join alias Vars have already been
  // flattened.)  There's not much we can do with function outputs, but
  // maybe someday try to be smarter about VALUES.
}

/**
 * all_rows_selectable
 *   Test whether the user has permission to select all rows from a given
 *   relation.
 *
 * Inputs:
 * root: the planner info
 * varno: the index of the relation (assumed to be an RTE_RELATION)
 * varattnos: the attributes for which permission is required, or NULL if
 *   whole-table access is required
 *
 * Returns true if the user has the required select permissions, and there are
 * no securityQuals from security barrier views or RLS policies.
 *
 * Note that if the relation is an inheritance child relation, securityQuals
 * and access permissions are checked against the inheritance root parent (the
 * relation actually mentioned in the query) --- see the comments in
 * expand_single_inheritance_child() for an explanation of why it has to be
 * done this way.
 *
 * If varattnos is non-NULL, its attribute numbers should be offset by
 * FirstLowInvalidHeapAttributeNumber so that system attributes can be
 * checked.  If varattnos is NULL, only table-level SELECT privileges are
 * checked, not any column-level privileges.
 *
 * Note: if the relation is accessed via a view, this function actually tests
 * whether the view owner has permission to select from the relation.  To
 * ensure that the current user has permission, it is also necessary to check
 * that the current user has permission to select from the view, which we do
 * at planner-startup --- see subquery_planner().
 *
 * This is exported so that other estimation functions can use it.
 */
export function all_rows_selectable(root: PlannerInfo, varno: Index, varattnos: Bitmapset): boolean {
  const rel: RelOptInfo = find_base_rel_noerr(root, varno | 0);
  let rte: RangeTblEntry = root.simple_rte_array ? root.simple_rte_array[varno] : list_nth(root.parse.rtable, (varno - 1) >>> 0 | 0);
  let userid: Oid = 0;
  let varattno: number = 0;
  // Determine the user ID to use for privilege checks (either the current
  // user or the view owner, if we're accessing the table via a view).
  //
  // Normally the relation will have an associated RelOptInfo from which we
  // can find the userid, but it might not if it's a RETURNING Var for an
  // INSERT target relation.  In that case use the RTEPermissionInfo
  // associated with the RTE.
  //
  // If we navigate up to a parent relation, we keep using the same userid,
  // since it's the same in all relations of a given inheritance tree.
  if (rel) {
    userid = rel.userid;
  } else {
    let perminfo: RTEPermissionInfo = null;
    perminfo = getRTEPermissionInfo(root.parse.rteperminfos, rte);
    userid = perminfo.checkAsUser;
  }
  if (userid === 0) {
    userid = GetUserId();
  }
  // Permissions and securityQuals must be checked on the table actually
  // mentioned in the query, so if this is an inheritance child, navigate up
  // to the inheritance root parent.  If the user can read the whole table
  // or the required columns there, then they can read from the child table
  // too.  For per-column checks, we must find out which of the root
  // parent's attributes the child relation's attributes correspond to.
  if (root.append_rel_array !== null) {
    let appinfo: AppendRelInfo = null;
    appinfo = root.append_rel_array[varno];
    // Partitions are mapped to their immediate parent, not the root
    // parent, so must be ready to walk up multiple AppendRelInfos.  But
    // stop if we hit a parent that is not RTE_RELATION --- that's a
    // flattened UNION ALL subquery, not an inheritance parent.
    while (appinfo !== null && (root.simple_rte_array ? root.simple_rte_array[appinfo.parent_relid] : list_nth(root.parse.rtable, (appinfo.parent_relid - 1) >>> 0 | 0)).rtekind === RTE_RELATION) {
      let parent_varattnos: Bitmapset = null;
      // For each child attribute, find the corresponding parent
      // attribute.  In rare cases, the attribute may be local to the
      // child table, in which case, we've got to live with having no
      // access to this column.
      varattno = -1;
      while ((varattno = bms_next_member(varattnos, varattno)) >= 0) {
        let attno: AttrNumber = 0;
        let parent_attno: AttrNumber = 0;
        attno = toInt16(varattno + FirstLowInvalidHeapAttributeNumber);
        if (attno === InvalidAttrNumber) {
          // Whole-row reference, so must map each column of the
          // child to the parent table.
          for (attno = 1; attno <= appinfo.num_child_cols; attno++) {
            parent_attno = appinfo.parent_colnos[attno - 1];
            if (parent_attno === 0) {
              return false; // attr is local to child
            }
            parent_varattnos = bms_add_member(parent_varattnos, parent_attno - FirstLowInvalidHeapAttributeNumber);
          }
        } else {
          if (attno < 0) {
            // System attnos are the same in all tables
            parent_attno = attno;
          } else {
            if (attno > appinfo.num_child_cols) {
              return false; // safety check
            }
            parent_attno = appinfo.parent_colnos[attno - 1];
            if (parent_attno === 0) {
              return false; // attr is local to child
            }
          }
          parent_varattnos = bms_add_member(parent_varattnos, parent_attno - FirstLowInvalidHeapAttributeNumber);
        }
      }
      // If the parent is itself a child, continue up
      varno = appinfo.parent_relid;
      varattnos = parent_varattnos;
      appinfo = root.append_rel_array[varno];
    }
    // Perform the access check on this parent rel
    rte = root.simple_rte_array ? root.simple_rte_array[varno] : list_nth(root.parse.rtable, (varno - 1) >>> 0 | 0);
  }
  // For all rows to be accessible, there must be no securityQuals from
  // security barrier views or RLS policies.
  if (rte.securityQuals !== null) {
    return false;
  }
  // Test for table-level SELECT privilege.
  //
  // If varattnos is non-NULL, this is sufficient to give access to all
  // requested attributes, even for a child table, since we have verified
  // that all required child columns have matching parent columns.
  //
  // If varattnos is NULL (whole-table access requested), this doesn't
  // necessarily guarantee that the user can read all columns of a child
  // table, but we allow it anyway (see comments in examine_variable()) and
  // don't bother checking any column privileges.
  if (pg_class_aclcheck(rte.relid, userid, 2n) === ACLCHECK_OK) {
    return true;
  }
  if (varattnos === null) {
    return false; // whole-table access requested
  }
  // Don't have table-level SELECT privilege, so check per-column
  // privileges.
  varattno = -1;
  while ((varattno = bms_next_member(varattnos, varattno)) >= 0) {
    const attno: AttrNumber = toInt16(varattno + FirstLowInvalidHeapAttributeNumber);
    if (attno === InvalidAttrNumber) {
      // Whole-row reference, so must have access to all columns
      if (pg_attribute_aclcheck_all(rte.relid, userid, 2n, ACLMASK_ALL) !== ACLCHECK_OK) {
        return false;
      }
    } else {
      if (pg_attribute_aclcheck(rte.relid, attno, userid, 2n) !== ACLCHECK_OK) {
        return false;
      }
    }
  }
  // If we reach here, have all required column privileges
  return true;
}

/**
 * examine_indexcol_variable
 *   Try to look up statistical data about an index column/expression.
 *   Fill in a VariableStatData struct to describe the column.
 *
 * Inputs:
 * root: the planner info
 * index: the index whose column we're interested in
 * indexcol: 0-based index column number (subscripts index->indexkeys[])
 *
 * Outputs: *vardata is filled as follows:
 * var: the input expression (with any binary relabeling stripped, if
 *   it is or contains a variable; but otherwise the type is preserved)
 * rel: RelOptInfo for table relation containing variable.
 * statsTuple: the pg_statistic entry for the variable, if one exists;
 *   otherwise NULL.
 * freefunc: pointer to a function to release statsTuple with.
 *
 * Caller is responsible for doing ReleaseVariableStats() before exiting.
 */
export function examine_indexcol_variable(root: PlannerInfo, index: IndexOptInfo, indexcol: number, vardata: VariableStatData): void {
  let colnum: AttrNumber = 0;
  let relid: Oid = 0;
  if (index.indexkeys[indexcol] !== 0) {
    // Simple variable --- look to stats for the underlying table
    const rte: RangeTblEntry = root.simple_rte_array ? root.simple_rte_array[index.rel.relid] : list_nth(root.parse.rtable, (index.rel.relid - 1) >>> 0 | 0);
    relid = rte.relid;
    colnum = toInt16(index.indexkeys[indexcol]);
    vardata.rel = index.rel;
    if (get_relation_stats_hook !== null && get_relation_stats_hook(root, rte, colnum, vardata)) {
      // The hook took control of acquiring a stats tuple.  If it did
      // supply a tuple, it'd better have supplied a freefunc.
      if (vardata.statsTuple !== null && vardata.freefunc === null) {
        throw elog(21, $c, 6545, 'examine_indexcol_variable')("no function provided to release variable stats with");
      }
    } else {
      vardata.statsTuple = SearchSysCache3(STATRELATTINH, ObjectIdGetDatum(relid), Int16GetDatum(colnum), BoolGetDatum(rte.inh));
      vardata.freefunc = ReleaseSysCache;
    }
  } else {
    // Expression --- maybe there are stats for the index itself
    relid = index.indexoid;
    colnum = toInt16(indexcol + 1);
    if (get_index_stats_hook !== null && get_index_stats_hook(root, relid, colnum, vardata)) {
      // The hook took control of acquiring a stats tuple.  If it did
      // supply a tuple, it'd better have supplied a freefunc.
      if (vardata.statsTuple !== null && vardata.freefunc === null) {
        throw elog(21, $c, 6571, 'examine_indexcol_variable')("no function provided to release variable stats with");
      }
    } else {
      vardata.statsTuple = SearchSysCache3(STATRELATTINH, ObjectIdGetDatum(relid), Int16GetDatum(colnum), BoolGetDatum(false));
      vardata.freefunc = ReleaseSysCache;
    }
  }
}

/**
 * Check whether it is permitted to call func_oid passing some of the
 * pg_statistic data in vardata.  We allow this if either of the following
 * conditions is met: (1) the user has SELECT privileges on the table or
 * column underlying the pg_statistic data and there are no securityQuals from
 * security barrier views or RLS policies, or (2) the function is marked
 * leakproof.
 */
export function statistic_proc_security_check(vardata: VariableStatData, func_oid: Oid): boolean {
  if (vardata.acl_ok) {
    return true; // have SELECT privs and no securityQuals
  }
  if (func_oid === 0) {
    return false;
  }
  if (get_func_leakproof(func_oid)) {
    return true;
  }
  ereport(13, $c, 6604, 'statistic_proc_security_check')?.(errmsg_internal("not using statistics because function \"%s\" is not leakproof", get_func_name(func_oid)));
  return false;
}

/**
 * get_variable_numdistinct
 *   Estimate the number of distinct values of a variable.
 *
 * vardata: results of examine_variable
 * *isdefault: set to true if the result is a default rather than based on
 * anything meaningful.
 *
 * NB: be careful to produce a positive integral result, since callers may
 * compare the result to exact integer counts, or might divide by it.
 */
export function get_variable_numdistinct(vardata: VariableStatData, isdefault: Arr<boolean>): number {
  let stadistinct: number = 0;
  let stanullfrac: number = 0;
  let ntuples: number = 0;
  isdefault[0] = false;
  // Determine the stadistinct value to use.  There are cases where we can
  // get an estimate even without a pg_statistic entry, or can get a better
  // value than is in pg_statistic.  Grab stanullfrac too if we can find it
  // (otherwise, assume no nulls, for lack of any better idea).
  if (vardata.statsTuple !== null) {
    // Use the pg_statistic entry
    let stats: FormData_pg_statistic = null;
    stats = FormData_pg_statistic.of(GETSTRUCT(vardata.statsTuple));
    stadistinct = stats.stadistinct;
    stanullfrac = stats.stanullfrac;
  } else if (vardata.vartype === BOOLOID) {
    // Special-case boolean columns: presumably, two distinct values.
    //
    // Are there any other datatypes we should wire in special estimates
    // for?
    stadistinct = 2;
  } else if (vardata.rel !== null && vardata.rel.rtekind === RTE_VALUES) {
    // If the Var represents a column of a VALUES RTE, assume it's unique.
    // This could of course be very wrong, but it should tend to be true
    // in well-written queries.  We could consider examining the VALUES'
    // contents to get some real statistics; but that only works if the
    // entries are all constants, and it would be pretty expensive anyway.
    stadistinct = -1; // unique (and all non null)
  } else {
    // We don't keep statistics for system columns, but in some cases we
    // can infer distinctness anyway.
    if (vardata.var !== null && vardata.var.type === T_Var) {
      switch ((vardata.var as any as Var).varattno) {
        case SelfItemPointerAttributeNumber:
          stadistinct = -1; // unique (and all non null)
          break;
        case TableOidAttributeNumber:
          stadistinct = 1; // only 1 value
          break;
        default:
          stadistinct = 0; // means "unknown"
          break;
      }
    } else {
      stadistinct = 0; // means "unknown"
    }
    // XXX consider using estimate_num_groups on expressions?
  }
  // If there is a unique index, DISTINCT or GROUP-BY clause for the
  // variable, assume it is unique no matter what pg_statistic says; the
  // statistics could be out of date, or we might have found a partial
  // unique index that proves the var is unique for this query.  However,
  // we'd better still believe the null-fraction statistic.
  if (vardata.isunique) {
    stadistinct = -1 * (1 - stanullfrac);
  }
  // If we had an absolute estimate, use that.
  if (stadistinct > 0) {
    return clamp_row_est(stadistinct);
  }
  // Otherwise we need to get the relation size; punt if not available.
  if (vardata.rel === null) {
    isdefault[0] = true;
    return DEFAULT_NUM_DISTINCT;
  }
  ntuples = vardata.rel.tuples;
  if (ntuples <= 0) {
    isdefault[0] = true;
    return DEFAULT_NUM_DISTINCT;
  }
  // If we had a relative estimate, use that.
  if (stadistinct < 0) {
    return clamp_row_est(-stadistinct * ntuples);
  }
  // With no data, estimate ndistinct = ntuples if the table is small, else
  // use default.  We use DEFAULT_NUM_DISTINCT as the cutoff for "small" so
  // that the behavior isn't discontinuous.
  if (ntuples < DEFAULT_NUM_DISTINCT) {
    return clamp_row_est(ntuples);
  }
  isdefault[0] = true;
  return DEFAULT_NUM_DISTINCT;
}

/**
 * get_variable_range
 *   Estimate the minimum and maximum value of the specified variable.
 *   If successful, store values in *min and *max, and return true.
 *   If no data available, return false.
 *
 * sortop is the "<" comparison operator to use.  This should generally
 * be "<" not ">", as only the former is likely to be found in pg_statistic.
 * The collation must be specified too.
 */
export function get_variable_range(root: PlannerInfo, vardata: VariableStatData, sortop: Oid, collation: Oid, min: Arr<Datum>, max: Arr<Datum>): boolean {
  const tmin: Datum[] = [0];
  const tmax: Datum[] = [0];
  const have_data = [false];
  const typLen = [0];
  const typByVal = [false];
  let opfuncoid: Oid = 0;
  // XXX It's very tempting to try to use the actual column min and max, if
  // we can get them relatively-cheaply with an index probe.  However, since
  // this function is called many times during join planning, that could
  // have unpleasant effects on planning speed.  Need more investigation
  // before enabling this.
  if (vardata.statsTuple === null) {
    // no stats available, so default result
    return false;
  }
  // If we can't apply the sortop to the stats data, just fail.  In
  // principle, if there's a histogram and no MCVs, we could return the
  // histogram endpoints without ever applying the sortop ... but it's
  // probably not worth trying, because whatever the caller wants to do with
  // the endpoints would likely fail the security check too.
  if (!statistic_proc_security_check(vardata, opfuncoid = get_opcode(sortop))) {
    return false;
  }
  const opproc = new FmgrInfo();
  opproc.fn_oid = InvalidOid; // mark this as not looked up yet
  get_typlenbyval(vardata.atttype, typLen, typByVal);
  const sslot = new AttStatsSlot();
  // If there is a histogram with the ordering we want, grab the first and
  // last values.
  if (get_attstatsslot(sslot, vardata.statsTuple, STATISTIC_KIND_HISTOGRAM, sortop, ATTSTATSSLOT_VALUES)) {
    if (sslot.stacoll === collation && sslot.nvalues > 0) {
      tmin[0] = datumCopy(sslot.values[0], typByVal[0], typLen[0]);
      tmax[0] = datumCopy(sslot.values[sslot.nvalues - 1], typByVal[0], typLen[0]);
      have_data[0] = true;
    }
    free_attstatsslot(sslot);
  }
  // Otherwise, if there is a histogram with some other ordering, scan it
  // and get the min and max values according to the ordering we want.  This
  // of course may not find values that are really extremal according to our
  // ordering, but it beats ignoring available data.
  if (!have_data[0] && get_attstatsslot(sslot, vardata.statsTuple, STATISTIC_KIND_HISTOGRAM, InvalidOid, ATTSTATSSLOT_VALUES)) {
    get_stats_slot_range(sslot, opfuncoid, opproc, collation, typLen[0], typByVal[0], tmin, tmax, have_data);
    free_attstatsslot(sslot);
  }
  // If we have most-common-values info, look for extreme MCVs.  This is
  // needed even if we also have a histogram, since the histogram excludes
  // the MCVs.  However, if we *only* have MCVs and no histogram, we should
  // be pretty wary of deciding that that is a full representation of the
  // data.  Proceed only if the MCVs represent the whole table (to within
  // roundoff error).
  if (get_attstatsslot(sslot, vardata.statsTuple, STATISTIC_KIND_MCV, InvalidOid, have_data[0] ? ATTSTATSSLOT_VALUES : ATTSTATSSLOT_VALUES | ATTSTATSSLOT_NUMBERS)) {
    let use_mcvs: boolean = have_data[0];
    if (!have_data[0]) {
      let sumcommon: number = 0;
      let nullfrac: number = 0;
      let i: number = 0;
      for (i = 0; i < sslot.nnumbers; i++) {
        sumcommon += sslot.numbers[i];
      }
      nullfrac = FormData_pg_statistic.of(GETSTRUCT(vardata.statsTuple)).stanullfrac;
      if (sumcommon + nullfrac > 0.99999) {
        use_mcvs = true;
      }
    }
    if (use_mcvs) {
      get_stats_slot_range(sslot, opfuncoid, opproc, collation, typLen[0], typByVal[0], tmin, tmax, have_data);
    }
    free_attstatsslot(sslot);
  }
  min[0] = tmin[0];
  max[0] = tmax[0];
  return have_data[0];
}

/**
 * get_stats_slot_range: scan sslot for min/max values
 *
 * Subroutine for get_variable_range: update min/max/have_data according
 * to what we find in the statistics array.
 */
export function get_stats_slot_range(sslot: AttStatsSlot, opfuncoid: Oid, opproc: FmgrInfo, collation: Oid, typLen: number, typByVal: boolean, min: Arr<Datum>, max: Arr<Datum>, p_have_data: Arr<boolean>): void {
  let tmin: Datum = min[0];
  let tmax: Datum = max[0];
  let have_data: boolean = p_have_data[0];
  let found_tmin: boolean = false;
  let found_tmax: boolean = false;
  // Look up the comparison function, if we didn't already do so
  if (opproc.fn_oid !== opfuncoid) {
    fmgr_info(opfuncoid, opproc);
  }
  // Scan all the slot's values
  for (let i: number = 0; i < sslot.nvalues; i++) {
    if (!have_data) {
      tmin = tmax = sslot.values[i];
      found_tmin = found_tmax = true;
      p_have_data[0] = have_data = true;
      continue;
    }
    if (DatumGetBool(FunctionCall2Coll(opproc, collation, sslot.values[i], tmin))) {
      tmin = sslot.values[i];
      found_tmin = true;
    }
    if (DatumGetBool(FunctionCall2Coll(opproc, collation, tmax, sslot.values[i]))) {
      tmax = sslot.values[i];
      found_tmax = true;
    }
  }
  // Copy the slot's values, if we found new extreme values.
  if (found_tmin) {
    min[0] = datumCopy(tmin, typByVal, typLen);
  }
  if (found_tmax) {
    max[0] = datumCopy(tmax, typByVal, typLen);
  }
}

/**
 * get_actual_variable_range
 *   Attempt to identify the current *actual* minimum and/or maximum
 *   of the specified variable, by looking for a suitable btree index
 *   and fetching its low and/or high values.
 *   If successful, store values in *min and *max, and return true.
 *   (Either pointer can be NULL if that endpoint isn't needed.)
 *   If unsuccessful, return false.
 *
 * sortop is the "<" comparison operator to use.
 * collation is the required collation.
 */
export function get_actual_variable_range(root: PlannerInfo, vardata: VariableStatData, sortop: Oid, collation: Oid, min: Arr<Datum>, max: Arr<Datum>): boolean {
  let have_data: boolean = false;
  const rel: RelOptInfo = vardata.rel;
  let rte: RangeTblEntry = null;
  let lc: ListCell = null;
  // No hope if no relation or it doesn't have indexes
  if (rel === null || rel.indexlist === null) {
    return false;
  }
  // If it has indexes it must be a plain relation
  rte = root.simple_rte_array[rel.relid];
  // ignore partitioned tables.  Any indexes here are not real indexes
  if (rte.relkind === RELKIND_PARTITIONED_TABLE) {
    return false;
  }
  // Search through the indexes to see if any match our problem
  for (let lc__state = { l: rel.indexlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const index: IndexOptInfo = lc.ptr_value;
    let indexscandir: ScanDirection = 0;
    let strategy: StrategyNumber = 0;
    // Ignore non-ordering indexes
    if (index.sortopfamily === null) {
      continue;
    }
    // Ignore partial indexes --- we only want stats that cover the entire
    // relation.
    if (index.indpred !== null) {
      continue;
    }
    // The index list might include hypothetical indexes inserted by a
    // get_relation_info hook --- don't try to access them.
    if (index.hypothetical) {
      continue;
    }
    // get_actual_variable_endpoint uses the index-only-scan machinery, so
    // ignore indexes that can't use it on their first column.
    if (!index.canreturn[0]) {
      continue;
    }
    // The first index column must match the desired variable, sortop, and
    // collation --- but we can use a descending-order index.
    if (collation !== index.indexcollations[0]) {
      continue;
    }
    // test first 'cause it's cheapest
    if (!match_index_to_operand(vardata.var, 0, index)) {
      continue;
    }
    strategy = get_op_opfamily_strategy(sortop, index.sortopfamily[0]) & 0xffff;
    switch (IndexAmTranslateStrategy(strategy, index.relam, index.sortopfamily[0], true)) {
      case COMPARE_LT:
        if (index.reverse_sort[0]) {
          indexscandir = 4294967295;
        } else {
          indexscandir = ForwardScanDirection;
        }
        break;
      case COMPARE_GT:
        if (index.reverse_sort[0]) {
          indexscandir = ForwardScanDirection;
        } else {
          indexscandir = 4294967295;
        }
        break;
      default:
        // index doesn't match the sortop
        continue;
    }
    {
      // Found a suitable index to extract data from.  Set up some data that
      // can be used by both invocations of get_actual_variable_endpoint.
      let tmpcontext: MemoryContextData = null;
      let oldcontext: MemoryContextData = null;
      let heapRel: RelationData = null;
      let indexRel: RelationData = null;
      let slot: TupleTableSlot = null;
      const typLen = [0];
      const typByVal = [false];
      // Make sure any cruft gets recycled when we're done
      tmpcontext = AllocSetContextCreateInternal(CurrentMemoryContext, $("get_actual_variable_range workspace"), 0, 8192, 8388608);
      oldcontext = MemoryContextSwitchTo(tmpcontext);
      // Open the table and index so we can read from them.  We should
      // already have some type of lock on each.
      heapRel = table_open(rte.relid, NoLock);
      indexRel = index_open(index.indexoid, NoLock);
      // build some stuff needed for indexscan execution
      slot = table_slot_create(heapRel, null);
      get_typlenbyval(vardata.atttype, typLen, typByVal);
      const scankeys = allocArray(ScanKeyData, 1);
      // set up an IS NOT NULL scan key so that we ignore nulls
      ScanKeyEntryInitialize(scankeys[0], SK_ISNULL | SK_SEARCHNOTNULL, 1, InvalidStrategy, InvalidOid, InvalidOid, InvalidOid, 0);
      // index col to scan
      // no strategy
      // no strategy subtype
      // no collation
      // no reg proc for this
      // constant
      // If min is requested ...
      if (min) {
        have_data = get_actual_variable_endpoint(heapRel, indexRel, indexscandir, firstOf(scankeys), typLen[0], typByVal[0], slot, oldcontext, min);
      } else {
        // If min not requested, still want to fetch max
        have_data = true;
      }
      // If max is requested, and we didn't already fail ...
      if (max !== null && have_data) {
        // scan in the opposite direction; all else is the same
        have_data = get_actual_variable_endpoint(heapRel, indexRel, -(indexscandir | 0) >>> 0, firstOf(scankeys), typLen[0], typByVal[0], slot, oldcontext, max);
      }
      // Clean everything up
      ExecDropSingleTupleTableSlot(slot);
      index_close(indexRel, NoLock);
      table_close(heapRel, NoLock);
      MemoryContextSwitchTo(oldcontext);
      MemoryContextDelete(tmpcontext);
      // And we're done
      break;
    }
  }
  return have_data;
}

/**
 * Get one endpoint datum (min or max depending on indexscandir) from the
 * specified index.  Return true if successful, false if not.
 * On success, endpoint value is stored to *endpointDatum (and copied into
 * outercontext).
 *
 * scankeys is a 1-element scankey array set up to reject nulls.
 * typLen/typByVal describe the datatype of the index's first column.
 * tableslot is a slot suitable to hold table tuples, in case we need
 * to probe the heap.
 * (We could compute these values locally, but that would mean computing them
 * twice when get_actual_variable_range needs both the min and the max.)
 *
 * Failure occurs either when the index is empty, or we decide that it's
 * taking too long to find a suitable tuple.
 */
export function get_actual_variable_endpoint(heapRel: RelationData, indexRel: RelationData, indexscandir: ScanDirection, scankeys: ScanKeyData, typLen: number, typByVal: boolean, tableslot: TupleTableSlot, outercontext: MemoryContextData, endpointDatum: Arr<Datum>): boolean {
  let have_data: boolean = false;
  let index_scan: IndexScanDescData = null;
  const vmbuffer = [InvalidBuffer];
  let last_heap_block: BlockNumber = InvalidBlockNumber;
  let n_visited_heap_pages: number = 0;
  let tid: ItemPointerData = null;
  let oldcontext: MemoryContextData = null;
  const SnapshotNonVacuumable = new SnapshotData();
  // We use the index-only-scan machinery for this.  With mostly-static
  // tables that's a win because it avoids a heap visit.  It's also a win
  // for dynamic data, but the reason is less obvious; read on for details.
  //
  // In principle, we should scan the index with our current active
  // snapshot, which is the best approximation we've got to what the query
  // will see when executed.  But that won't be exact if a new snap is taken
  // before running the query, and it can be very expensive if a lot of
  // recently-dead or uncommitted rows exist at the beginning or end of the
  // index (because we'll laboriously fetch each one and reject it).
  // Instead, we use SnapshotNonVacuumable.  That will accept recently-dead
  // and uncommitted rows as well as normal visible rows.  On the other
  // hand, it will reject known-dead rows, and thus not give a bogus answer
  // when the extreme value has been deleted (unless the deletion was quite
  // recent); that case motivates not using SnapshotAny here.
  //
  // A crucial point here is that SnapshotNonVacuumable, with
  // GlobalVisTestFor(heapRel) as horizon, yields the inverse of the
  // condition that the indexscan will use to decide that index entries are
  // killable (see heap_hot_search_buffer()).  Therefore, if the snapshot
  // rejects a tuple (or more precisely, all tuples of a HOT chain) and we
  // have to continue scanning past it, we know that the indexscan will mark
  // that index entry killed.  That means that the next
  // get_actual_variable_endpoint() call will not have to re-consider that
  // index entry.  In this way we avoid repetitive work when this function
  // is used a lot during planning.
  //
  // But using SnapshotNonVacuumable creates a hazard of its own.  In a
  // recently-created index, some index entries may point at "broken" HOT
  // chains in which not all the tuple versions contain data matching the
  // index entry.  The live tuple version(s) certainly do match the index,
  // but SnapshotNonVacuumable can accept recently-dead tuple versions that
  // don't match.  Hence, if we took data from the selected heap tuple, we
  // might get a bogus answer that's not close to the index extremal value,
  // or could even be NULL.  We avoid this hazard because we take the data
  // from the index entry not the heap.
  //
  // Despite all this care, there are situations where we might find many
  // non-visible tuples near the end of the index.  We don't want to expend
  // a huge amount of time here, so we give up once we've read too many heap
  // pages.  When we fail for that reason, the caller will end up using
  // whatever extremal value is recorded in pg_statistic.
  SnapshotNonVacuumable.snapshot_type = SNAPSHOT_NON_VACUUMABLE, SnapshotNonVacuumable.vistest = GlobalVisTestFor(heapRel);
  index_scan = index_beginscan(heapRel, indexRel, SnapshotNonVacuumable, null, 1, 0, SO_NONE);
  // Set it up for index-only scan
  index_scan.xs_want_itup = true;
  index_rescan(index_scan, scankeys, 1, null, 0);
  const isnull = newArray(32, false);
  const values = newArray<Datum>(32, 0);
  // Fetch first/next tuple in specified direction
  while ((tid = index_getnext_tid(index_scan, indexscandir)) !== null) {
    const block: BlockNumber = ItemPointerGetBlockNumber(tid);
    if (!((visibilitymap_get_status(heapRel, block, vmbuffer) & 0x1) !== 0)) {
      // Rats, we have to visit the heap to check visibility
      if (!index_fetch_heap(index_scan, tableslot)) {
        // No visible tuple for this index entry, so we need to
        // advance to the next entry.  Before doing so, count heap
        // page fetches and give up if we've done too many.
        //
        // We don't charge a page fetch if this is the same heap page
        // as the previous tuple.  This is on the conservative side,
        // since other recently-accessed pages are probably still in
        // buffers too; but it's good enough for this heuristic.
        if (block !== last_heap_block) {
          last_heap_block = block;
          n_visited_heap_pages++;
          if (n_visited_heap_pages > VISITED_PAGES_LIMIT) {
            break;
          }
        }
        continue;
        // no visible tuple, try next index entry
      }
      // We don't actually need the heap tuple for anything
      ExecClearTuple(tableslot);
      // We don't care whether there's more than one visible tuple in
      // the HOT chain; if any are visible, that's good enough.
    }
    // We expect that the index will return data in IndexTuple not
    // HeapTuple format.
    if (index_scan.xs_itup === null) {
      throw elog(21, $c, 7259, 'get_actual_variable_endpoint')("no data returned for index-only scan");
    }
    // We do not yet support recheck here.
    if (index_scan.xs_recheck) {
      break;
    }
    // OK to deconstruct the index tuple
    index_deform_tuple(index_scan.xs_itup, index_scan.xs_itupdesc, values, isnull);
    // Shouldn't have got a null, but be careful
    if (isnull[0]) {
      throw elog(21, $c, 7274, 'get_actual_variable_endpoint')("found unexpected null value in index \"%s\"", indexRel.rd_rel.relname.data);
    }
    // Copy the index column value out to caller's context
    oldcontext = MemoryContextSwitchTo(outercontext);
    endpointDatum[0] = datumCopy(values[0], typByVal, typLen);
    MemoryContextSwitchTo(oldcontext);
    have_data = true;
    break;
  }
  if (vmbuffer[0] !== InvalidBuffer) {
    ReleaseBuffer(vmbuffer[0]);
  }
  index_endscan(index_scan);
  return have_data;
}

/**
 * find_join_input_rel
 *   Look up the input relation for a join.
 *
 * We assume that the input relation's RelOptInfo must have been constructed
 * already.
 */
export function find_join_input_rel(root: PlannerInfo, relids: Bitmapset): RelOptInfo {
  let rel: RelOptInfo = null;
  if (relids !== null) {
    const relid = [0];
    if (bms_get_singleton_member(relids, relid)) {
      rel = find_base_rel(root, relid[0]);
    } else {
      rel = find_join_rel(root, relids);
    }
  }
  if (rel === null) {
    throw elog(21, $c, 7315, 'find_join_input_rel')("could not find RelOptInfo for given relids");
  }
  return rel;
}

// Index cost estimation functions

/** Extract the actual indexquals (as RestrictInfos) from an IndexClause list */
export function get_quals_from_indexclauses(indexclauses: List): List {
  let result: List = null;
  let lc: ListCell = null;
  for (let lc__state = { l: indexclauses, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const iclause: IndexClause = lc.ptr_value;
    let lc2: ListCell = null;
    for (let lc2__state = { l: iclause.indexquals, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const rinfo: RestrictInfo = lc2.ptr_value;
      result = lappend(result, rinfo);
    }
  }
  return result;
}

/**
 * Compute the total evaluation cost of the comparison operands in a list
 * of index qual expressions.  Since we know these will be evaluated just
 * once per scan, there's no need to distinguish startup from per-row cost.
 *
 * This can be used either on the result of get_quals_from_indexclauses(),
 * or directly on an indexorderbys list.  In both cases, we expect that the
 * index key expression is on the left side of binary clauses.
 */
export function index_other_operands_eval_cost(root: PlannerInfo, indexquals: List): Cost {
  let qual_arg_cost: Cost = 0;
  let lc: ListCell = null;
  for (let lc__state = { l: indexquals, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let clause: Expr = lc.ptr_value;
    let other_operand: Node = null;
    // Index quals will have RestrictInfos, indexorderbys won't.  Look
    // through RestrictInfo if present.
    if ((clause as any as Node).type === T_RestrictInfo) {
      clause = (clause as any as RestrictInfo).clause;
    }
    if ((clause as any as Node).type === T_OpExpr) {
      const op: OpExpr = clause as any as OpExpr;
      other_operand = list_nth_cell(op.args, 1).ptr_value;
    } else if ((clause as any as Node).type === T_RowCompareExpr) {
      const rc: RowCompareExpr = clause as any as RowCompareExpr;
      other_operand = rc.rargs as any as Node;
    } else if ((clause as any as Node).type === T_ScalarArrayOpExpr) {
      const saop: ScalarArrayOpExpr = clause as any as ScalarArrayOpExpr;
      other_operand = list_nth_cell(saop.args, 1).ptr_value;
    } else if ((clause as any as Node).type === T_NullTest) {
      other_operand = null;
    } else {
      throw elog(21, $c, 7404, 'index_other_operands_eval_cost')("unsupported indexqual type: %d", (clause as any as Node).type | 0);
      other_operand = null; // keep compiler quiet
    }
    const index_qual_cost = new QualCost();
    cost_qual_eval_node(index_qual_cost, other_operand, root);
    qual_arg_cost += index_qual_cost.startup + index_qual_cost.per_tuple;
  }
  return qual_arg_cost;
}

/**
 * Compute generic index access cost estimates.
 *
 * See struct GenericCosts in selfuncs.h for more info.
 */
export function genericcostestimate(root: PlannerInfo, path: IndexPath, loop_count: number, costs: GenericCosts): void {
  const index: IndexOptInfo = path.indexinfo;
  const indexQuals: List = get_quals_from_indexclauses(path.indexclauses);
  const indexOrderBys: List = path.indexorderbys;
  let indexStartupCost: Cost = 0;
  let indexTotalCost: Cost = 0;
  let indexSelectivity: Selectivity = 0;
  let indexCorrelation: number = 0;
  let numIndexPages: number = 0;
  let numIndexTuples: number = 0;
  const spc_random_page_cost = [0];
  let num_sa_scans: number = 0;
  let num_outer_scans: number = 0;
  let num_scans: number = 0;
  let qual_op_cost: number = 0;
  let qual_arg_cost: number = 0;
  let selectivityQuals: List = null;
  let l: ListCell = null;
  // If the index is partial, AND the index predicate with the explicitly
  // given indexquals to produce a more accurate idea of the index
  // selectivity.
  selectivityQuals = add_predicate_to_index_quals(index, indexQuals);
  // If caller didn't give us an estimate for ScalarArrayOpExpr index scans,
  // just assume that the number of index descents is the number of distinct
  // combinations of array elements from all of the scan's SAOP clauses.
  num_sa_scans = costs.num_sa_scans;
  if (num_sa_scans < 1) {
    num_sa_scans = 1;
    for (let l__state = { l: indexQuals, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const rinfo: RestrictInfo = l.ptr_value;
      if ((rinfo.clause as any as Node).type === T_ScalarArrayOpExpr) {
        const saop: ScalarArrayOpExpr = rinfo.clause as any as ScalarArrayOpExpr;
        const alength: number = estimate_array_length(root, list_nth_cell(saop.args, 1).ptr_value);
        if (alength > 1) {
          num_sa_scans *= alength;
        }
      }
    }
  }
  // Estimate the fraction of main-table tuples that will be visited
  indexSelectivity = clauselist_selectivity(root, selectivityQuals, index.rel.relid | 0, JOIN_INNER, null);
  // If caller didn't give us an estimate, estimate the number of index
  // tuples that will be visited.  We do it in this rather peculiar-looking
  // way in order to get the right answer for partial indexes.
  numIndexTuples = costs.numIndexTuples;
  if (numIndexTuples <= 0) {
    numIndexTuples = indexSelectivity * index.rel.tuples;
    // The above calculation counts all the tuples visited across all
    // scans induced by ScalarArrayOpExpr nodes.  We want to consider the
    // average per-indexscan number, so adjust.  This is a handy place to
    // round to integer, too.  (If caller supplied tuple estimate, it's
    // responsible for handling these considerations.)
    numIndexTuples = rint(numIndexTuples / num_sa_scans);
  }
  // We can bound the number of tuples by the index size in any case. Also,
  // always estimate at least one tuple is touched, even when
  // indexSelectivity estimate is tiny.
  if (numIndexTuples > index.tuples) {
    numIndexTuples = index.tuples;
  }
  if (numIndexTuples < 1) {
    numIndexTuples = 1;
  }
  // Estimate the number of index pages that will be retrieved.
  //
  // We use the simplistic method of taking a pro-rata fraction of the total
  // number of index leaf pages.  We disregard any overhead such as index
  // metapages or upper tree levels.
  //
  // In practice access to upper index levels is often nearly free because
  // those tend to stay in cache under load; moreover, the cost involved is
  // highly dependent on index type.  We therefore ignore such costs here
  // and leave it to the caller to add a suitable charge if needed.
  if (index.pages > costs.numNonLeafPages && index.tuples > 1) {
    numIndexPages = ceil(numIndexTuples * ((index.pages - costs.numNonLeafPages) >>> 0) / index.tuples);
  } else {
    numIndexPages = 1;
  }
  // fetch estimated page cost for tablespace containing index
  get_tablespace_page_costs(index.reltablespace, spc_random_page_cost, null);
  // Now compute the disk access costs.
  //
  // The above calculations are all per-index-scan.  However, if we are in a
  // nestloop inner scan, we can expect the scan to be repeated (with
  // different search keys) for each row of the outer relation.  Likewise,
  // ScalarArrayOpExpr quals result in multiple index scans.  This creates
  // the potential for cache effects to reduce the number of disk page
  // fetches needed.  We want to estimate the average per-scan I/O cost in
  // the presence of caching.
  //
  // We use the Mackert-Lohman formula (see costsize.c for details) to
  // estimate the total number of page fetches that occur.  While this
  // wasn't what it was designed for, it seems a reasonable model anyway.
  // Note that we are counting pages not tuples anymore, so we take N = T =
  // index size, as if there were one "tuple" per page.
  num_outer_scans = loop_count;
  num_scans = num_sa_scans * num_outer_scans;
  if (num_scans > 1) {
    let pages_fetched: number = 0;
    // total page fetches ignoring cache effects
    pages_fetched = numIndexPages * num_scans;
    // use Mackert and Lohman formula to adjust for cache effects
    pages_fetched = index_pages_fetched(pages_fetched, index.pages, index.pages, root);
    // Now compute the total disk access cost, and then report a pro-rated
    // share for each outer scan.  (Don't pro-rate for ScalarArrayOpExpr,
    // since that's internal to the indexscan.)
    indexTotalCost = pages_fetched * spc_random_page_cost[0] / num_outer_scans;
  } else {
    // For a single index scan, we just charge spc_random_page_cost per
    // page touched.
    indexTotalCost = numIndexPages * spc_random_page_cost[0];
  }
  // CPU cost: any complex expressions in the indexquals will need to be
  // evaluated once at the start of the scan to reduce them to runtime keys
  // to pass to the index AM (see nodeIndexscan.c).  We model the per-tuple
  // CPU costs as cpu_index_tuple_cost plus one cpu_operator_cost per
  // indexqual operator.  Because we have numIndexTuples as a per-scan
  // number, we have to multiply by num_sa_scans to get the correct result
  // for ScalarArrayOpExpr cases.  Similarly add in costs for any index
  // ORDER BY expressions.
  //
  // Note: this neglects the possible costs of rechecking lossy operators.
  // Detecting that that might be needed seems more expensive than it's
  // worth, though, considering all the other inaccuracies here ...
  qual_arg_cost = index_other_operands_eval_cost(root, indexQuals) + index_other_operands_eval_cost(root, indexOrderBys);
  qual_op_cost = cpu_operator_cost * (list_length(indexQuals) + list_length(indexOrderBys));
  indexStartupCost = qual_arg_cost;
  indexTotalCost += qual_arg_cost;
  indexTotalCost += numIndexTuples * num_sa_scans * (cpu_index_tuple_cost + qual_op_cost);
  // Generic assumption about index correlation: there isn't any.
  indexCorrelation = 0;
  // Return everything to caller.
  costs.indexStartupCost = indexStartupCost;
  costs.indexTotalCost = indexTotalCost;
  costs.indexSelectivity = indexSelectivity;
  costs.indexCorrelation = indexCorrelation;
  costs.numIndexPages = numIndexPages;
  costs.numIndexTuples = numIndexTuples;
  costs.spc_random_page_cost = spc_random_page_cost[0];
  costs.num_sa_scans = num_sa_scans;
}

/**
 * If the index is partial, add its predicate to the given qual list.
 *
 * ANDing the index predicate with the explicitly given indexquals produces
 * a more accurate idea of the index's selectivity.  However, we need to be
 * careful not to insert redundant clauses, because clauselist_selectivity()
 * is easily fooled into computing a too-low selectivity estimate.  Our
 * approach is to add only the predicate clause(s) that cannot be proven to
 * be implied by the given indexquals.  This successfully handles cases such
 * as a qual "x = 42" used with a partial index "WHERE x >= 40 AND x < 50".
 * There are many other cases where we won't detect redundancy, leading to a
 * too-low selectivity estimate, which will bias the system in favor of using
 * partial indexes where possible.  That is not necessarily bad though.
 *
 * Note that indexQuals contains RestrictInfo nodes while the indpred
 * does not, so the output list will be mixed.  This is OK for both
 * predicate_implied_by() and clauselist_selectivity(), but might be
 * problematic if the result were passed to other things.
 */
export function add_predicate_to_index_quals(index: IndexOptInfo, indexQuals: List): List {
  let predExtraQuals: List = null;
  let lc: ListCell = null;
  if (index.indpred === null) {
    return indexQuals;
  }
  for (let lc__state = { l: index.indpred, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const predQual: Node = lc.ptr_value;
    const oneQual: List = list_make1_impl(T_List, list_make_ptr_cell(predQual));
    if (!predicate_implied_by(oneQual, indexQuals, false)) {
      predExtraQuals = list_concat(predExtraQuals, oneQual);
    }
  }
  return list_concat(predExtraQuals, indexQuals);
}

/**
 * Estimate correlation of btree index's first column.
 *
 * If we can get an estimate of the first column's ordering correlation C
 * from pg_statistic, estimate the index correlation as C for a single-column
 * index, or C * 0.75 for multiple columns.  The idea here is that multiple
 * columns dilute the importance of the first column's ordering, but don't
 * negate it entirely.
 *
 * We already filled in the stats tuple for *vardata when called.
 */
export function btcost_correlation(index: IndexOptInfo, vardata: VariableStatData): number {
  let sortop: Oid = 0;
  let indexCorrelation: number = 0;
  sortop = get_opfamily_member(index.opfamily[0], index.opcintype[0], index.opcintype[0], BTLessStrategyNumber);
  const sslot = new AttStatsSlot();
  if (sortop !== 0 && get_attstatsslot(sslot, vardata.statsTuple, STATISTIC_KIND_CORRELATION, sortop, ATTSTATSSLOT_NUMBERS)) {
    let varCorrelation: number = 0;
    varCorrelation = sslot.numbers[0];
    if (index.reverse_sort[0]) {
      varCorrelation = -varCorrelation;
    }
    if (index.nkeycolumns > 1) {
      indexCorrelation = varCorrelation * 0.75;
    } else {
      indexCorrelation = varCorrelation;
    }
    free_attstatsslot(sslot);
  }
  return indexCorrelation;
}

export function btcostestimate(root: PlannerInfo, path: IndexPath, loop_count: number, indexStartupCost: Arr<Cost>, indexTotalCost: Arr<Cost>, indexSelectivity: Arr<Selectivity>, indexCorrelation: Arr<number>, indexPages: Arr<number>): void {
  const index: IndexOptInfo = path.indexinfo;
  let numIndexTuples: number = 0;
  let descentCost: Cost = 0;
  let indexBoundQuals: List = null;
  let indexSkipQuals: List = null;
  let indexcol: number = 0;
  let eqQualHere: boolean = false;
  let found_row_compare: boolean = false;
  let found_array: boolean = false;
  let found_is_null_op: boolean = false;
  let have_correlation: boolean = false;
  let num_sa_scans: number = 0;
  let correlation: number = 0;
  let lc: ListCell = null;
  // For a btree scan, only leading '=' quals plus inequality quals for the
  // immediately next attribute contribute to index selectivity (these are
  // the "boundary quals" that determine the starting and stopping points of
  // the index scan).  Additional quals can suppress visits to the heap, so
  // it's OK to count them in indexSelectivity, but they should not count
  // for estimating numIndexTuples.  So we must examine the given indexquals
  // to find out which ones count as boundary quals.  We rely on the
  // knowledge that they are given in index column order.  Note that nbtree
  // preprocessing can add skip arrays that act as leading '=' quals in the
  // absence of ordinary input '=' quals, so in practice _most_ input quals
  // are able to act as index bound quals (which we take into account here).
  //
  // For a RowCompareExpr, we consider only the first column, just as
  // rowcomparesel() does.
  //
  // If there's a SAOP or skip array in the quals, we'll actually perform up
  // to N index descents (not just one), but the underlying array key's
  // operator can be considered to act the same as it normally does.
  indexBoundQuals = null;
  indexSkipQuals = null;
  indexcol = 0;
  eqQualHere = false;
  found_row_compare = false;
  found_array = false;
  found_is_null_op = false;
  num_sa_scans = 1;
  const vardata = new VariableStatData();
  for (let lc__state = { l: path.indexclauses, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const iclause: IndexClause = lc.ptr_value;
    let lc2: ListCell = null;
    if (indexcol < iclause.indexcol) {
      const num_sa_scans_prev_cols: number = num_sa_scans;
      // Beginning of a new column's quals.
      //
      // Skip scans use skip arrays, which are ScalarArrayOp style
      // arrays that generate their elements procedurally and on demand.
      // Given a multi-column index on "(a, b)", and an SQL WHERE clause
      // "WHERE b = 42", a skip scan will effectively use an indexqual
      // "WHERE a = ANY('{every col a value}') AND b = 42".  (Obviously,
      // the array on "a" must also return "IS NULL" matches, since our
      // WHERE clause used no strict operator on "a").
      //
      // Here we consider how nbtree will backfill skip arrays for any
      // index columns that lacked an '=' qual.  This maintains our
      // num_sa_scans estimate, and determines if this new column (the
      // "iclause->indexcol" column, not the prior "indexcol" column)
      // can have its RestrictInfos/quals added to indexBoundQuals.
      //
      // We'll need to handle columns that have inequality quals, where
      // the skip array generates values from a range constrained by the
      // quals (not every possible value).  We've been maintaining
      // indexSkipQuals to help with this; it will now contain all of
      // the prior column's quals (that is, indexcol's quals) when they
      // might be used for this.
      if (found_row_compare) {
        // Skip arrays can't be added after a RowCompare input qual
        // due to limitations in nbtree
        break;
      }
      if (eqQualHere) {
        // Don't need to add a skip array for an indexcol that already
        // has an '=' qual/equality constraint
        indexcol++;
        indexSkipQuals = null;
      }
      eqQualHere = false;
      while (indexcol < iclause.indexcol) {
        let ndistinct: number = 0;
        const isdefault = [true];
        found_array = true;
        // A skipped attribute's ndistinct forms the basis of our
        // estimate of the total number of "array elements" used by
        // its skip array at runtime.  Look that up first.
        examine_indexcol_variable(root, index, indexcol, vardata);
        ndistinct = get_variable_numdistinct(vardata, isdefault);
        if (indexcol === 0) {
          // Get an estimate of the leading column's correlation in
          // passing (avoids rereading variable stats below)
          if (vardata.statsTuple !== null) {
            correlation = btcost_correlation(index, vardata);
          }
          have_correlation = true;
        }
        if (vardata.statsTuple !== null) {
          vardata.freefunc(vardata.statsTuple);
        }
        // If ndistinct is a default estimate, conservatively assume
        // that no skipping will happen at runtime
        if (isdefault[0]) {
          num_sa_scans = num_sa_scans_prev_cols;
          break;
          // done building indexBoundQuals
        }
        // Apply indexcol's indexSkipQuals selectivity to ndistinct
        if (indexSkipQuals !== null) {
          let partialSkipQuals: List = null;
          let ndistinctfrac: Selectivity = 0;
          // If the index is partial, AND the index predicate with
          // the index-bound quals to produce a more accurate idea
          // of the number of distinct values for prior indexcol
          partialSkipQuals = add_predicate_to_index_quals(index, indexSkipQuals);
          ndistinctfrac = clauselist_selectivity(root, partialSkipQuals, index.rel.relid | 0, JOIN_INNER, null);
          // If ndistinctfrac is selective (on its own), the scan is
          // unlikely to benefit from repositioning itself using
          // later quals.  Do not allow iclause->indexcol's quals to
          // be added to indexBoundQuals (it would increase descent
          // costs, without lowering numIndexTuples costs by much).
          if (ndistinctfrac < DEFAULT_RANGE_INEQ_SEL) {
            num_sa_scans = num_sa_scans_prev_cols;
            break;
            // done building indexBoundQuals
          }
          // Adjust ndistinct downward
          ndistinct = rint(ndistinct * ndistinctfrac);
          ndistinct = ndistinct > 1 ? ndistinct : 1;
        }
        // When there's no inequality quals, account for the need to
        // find an initial value by counting -inf/+inf as a value.
        //
        // We don't charge anything extra for possible next/prior key
        // index probes, which are sometimes used to find the next
        // valid skip array element (ahead of using the located
        // element value to relocate the scan to the next position
        // that might contain matching tuples).  It seems hard to do
        // better here.  Use of the skip support infrastructure often
        // avoids most next/prior key probes.  But even when it can't,
        // there's a decent chance that most individual next/prior key
        // probes will locate a leaf page whose key space overlaps all
        // of the scan's keys (even the lower-order keys) -- which
        // also avoids the need for a separate, extra index descent.
        // Note also that these probes are much cheaper than non-probe
        // primitive index scans: they're reliably very selective.
        if (indexSkipQuals === null) {
          ndistinct += 1;
        }
        // Update num_sa_scans estimate by multiplying by ndistinct.
        //
        // We make the pessimistic assumption that there is no
        // naturally occurring cross-column correlation.  This is
        // often wrong, but it seems best to err on the side of not
        // expecting skipping to be helpful...
        num_sa_scans *= ndistinct;
        // ...but back out of adding this latest group of 1 or more
        // skip arrays when num_sa_scans exceeds the total number of
        // index pages (revert to num_sa_scans from before indexcol).
        // This causes a sharp discontinuity in cost (as a function of
        // the indexcol's ndistinct), but that is representative of
        // actual runtime costs.
        //
        // Note that skipping is helpful when each primitive index
        // scan only manages to skip over 1 or 2 irrelevant leaf pages
        // on average.  Skip arrays bring savings in CPU costs due to
        // the scan not needing to evaluate indexquals against every
        // tuple, which can greatly exceed any savings in I/O costs.
        // This test is a test of whether num_sa_scans implies that
        // we're past the point where the ability to skip ceases to
        // lower the scan's costs (even qual evaluation CPU costs).
        if (index.pages < num_sa_scans) {
          num_sa_scans = num_sa_scans_prev_cols;
          break;
          // done building indexBoundQuals
        }
        indexcol++;
        indexSkipQuals = null;
      }
      // Finished considering the need to add skip arrays to bridge an
      // initial eqQualHere gap between the old and new index columns
      // (or there was no initial eqQualHere gap in the first place).
      //
      // If an initial gap could not be bridged, then new column's quals
      // (i.e. iclause->indexcol's quals) won't go into indexBoundQuals,
      // and so won't affect our final numIndexTuples estimate.
      if (indexcol !== iclause.indexcol) {
        break;
      }
      // done building indexBoundQuals
    }
    // Examine each indexqual associated with this index clause
    for (let lc2__state = { l: iclause.indexquals, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const rinfo: RestrictInfo = lc2.ptr_value;
      const clause: Expr = rinfo.clause;
      let clause_op: Oid = InvalidOid;
      let op_strategy: number = 0;
      if ((clause as any as Node).type === T_OpExpr) {
        const op: OpExpr = clause as any as OpExpr;
        clause_op = op.opno;
      } else if ((clause as any as Node).type === T_RowCompareExpr) {
        const rc: RowCompareExpr = clause as any as RowCompareExpr;
        clause_op = list_nth_cell(rc.opnos, 0).oid_value;
        found_row_compare = true;
      } else if ((clause as any as Node).type === T_ScalarArrayOpExpr) {
        const saop: ScalarArrayOpExpr = clause as any as ScalarArrayOpExpr;
        const other_operand: Node = list_nth_cell(saop.args, 1).ptr_value;
        const alength: number = estimate_array_length(root, other_operand);
        clause_op = saop.opno;
        found_array = true;
        // estimate SA descents by indexBoundQuals only
        if (alength > 1) {
          num_sa_scans *= alength;
        }
      } else if ((clause as any as Node).type === T_NullTest) {
        const nt: NullTest = clause as any as NullTest;
        if (nt.nulltesttype === IS_NULL) {
          found_is_null_op = true;
          // IS NULL is like = for selectivity/skip scan purposes
          eqQualHere = true;
        }
      } else {
        throw elog(21, $c, 8011, 'btcostestimate')("unsupported indexqual type: %d", (clause as any as Node).type | 0);
      }
      // check for equality operator
      if (clause_op !== 0) {
        op_strategy = get_op_opfamily_strategy(clause_op, index.opfamily[indexcol]); // not a member of opfamily??
        if (op_strategy === BTEqualStrategyNumber) {
          eqQualHere = true;
        }
      }
      indexBoundQuals = lappend(indexBoundQuals, rinfo);
      // We apply inequality selectivities to estimate index descent
      // costs with scans that use skip arrays.  Save this indexcol's
      // RestrictInfos if it looks like they'll be needed for that.
      if (!eqQualHere && !found_row_compare && indexcol < index.nkeycolumns - 1) {
        indexSkipQuals = lappend(indexSkipQuals, rinfo);
      }
    }
  }
  // If index is unique and we found an '=' clause for each column, we can
  // just assume numIndexTuples = 1 and skip the expensive
  // clauselist_selectivity calculations.  However, an array or NullTest
  // always invalidates that theory (even when eqQualHere has been set).
  if (index.unique && indexcol === index.nkeycolumns - 1 && eqQualHere && !found_array && !found_is_null_op) {
    numIndexTuples = 1;
  } else {
    let selectivityQuals: List = null;
    let btreeSelectivity: Selectivity = 0;
    // If the index is partial, AND the index predicate with the
    // index-bound quals to produce a more accurate idea of the number of
    // rows covered by the bound conditions.
    selectivityQuals = add_predicate_to_index_quals(index, indexBoundQuals);
    btreeSelectivity = clauselist_selectivity(root, selectivityQuals, index.rel.relid | 0, JOIN_INNER, null);
    numIndexTuples = btreeSelectivity * index.rel.tuples;
    // btree automatically combines individual array element primitive
    // index scans whenever the tuples covered by the next set of array
    // keys are close to tuples covered by the current set.  That puts a
    // natural ceiling on the worst case number of descents -- there
    // cannot possibly be more than one descent per leaf page scanned.
    //
    // Clamp the number of descents to at most 1/3 the number of index
    // pages.  This avoids implausibly high estimates with low selectivity
    // paths, where scans usually require only one or two descents.  This
    // is most likely to help when there are several SAOP clauses, where
    // naively accepting the total number of distinct combinations of
    // array elements as the number of descents would frequently lead to
    // wild overestimates.
    //
    // We somewhat arbitrarily don't just make the cutoff the total number
    // of leaf pages (we make it 1/3 the total number of pages instead) to
    // give the btree code credit for its ability to continue on the leaf
    // level with low selectivity scans.
    //
    // Note: num_sa_scans includes both ScalarArrayOp array elements and
    // skip array elements whose qual affects our numIndexTuples estimate.
    num_sa_scans = num_sa_scans < ceil(index.pages * 0.3333333) ? num_sa_scans : ceil(index.pages * 0.3333333);
    num_sa_scans = num_sa_scans > 1 ? num_sa_scans : 1;
    // As in genericcostestimate(), we have to adjust for any array quals
    // included in indexBoundQuals, and then round to integer.
    //
    // It is tempting to make genericcostestimate behave as if array
    // clauses work in almost the same way as scalar operators during
    // btree scans, making the top-level scan look like a continuous scan
    // (as opposed to num_sa_scans-many primitive index scans).  After
    // all, btree scans mostly work like that at runtime.  However, such a
    // scheme would badly bias genericcostestimate's simplistic approach
    // to calculating numIndexPages through prorating.
    //
    // Stick with the approach taken by non-native SAOP scans for now.
    // genericcostestimate will use the Mackert-Lohman formula to
    // compensate for repeat page fetches, even though that definitely
    // won't happen during btree scans (not for leaf pages, at least).
    // We're usually very pessimistic about the number of primitive index
    // scans that will be required, but it's not clear how to do better.
    numIndexTuples = rint(numIndexTuples / num_sa_scans);
  }
  const costs = new GenericCosts();
  // Now do generic index cost estimation.
  //
  // While we expended effort to make realistic estimates of numIndexTuples
  // and num_sa_scans, we are content to count only the btree metapage as
  // non-leaf.  btree fanout is typically high enough that upper pages are
  // few relative to leaf pages, so accounting for them would move the
  // estimates at most a percent or two.  Given the uncertainty in just how
  // many upper pages exist in a particular index, we'll skip trying to
  // handle that.
  costs.numIndexTuples = numIndexTuples;
  costs.num_sa_scans = num_sa_scans;
  costs.numNonLeafPages = 1;
  genericcostestimate(root, path, loop_count, costs);
  // Add a CPU-cost component to represent the costs of initial btree
  // descent.  We don't charge any I/O cost for touching upper btree levels,
  // since they tend to stay in cache, but we still have to do about log2(N)
  // comparisons to descend a btree of N leaf tuples.  We charge one
  // cpu_operator_cost per comparison.
  //
  // If there are SAOP or skip array keys, charge this once per estimated
  // index descent.  The ones after the first one are not startup cost so
  // far as the overall plan goes, so just add them to "total" cost.
  if (index.tuples > 1) {
    // avoid computing log(0)
    descentCost = ceil(log(index.tuples) / log(2)) * cpu_operator_cost;
    costs.indexStartupCost += descentCost;
    costs.indexTotalCost += costs.num_sa_scans * descentCost;
  }
  // Even though we're not charging I/O cost for touching upper btree pages,
  // it's still reasonable to charge some CPU cost per page descended
  // through.  Moreover, if we had no such charge at all, bloated indexes
  // would appear to have the same search cost as unbloated ones, at least
  // in cases where only a single leaf page is expected to be visited.  This
  // cost is somewhat arbitrarily set at 50x cpu_operator_cost per page
  // touched.  The number of such pages is btree tree height plus one (ie,
  // we charge for the leaf page too).  As above, charge once per estimated
  // SAOP/skip array descent.
  descentCost = (index.tree_height + 1) * DEFAULT_PAGE_CPU_MULTIPLIER * cpu_operator_cost;
  costs.indexStartupCost += descentCost;
  costs.indexTotalCost += costs.num_sa_scans * descentCost;
  if (!have_correlation) {
    examine_indexcol_variable(root, index, 0, vardata);
    if (vardata.statsTuple !== null) {
      costs.indexCorrelation = btcost_correlation(index, vardata);
    }
    if (vardata.statsTuple !== null) {
      vardata.freefunc(vardata.statsTuple);
    }
  } else {
    // btcost_correlation already called earlier on
    costs.indexCorrelation = correlation;
  }
  indexStartupCost[0] = costs.indexStartupCost;
  indexTotalCost[0] = costs.indexTotalCost;
  indexSelectivity[0] = costs.indexSelectivity;
  indexCorrelation[0] = costs.indexCorrelation;
  indexPages[0] = costs.numIndexPages;
}

export function hashcostestimate(root: PlannerInfo, path: IndexPath, loop_count: number, indexStartupCost: Arr<Cost>, indexTotalCost: Arr<Cost>, indexSelectivity: Arr<Selectivity>, indexCorrelation: Arr<number>, indexPages: Arr<number>): void {
  const costs = new GenericCosts();
  // As in btcostestimate, count only the metapage as non-leaf
  costs.numNonLeafPages = 1;
  genericcostestimate(root, path, loop_count, costs);
  // A hash index has no descent costs as such, since the index AM can go
  // directly to the target bucket after computing the hash value.  There
  // are a couple of other hash-specific costs that we could conceivably add
  // here, though:
  //
  // Ideally we'd charge spc_random_page_cost for each page in the target
  // bucket, not just the numIndexPages pages that genericcostestimate
  // thought we'd visit.  However in most cases we don't know which bucket
  // that will be.  There's no point in considering the average bucket size
  // because the hash AM makes sure that's always one page.
  //
  // Likewise, we could consider charging some CPU for each index tuple in
  // the bucket, if we knew how many there were.  But the per-tuple cost is
  // just a hash value comparison, not a general datatype-dependent
  // comparison, so any such charge ought to be quite a bit less than
  // cpu_operator_cost; which makes it probably not worth worrying about.
  //
  // A bigger issue is that chance hash-value collisions will result in
  // wasted probes into the heap.  We don't currently attempt to model this
  // cost on the grounds that it's rare, but maybe it's not rare enough.
  // (Any fix for this ought to consider the generic lossy-operator problem,
  // though; it's not entirely hash-specific.)
  indexStartupCost[0] = costs.indexStartupCost;
  indexTotalCost[0] = costs.indexTotalCost;
  indexSelectivity[0] = costs.indexSelectivity;
  indexCorrelation[0] = costs.indexCorrelation;
  indexPages[0] = costs.numIndexPages;
}

export function gistcostestimate(root: PlannerInfo, path: IndexPath, loop_count: number, indexStartupCost: Arr<Cost>, indexTotalCost: Arr<Cost>, indexSelectivity: Arr<Selectivity>, indexCorrelation: Arr<number>, indexPages: Arr<number>): void {
  const index: IndexOptInfo = path.indexinfo;
  let descentCost: Cost = 0;
  const costs = new GenericCosts();
  // GiST has no metapage, so we treat all pages as leaf pages
  genericcostestimate(root, path, loop_count, costs);
  // We model index descent costs similarly to those for btree, but to do
  // that we first need an idea of the tree height.  We somewhat arbitrarily
  // assume that the fanout is 100, meaning the tree height is at most
  // log100(index->pages).
  //
  // Although this computation isn't really expensive enough to require
  // caching, we might as well use index->tree_height to cache it.
  if (index.tree_height < 0) {
    // unknown?
    if (index.pages > 1) {
      // avoid computing log(0)
      index.tree_height = Math.trunc(log(index.pages) / log(100));
    } else {
      index.tree_height = 0;
    }
  }
  // Add a CPU-cost component to represent the costs of initial descent. We
  // just use log(N) here not log2(N) since the branching factor isn't
  // necessarily two anyway.  As for btree, charge once per SA scan.
  if (index.tuples > 1) {
    // avoid computing log(0)
    descentCost = ceil(log(index.tuples)) * cpu_operator_cost;
    costs.indexStartupCost += descentCost;
    costs.indexTotalCost += costs.num_sa_scans * descentCost;
  }
  // Likewise add a per-page charge, calculated the same as for btrees.
  descentCost = (index.tree_height + 1) * DEFAULT_PAGE_CPU_MULTIPLIER * cpu_operator_cost;
  costs.indexStartupCost += descentCost;
  costs.indexTotalCost += costs.num_sa_scans * descentCost;
  indexStartupCost[0] = costs.indexStartupCost;
  indexTotalCost[0] = costs.indexTotalCost;
  indexSelectivity[0] = costs.indexSelectivity;
  indexCorrelation[0] = costs.indexCorrelation;
  indexPages[0] = costs.numIndexPages;
}

export function spgcostestimate(root: PlannerInfo, path: IndexPath, loop_count: number, indexStartupCost: Arr<Cost>, indexTotalCost: Arr<Cost>, indexSelectivity: Arr<Selectivity>, indexCorrelation: Arr<number>, indexPages: Arr<number>): void {
  const index: IndexOptInfo = path.indexinfo;
  let descentCost: Cost = 0;
  const costs = new GenericCosts();
  // As in btcostestimate, count only the metapage as non-leaf
  costs.numNonLeafPages = 1;
  genericcostestimate(root, path, loop_count, costs);
  // We model index descent costs similarly to those for btree, but to do
  // that we first need an idea of the tree height.  We somewhat arbitrarily
  // assume that the fanout is 100, meaning the tree height is at most
  // log100(index->pages).
  //
  // Although this computation isn't really expensive enough to require
  // caching, we might as well use index->tree_height to cache it.
  if (index.tree_height < 0) {
    // unknown?
    if (index.pages > 1) {
      // avoid computing log(0)
      index.tree_height = Math.trunc(log(index.pages) / log(100));
    } else {
      index.tree_height = 0;
    }
  }
  // Add a CPU-cost component to represent the costs of initial descent. We
  // just use log(N) here not log2(N) since the branching factor isn't
  // necessarily two anyway.  As for btree, charge once per SA scan.
  if (index.tuples > 1) {
    // avoid computing log(0)
    descentCost = ceil(log(index.tuples)) * cpu_operator_cost;
    costs.indexStartupCost += descentCost;
    costs.indexTotalCost += costs.num_sa_scans * descentCost;
  }
  // Likewise add a per-page charge, calculated the same as for btrees.
  descentCost = (index.tree_height + 1) * DEFAULT_PAGE_CPU_MULTIPLIER * cpu_operator_cost;
  costs.indexStartupCost += descentCost;
  costs.indexTotalCost += costs.num_sa_scans * descentCost;
  indexStartupCost[0] = costs.indexStartupCost;
  indexTotalCost[0] = costs.indexTotalCost;
  indexSelectivity[0] = costs.indexSelectivity;
  indexCorrelation[0] = costs.indexCorrelation;
  indexPages[0] = costs.numIndexPages;
}

// Support routines for gincostestimate

/**
 * Estimate the number of index terms that need to be searched for while
 * testing the given GIN query, and increment the counts in *counts
 * appropriately.  If the query is unsatisfiable, return false.
 */
export function gincost_pattern(index: IndexOptInfo, indexcol: number, clause_op: Oid, query: Datum, counts: GinQualCounts): boolean {
  let extractProcOid: Oid = 0;
  let collation: Oid = 0;
  const strategy_op = [0];
  const lefttype = [0];
  const righttype = [0];
  const nentries = [0];
  const partial_matches = [null] as Arr<Arr<boolean>>;
  const extra_data = [null] as Arr<Arr<any>>;
  const nullFlags = [null] as Arr<Arr<boolean>>;
  const searchMode = [GIN_SEARCH_MODE_DEFAULT];
  let i: number = 0;
  // Get the operator's strategy number and declared input data types within
  // the index opfamily.  (We don't need the latter, but we use
  // get_op_opfamily_properties because it will throw error if it fails to
  // find a matching pg_amop entry.)
  get_op_opfamily_properties(clause_op, index.opfamily[indexcol], false, strategy_op, lefttype, righttype);
  // GIN always uses the "default" support functions, which are those with
  // lefttype == righttype == the opclass' opcintype (see
  // IndexSupportInitialize in relcache.c).
  extractProcOid = get_opfamily_proc(index.opfamily[indexcol], index.opcintype[indexcol], index.opcintype[indexcol], GIN_EXTRACTQUERY_PROC);
  if (extractProcOid === 0) {
    // should not happen; throw same error as index_getprocinfo
    throw elog(21, $c, 8407, 'gincost_pattern')("missing support function %d for attribute %d of index \"%s\"", 3, indexcol + 1, get_rel_name(index.indexoid));
  }
  // Choose collation to pass to extractProc (should match initGinState).
  if (index.indexcollations[indexcol] !== 0) {
    collation = index.indexcollations[indexcol];
  } else {
    collation = DEFAULT_COLLATION_OID;
  }
  const flinfo = new FmgrInfo();
  fmgr_info(extractProcOid, flinfo);
  set_fn_opclass_options(flinfo, index.opclassoptions[indexcol]);
  FunctionCall7Coll(flinfo, collation, query, nentries ?? 0, UInt16GetDatum(strategy_op[0] & 0xffff), partial_matches ?? 0, extra_data ?? 0, nullFlags ?? 0, searchMode ?? 0);
  if (nentries[0] <= 0 && searchMode[0] === GIN_SEARCH_MODE_DEFAULT) {
    // No match is possible
    return false;
  }
  for (i = 0; i < nentries[0]; i++) {
    // For partial match we haven't any information to estimate number of
    // matched entries in index, so, we just estimate it as 100
    if (partial_matches[0] !== null && partial_matches[0][i]) {
      counts.partialEntries += 100;
    } else {
      counts.exactEntries++;
    }
    counts.searchEntries++;
  }
  if (searchMode[0] === GIN_SEARCH_MODE_DEFAULT) {
    counts.attHasNormalScan[indexcol] = true;
  } else if (searchMode[0] === GIN_SEARCH_MODE_INCLUDE_EMPTY) {
    // Treat "include empty" like an exact-match item
    counts.attHasNormalScan[indexcol] = true;
    counts.exactEntries++;
    counts.searchEntries++;
  } else {
    // It's GIN_SEARCH_MODE_ALL
    counts.attHasFullScan[indexcol] = true;
  }
  return true;
}

/**
 * Estimate the number of index terms that need to be searched for while
 * testing the given GIN index clause, and increment the counts in *counts
 * appropriately.  If the query is unsatisfiable, return false.
 */
export function gincost_opexpr(root: PlannerInfo, index: IndexOptInfo, indexcol: number, clause: OpExpr, counts: GinQualCounts): boolean {
  const clause_op: Oid = clause.opno;
  let operand: Node = list_nth_cell(clause.args, 1).ptr_value;
  // aggressively reduce to a constant, and look through relabeling
  operand = estimate_expression_value(root, operand);
  if (operand.type === T_RelabelType) {
    operand = (operand as any as RelabelType).arg as any as Node;
  }
  // It's impossible to call extractQuery method for unknown operand. So
  // unless operand is a Const we can't do much; just assume there will be
  // one ordinary search entry from the operand at runtime.
  if (operand.type !== T_Const) {
    counts.exactEntries++;
    counts.searchEntries++;
    return true;
  }
  // If Const is null, there can be no matches
  if ((operand as any as Const).constisnull) {
    return false;
  }
  // Otherwise, apply extractQuery and get the actual term counts
  return gincost_pattern(index, indexcol, clause_op, (operand as any as Const).constvalue, counts);
}

/**
 * Estimate the number of index terms that need to be searched for while
 * testing the given GIN index clause, and increment the counts in *counts
 * appropriately.  If the query is unsatisfiable, return false.
 *
 * A ScalarArrayOpExpr will give rise to N separate indexscans at runtime,
 * each of which involves one value from the RHS array, plus all the
 * non-array quals (if any).  To model this, we average the counts across
 * the RHS elements, and add the averages to the counts in *counts (which
 * correspond to per-indexscan costs).  We also multiply counts->arrayScans
 * by N, causing gincostestimate to scale up its estimates accordingly.
 */
export function gincost_scalararrayopexpr(root: PlannerInfo, index: IndexOptInfo, indexcol: number, clause: ScalarArrayOpExpr, numIndexEntries: number, counts: GinQualCounts): boolean {
  const clause_op: Oid = clause.opno;
  let rightop: Node = list_nth_cell(clause.args, 1).ptr_value;
  let arrayval: ArrayType = null;
  const elmlen = [0];
  const elmbyval = [false];
  const elmalign = byteBox(0);
  const numElems = [0];
  const elemValues = [null] as Arr<Arr<Datum>>;
  const elemNulls = [null] as Arr<Arr<boolean>>;
  let numPossible: number = 0;
  let i: number = 0;
  // aggressively reduce to a constant, and look through relabeling
  rightop = estimate_expression_value(root, rightop);
  if (rightop.type === T_RelabelType) {
    rightop = (rightop as any as RelabelType).arg as any as Node;
  }
  // It's impossible to call extractQuery method for unknown operand. So
  // unless operand is a Const we can't do much; just assume there will be
  // one ordinary search entry from each array entry at runtime, and fall
  // back on a probably-bad estimate of the number of array entries.
  if (rightop.type !== T_Const) {
    counts.exactEntries++;
    counts.searchEntries++;
    counts.arrayScans *= estimate_array_length(root, rightop);
    return true;
  }
  // If Const is null, there can be no matches
  if ((rightop as any as Const).constisnull) {
    return false;
  }
  // Otherwise, extract the array elements and iterate over them
  arrayval = ArrayType.of(pg_detoast_datum(DatumGetPointer((rightop as any as Const).constvalue)));
  get_typlenbyvalalign(arrayval.elemtype, elmlen, elmbyval, elmalign);
  deconstruct_array(arrayval, arrayval.elemtype, elmlen[0], elmbyval[0], elmalign.$m.i8[elmalign.$o], elemValues, elemNulls, numElems);
  const arraycounts = new GinQualCounts();
  for (i = 0; i < numElems[0]; i++) {
    // NULL can't match anything, so ignore, as the executor will
    if (elemNulls[0][i]) {
      continue;
    }
    const elemcounts = new GinQualCounts();
    // Otherwise, apply extractQuery and get the actual term counts
    if (gincost_pattern(index, indexcol, clause_op, elemValues[0][i], elemcounts)) {
      // We ignore array elements that are unsatisfiable patterns
      numPossible++;
      if (elemcounts.attHasFullScan[indexcol] && !elemcounts.attHasNormalScan[indexcol]) {
        // Full index scan will be required.  We treat this as if
        // every key in the index had been listed in the query; is
        // that reasonable?
        elemcounts.partialEntries = 0;
        elemcounts.exactEntries = numIndexEntries;
        elemcounts.searchEntries = numIndexEntries;
      }
      arraycounts.partialEntries += elemcounts.partialEntries;
      arraycounts.exactEntries += elemcounts.exactEntries;
      arraycounts.searchEntries += elemcounts.searchEntries;
    }
  }
  if (numPossible === 0) {
    // No satisfiable patterns in the array
    return false;
  }
  // Now add the averages to the global counts.  This will give us an
  // estimate of the average number of terms searched for in each indexscan,
  // including contributions from both array and non-array quals.
  counts.partialEntries += arraycounts.partialEntries / numPossible;
  counts.exactEntries += arraycounts.exactEntries / numPossible;
  counts.searchEntries += arraycounts.searchEntries / numPossible;
  counts.arrayScans *= numPossible;
  return true;
}

/** GIN has search behavior completely different from other index types */
export function gincostestimate(root: PlannerInfo, path: IndexPath, loop_count: number, indexStartupCost: Arr<Cost>, indexTotalCost: Arr<Cost>, indexSelectivity: Arr<Selectivity>, indexCorrelation: Arr<number>, indexPages: Arr<number>): void {
  const index: IndexOptInfo = path.indexinfo;
  const indexQuals: List = get_quals_from_indexclauses(path.indexclauses);
  let selectivityQuals: List = null;
  let numPages: number = index.pages;
  const numTuples: number = index.tuples;
  let numEntryPages: number = 0;
  let numDataPages: number = 0;
  let numPendingPages: number = 0;
  let numEntries: number = 0;
  let matchPossible: boolean = false;
  let fullIndexScan: boolean = false;
  let partialScale: number = 0;
  let entryPagesFetched: number = 0;
  let dataPagesFetched: number = 0;
  let dataPagesFetchedBySel: number = 0;
  let qual_op_cost: number = 0;
  let qual_arg_cost: number = 0;
  const spc_random_page_cost = [0];
  let outer_scans: number = 0;
  let descentCost: Cost = 0;
  let indexRel: RelationData = null;
  let lc: ListCell = null;
  let i: number = 0;
  const ginStats = new GinStatsData();
  // Obtain statistical information from the meta page, if possible.  Else
  // set ginStats to zeroes, and we'll cope below.
  if (!index.hypothetical) {
    // Lock should have already been obtained in plancat.c
    indexRel = index_open(index.indexoid, NoLock);
    ginGetStats(indexRel, ginStats);
    index_close(indexRel, NoLock);
  } else {
    ginStats.$zero();
  }
  // Assuming we got valid (nonzero) stats at all, nPendingPages can be
  // trusted, but the other fields are data as of the last VACUUM.  We can
  // scale them up to account for growth since then, but that method only
  // goes so far; in the worst case, the stats might be for a completely
  // empty index, and scaling them will produce pretty bogus numbers.
  // Somewhat arbitrarily, set the cutoff for doing scaling at 4X growth; if
  // it's grown more than that, fall back to estimating things only from the
  // assumed-accurate index size.  But we'll trust nPendingPages in any case
  // so long as it's not clearly insane, ie, more than the index size.
  if (ginStats.nPendingPages < numPages) {
    numPendingPages = ginStats.nPendingPages;
  } else {
    numPendingPages = 0;
  }
  if (numPages > 0 && ginStats.nTotalPages <= numPages && ginStats.nTotalPages > numPages / 4 && ginStats.nEntryPages > 0 && ginStats.nEntries > 0n) {
    // OK, the stats seem close enough to sane to be trusted.  But we
    // still need to scale them by the ratio numPages / nTotalPages to
    // account for growth since the last VACUUM.
    const scale: number = numPages / ginStats.nTotalPages;
    numEntryPages = ceil(ginStats.nEntryPages * scale);
    numDataPages = ceil(ginStats.nDataPages * scale);
    numEntries = ceil(Number(ginStats.nEntries) * scale);
    // ensure we didn't round up too much
    numEntryPages = numEntryPages < numPages - numPendingPages ? numEntryPages : numPages - numPendingPages;
    numDataPages = numDataPages < numPages - numPendingPages - numEntryPages ? numDataPages : numPages - numPendingPages - numEntryPages;
  } else {
    // We might get here because it's a hypothetical index, or an index
    // created pre-9.1 and never vacuumed since upgrading (in which case
    // its stats would read as zeroes), or just because it's grown too
    // much since the last VACUUM for us to put our faith in scaling.
    //
    // Invent some plausible internal statistics based on the index page
    // count (and clamp that to at least 10 pages, just in case).  We
    // estimate that 90% of the index is entry pages, and the rest is data
    // pages.  Estimate 100 entries per entry page; this is rather bogus
    // since it'll depend on the size of the keys, but it's more robust
    // than trying to predict the number of entries per heap tuple.
    numPages = numPages > 10 ? numPages : 10;
    numEntryPages = floor((numPages - numPendingPages) * 0.9);
    numDataPages = numPages - numPendingPages - numEntryPages;
    numEntries = floor(numEntryPages * 100);
  }
  // In an empty index, numEntries could be zero.  Avoid divide-by-zero
  if (numEntries < 1) {
    numEntries = 1;
  }
  // If the index is partial, AND the index predicate with the index-bound
  // quals to produce a more accurate idea of the number of rows covered by
  // the bound conditions.
  selectivityQuals = add_predicate_to_index_quals(index, indexQuals);
  // Estimate the fraction of main-table tuples that will be visited
  indexSelectivity[0] = clauselist_selectivity(root, selectivityQuals, index.rel.relid | 0, JOIN_INNER, null);
  // fetch estimated page cost for tablespace containing index
  get_tablespace_page_costs(index.reltablespace, spc_random_page_cost, null);
  // Generic assumption about index correlation: there isn't any.
  indexCorrelation[0] = 0;
  const counts = new GinQualCounts();
  // Examine quals to estimate number of search entries & partial matches
  counts.arrayScans = 1;
  matchPossible = true;
  for (let lc__state = { l: path.indexclauses, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const iclause: IndexClause = lc.ptr_value;
    let lc2: ListCell = null;
    for (let lc2__state = { l: iclause.indexquals, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const rinfo: RestrictInfo = lc2.ptr_value;
      const clause: Expr = rinfo.clause;
      if ((clause as any as Node).type === T_OpExpr) {
        matchPossible = gincost_opexpr(root, index, iclause.indexcol, clause as any as OpExpr, counts);
        if (!matchPossible) {
          break;
        }
      } else if ((clause as any as Node).type === T_ScalarArrayOpExpr) {
        matchPossible = gincost_scalararrayopexpr(root, index, iclause.indexcol, clause as any as ScalarArrayOpExpr, numEntries, counts);
        if (!matchPossible) {
          break;
        }
      } else {
        // shouldn't be anything else for a GIN index
        throw elog(21, $c, 8817, 'gincostestimate')("unsupported GIN indexqual type: %d", (clause as any as Node).type | 0);
      }
    }
  }
  // Fall out if there were any provably-unsatisfiable quals
  if (!matchPossible) {
    indexStartupCost[0] = 0;
    indexTotalCost[0] = 0;
    indexSelectivity[0] = 0;
    return;
  }
  // If attribute has a full scan and at the same time doesn't have normal
  // scan, then we'll have to scan all non-null entries of that attribute.
  // Currently, we don't have per-attribute statistics for GIN.  Thus, we
  // must assume the whole GIN index has to be scanned in this case.
  fullIndexScan = false;
  for (i = 0; i < index.nkeycolumns; i++) {
    if (counts.attHasFullScan[i] && !counts.attHasNormalScan[i]) {
      fullIndexScan = true;
      break;
    }
  }
  if (fullIndexScan || indexQuals === null) {
    // Full index scan will be required.  We treat this as if every key in
    // the index had been listed in the query; is that reasonable?
    counts.partialEntries = 0;
    counts.exactEntries = numEntries;
    counts.searchEntries = numEntries;
  }
  // Will we have more than one iteration of a nestloop scan?
  outer_scans = loop_count;
  // Compute cost to begin scan, first of all, pay attention to pending
  // list.
  entryPagesFetched = numPendingPages;
  // Estimate number of entry pages read.  We need to do
  // counts.searchEntries searches.  Use a power function as it should be,
  // but tuples on leaf pages usually is much greater. Here we include all
  // searches in entry tree, including search of first entry in partial
  // match algorithm
  entryPagesFetched += ceil(counts.searchEntries * rint(pow(numEntryPages, 0.15)));
  // Add an estimate of entry pages read by partial match algorithm. It's a
  // scan over leaf pages in entry tree.  We haven't any useful stats here,
  // so estimate it as proportion.  Because counts.partialEntries is really
  // pretty bogus (see code above), it's possible that it is more than
  // numEntries; clamp the proportion to ensure sanity.
  partialScale = counts.partialEntries / numEntries;
  partialScale = partialScale < 1 ? partialScale : 1;
  entryPagesFetched += ceil(numEntryPages * partialScale);
  // Partial match algorithm reads all data pages before doing actual scan,
  // so it's a startup cost.  Again, we haven't any useful stats here, so
  // estimate it as proportion.
  dataPagesFetched = ceil(numDataPages * partialScale);
  indexStartupCost[0] = 0;
  indexTotalCost[0] = 0;
  // Add a CPU-cost component to represent the costs of initial entry btree
  // descent.  We don't charge any I/O cost for touching upper btree levels,
  // since they tend to stay in cache, but we still have to do about log2(N)
  // comparisons to descend a btree of N leaf tuples.  We charge one
  // cpu_operator_cost per comparison.
  //
  // If there are ScalarArrayOpExprs, charge this once per SA scan.  The
  // ones after the first one are not startup cost so far as the overall
  // plan is concerned, so add them only to "total" cost.
  if (numEntries > 1) {
    // avoid computing log(0)
    descentCost = ceil(log(numEntries) / log(2)) * cpu_operator_cost;
    indexStartupCost[0] += descentCost * counts.searchEntries;
    indexTotalCost[0] += counts.arrayScans * descentCost * counts.searchEntries;
  }
  // Add a cpu cost per entry-page fetched. This is not amortized over a
  // loop.
  indexStartupCost[0] += entryPagesFetched * DEFAULT_PAGE_CPU_MULTIPLIER * cpu_operator_cost;
  indexTotalCost[0] += entryPagesFetched * counts.arrayScans * DEFAULT_PAGE_CPU_MULTIPLIER * cpu_operator_cost;
  // Add a cpu cost per data-page fetched. This is also not amortized over a
  // loop. Since those are the data pages from the partial match algorithm,
  // charge them as startup cost.
  indexStartupCost[0] += DEFAULT_PAGE_CPU_MULTIPLIER * cpu_operator_cost * dataPagesFetched;
  // Since we add the startup cost to the total cost later on, remove the
  // initial arrayscan from the total.
  indexTotalCost[0] += dataPagesFetched * (counts.arrayScans - 1) * DEFAULT_PAGE_CPU_MULTIPLIER * cpu_operator_cost;
  // Calculate cache effects if more than one scan due to nestloops or array
  // quals.  The result is pro-rated per nestloop scan, but the array qual
  // factor shouldn't be pro-rated (compare genericcostestimate).
  if (outer_scans > 1 || counts.arrayScans > 1) {
    entryPagesFetched *= outer_scans * counts.arrayScans;
    entryPagesFetched = index_pages_fetched(entryPagesFetched, Math.trunc(numEntryPages) >>> 0, numEntryPages, root);
    entryPagesFetched /= outer_scans;
    dataPagesFetched *= outer_scans * counts.arrayScans;
    dataPagesFetched = index_pages_fetched(dataPagesFetched, Math.trunc(numDataPages) >>> 0, numDataPages, root);
    dataPagesFetched /= outer_scans;
  }
  // Here we use random page cost because logically-close pages could be far
  // apart on disk.
  indexStartupCost[0] += (entryPagesFetched + dataPagesFetched) * spc_random_page_cost[0];
  // Now compute the number of data pages fetched during the scan.
  //
  // We assume every entry to have the same number of items, and that there
  // is no overlap between them. (XXX: tsvector and array opclasses collect
  // statistics on the frequency of individual keys; it would be nice to use
  // those here.)
  dataPagesFetched = ceil(numDataPages * counts.exactEntries / numEntries);
  // If there is a lot of overlap among the entries, in particular if one of
  // the entries is very frequent, the above calculation can grossly
  // under-estimate.  As a simple cross-check, calculate a lower bound based
  // on the overall selectivity of the quals.  At a minimum, we must read
  // one item pointer for each matching entry.
  //
  // The width of each item pointer varies, based on the level of
  // compression.  We don't have statistics on that, but an average of
  // around 3 bytes per item is fairly typical.
  dataPagesFetchedBySel = ceil(indexSelectivity[0] * (numTuples / Math.trunc(BLCKSZ / 3)));
  if (dataPagesFetchedBySel > dataPagesFetched) {
    dataPagesFetched = dataPagesFetchedBySel;
  }
  // Add one page cpu-cost to the startup cost
  indexStartupCost[0] += DEFAULT_PAGE_CPU_MULTIPLIER * cpu_operator_cost * counts.searchEntries;
  // Add once again a CPU-cost for those data pages, before amortizing for
  // cache.
  indexTotalCost[0] += dataPagesFetched * counts.arrayScans * DEFAULT_PAGE_CPU_MULTIPLIER * cpu_operator_cost;
  // Account for cache effects, the same as above
  if (outer_scans > 1 || counts.arrayScans > 1) {
    dataPagesFetched *= outer_scans * counts.arrayScans;
    dataPagesFetched = index_pages_fetched(dataPagesFetched, Math.trunc(numDataPages) >>> 0, numDataPages, root);
    dataPagesFetched /= outer_scans;
  }
  // And apply random_page_cost as the cost per page
  indexTotalCost[0] += indexStartupCost[0] + dataPagesFetched * spc_random_page_cost[0];
  // Add on index qual eval costs, much as in genericcostestimate. We charge
  // cpu but we can disregard indexorderbys, since GIN doesn't support
  // those.
  qual_arg_cost = index_other_operands_eval_cost(root, indexQuals);
  qual_op_cost = cpu_operator_cost * list_length(indexQuals);
  indexStartupCost[0] += qual_arg_cost;
  indexTotalCost[0] += qual_arg_cost;
  // Add a cpu cost per search entry, corresponding to the actual visited
  // entries.
  indexTotalCost[0] += counts.searchEntries * counts.arrayScans * qual_op_cost;
  // Now add a cpu cost per tuple in the posting lists / trees
  indexTotalCost[0] += numTuples * indexSelectivity[0] * cpu_index_tuple_cost;
  indexPages[0] = dataPagesFetched;
}

/** BRIN has search behavior completely different from other index types */
export function brincostestimate(root: PlannerInfo, path: IndexPath, loop_count: number, indexStartupCost: Arr<Cost>, indexTotalCost: Arr<Cost>, indexSelectivity: Arr<Selectivity>, indexCorrelation: Arr<number>, indexPages: Arr<number>): void {
  const index: IndexOptInfo = path.indexinfo;
  const indexQuals: List = get_quals_from_indexclauses(path.indexclauses);
  const numPages: number = index.pages;
  const baserel: RelOptInfo = index.rel;
  const rte: RangeTblEntry = root.simple_rte_array ? root.simple_rte_array[baserel.relid] : list_nth(root.parse.rtable, (baserel.relid - 1) >>> 0 | 0);
  const spc_seq_page_cost = [0];
  const spc_random_page_cost = [0];
  let qual_arg_cost: number = 0;
  let qualSelectivity: number = 0;
  let indexRanges: number = 0;
  let minimalRanges: number = 0;
  let estimatedRanges: number = 0;
  let selec: number = 0;
  let indexRel: RelationData = null;
  let l: ListCell = null;
  // fetch estimated page cost for the tablespace containing the index
  get_tablespace_page_costs(index.reltablespace, spc_random_page_cost, spc_seq_page_cost);
  const statsData = new BrinStatsData();
  // Obtain some data from the index itself, if possible.  Otherwise invent
  // some plausible internal statistics based on the relation page count.
  if (!index.hypothetical) {
    // A lock should have already been obtained on the index in plancat.c.
    indexRel = index_open(index.indexoid, NoLock);
    brinGetStats(indexRel, statsData);
    index_close(indexRel, NoLock);
    // work out the actual number of ranges in the index
    indexRanges = ceil(baserel.pages / statsData.pagesPerRange) > 1 ? ceil(baserel.pages / statsData.pagesPerRange) : 1;
  } else {
    // Assume default number of pages per range, and estimate the number
    // of ranges based on that.
    indexRanges = ceil(baserel.pages / 128) > 1 ? ceil(baserel.pages / 128) : 1;
    statsData.pagesPerRange = BRIN_DEFAULT_PAGES_PER_RANGE;
    statsData.revmapNumPages = Math.trunc(indexRanges / REVMAP_PAGE_MAXITEMS + 1) >>> 0;
  }
  // Compute index correlation
  //
  // Because we can use all index quals equally when scanning, we can use
  // the largest correlation (in absolute value) among columns used by the
  // query.  Start at zero, the worst possible case.  If we cannot find any
  // correlation statistics, we will keep it as 0.
  indexCorrelation[0] = 0;
  const vardata = new VariableStatData();
  for (let l__state = { l: path.indexclauses, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const iclause: IndexClause = l.ptr_value;
    let attnum: AttrNumber = toInt16(index.indexkeys[iclause.indexcol]);
    // attempt to lookup stats in relation for this index column
    if (attnum !== 0) {
      // Simple variable -- look to stats for the underlying table
      if (get_relation_stats_hook !== null && get_relation_stats_hook(root, rte, attnum, vardata)) {
        // The hook took control of acquiring a stats tuple.  If it
        // did supply a tuple, it'd better have supplied a freefunc.
        if (vardata.statsTuple !== null && vardata.freefunc === null) {
          throw elog(21, $c, 9123, 'brincostestimate')("no function provided to release variable stats with");
        }
      } else {
        vardata.statsTuple = SearchSysCache3(STATRELATTINH, ObjectIdGetDatum(rte.relid), Int16GetDatum(attnum), BoolGetDatum(false));
        vardata.freefunc = ReleaseSysCache;
      }
    } else {
      // Looks like we've found an expression column in the index. Let's
      // see if there's any stats for it.
      // get the attnum from the 0-based index.
      attnum = toInt16(iclause.indexcol + 1);
      if (get_index_stats_hook !== null && get_index_stats_hook(root, index.indexoid, attnum, vardata)) {
        // The hook took control of acquiring a stats tuple.  If it
        // did supply a tuple, it'd better have supplied a freefunc.
        if (vardata.statsTuple !== null && vardata.freefunc === null) {
          throw elog(21, $c, 9155, 'brincostestimate')("no function provided to release variable stats with");
        }
      } else {
        vardata.statsTuple = SearchSysCache3(STATRELATTINH, ObjectIdGetDatum(index.indexoid), Int16GetDatum(attnum), BoolGetDatum(false));
        vardata.freefunc = ReleaseSysCache;
      }
    }
    if (vardata.statsTuple !== null) {
      const sslot = new AttStatsSlot();
      if (get_attstatsslot(sslot, vardata.statsTuple, STATISTIC_KIND_CORRELATION, InvalidOid, ATTSTATSSLOT_NUMBERS)) {
        let varCorrelation: number = 0;
        if (sslot.nnumbers > 0) {
          varCorrelation = fabs(sslot.numbers[0]);
        }
        if (varCorrelation > indexCorrelation[0]) {
          indexCorrelation[0] = varCorrelation;
        }
        free_attstatsslot(sslot);
      }
    }
    if (vardata.statsTuple !== null) {
      vardata.freefunc(vardata.statsTuple);
    }
  }
  qualSelectivity = clauselist_selectivity(root, indexQuals, baserel.relid | 0, JOIN_INNER, null);
  // Now calculate the minimum possible ranges we could match with if all of
  // the rows were in the perfect order in the table's heap.
  minimalRanges = ceil(indexRanges * qualSelectivity);
  // Now estimate the number of ranges that we'll touch by using the
  // indexCorrelation from the stats. Careful not to divide by zero (note
  // we're using the absolute value of the correlation).
  if (indexCorrelation[0] < 1e-10) {
    estimatedRanges = indexRanges;
  } else {
    estimatedRanges = minimalRanges / indexCorrelation[0] < indexRanges ? minimalRanges / indexCorrelation[0] : indexRanges;
  }
  // we expect to visit this portion of the table
  selec = estimatedRanges / indexRanges;
  if (selec < 0) {
    selec = 0;
  } else if (selec > 1) {
    selec = 1;
  }
  indexSelectivity[0] = selec;
  // Compute the index qual costs, much as in genericcostestimate, to add to
  // the index costs.  We can disregard indexorderbys, since BRIN doesn't
  // support those.
  qual_arg_cost = index_other_operands_eval_cost(root, indexQuals);
  // Compute the startup cost as the cost to read the whole revmap
  // sequentially, including the cost to execute the index quals.
  indexStartupCost[0] = spc_seq_page_cost[0] * statsData.revmapNumPages * loop_count;
  indexStartupCost[0] += qual_arg_cost;
  // To read a BRIN index there might be a bit of back and forth over
  // regular pages, as revmap might point to them out of sequential order;
  // calculate the total cost as reading the whole index in random order.
  indexTotalCost[0] = indexStartupCost[0] + spc_random_page_cost[0] * (numPages - statsData.revmapNumPages) * loop_count;
  // Charge a small amount per range tuple which we expect to match to. This
  // is meant to reflect the costs of manipulating the bitmap. The BRIN scan
  // will set a bit for each page in the range when we find a matching
  // range, so we must multiply the charge by the number of pages in the
  // range.
  indexTotalCost[0] += 0.1 * cpu_operator_cost * estimatedRanges * statsData.pagesPerRange;
  indexPages[0] = index.pages;
}

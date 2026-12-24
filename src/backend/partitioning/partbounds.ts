// partbounds.c
//   Support routines for manipulating partition bounds
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/partitioning/partbounds.c
import { relation_close, relation_open } from '../access/common/relation.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { table_slot_create } from '../access/table/tableam.ts';
import { get_proposed_default_constraint, map_partition_varattnos } from '../catalog/partition.ts';
import { find_all_inheritors } from '../catalog/pg_inherits.ts';
import { PartConstraintImpliedByRelConstraint } from '../commands/tablecmds.ts';
import { ExecCheck, ExecInitExpr, ExecPrepareExpr } from '../executor/execExpr.ts';
import { ExecDropSingleTupleTableSlot } from '../executor/execTuples.ts';
import { CreateExecutorState, FreeExecutorState, MakePerTupleExprContext } from '../executor/execUtils.ts';
import { bms_add_member, bms_copy, bms_is_member, bms_overlap } from '../nodes/bitmapset.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { lappend, lappend_int, list_free, list_make1_impl, list_make2_impl, list_make3_impl } from '../nodes/list.ts';
import { makeBoolConst, makeBoolExpr, makeConst, makeFuncExpr, makeRelabelType, makeVar, make_ands_explicit, make_opclause } from '../nodes/makefuncs.ts';
import { fix_opfuncids } from '../nodes/nodeFuncs.ts';
import { stringToNode } from '../nodes/read.ts';
import { is_dummy_rel } from '../optimizer/path/joinrels.ts';
import { IsBinaryCoercible } from '../parser/parse_coerce.ts';
import { parser_errposition } from '../parser/parse_node.ts';
import { RelationGetPartitionDesc } from './partdesc.ts';
import { deconstruct_array } from '../utils/adt/arrayfuncs.ts';
import { datumCopy, datumIsEqual } from '../utils/adt/datum.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { get_range_partbound_string } from '../utils/adt/ruleutils.ts';
import { text_to_cstring } from '../utils/adt/varlena.ts';
import { get_array_type, get_element_type, get_opcode, get_opfamily_member, get_rel_name, get_typlenbyvalalign } from '../utils/cache/lsyscache.ts';
import { RelationGetPartitionKey } from '../utils/cache/partcache.ts';
import { errtable } from '../utils/cache/relcache.ts';
import { ReleaseSysCache, SearchSysCache1, SysCacheGetAttrNotNull } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errmsg, errmsg_internal } from '../utils/error/elog.ts';
import { FunctionCall2Coll, fmgr_info_copy, get_fn_expr_argtype, get_fn_expr_variadic, pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { MemoryContextReset } from '../utils/mmgr/mcxt.ts';
import { GetLatestSnapshot, RegisterSnapshot, UnregisterSnapshot } from '../utils/time/snapmgr.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { BTEqualStrategyNumber, BTGreaterEqualStrategyNumber, BTGreaterStrategyNumber, BTLessEqualStrategyNumber, BTLessStrategyNumber } from '../../include/access/stratnum.ts';
import { SO_NONE } from '../../include/access/tableam.ts';
import { table_beginscan, table_endscan, table_scan_getnextslot } from '../../include/access/tableam.inline.ts';
import { HASH_PARTITION_SEED } from '../../include/catalog/partition.ts';
import { Anum_pg_class_relpartbound, RELKIND_FOREIGN_TABLE, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION } from '../../include/catalog/pg_class_d.ts';
import { BOOLOID, INT4OID, OIDOID, RECORDOID } from '../../include/catalog/pg_type_d.ts';
import { RELOID } from '../../include/catalog/syscache_ids.ts';
import { hash_combine64 } from '../../include/common/hashfn.inline.ts';
import { ExecEvalExprSwitchContext } from '../../include/executor/executor.inline.ts';
import { FmgrInfo } from '../../include/fmgr.ts';
import { JOIN_ANTI, JOIN_FULL, JOIN_INNER, JOIN_LEFT, JOIN_RIGHT, JOIN_RIGHT_ANTI, JOIN_SEMI, T_ArrayExpr, T_Const, T_List, T_NullTest, T_OidList, T_PartitionBoundSpec, T_ScalarArrayOpExpr } from '../../include/nodes/nodes.ts';
import { PARTITION_RANGE_DATUM_MAXVALUE, PARTITION_RANGE_DATUM_MINVALUE, PARTITION_RANGE_DATUM_VALUE, PARTITION_STRATEGY_HASH, PARTITION_STRATEGY_LIST, PARTITION_STRATEGY_RANGE } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { for_both_cell_setup, list_head, list_last_cell, list_length, list_make_oid_cell, list_make_ptr_cell, list_nth, list_nth_cell, lnext } from '../../include/nodes/pg_list.inline.ts';
import { AND_EXPR, ArrayExpr, COERCE_EXPLICIT_CALL, COERCE_EXPLICIT_CAST, IS_NOT_NULL, IS_NULL, NOT_EXPR, NullTest, OR_EXPR, ScalarArrayOpExpr } from '../../include/nodes/primnodes.ts';
import { PartitionBoundInfoData } from '../../include/partitioning/partbounds.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessExclusiveLock, AccessShareLock, NoLock } from '../../include/storage/lockdefs.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { F_SATISFIES_HASH_PARTITION } from '../../include/utils/fmgroids.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { Arr, Datum, Layout, Ptr, Struct, allocObjs, allocOf, asArr, copyAs, copyNumbers, elemAt, fieldBox, fieldRef, makeNode, newArray, numbers, setArr, subArr, toInt16, toInt8, typed, zeroArr } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetInt32, DatumGetObjectId, DatumGetPointer, DatumGetUInt64, Int32GetDatum, ObjectIdGetDatum, UInt64GetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { abs } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import { pg_qsort, qsort_arg } from '../../runtime/sort.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TableScanDescData } from '../../include/access/relscan.ts';
import type { StrategyNumber } from '../../include/access/stratnum.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { EState, ExprContext, ExprState } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { JoinType, Node } from '../../include/nodes/nodes.ts';
import type { PartitionBoundSpec, PartitionRangeDatum, PartitionRangeDatumKind } from '../../include/nodes/parsenodes.ts';
import type { RelOptInfo } from '../../include/nodes/pathnodes.ts';
import type { ForBothCellState, ForBothState, ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Const, Expr, FuncExpr } from '../../include/nodes/primnodes.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { PartitionDescData } from '../../include/partitioning/partdesc.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { PartitionKeyData } from '../../include/utils/partcache.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { SnapshotData } from '../../include/utils/snapshot.ts';

/** One bound of a hash partition */
export class PartitionHashBound extends Struct {
  modulus: number = 0;
  remainder: number = 0;
  index: number = 0;
  $copy(s: any): void { this.modulus = s.modulus; this.remainder = s.remainder; this.index = s.index; }
  $clear(): void { this.modulus = 0; this.remainder = 0; this.index = 0; }
  static at(p: PartitionHashBound, i: number): PartitionHashBound { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["modulus", 0, "i32", 0], ["remainder", 4, "i32", 0], ["index", 8, "i32", 0]];
}

/** One value coming from some (index'th) list partition */
export class PartitionListValue extends Struct {
  index: number = 0;
  value: Datum = 0;
  $copy(s: any): void { this.index = s.index; this.value = s.value; }
  $clear(): void { this.index = 0; this.value = 0; }
  static at(p: PartitionListValue, i: number): PartitionListValue { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["index", 0, "i32", 0], ["value", 8, "datum", 0]];
}

/** One bound of a range partition */
export class PartitionRangeBound extends Struct {
  index: number = 0;
  /** range bound datums */
  datums: Arr<Datum> = null;
  /** the kind of each datum */
  kind: Arr<PartitionRangeDatumKind> = null;
  /** this is the lower (vs upper) bound */
  lower: boolean = false;
  $copy(s: any): void { this.index = s.index; this.datums = s.datums; this.kind = s.kind; this.lower = s.lower; }
  $clear(): void { this.index = 0; this.datums = null; this.kind = null; this.lower = false; }
  static at(p: PartitionRangeBound, i: number): PartitionRangeBound { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["index", 0, "i32", 0], ["datums", 8, "ptr", 0], ["kind", 16, "ptr", 0], ["lower", 24, "bool", 0]];
}

/**
 * Mapping from partitions of a joining relation to partitions of a join
 * relation being computed (a.k.a merged partitions)
 */
export class PartitionMap extends Struct {
  /** number of partitions */
  nparts: number = 0;
  /** indexes of merged partitions */
  merged_indexes: Arr<number> = null;
  merged: Arr<boolean> = null;
  /** did we re-map partitions? */
  did_remapping: boolean = false;
  old_indexes: Arr<number> = null;
  $copy(s: any): void { this.nparts = s.nparts; this.merged_indexes = s.merged_indexes; this.merged = s.merged; this.did_remapping = s.did_remapping; this.old_indexes = s.old_indexes; }
  $clear(): void { this.nparts = 0; this.merged_indexes = null; this.merged = null; this.did_remapping = false; this.old_indexes = null; }
  static at(p: PartitionMap, i: number): PartitionMap { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["nparts", 0, "i32", 0], ["merged_indexes", 8, "ptr", 0], ["merged", 16, "ptr", 0], ["did_remapping", 24, "bool", 0], ["old_indexes", 32, "ptr", 0]];
}

export class ColumnsHashData extends Struct {
  relid: Oid = 0;
  nkeys: number = 0;
  variadic_type: Oid = 0;
  variadic_typlen$v: number = 0;
  variadic_typlen$p: Arr<number> = null;
  get variadic_typlen(): number { const p = this.variadic_typlen$p; return p === null ? this.variadic_typlen$v : p[0]; }
  set variadic_typlen(v: number) { const p = this.variadic_typlen$p; if (p === null) this.variadic_typlen$v = v; else p[0] = v; }
  get variadic_typlen$(): Arr<number> { return (this.variadic_typlen$p ??= fieldBox(this.variadic_typlen$v, "i16")); }
  variadic_typbyval$v: boolean = false;
  variadic_typbyval$p: Arr<boolean> = null;
  get variadic_typbyval(): boolean { const p = this.variadic_typbyval$p; return p === null ? this.variadic_typbyval$v : p[0]; }
  set variadic_typbyval(v: boolean) { const p = this.variadic_typbyval$p; if (p === null) this.variadic_typbyval$v = v; else p[0] = v; }
  get variadic_typbyval$(): Arr<boolean> { return (this.variadic_typbyval$p ??= fieldBox(this.variadic_typbyval$v, "bool")); }
  variadic_typalign: number = 0;
  partcollid: Arr<Oid> = numbers(Uint32Array, 32);
  partsupfunc: FmgrInfo[] = null;
  $copy(s: any): void { this.relid = s.relid; this.nkeys = s.nkeys; this.variadic_type = s.variadic_type; this.variadic_typlen = s.variadic_typlen; this.variadic_typbyval = s.variadic_typbyval; this.variadic_typalign = s.variadic_typalign; setArr(this.partcollid, s.partcollid, 32); }
  $clear(): void { this.relid = 0; this.nkeys = 0; this.variadic_type = 0; this.variadic_typlen = 0; this.variadic_typbyval = false; this.variadic_typalign = 0; zeroArr(this.partcollid, "u32", 32, null); }
  static at(p: ColumnsHashData, i: number): ColumnsHashData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 144;
  static $layout: Layout = [["relid", 0, "u32", 0], ["nkeys", 4, "i32", 0], ["variadic_type", 8, "u32", 0], ["variadic_typlen", 12, "i16", 0], ["variadic_typbyval", 14, "bool", 0], ["variadic_typalign", 15, "i8", 0], ["partcollid", 16, "u32[]", 32], ["partsupfunc", 144, "obj[]", -1, () => FmgrInfo]];
}

/** For error reports. */
const $c = 'partbounds.c';

// When qsort'ing partition bounds after reading from the catalog, each bound
// is represented with one of the following structs.

// One bound of a hash partition

// One value coming from some (index'th) list partition

// One bound of a range partition

// range bound datums

// the kind of each datum

// this is the lower (vs upper) bound

// Mapping from partitions of a joining relation to partitions of a join
// relation being computed (a.k.a merged partitions)

// number of partitions

// indexes of merged partitions

// flags to indicate whether partitions are
// merged with non-dummy partitions

// did we re-map partitions?

// old indexes of merged partitions if
// did_remapping

// Macro for comparing two range bounds

/**
 * get_qual_from_partbound
 *   Given a parser node for partition bound, return the list of executable
 *   expressions as partition constraint
 */
export function get_qual_from_partbound(parent: RelationData, spec: PartitionBoundSpec): List {
  const key: PartitionKeyData = RelationGetPartitionKey(parent);
  let my_qual: List = null;
  switch (key.strategy) {
    case PARTITION_STRATEGY_HASH:
      my_qual = get_qual_for_hash(parent, spec);
      break;
    case PARTITION_STRATEGY_LIST:
      my_qual = get_qual_for_list(parent, spec);
      break;
    case PARTITION_STRATEGY_RANGE:
      my_qual = get_qual_for_range(parent, spec, false);
      break;
  }
  return my_qual;
}

/**
 * partition_bounds_create
 *   Build a PartitionBoundInfo struct from a list of PartitionBoundSpec
 *   nodes
 *
 * This function creates a PartitionBoundInfo and fills the values of its
 * various members based on the input list.  Importantly, 'datums' array will
 * contain Datum representation of individual bounds (possibly after
 * de-duplication as in case of range bounds), sorted in a canonical order
 * defined by qsort_partition_* functions of respective partitioning methods.
 * 'indexes' array will contain as many elements as there are bounds (specific
 * exceptions to this rule are listed in the function body), which represent
 * the 0-based canonical positions of partitions.
 *
 * Upon return from this function, *mapping is set to an array of
 * list_length(boundspecs) elements, each of which maps the original index of
 * a partition to its canonical index.
 *
 * Note: The objects returned by this function are wholly allocated in the
 * current memory context.
 */
export function partition_bounds_create(boundspecs: Arr<PartitionBoundSpec>, nparts: number, key: PartitionKeyData, mapping: Arr<Arr<number>>): PartitionBoundInfoData {
  let i: number = 0;
  // For each partitioning method, we first convert the partition bounds
  // from their parser node representation to the internal representation,
  // along with any additional preprocessing (such as de-duplicating range
  // bounds).  Resulting bound datums are then added to the 'datums' array
  // in PartitionBoundInfo.  For each datum added, an integer indicating the
  // canonical partition index is added to the 'indexes' array.
  //
  // For each bound, we remember its partition's position (0-based) in the
  // original list to later map it to the canonical index.
  // Initialize mapping array with invalid values, this is filled within
  // each sub-routine below depending on the bound type.
  mapping[0] = numbers(Int32Array, nparts);
  for (i = 0; i < nparts; i++) {
    mapping[0][i] = -1;
  }
  switch (key.strategy) {
    case PARTITION_STRATEGY_HASH:
      return create_hash_bounds(boundspecs, nparts, key, mapping);
    case PARTITION_STRATEGY_LIST:
      return create_list_bounds(boundspecs, nparts, key, mapping);
    case PARTITION_STRATEGY_RANGE:
      return create_range_bounds(boundspecs, nparts, key, mapping);
  }
  return null; // keep compiler quiet
}

/**
 * create_hash_bounds
 *   Create a PartitionBoundInfo for a hash partitioned table
 */
export function create_hash_bounds(boundspecs: Arr<PartitionBoundSpec>, nparts: number, key: PartitionKeyData, mapping: Arr<Arr<number>>): PartitionBoundInfoData {
  let boundinfo: PartitionBoundInfoData = null;
  let hbounds: PartitionHashBound = null;
  let i: number = 0;
  let greatest_modulus: number = 0;
  let boundDatums: Arr<Datum> = null;
  boundinfo = new PartitionBoundInfoData();
  boundinfo.strategy = key.strategy;
  // No special hash partitions.
  boundinfo.null_index = -1;
  boundinfo.default_index = -1;
  hbounds = allocObjs(PartitionHashBound, nparts);
  // Convert from node to the internal representation
  for (i = 0; i < nparts; i++) {
    const spec: PartitionBoundSpec = boundspecs[i];
    if (spec.strategy !== PARTITION_STRATEGY_HASH) {
      throw elog(21, $c, 370, 'create_hash_bounds')("invalid strategy in partition bound spec");
    }
    PartitionHashBound.at(hbounds, i).modulus = spec.modulus;
    PartitionHashBound.at(hbounds, i).remainder = spec.remainder;
    PartitionHashBound.at(hbounds, i).index = i;
  }
  // Sort all the bounds in ascending order
  pg_qsort(hbounds, nparts, PartitionHashBound.$size, qsort_partition_hbound_cmp);
  // After sorting, moduli are now stored in ascending order.
  greatest_modulus = PartitionHashBound.at(hbounds, nparts - 1).modulus;
  boundinfo.ndatums = nparts;
  boundinfo.datums = newArray(nparts, null);
  boundinfo.kind = null;
  boundinfo.interleaved_parts = null;
  boundinfo.nindexes = greatest_modulus;
  boundinfo.indexes = numbers(Int32Array, greatest_modulus);
  for (i = 0; i < greatest_modulus; i++) {
    boundinfo.indexes[i] = -1;
  }
  // In the loop below, to save from allocating a series of small datum
  // arrays, here we just allocate a single array and below we'll just
  // assign a portion of this array per partition.
  boundDatums = newArray<Datum>(nparts * 2, 0);
  // For hash partitioning, there are as many datums (modulus and remainder
  // pairs) as there are partitions.  Indexes are simply values ranging from
  // 0 to (nparts - 1).
  for (i = 0; i < nparts; i++) {
    const modulus: number = PartitionHashBound.at(hbounds, i).modulus;
    let remainder: number = PartitionHashBound.at(hbounds, i).remainder;
    boundinfo.datums[i] = subArr(boundDatums, i * 2);
    boundinfo.datums[i][0] = Int32GetDatum(modulus);
    boundinfo.datums[i][1] = Int32GetDatum(remainder);
    while (remainder < greatest_modulus) {
      // overlap?
      boundinfo.indexes[remainder] = i;
      remainder += modulus;
    }
    mapping[0][PartitionHashBound.at(hbounds, i).index] = i;
  }
  pfree(hbounds);
  return boundinfo;
}

/**
 * get_non_null_list_datum_count
 *     Counts the number of non-null Datums in each partition.
 */
export function get_non_null_list_datum_count(boundspecs: Arr<PartitionBoundSpec>, nparts: number): number {
  let i: number = 0;
  let count: number = 0;
  for (i = 0; i < nparts; i++) {
    let lc: ListCell = null;
    for (let lc__state = { l: boundspecs[i].listdatums, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const val: Const = lc.ptr_value;
      if (!val.constisnull) {
        count++;
      }
    }
  }
  return count;
}

/**
 * create_list_bounds
 *   Create a PartitionBoundInfo for a list partitioned table
 */
export function create_list_bounds(boundspecs: Arr<PartitionBoundSpec>, nparts: number, key: PartitionKeyData, mapping: Arr<Arr<number>>): PartitionBoundInfoData {
  let boundinfo: PartitionBoundInfoData = null;
  let all_values: PartitionListValue = null;
  let i: number = 0;
  let j: number = 0;
  let ndatums: number = 0;
  let next_index: number = 0;
  let default_index: number = -1;
  let null_index: number = -1;
  let boundDatums: Arr<Datum> = null;
  boundinfo = new PartitionBoundInfoData();
  boundinfo.strategy = key.strategy;
  // Will be set correctly below.
  boundinfo.null_index = -1;
  boundinfo.default_index = -1;
  ndatums = get_non_null_list_datum_count(boundspecs, nparts);
  all_values = allocObjs(PartitionListValue, ndatums);
  // Create a unified list of non-null values across all partitions.
  for (j = 0, i = 0; i < nparts; i++) {
    const spec: PartitionBoundSpec = boundspecs[i];
    let c: ListCell = null;
    if (spec.strategy !== PARTITION_STRATEGY_LIST) {
      throw elog(21, $c, 490, 'create_list_bounds')("invalid strategy in partition bound spec");
    }
    // Note the index of the partition bound spec for the default
    // partition.  There's no datum to add to the list on non-null datums
    // for this partition.
    if (spec.is_default) {
      default_index = i;
      continue;
    }
    for (let c__state = { l: spec.listdatums, i: 0 } as ForEachState; c__state.l !== null && c__state.i < c__state.l.length ? (c = ListCell.at(c__state.l.elements, c__state.i), 1) : (c = null, 0); c__state.i++) {
      const val: Const = c.ptr_value;
      if (!val.constisnull) {
        PartitionListValue.at(all_values, j).index = i;
        PartitionListValue.at(all_values, j).value = val.constvalue;
        j++;
      } else {
        // Never put a null into the values array; save the index of
        // the partition that stores nulls, instead.
        if (null_index !== -1) {
          throw elog(21, $c, 520, 'create_list_bounds')("found null more than once");
        }
        null_index = i;
      }
    }
  }
  // ensure we found a Datum for every slot in the all_values array
  qsort_arg(all_values, ndatums, PartitionListValue.$size, qsort_partition_list_value_cmp, key);
  boundinfo.ndatums = ndatums;
  boundinfo.datums = newArray(ndatums, null);
  boundinfo.kind = null;
  boundinfo.interleaved_parts = null;
  boundinfo.nindexes = ndatums;
  boundinfo.indexes = numbers(Int32Array, ndatums);
  // In the loop below, to save from allocating a series of small datum
  // arrays, here we just allocate a single array and below we'll just
  // assign a portion of this array per datum.
  boundDatums = newArray<Datum>(ndatums, 0);
  // Copy values.  Canonical indexes are values ranging from 0 to (nparts -
  // 1) assigned to each partition such that all datums of a given partition
  // receive the same value. The value for a given partition is the index of
  // that partition's smallest datum in the all_values[] array.
  for (i = 0; i < ndatums; i++) {
    const orig_index: number = PartitionListValue.at(all_values, i).index;
    boundinfo.datums[i] = subArr(boundDatums, i);
    boundinfo.datums[i][0] = datumCopy(PartitionListValue.at(all_values, i).value, key.parttypbyval[0], key.parttyplen[0]);
    // If the old index has no mapping, assign one
    if (mapping[0][orig_index] === -1) {
      mapping[0][orig_index] = next_index++;
    }
    boundinfo.indexes[i] = mapping[0][orig_index];
  }
  pfree(all_values);
  // Set the canonical value for null_index, if any.
  //
  // It is possible that the null-accepting partition has not been assigned
  // an index yet, which could happen if such partition accepts only null
  // and hence not handled in the above loop which only looked at non-null
  // values.
  if (null_index !== -1) {
    if (mapping[0][null_index] === -1) {
      mapping[0][null_index] = next_index++;
    }
    boundinfo.null_index = mapping[0][null_index];
  }
  // Set the canonical value for default_index, if any.
  if (default_index !== -1) {
    // The default partition accepts any value not specified in the lists
    // of other partitions, hence it should not get mapped index while
    // assigning those for non-null datums.
    mapping[0][default_index] = next_index++;
    boundinfo.default_index = mapping[0][default_index];
  }
  // Calculate interleaved partitions.  Here we look for partitions which
  // might be interleaved with other partitions and set a bit in
  // interleaved_parts for any partitions which may be interleaved with
  // another partition.
  // There must be multiple partitions to have any interleaved partitions,
  // otherwise there's nothing to interleave with.
  if (nparts > 1) {
    // Short-circuit check to see if only 1 Datum is allowed per
    // partition.  When this is true there's no need to do the more
    // expensive checks to look for interleaved values.
    if (boundinfo.ndatums + +(boundinfo.null_index !== -1) + +(boundinfo.default_index !== -1) !== nparts) {
      let last_index: number = -1;
      // Since the indexes array is sorted in Datum order, if any
      // partitions are interleaved then it will show up by the
      // partition indexes not being in ascending order.  Here we check
      // for that and record all partitions that are out of order.
      for (i = 0; i < boundinfo.nindexes; i++) {
        const index: number = boundinfo.indexes[i];
        if (index < last_index) {
          boundinfo.interleaved_parts = bms_add_member(boundinfo.interleaved_parts, index);
        // Otherwise, if the null_index exists in the indexes array,
        // then the NULL partition must also allow some other Datum,
        // therefore it's "interleaved".
        } else if (boundinfo.null_index !== -1 && index === boundinfo.null_index) {
          boundinfo.interleaved_parts = bms_add_member(boundinfo.interleaved_parts, index);
        }
        last_index = index;
      }
    }
    // The DEFAULT partition is the "catch-all" partition that can contain
    // anything that does not belong to any other partition.  If there are
    // any other partitions then the DEFAULT partition must be marked as
    // interleaved.
    if (boundinfo.default_index !== -1) {
      boundinfo.interleaved_parts = bms_add_member(boundinfo.interleaved_parts, boundinfo.default_index);
    }
  }
  // All partitions must now have been assigned canonical indexes.
  return boundinfo;
}

/**
 * create_range_bounds
 *   Create a PartitionBoundInfo for a range partitioned table
 */
export function create_range_bounds(boundspecs: Arr<PartitionBoundSpec>, nparts: number, key: PartitionKeyData, mapping: Arr<Arr<number>>): PartitionBoundInfoData {
  let boundinfo: PartitionBoundInfoData = null;
  let rbounds: Arr<PartitionRangeBound> = null;
  let all_bounds: Arr<PartitionRangeBound> = null;
  let prev: PartitionRangeBound = null;
  let i: number = 0;
  let k: number = 0;
  let partnatts: number = 0;
  let ndatums: number = 0;
  let default_index: number = -1;
  let next_index: number = 0;
  let boundDatums: Arr<Datum> = null;
  let boundKinds: Arr<PartitionRangeDatumKind> = null;
  boundinfo = new PartitionBoundInfoData();
  boundinfo.strategy = key.strategy;
  // There is no special null-accepting range partition.
  boundinfo.null_index = -1;
  // Will be set correctly below.
  boundinfo.default_index = -1;
  all_bounds = newArray(2 * nparts, null);
  // Create a unified list of range bounds across all the partitions.
  ndatums = 0;
  for (i = 0; i < nparts; i++) {
    const spec: PartitionBoundSpec = boundspecs[i];
    let lower: PartitionRangeBound = null;
    let upper: PartitionRangeBound = null;
    if (spec.strategy !== PARTITION_STRATEGY_RANGE) {
      throw elog(21, $c, 708, 'create_range_bounds')("invalid strategy in partition bound spec");
    }
    // Note the index of the partition bound spec for the default
    // partition.  There's no datum to add to the all_bounds array for
    // this partition.
    if (spec.is_default) {
      default_index = i;
      continue;
    }
    lower = make_one_partition_rbound(key, i, spec.lowerdatums, true);
    upper = make_one_partition_rbound(key, i, spec.upperdatums, false);
    all_bounds[ndatums++] = lower;
    all_bounds[ndatums++] = upper;
  }
  // Sort all the bounds in ascending order
  qsort_arg(all_bounds, ndatums, 8, qsort_partition_rbound_cmp, key);
  // Save distinct bounds from all_bounds into rbounds.
  rbounds = newArray(ndatums, null);
  k = 0;
  prev = null;
  for (i = 0; i < ndatums; i++) {
    const cur: PartitionRangeBound = all_bounds[i];
    let is_distinct: boolean = false;
    let j: number = 0;
    // Is the current bound distinct from the previous one?
    for (j = 0; j < key.partnatts; j++) {
      let cmpval: Datum = 0;
      if (prev === null || (cur.kind[j] | 0) !== (prev.kind[j] | 0)) {
        is_distinct = true;
        break;
      }
      // If the bounds are both MINVALUE or MAXVALUE, stop now and treat
      // them as equal, since any values after this point must be
      // ignored.
      if ((cur.kind[j] | 0) !== PARTITION_RANGE_DATUM_VALUE) {
        break;
      }
      cmpval = FunctionCall2Coll(FmgrInfo.at(key.partsupfunc, j), key.partcollation[j], cur.datums[j], prev.datums[j]);
      if (DatumGetInt32(cmpval) !== 0) {
        is_distinct = true;
        break;
      }
    }
    // Only if the bound is distinct save it into a temporary array, i.e,
    // rbounds which is later copied into boundinfo datums array.
    if (is_distinct) {
      rbounds[k++] = all_bounds[i];
    }
    prev = cur;
  }
  pfree(all_bounds);
  // Update ndatums to hold the count of distinct datums.
  ndatums = k;
  // Add datums to boundinfo.  Canonical indexes are values ranging from 0
  // to nparts - 1, assigned in that order to each partition's upper bound.
  // For 'datums' elements that are lower bounds, there is -1 in the
  // 'indexes' array to signify that no partition exists for the values less
  // than such a bound and greater than or equal to the previous upper
  // bound.
  boundinfo.ndatums = ndatums;
  boundinfo.datums = newArray(ndatums, null);
  boundinfo.kind = newArray(ndatums, null);
  boundinfo.interleaved_parts = null;
  // For range partitioning, an additional value of -1 is stored as the last
  // element of the indexes[] array.
  boundinfo.nindexes = ndatums + 1;
  boundinfo.indexes = numbers(Int32Array, ndatums + 1);
  // In the loop below, to save from allocating a series of small arrays,
  // here we just allocate a single array for Datums and another for
  // PartitionRangeDatumKinds, below we'll just assign a portion of these
  // arrays in each loop.
  partnatts = key.partnatts;
  boundDatums = newArray<Datum>(ndatums * partnatts, 0);
  boundKinds = numbers(Int32Array, ndatums * partnatts);
  for (i = 0; i < ndatums; i++) {
    let j: number = 0;
    boundinfo.datums[i] = subArr(boundDatums, i * partnatts);
    boundinfo.kind[i] = subArr(boundKinds, i * partnatts);
    for (j = 0; j < partnatts; j++) {
      if ((rbounds[i].kind[j] | 0) === PARTITION_RANGE_DATUM_VALUE) {
        boundinfo.datums[i][j] = datumCopy(rbounds[i].datums[j], key.parttypbyval[j], key.parttyplen[j]);
      }
      boundinfo.kind[i][j] = rbounds[i].kind[j];
    }
    // There is no mapping for invalid indexes.
    //
    // Any lower bounds in the rbounds array have invalid indexes
    // assigned, because the values between the previous bound (if there
    // is one) and this (lower) bound are not part of the range of any
    // existing partition.
    if (rbounds[i].lower) {
      boundinfo.indexes[i] = -1;
    } else {
      const orig_index: number = rbounds[i].index;
      // If the old index has no mapping, assign one
      if (mapping[0][orig_index] === -1) {
        mapping[0][orig_index] = next_index++;
      }
      boundinfo.indexes[i] = mapping[0][orig_index];
    }
  }
  pfree(rbounds);
  // Set the canonical value for default_index, if any.
  if (default_index !== -1) {
    mapping[0][default_index] = next_index++;
    boundinfo.default_index = mapping[0][default_index];
  }
  // The extra -1 element.
  boundinfo.indexes[i] = -1;
  // All partitions must now have been assigned canonical indexes.
  return boundinfo;
}

/**
 * Are two partition bound collections logically equal?
 *
 * Used in the keep logic of relcache.c (ie, in RelationClearRelation()).
 * This is also useful when b1 and b2 are bound collections of two separate
 * relations, respectively, because PartitionBoundInfo is a canonical
 * representation of partition bounds.
 */
export function partition_bounds_equal(partnatts: number, parttyplen: Arr<number>, parttypbyval: Arr<boolean>, b1: PartitionBoundInfoData, b2: PartitionBoundInfoData): boolean {
  let i: number = 0;
  if (b1.strategy !== b2.strategy) {
    return false;
  }
  if (b1.ndatums !== b2.ndatums) {
    return false;
  }
  if (b1.nindexes !== b2.nindexes) {
    return false;
  }
  if (b1.null_index !== b2.null_index) {
    return false;
  }
  if (b1.default_index !== b2.default_index) {
    return false;
  }
  // For all partition strategies, the indexes[] arrays have to match
  for (i = 0; i < b1.nindexes; i++) {
    if (b1.indexes[i] !== b2.indexes[i]) {
      return false;
    }
  }
  // Finally, compare the datums[] arrays
  if (b1.strategy === PARTITION_STRATEGY_HASH) {
    // We arrange the partitions in the ascending order of their moduli
    // and remainders.  Also every modulus is factor of next larger
    // modulus.  Therefore we can safely store index of a given partition
    // in indexes array at remainder of that partition.  Also entries at
    // (remainder + N * modulus) positions in indexes array are all same
    // for (modulus, remainder) specification for any partition.  Thus the
    // datums arrays from the given bounds are the same, if and only if
    // their indexes arrays are the same.  So, it suffices to compare the
    // indexes arrays.
    //
    // Nonetheless make sure that the bounds are indeed the same when the
    // indexes match.  Hash partition bound stores modulus and remainder
    // at b1->datums[i][0] and b1->datums[i][1] position respectively.
  } else {
    for (i = 0; i < b1.ndatums; i++) {
      let j: number = 0;
      for (j = 0; j < partnatts; j++) {
        // For range partitions, the bounds might not be finite.
        if (b1.kind !== null) {
          // The different kinds of bound all differ from each other
          if ((b1.kind[i][j] | 0) !== (b2.kind[i][j] | 0)) {
            return false;
          }
          // Non-finite bounds are equal without further
          // examination.
          if ((b1.kind[i][j] | 0) !== PARTITION_RANGE_DATUM_VALUE) {
            continue;
          }
        }
        // Compare the actual values. Note that it would be both
        // incorrect and unsafe to invoke the comparison operator
        // derived from the partitioning specification here.  It would
        // be incorrect because we want the relcache entry to be
        // updated for ANY change to the partition bounds, not just
        // those that the partitioning operator thinks are
        // significant.  It would be unsafe because we might reach
        // this code in the context of an aborted transaction, and an
        // arbitrary partitioning operator might not be safe in that
        // context.  datumIsEqual() should be simple enough to be
        // safe.
        if (!datumIsEqual(b1.datums[i][j], b2.datums[i][j], parttypbyval[j], parttyplen[j])) {
          return false;
        }
      }
    }
  }
  return true;
}

/**
 * Return a copy of given PartitionBoundInfo structure. The data types of bounds
 * are described by given partition key specification.
 *
 * Note: it's important that this function and its callees not do any catalog
 * access, nor anything else that would result in allocating memory other than
 * the returned data structure.  Since this is called in a long-lived context,
 * that would result in unwanted memory leaks.
 */
export function partition_bounds_copy(src: PartitionBoundInfoData, key: PartitionKeyData): PartitionBoundInfoData {
  let dest: PartitionBoundInfoData = null;
  let i: number = 0;
  let ndatums: number = 0;
  let nindexes: number = 0;
  let partnatts: number = 0;
  dest = new PartitionBoundInfoData();
  dest.strategy = src.strategy;
  ndatums = dest.ndatums = src.ndatums;
  nindexes = dest.nindexes = src.nindexes;
  partnatts = key.partnatts;
  // List partitioned tables have only a single partition key.
  dest.datums = newArray(ndatums, null);
  if (src.kind !== null && ndatums > 0) {
    let boundKinds: Arr<PartitionRangeDatumKind> = null;
    // only RANGE partition should have a non-NULL kind
    dest.kind = newArray(ndatums, null);
    // In the loop below, to save from allocating a series of small arrays
    // for storing the PartitionRangeDatumKind, we allocate a single chunk
    // here and use a smaller portion of it for each datum.
    boundKinds = numbers(Int32Array, ndatums * partnatts);
    for (i = 0; i < ndatums; i++) {
      dest.kind[i] = subArr(boundKinds, i * partnatts);
      copyAs(dest.kind[i], "e32", src.kind[i], "e32", 4 * partnatts);
    }
  } else {
    dest.kind = null;
  }
  // copy interleaved partitions for LIST partitioned tables
  dest.interleaved_parts = bms_copy(src.interleaved_parts);
  // For hash partitioning, datums array will have two elements - modulus
  // and remainder.
  if (ndatums > 0) {
    const hash_part: boolean = key.strategy === PARTITION_STRATEGY_HASH;
    const natts: number = hash_part ? 2 : partnatts;
    const boundDatums: Arr<Datum> = newArray<Datum>(ndatums * natts, 0);
    for (i = 0; i < ndatums; i++) {
      let j: number = 0;
      dest.datums[i] = subArr(boundDatums, i * natts);
      for (j = 0; j < natts; j++) {
        if (dest.kind === null || (dest.kind[i][j] | 0) === PARTITION_RANGE_DATUM_VALUE) {
          let byval: boolean = false;
          let typlen: number = 0;
          if (hash_part) {
            typlen = 4; // Always int4
            byval = true; // int4 is pass-by-value
          } else {
            byval = key.parttypbyval[j];
            typlen = key.parttyplen[j];
          }
          dest.datums[i][j] = datumCopy(src.datums[i][j], byval, typlen);
        }
      }
    }
  }
  dest.indexes = numbers(Int32Array, nindexes);
  copyNumbers(dest.indexes, 0, src.indexes, 0, "i32", 4 * nindexes);
  dest.null_index = src.null_index;
  dest.default_index = src.default_index;
  return dest;
}

/**
 * partition_bounds_merge
 *   Check to see whether every partition of 'outer_rel' matches/overlaps
 *   one partition of 'inner_rel' at most, and vice versa; and if so, build
 *   and return the partition bounds for a join relation between the rels,
 *   generating two lists of the matching/overlapping partitions, which are
 *   returned to *outer_parts and *inner_parts respectively.
 *
 * The lists contain the same number of partitions, and the partitions at the
 * same positions in the lists indicate join pairs used for partitioned join.
 * If a partition on one side matches/overlaps multiple partitions on the other
 * side, this function returns NULL, setting *outer_parts and *inner_parts to
 * NIL.
 */
export function partition_bounds_merge(partnatts: number, partsupfunc: FmgrInfo, partcollation: Arr<Oid>, outer_rel: RelOptInfo, inner_rel: RelOptInfo, jointype: JoinType, outer_parts: Arr<List>, inner_parts: Arr<List>): PartitionBoundInfoData {
  // Currently, this function is called only from try_partitionwise_join(),
  // so the join type should be INNER, LEFT, FULL, SEMI, or ANTI.
  // The partitioning strategies should be the same.
  outer_parts[0] = inner_parts[0] = null;
  switch (outer_rel.boundinfo.strategy) {
    case PARTITION_STRATEGY_HASH:
      // For hash partitioned tables, we currently support partitioned
      // join only when they have exactly the same partition bounds.
      //
      // XXX: it might be possible to relax the restriction to support
      // cases where hash partitioned tables have missing partitions
      // and/or different moduli, but it's not clear if it would be
      // useful to support the former case since it's unusual to have
      // missing partitions.  On the other hand, it would be useful to
      // support the latter case, but in that case, there is a high
      // probability that a partition on one side will match multiple
      // partitions on the other side, which is the scenario the current
      // implementation of partitioned join can't handle.
      return null;
    case PARTITION_STRATEGY_LIST:
      return merge_list_bounds(partsupfunc, partcollation, outer_rel, inner_rel, jointype, outer_parts, inner_parts);
    case PARTITION_STRATEGY_RANGE:
      return merge_range_bounds(partnatts, partsupfunc, partcollation, outer_rel, inner_rel, jointype, outer_parts, inner_parts);
  }
  return null;
}

/**
 * merge_list_bounds
 *   Create the partition bounds for a join relation between list
 *   partitioned tables, if possible
 *
 * In this function we try to find sets of matching partitions from both sides
 * by comparing list values stored in their partition bounds.  Since the list
 * values appear in the ascending order, an algorithm similar to merge join is
 * used for that.  If a partition on one side doesn't have a matching
 * partition on the other side, the algorithm tries to match it with the
 * default partition on the other side if any; if not, the algorithm tries to
 * match it with a dummy partition on the other side if it's on the
 * non-nullable side of an outer join.  Also, if both sides have the default
 * partitions, the algorithm tries to match them with each other.  We give up
 * if the algorithm finds a partition matching multiple partitions on the
 * other side, which is the scenario the current implementation of partitioned
 * join can't handle.
 */
export function merge_list_bounds(partsupfunc: FmgrInfo, partcollation: Arr<Oid>, outer_rel: RelOptInfo, inner_rel: RelOptInfo, jointype: JoinType, outer_parts: Arr<List>, inner_parts: Arr<List>): PartitionBoundInfoData {
  let merged_bounds: PartitionBoundInfoData = null;
  let outer_bi: PartitionBoundInfoData = null;
  let inner_bi: PartitionBoundInfoData = null;
  let outer_has_default: boolean = false;
  let inner_has_default: boolean = false;
  let outer_default: number = 0;
  let inner_default: number = 0;
  let outer_has_null: boolean = false;
  let inner_has_null: boolean = false;
  let outer_map: PartitionMap;
  let inner_map: PartitionMap;
  let outer_pos: number = 0;
  let inner_pos: number = 0;
  let next_index = [0];
  let null_index = [0];
  let default_index = [0];
  let merged_datums: List = null;
  let merged_indexes: List = null;
  cleanup: {
    merged_bounds = null;
    outer_bi = outer_rel.boundinfo;
    inner_bi = inner_rel.boundinfo;
    outer_has_default = outer_bi.default_index !== -1;
    inner_has_default = inner_bi.default_index !== -1;
    outer_default = outer_bi.default_index;
    inner_default = inner_bi.default_index;
    outer_has_null = outer_bi.null_index !== -1;
    inner_has_null = inner_bi.null_index !== -1;
    outer_map = new PartitionMap();
    inner_map = new PartitionMap();
    next_index[0] = 0;
    null_index[0] = -1;
    default_index[0] = -1;
    merged_datums = null;
    merged_indexes = null;
    // List partitioning doesn't require kinds.
    init_partition_map(outer_rel, outer_map);
    init_partition_map(inner_rel, inner_map);
    // If the default partitions (if any) have been proven empty, deem them
    // non-existent.
    if (outer_has_default && is_dummy_partition(outer_rel, outer_default)) {
      outer_has_default = false;
    }
    if (inner_has_default && is_dummy_partition(inner_rel, inner_default)) {
      inner_has_default = false;
    }
    // Merge partitions from both sides.  In each iteration we compare a pair
    // of list values, one from each side, and decide whether the
    // corresponding partitions match or not.  If the two values match
    // exactly, move to the next pair of list values, otherwise move to the
    // next list value on the side with a smaller list value.
    outer_pos = inner_pos = 0;
    while (outer_pos < outer_bi.ndatums || inner_pos < inner_bi.ndatums) {
      let outer_index: number = -1;
      let inner_index: number = -1;
      let outer_datums: Arr<Datum> = null;
      let inner_datums: Arr<Datum> = null;
      let cmpval: number = 0;
      let merged_datum: Arr<Datum> = null;
      let merged_index: number = -1;
      if (outer_pos < outer_bi.ndatums) {
        // If the partition on the outer side has been proven empty,
        // ignore it and move to the next datum on the outer side.
        outer_index = outer_bi.indexes[outer_pos];
        if (is_dummy_partition(outer_rel, outer_index)) {
          outer_pos++;
          continue;
        }
      }
      if (inner_pos < inner_bi.ndatums) {
        // If the partition on the inner side has been proven empty,
        // ignore it and move to the next datum on the inner side.
        inner_index = inner_bi.indexes[inner_pos];
        if (is_dummy_partition(inner_rel, inner_index)) {
          inner_pos++;
          continue;
        }
      }
      // Get the list values.
      outer_datums = outer_pos < outer_bi.ndatums ? outer_bi.datums[outer_pos] : null;
      inner_datums = inner_pos < inner_bi.ndatums ? inner_bi.datums[inner_pos] : null;
      // We run this loop till both sides finish.  This allows us to avoid
      // duplicating code to handle the remaining values on the side which
      // finishes later.  For that we set the comparison parameter cmpval in
      // such a way that it appears as if the side which finishes earlier
      // has an extra value higher than any other value on the unfinished
      // side. That way we advance the values on the unfinished side till
      // all of its values are exhausted.
      if (outer_pos >= outer_bi.ndatums) {
        cmpval = 1;
      } else if (inner_pos >= inner_bi.ndatums) {
        cmpval = -1;
      } else {
        cmpval = DatumGetInt32(FunctionCall2Coll(partsupfunc, partcollation[0], outer_datums[0], inner_datums[0]));
      }
      if (cmpval === 0) {
        // Two list values match exactly.
        // Try merging both partitions.  If successful, add the list value
        // and index of the merged partition below.
        merged_index = merge_matching_partitions(outer_map, inner_map, outer_index, inner_index, next_index);
        if (merged_index === -1) {
          break cleanup;
        }
        merged_datum = outer_datums;
        // Move to the next pair of list values.
        outer_pos++;
        inner_pos++;
      } else if (cmpval < 0) {
        // A list value missing from the inner side.
        // If the inner side has the default partition, or this is an
        // outer join, try to assign a merged partition to the outer
        // partition (see process_outer_partition()).  Otherwise, the
        // outer partition will not contribute to the result.
        if (inner_has_default || (1 << jointype & 174) !== 0) {
          // Get the outer partition.
          outer_index = outer_bi.indexes[outer_pos];
          merged_index = process_outer_partition(outer_map, inner_map, outer_has_default, inner_has_default, outer_index, inner_default, jointype, next_index, default_index);
          if (merged_index === -1) {
            break cleanup;
          }
          merged_datum = outer_datums;
        }
        // Move to the next list value on the outer side.
        outer_pos++;
      } else {
        // A list value missing from the outer side.
        // If the outer side has the default partition, or this is a FULL
        // join, try to assign a merged partition to the inner partition
        // (see process_inner_partition()).  Otherwise, the inner
        // partition will not contribute to the result.
        if (outer_has_default || jointype === JOIN_FULL) {
          // Get the inner partition.
          inner_index = inner_bi.indexes[inner_pos];
          merged_index = process_inner_partition(outer_map, inner_map, outer_has_default, inner_has_default, inner_index, outer_default, jointype, next_index, default_index);
          if (merged_index === -1) {
            break cleanup;
          }
          merged_datum = inner_datums;
        }
        // Move to the next list value on the inner side.
        inner_pos++;
      }
      // If we assigned a merged partition, add the list value and index of
      // the merged partition if appropriate.
      if (merged_index >= 0 && merged_index !== default_index[0]) {
        merged_datums = lappend(merged_datums, merged_datum);
        merged_indexes = lappend_int(merged_indexes, merged_index);
      }
    }
    // If the NULL partitions (if any) have been proven empty, deem them
    // non-existent.
    if (outer_has_null && is_dummy_partition(outer_rel, outer_bi.null_index)) {
      outer_has_null = false;
    }
    if (inner_has_null && is_dummy_partition(inner_rel, inner_bi.null_index)) {
      inner_has_null = false;
    }
    // Merge the NULL partitions if any.
    if (outer_has_null || inner_has_null) {
      merge_null_partitions(outer_map, inner_map, outer_has_null, inner_has_null, outer_bi.null_index, inner_bi.null_index, jointype, next_index, null_index);
    } else {
    }
    // Merge the default partitions if any.
    if (outer_has_default || inner_has_default) {
      merge_default_partitions(outer_map, inner_map, outer_has_default, inner_has_default, outer_default, inner_default, jointype, next_index, default_index);
    } else {
    }
    // If we have merged partitions, create the partition bounds.
    if (next_index[0] > 0) {
      // Fix the merged_indexes list if necessary.
      if (outer_map.did_remapping || inner_map.did_remapping) {
        fix_merged_indexes(outer_map, inner_map, next_index[0], merged_indexes);
      }
      // Use maps to match partitions from inputs.
      generate_matching_part_pairs(outer_rel, inner_rel, outer_map, inner_map, next_index[0], outer_parts, inner_parts);
      // Make a PartitionBoundInfo struct to return.
      merged_bounds = build_merged_partition_bounds(toInt8(outer_bi.strategy), merged_datums, null, merged_indexes, null_index[0], default_index[0]);
    }
  }
  // Free local memory before returning.
  list_free(merged_datums);
  list_free(merged_indexes);
  free_partition_map(outer_map);
  free_partition_map(inner_map);
  return merged_bounds;
}

/**
 * merge_range_bounds
 *   Create the partition bounds for a join relation between range
 *   partitioned tables, if possible
 *
 * In this function we try to find sets of overlapping partitions from both
 * sides by comparing ranges stored in their partition bounds.  Since the
 * ranges appear in the ascending order, an algorithm similar to merge join is
 * used for that.  If a partition on one side doesn't have an overlapping
 * partition on the other side, the algorithm tries to match it with the
 * default partition on the other side if any; if not, the algorithm tries to
 * match it with a dummy partition on the other side if it's on the
 * non-nullable side of an outer join.  Also, if both sides have the default
 * partitions, the algorithm tries to match them with each other.  We give up
 * if the algorithm finds a partition overlapping multiple partitions on the
 * other side, which is the scenario the current implementation of partitioned
 * join can't handle.
 */
export function merge_range_bounds(partnatts: number, partsupfuncs: FmgrInfo, partcollations: Arr<Oid>, outer_rel: RelOptInfo, inner_rel: RelOptInfo, jointype: JoinType, outer_parts: Arr<List>, inner_parts: Arr<List>): PartitionBoundInfoData {
  let merged_bounds: PartitionBoundInfoData = null;
  let outer_bi: PartitionBoundInfoData = null;
  let inner_bi: PartitionBoundInfoData = null;
  let outer_has_default: boolean = false;
  let inner_has_default: boolean = false;
  let outer_default: number = 0;
  let inner_default: number = 0;
  let outer_map: PartitionMap;
  let inner_map: PartitionMap;
  let outer_index: number = 0;
  let inner_index: number = 0;
  let outer_lb_pos = [0];
  let inner_lb_pos = [0];
  let outer_lb: PartitionRangeBound;
  let outer_ub: PartitionRangeBound;
  let inner_lb: PartitionRangeBound;
  let inner_ub: PartitionRangeBound;
  let next_index = [0];
  let default_index = [0];
  let merged_datums = [null] as Arr<List>;
  let merged_kinds = [null] as Arr<List>;
  let merged_indexes = [null] as Arr<List>;
  cleanup: {
    merged_bounds = null;
    outer_bi = outer_rel.boundinfo;
    inner_bi = inner_rel.boundinfo;
    outer_has_default = outer_bi.default_index !== -1;
    inner_has_default = inner_bi.default_index !== -1;
    outer_default = outer_bi.default_index;
    inner_default = inner_bi.default_index;
    outer_map = new PartitionMap();
    inner_map = new PartitionMap();
    outer_lb = new PartitionRangeBound();
    outer_ub = new PartitionRangeBound();
    inner_lb = new PartitionRangeBound();
    inner_ub = new PartitionRangeBound();
    next_index[0] = 0;
    default_index[0] = -1;
    merged_datums[0] = null;
    merged_kinds[0] = null;
    merged_indexes[0] = null;
    init_partition_map(outer_rel, outer_map);
    init_partition_map(inner_rel, inner_map);
    // If the default partitions (if any) have been proven empty, deem them
    // non-existent.
    if (outer_has_default && is_dummy_partition(outer_rel, outer_default)) {
      outer_has_default = false;
    }
    if (inner_has_default && is_dummy_partition(inner_rel, inner_default)) {
      inner_has_default = false;
    }
    // Merge partitions from both sides.  In each iteration we compare a pair
    // of ranges, one from each side, and decide whether the corresponding
    // partitions match or not.  If the two ranges overlap, move to the next
    // pair of ranges, otherwise move to the next range on the side with a
    // lower range.  outer_lb_pos/inner_lb_pos keep track of the positions of
    // lower bounds in the datums arrays in the outer/inner
    // PartitionBoundInfos respectively.
    outer_lb_pos[0] = inner_lb_pos[0] = 0;
    outer_index = get_range_partition(outer_rel, outer_bi, outer_lb_pos, outer_lb, outer_ub);
    inner_index = get_range_partition(inner_rel, inner_bi, inner_lb_pos, inner_lb, inner_ub);
    while (outer_index >= 0 || inner_index >= 0) {
      let overlap: boolean = false;
      const ub_cmpval = [0];
      const lb_cmpval = [0];
      let merged_index: number = -1;
      // We run this loop till both sides finish.  This allows us to avoid
      // duplicating code to handle the remaining ranges on the side which
      // finishes later.  For that we set the comparison parameter cmpval in
      // such a way that it appears as if the side which finishes earlier
      // has an extra range higher than any other range on the unfinished
      // side. That way we advance the ranges on the unfinished side till
      // all of its ranges are exhausted.
      if (outer_index === -1) {
        overlap = false;
        lb_cmpval[0] = 1;
        ub_cmpval[0] = 1;
      } else if (inner_index === -1) {
        overlap = false;
        lb_cmpval[0] = -1;
        ub_cmpval[0] = -1;
      } else {
        overlap = compare_range_partitions(partnatts, partsupfuncs, partcollations, outer_lb, outer_ub, inner_lb, inner_ub, lb_cmpval, ub_cmpval);
      }
      let merged_ub = new PartitionRangeBound();
      merged_ub.index = -1;
      let merged_lb = new PartitionRangeBound();
      merged_lb.index = -1;
      merged_lb.lower = true;
      if (overlap) {
        // Two ranges overlap; form a join pair.
        // Both partitions should not have been merged yet.
        // Get the index of the merged partition.  Both partitions aren't
        // merged yet, so the partitions should be merged successfully.
        merged_index = merge_matching_partitions(outer_map, inner_map, outer_index, inner_index, next_index);
        // Get the range bounds of the merged partition.
        get_merged_range_bounds(partnatts, partsupfuncs, partcollations, jointype, outer_lb, outer_ub, inner_lb, inner_ub, lb_cmpval[0], ub_cmpval[0], merged_lb, merged_ub);
        let save_outer_ub = new PartitionRangeBound();
        // Save the upper bounds of both partitions for use below.
        save_outer_ub.$set(outer_ub);
        let save_inner_ub = new PartitionRangeBound();
        save_inner_ub.$set(inner_ub);
        // Move to the next pair of ranges.
        outer_index = get_range_partition(outer_rel, outer_bi, outer_lb_pos, outer_lb, outer_ub);
        inner_index = get_range_partition(inner_rel, inner_bi, inner_lb_pos, inner_lb, inner_ub);
        // If the range of a partition on one side overlaps the range of
        // the next partition on the other side, that will cause the
        // partition on one side to match at least two partitions on the
        // other side, which is the case that we currently don't support
        // partitioned join for; give up.
        if (ub_cmpval[0] > 0 && inner_index >= 0 && partition_rbound_cmp(partnatts, partsupfuncs, partcollations, save_outer_ub.datums, save_outer_ub.kind, save_outer_ub.lower, inner_lb) > 0) {
          break cleanup;
        }
        if (ub_cmpval[0] < 0 && outer_index >= 0 && partition_rbound_cmp(partnatts, partsupfuncs, partcollations, outer_lb.datums, outer_lb.kind, outer_lb.lower, save_inner_ub) < 0) {
          break cleanup;
        }
        // A row from a non-overlapping portion (if any) of a partition on
        // one side might find its join partner in the default partition
        // (if any) on the other side, causing the same situation as
        // above; give up in that case.
        if (outer_has_default && (lb_cmpval[0] > 0 || ub_cmpval[0] < 0) || inner_has_default && (lb_cmpval[0] < 0 || ub_cmpval[0] > 0)) {
          break cleanup;
        }
      } else if (ub_cmpval[0] < 0) {
        // A non-overlapping outer range.
        // The outer partition should not have been merged yet.
        // If the inner side has the default partition, or this is an
        // outer join, try to assign a merged partition to the outer
        // partition (see process_outer_partition()).  Otherwise, the
        // outer partition will not contribute to the result.
        if (inner_has_default || (1 << jointype & 174) !== 0) {
          merged_index = process_outer_partition(outer_map, inner_map, outer_has_default, inner_has_default, outer_index, inner_default, jointype, next_index, default_index);
          if (merged_index === -1) {
            break cleanup;
          }
          merged_lb.$set(outer_lb);
          merged_ub.$set(outer_ub);
        }
        // Move to the next range on the outer side.
        outer_index = get_range_partition(outer_rel, outer_bi, outer_lb_pos, outer_lb, outer_ub);
      } else {
        // A non-overlapping inner range.
        // The inner partition should not have been merged yet.
        // If the outer side has the default partition, or this is a FULL
        // join, try to assign a merged partition to the inner partition
        // (see process_inner_partition()).  Otherwise, the inner
        // partition will not contribute to the result.
        if (outer_has_default || jointype === JOIN_FULL) {
          merged_index = process_inner_partition(outer_map, inner_map, outer_has_default, inner_has_default, inner_index, outer_default, jointype, next_index, default_index);
          if (merged_index === -1) {
            break cleanup;
          }
          merged_lb.$set(inner_lb);
          merged_ub.$set(inner_ub);
        }
        // Move to the next range on the inner side.
        inner_index = get_range_partition(inner_rel, inner_bi, inner_lb_pos, inner_lb, inner_ub);
      }
      // If we assigned a merged partition, add the range bounds and index
      // of the merged partition if appropriate.
      if (merged_index >= 0 && merged_index !== default_index[0]) {
        add_merged_range_bounds(partnatts, partsupfuncs, partcollations, merged_lb, merged_ub, merged_index, merged_datums, merged_kinds, merged_indexes);
      }
    }
    // Merge the default partitions if any.
    if (outer_has_default || inner_has_default) {
      merge_default_partitions(outer_map, inner_map, outer_has_default, inner_has_default, outer_default, inner_default, jointype, next_index, default_index);
    } else {
    }
    // If we have merged partitions, create the partition bounds.
    if (next_index[0] > 0) {
      // Unlike the case of list partitioning, we wouldn't have re-merged
      // partitions, so did_remapping should be left alone.
      // Use maps to match partitions from inputs.
      generate_matching_part_pairs(outer_rel, inner_rel, outer_map, inner_map, next_index[0], outer_parts, inner_parts);
      // Make a PartitionBoundInfo struct to return.
      merged_bounds = build_merged_partition_bounds(toInt8(outer_bi.strategy), merged_datums[0], merged_kinds[0], merged_indexes[0], -1, default_index[0]);
    }
  }
  // Free local memory before returning.
  list_free(merged_datums[0]);
  list_free(merged_kinds[0]);
  list_free(merged_indexes[0]);
  free_partition_map(outer_map);
  free_partition_map(inner_map);
  return merged_bounds;
}

/**
 * init_partition_map
 *   Initialize a PartitionMap struct for given relation
 */
export function init_partition_map(rel: RelOptInfo, map: PartitionMap): void {
  const nparts: number = rel.nparts;
  let i: number = 0;
  map.nparts = nparts;
  map.merged_indexes = numbers(Int32Array, nparts);
  map.merged = newArray(nparts, false);
  map.did_remapping = false;
  map.old_indexes = numbers(Int32Array, nparts);
  for (i = 0; i < nparts; i++) {
    map.merged_indexes[i] = map.old_indexes[i] = -1;
    map.merged[i] = false;
  }
}

/** free_partition_map */
export function free_partition_map(map: PartitionMap): void {
  pfree(typed(map.merged_indexes, "i32"));
  pfree(typed(map.merged, "bool"));
  pfree(typed(map.old_indexes, "i32"));
}

/** is_dummy_partition --- has partition been proven empty? */
export function is_dummy_partition(rel: RelOptInfo, part_index: number): boolean {
  let part_rel: RelOptInfo = null;
  part_rel = rel.part_rels[part_index];
  if (part_rel === null || is_dummy_rel(part_rel)) {
    return true;
  }
  return false;
}

/**
 * merge_matching_partitions
 *   Try to merge given outer/inner partitions, and return the index of a
 *   merged partition produced from them if successful, -1 otherwise
 *
 * If the merged partition is newly created, *next_index is incremented.
 */
export function merge_matching_partitions(outer_map: PartitionMap, inner_map: PartitionMap, outer_index: number, inner_index: number, next_index: Arr<number>): number {
  let outer_merged_index: number = 0;
  let inner_merged_index: number = 0;
  let outer_merged: boolean = false;
  let inner_merged: boolean = false;
  outer_merged_index = outer_map.merged_indexes[outer_index];
  outer_merged = outer_map.merged[outer_index];
  inner_merged_index = inner_map.merged_indexes[inner_index];
  inner_merged = inner_map.merged[inner_index];
  // Handle cases where we have already assigned a merged partition to each
  // of the given partitions.
  if (outer_merged_index >= 0 && inner_merged_index >= 0) {
    // If the merged partitions are the same, no need to do anything;
    // return the index of the merged partitions.  Otherwise, if each of
    // the given partitions has been merged with a dummy partition on the
    // other side, re-map them to either of the two merged partitions.
    // Otherwise, they can't be merged, so return -1.
    if (outer_merged_index === inner_merged_index) {
      return outer_merged_index;
    }
    if (!outer_merged && !inner_merged) {
      // This can only happen for a list-partitioning case.  We re-map
      // them to the merged partition with the smaller of the two merged
      // indexes to preserve the property that the canonical order of
      // list partitions is determined by the indexes assigned to the
      // smallest list value of each partition.
      if (outer_merged_index < inner_merged_index) {
        outer_map.merged[outer_index] = true;
        inner_map.merged_indexes[inner_index] = outer_merged_index;
        inner_map.merged[inner_index] = true;
        inner_map.did_remapping = true;
        inner_map.old_indexes[inner_index] = inner_merged_index;
        return outer_merged_index;
      } else {
        inner_map.merged[inner_index] = true;
        outer_map.merged_indexes[outer_index] = inner_merged_index;
        outer_map.merged[outer_index] = true;
        outer_map.did_remapping = true;
        outer_map.old_indexes[outer_index] = outer_merged_index;
        return inner_merged_index;
      }
    }
    return -1;
  }
  // At least one of the given partitions should not have yet been merged.
  // If neither of them has been merged, merge them.  Otherwise, if one has
  // been merged with a dummy partition on the other side (and the other
  // hasn't yet been merged with anything), re-merge them.  Otherwise, they
  // can't be merged, so return -1.
  if (outer_merged_index === -1 && inner_merged_index === -1) {
    const merged_index: number = next_index[0];
    outer_map.merged_indexes[outer_index] = merged_index;
    outer_map.merged[outer_index] = true;
    inner_map.merged_indexes[inner_index] = merged_index;
    inner_map.merged[inner_index] = true;
    next_index[0] = next_index[0] + 1;
    return merged_index;
  }
  if (outer_merged_index >= 0 && !outer_map.merged[outer_index]) {
    inner_map.merged_indexes[inner_index] = outer_merged_index;
    inner_map.merged[inner_index] = true;
    outer_map.merged[outer_index] = true;
    return outer_merged_index;
  }
  if (inner_merged_index >= 0 && !inner_map.merged[inner_index]) {
    outer_map.merged_indexes[outer_index] = inner_merged_index;
    outer_map.merged[outer_index] = true;
    inner_map.merged[inner_index] = true;
    return inner_merged_index;
  }
  return -1;
}

/**
 * process_outer_partition
 *   Try to assign given outer partition a merged partition, and return the
 *   index of the merged partition if successful, -1 otherwise
 *
 * If the partition is newly created, *next_index is incremented.  Also, if it
 * is the default partition of the join relation, *default_index is set to the
 * index if not already done.
 */
export function process_outer_partition(outer_map: PartitionMap, inner_map: PartitionMap, outer_has_default: boolean, inner_has_default: boolean, outer_index: number, inner_default: number, jointype: JoinType, next_index: Arr<number>, default_index: Arr<number>): number {
  let merged_index: number = -1;
  // If the inner side has the default partition, a row from the outer
  // partition might find its join partner in the default partition; try
  // merging the outer partition with the default partition.  Otherwise,
  // this should be an outer join, in which case the outer partition has to
  // be scanned all the way anyway; merge the outer partition with a dummy
  // partition on the other side.
  if (inner_has_default) {
    // If the outer side has the default partition as well, the default
    // partition on the inner side will have two matching partitions on
    // the other side: the outer partition and the default partition on
    // the outer side.  Partitionwise join doesn't handle this scenario
    // yet.
    if (outer_has_default) {
      return -1;
    }
    merged_index = merge_matching_partitions(outer_map, inner_map, outer_index, inner_default, next_index);
    if (merged_index === -1) {
      return -1;
    }
    // If this is a FULL join, the default partition on the inner side has
    // to be scanned all the way anyway, so the resulting partition will
    // contain all key values from the default partition, which any other
    // partition of the join relation will not contain.  Thus the
    // resulting partition will act as the default partition of the join
    // relation; record the index in *default_index if not already done.
    if (jointype === JOIN_FULL) {
      if (default_index[0] === -1) {
        default_index[0] = merged_index;
      } else {
      }
    }
  } else {
    // If we have already assigned a partition, no need to do anything.
    merged_index = outer_map.merged_indexes[outer_index];
    if (merged_index === -1) {
      merged_index = merge_partition_with_dummy(outer_map, outer_index, next_index);
    }
  }
  return merged_index;
}

/**
 * process_inner_partition
 *   Try to assign given inner partition a merged partition, and return the
 *   index of the merged partition if successful, -1 otherwise
 *
 * If the partition is newly created, *next_index is incremented.  Also, if it
 * is the default partition of the join relation, *default_index is set to the
 * index if not already done.
 */
export function process_inner_partition(outer_map: PartitionMap, inner_map: PartitionMap, outer_has_default: boolean, inner_has_default: boolean, inner_index: number, outer_default: number, jointype: JoinType, next_index: Arr<number>, default_index: Arr<number>): number {
  let merged_index: number = -1;
  // If the outer side has the default partition, a row from the inner
  // partition might find its join partner in the default partition; try
  // merging the inner partition with the default partition.  Otherwise,
  // this should be a FULL join, in which case the inner partition has to be
  // scanned all the way anyway; merge the inner partition with a dummy
  // partition on the other side.
  if (outer_has_default) {
    // If the inner side has the default partition as well, the default
    // partition on the outer side will have two matching partitions on
    // the other side: the inner partition and the default partition on
    // the inner side.  Partitionwise join doesn't handle this scenario
    // yet.
    if (inner_has_default) {
      return -1;
    }
    merged_index = merge_matching_partitions(outer_map, inner_map, outer_default, inner_index, next_index);
    if (merged_index === -1) {
      return -1;
    }
    // If this is an outer join, the default partition on the outer side
    // has to be scanned all the way anyway, so the resulting partition
    // will contain all key values from the default partition, which any
    // other partition of the join relation will not contain.  Thus the
    // resulting partition will act as the default partition of the join
    // relation; record the index in *default_index if not already done.
    if ((1 << jointype & 174) !== 0) {
      if (default_index[0] === -1) {
        default_index[0] = merged_index;
      } else {
      }
    }
  } else {
    // If we have already assigned a partition, no need to do anything.
    merged_index = inner_map.merged_indexes[inner_index];
    if (merged_index === -1) {
      merged_index = merge_partition_with_dummy(inner_map, inner_index, next_index);
    }
  }
  return merged_index;
}

/**
 * merge_null_partitions
 *   Merge the NULL partitions from a join's outer and inner sides.
 *
 * If the merged partition produced from them is the NULL partition of the join
 * relation, *null_index is set to the index of the merged partition.
 *
 * Note: We assume here that the join clause for a partitioned join is strict
 * because have_partkey_equi_join() requires that the corresponding operator
 * be mergejoinable, and we currently assume that mergejoinable operators are
 * strict (see MJEvalOuterValues()/MJEvalInnerValues()).
 */
export function merge_null_partitions(outer_map: PartitionMap, inner_map: PartitionMap, outer_has_null: boolean, inner_has_null: boolean, outer_null: number, inner_null: number, jointype: JoinType, next_index: Arr<number>, null_index: Arr<number>): void {
  let consider_outer_null: boolean = false;
  let consider_inner_null: boolean = false;
  // Check whether the NULL partitions have already been merged and if so,
  // set the consider_outer_null/consider_inner_null flags.
  if (outer_has_null) {
    if (outer_map.merged_indexes[outer_null] === -1) {
      consider_outer_null = true;
    }
  }
  if (inner_has_null) {
    if (inner_map.merged_indexes[inner_null] === -1) {
      consider_inner_null = true;
    }
  }
  // If both flags are set false, we don't need to do anything.
  if (!consider_outer_null && !consider_inner_null) {
    return;
  }
  if (consider_outer_null && !consider_inner_null) {
    // If this is an outer join, the NULL partition on the outer side has
    // to be scanned all the way anyway; merge the NULL partition with a
    // dummy partition on the other side.  In that case
    // consider_outer_null means that the NULL partition only contains
    // NULL values as the key values, so the merged partition will do so;
    // treat it as the NULL partition of the join relation.
    if ((1 << jointype & 174) !== 0) {
      null_index[0] = merge_partition_with_dummy(outer_map, outer_null, next_index);
    }
  } else if (!consider_outer_null && consider_inner_null) {
    // If this is a FULL join, the NULL partition on the inner side has to
    // be scanned all the way anyway; merge the NULL partition with a
    // dummy partition on the other side.  In that case
    // consider_inner_null means that the NULL partition only contains
    // NULL values as the key values, so the merged partition will do so;
    // treat it as the NULL partition of the join relation.
    if (jointype === JOIN_FULL) {
      null_index[0] = merge_partition_with_dummy(inner_map, inner_null, next_index);
    }
  } else {
    // If this is an outer join, the NULL partition on the outer side (and
    // that on the inner side if this is a FULL join) have to be scanned
    // all the way anyway, so merge them.  Note that each of the NULL
    // partitions isn't merged yet, so they should be merged successfully.
    // Like the above, each of the NULL partitions only contains NULL
    // values as the key values, so the merged partition will do so; treat
    // it as the NULL partition of the join relation.
    //
    // Note: if this an INNER/SEMI join, the join clause will never be
    // satisfied by two NULL values (see comments above), so both the NULL
    // partitions can be eliminated.
    if ((1 << jointype & 174) !== 0) {
      null_index[0] = merge_matching_partitions(outer_map, inner_map, outer_null, inner_null, next_index);
    }
  }
}

/**
 * merge_default_partitions
 *   Merge the default partitions from a join's outer and inner sides.
 *
 * If the merged partition produced from them is the default partition of the
 * join relation, *default_index is set to the index of the merged partition.
 */
export function merge_default_partitions(outer_map: PartitionMap, inner_map: PartitionMap, outer_has_default: boolean, inner_has_default: boolean, outer_default: number, inner_default: number, jointype: JoinType, next_index: Arr<number>, default_index: Arr<number>): void {
  let outer_merged_index: number = -1;
  let inner_merged_index: number = -1;
  // Get the merged partition indexes for the default partitions.
  if (outer_has_default) {
    outer_merged_index = outer_map.merged_indexes[outer_default];
  }
  if (inner_has_default) {
    inner_merged_index = inner_map.merged_indexes[inner_default];
  }
  if (outer_has_default && !inner_has_default) {
    // If this is an outer join, the default partition on the outer side
    // has to be scanned all the way anyway; if we have not yet assigned a
    // partition, merge the default partition with a dummy partition on
    // the other side.  The merged partition will act as the default
    // partition of the join relation (see comments in
    // process_inner_partition()).
    if ((1 << jointype & 174) !== 0) {
      if (outer_merged_index === -1) {
        default_index[0] = merge_partition_with_dummy(outer_map, outer_default, next_index);
      } else {
      }
    } else {
    }
  } else if (!outer_has_default && inner_has_default) {
    // If this is a FULL join, the default partition on the inner side has
    // to be scanned all the way anyway; if we have not yet assigned a
    // partition, merge the default partition with a dummy partition on
    // the other side.  The merged partition will act as the default
    // partition of the join relation (see comments in
    // process_outer_partition()).
    if (jointype === JOIN_FULL) {
      if (inner_merged_index === -1) {
        default_index[0] = merge_partition_with_dummy(inner_map, inner_default, next_index);
      } else {
      }
    } else {
    }
  } else {
    // The default partitions have to be joined with each other, so merge
    // them.  Note that each of the default partitions isn't merged yet
    // (see, process_outer_partition()/process_inner_partition()), so they
    // should be merged successfully.  The merged partition will act as
    // the default partition of the join relation.
    default_index[0] = merge_matching_partitions(outer_map, inner_map, outer_default, inner_default, next_index);
  }
}

/**
 * merge_partition_with_dummy
 *   Assign given partition a new partition of a join relation
 *
 * Note: The caller assumes that the given partition doesn't have a non-dummy
 * matching partition on the other side, but if the given partition finds the
 * matching partition later, we will adjust the assignment.
 */
export function merge_partition_with_dummy(map: PartitionMap, index: number, next_index: Arr<number>): number {
  const merged_index: number = next_index[0];
  map.merged_indexes[index] = merged_index;
  // Leave the merged flag alone!
  next_index[0] = next_index[0] + 1;
  return merged_index;
}

/**
 * fix_merged_indexes
 *   Adjust merged indexes of re-merged partitions
 */
export function fix_merged_indexes(outer_map: PartitionMap, inner_map: PartitionMap, nmerged: number, merged_indexes: List): void {
  let new_indexes: Arr<number> = null;
  let merged_index: number = 0;
  let i: number = 0;
  let lc: ListCell = null;
  new_indexes = numbers(Int32Array, nmerged);
  for (i = 0; i < nmerged; i++) {
    new_indexes[i] = -1;
  }
  // Build the mapping of old merged indexes to new merged indexes.
  if (outer_map.did_remapping) {
    for (i = 0; i < outer_map.nparts; i++) {
      merged_index = outer_map.old_indexes[i];
      if (merged_index >= 0) {
        new_indexes[merged_index] = outer_map.merged_indexes[i];
      }
    }
  }
  if (inner_map.did_remapping) {
    for (i = 0; i < inner_map.nparts; i++) {
      merged_index = inner_map.old_indexes[i];
      if (merged_index >= 0) {
        new_indexes[merged_index] = inner_map.merged_indexes[i];
      }
    }
  }
  // Fix the merged_indexes list using the mapping.
  for (let lc__state = { l: merged_indexes, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    merged_index = lc.int_value;
    if (new_indexes[merged_index] >= 0) {
      lc.int_value = new_indexes[merged_index];
    }
  }
  pfree(typed(new_indexes, "i32"));
}

/**
 * generate_matching_part_pairs
 *   Generate a pair of lists of partitions that produce merged partitions
 *
 * The lists of partitions are built in the order of merged partition indexes,
 * and returned in *outer_parts and *inner_parts.
 */
export function generate_matching_part_pairs(outer_rel: RelOptInfo, inner_rel: RelOptInfo, outer_map: PartitionMap, inner_map: PartitionMap, nmerged: number, outer_parts: Arr<List>, inner_parts: Arr<List>): void {
  const outer_nparts: number = outer_map.nparts;
  const inner_nparts: number = inner_map.nparts;
  let outer_indexes: Arr<number> = null;
  let inner_indexes: Arr<number> = null;
  let max_nparts: number = 0;
  let i: number = 0;
  outer_indexes = numbers(Int32Array, nmerged);
  inner_indexes = numbers(Int32Array, nmerged);
  for (i = 0; i < nmerged; i++) {
    outer_indexes[i] = inner_indexes[i] = -1;
  }
  // Set pairs of matching partitions.
  max_nparts = outer_nparts > inner_nparts ? outer_nparts : inner_nparts;
  for (i = 0; i < max_nparts; i++) {
    if (i < outer_nparts) {
      const merged_index: number = outer_map.merged_indexes[i];
      if (merged_index >= 0) {
        outer_indexes[merged_index] = i;
      }
    }
    if (i < inner_nparts) {
      const merged_index: number = inner_map.merged_indexes[i];
      if (merged_index >= 0) {
        inner_indexes[merged_index] = i;
      }
    }
  }
  // Build the list pairs.
  for (i = 0; i < nmerged; i++) {
    const outer_index: number = outer_indexes[i];
    const inner_index: number = inner_indexes[i];
    // If both partitions are dummy, it means the merged partition that
    // had been assigned to the outer/inner partition was removed when
    // re-merging the outer/inner partition in
    // merge_matching_partitions(); ignore the merged partition.
    if (outer_index === -1 && inner_index === -1) {
      continue;
    }
    outer_parts[0] = lappend(outer_parts[0], outer_index >= 0 ? outer_rel.part_rels[outer_index] : null);
    inner_parts[0] = lappend(inner_parts[0], inner_index >= 0 ? inner_rel.part_rels[inner_index] : null);
  }
  pfree(typed(outer_indexes, "i32"));
  pfree(typed(inner_indexes, "i32"));
}

/**
 * build_merged_partition_bounds
 *   Create a PartitionBoundInfo struct from merged partition bounds
 */
export function build_merged_partition_bounds(strategy: number, merged_datums: List, merged_kinds: List, merged_indexes: List, null_index: number, default_index: number): PartitionBoundInfoData {
  let merged_bounds: PartitionBoundInfoData = null;
  let ndatums: number = list_length(merged_datums);
  let pos: number = 0;
  let lc: ListCell = null;
  merged_bounds = new PartitionBoundInfoData();
  merged_bounds.strategy = strategy >>> 0;
  merged_bounds.ndatums = ndatums;
  merged_bounds.datums = newArray(ndatums, null);
  pos = 0;
  for (let lc__state = { l: merged_datums, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    merged_bounds.datums[pos++] = lc.ptr_value;
  }
  if (strategy === PARTITION_STRATEGY_RANGE) {
    merged_bounds.kind = newArray(ndatums, null);
    pos = 0;
    for (let lc__state = { l: merged_kinds, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      merged_bounds.kind[pos++] = asArr(lc.ptr_value, "e32");
    }
    // There are ndatums+1 indexes in the case of range partitioning.
    merged_indexes = lappend_int(merged_indexes, -1);
    ndatums++;
  } else {
    merged_bounds.kind = null;
  }
  // interleaved_parts is always NULL for join relations.
  merged_bounds.interleaved_parts = null;
  merged_bounds.nindexes = ndatums;
  merged_bounds.indexes = numbers(Int32Array, ndatums);
  pos = 0;
  for (let lc__state = { l: merged_indexes, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    merged_bounds.indexes[pos++] = lc.int_value;
  }
  merged_bounds.null_index = null_index;
  merged_bounds.default_index = default_index;
  return merged_bounds;
}

/**
 * get_range_partition
 *   Get the next non-dummy partition of a range-partitioned relation,
 *   returning the index of that partition
 *
 * *lb and *ub are set to the lower and upper bounds of that partition
 * respectively, and *lb_pos is advanced to the next lower bound, if any.
 */
export function get_range_partition(rel: RelOptInfo, bi: PartitionBoundInfoData, lb_pos: Arr<number>, lb: PartitionRangeBound, ub: PartitionRangeBound): number {
  let part_index: number = 0;
  do {
    part_index = get_range_partition_internal(bi, lb_pos, lb, ub);
    if (part_index === -1) {
      return -1;
    }
  } while (is_dummy_partition(rel, part_index));
  return part_index;
}

export function get_range_partition_internal(bi: PartitionBoundInfoData, lb_pos: Arr<number>, lb: PartitionRangeBound, ub: PartitionRangeBound): number {
  // Return the index as -1 if we've exhausted all lower bounds.
  if (lb_pos[0] >= bi.ndatums) {
    return -1;
  }
  // A lower bound should have at least one more bound after it.
  // Set the lower bound.
  lb.index = bi.indexes[lb_pos[0]];
  lb.datums = bi.datums[lb_pos[0]];
  lb.kind = bi.kind[lb_pos[0]];
  lb.lower = true;
  // Set the upper bound.
  ub.index = bi.indexes[lb_pos[0] + 1];
  ub.datums = bi.datums[lb_pos[0] + 1];
  ub.kind = bi.kind[lb_pos[0] + 1];
  ub.lower = false;
  // The index assigned to an upper bound should be valid.
  // Advance the position to the next lower bound.  If there are no bounds
  // left beyond the upper bound, we have reached the last lower bound.
  if (lb_pos[0] + 2 >= bi.ndatums) {
    lb_pos[0] = bi.ndatums;
  } else {
    // If the index assigned to the bound next to the upper bound isn't
    // valid, that is the next lower bound; else, the upper bound is also
    // the lower bound of the next range partition.
    if (bi.indexes[lb_pos[0] + 2] < 0) {
      lb_pos[0] = lb_pos[0] + 2;
    } else {
      lb_pos[0] = lb_pos[0] + 1;
    }
  }
  return ub.index;
}

/**
 * compare_range_partitions
 *   Compare the bounds of two range partitions, and return true if the
 *   two partitions overlap, false otherwise
 *
 * *lb_cmpval is set to -1, 0, or 1 if the outer partition's lower bound is
 * lower than, equal to, or higher than the inner partition's lower bound
 * respectively.  Likewise, *ub_cmpval is set to -1, 0, or 1 if the outer
 * partition's upper bound is lower than, equal to, or higher than the inner
 * partition's upper bound respectively.
 */
export function compare_range_partitions(partnatts: number, partsupfuncs: FmgrInfo, partcollations: Arr<Oid>, outer_lb: PartitionRangeBound, outer_ub: PartitionRangeBound, inner_lb: PartitionRangeBound, inner_ub: PartitionRangeBound, lb_cmpval: Arr<number>, ub_cmpval: Arr<number>): boolean {
  // Check if the outer partition's upper bound is lower than the inner
  // partition's lower bound; if so the partitions aren't overlapping.
  if (partition_rbound_cmp(partnatts, partsupfuncs, partcollations, outer_ub.datums, outer_ub.kind, outer_ub.lower, inner_lb) < 0) {
    lb_cmpval[0] = -1;
    ub_cmpval[0] = -1;
    return false;
  }
  // Check if the outer partition's lower bound is higher than the inner
  // partition's upper bound; if so the partitions aren't overlapping.
  if (partition_rbound_cmp(partnatts, partsupfuncs, partcollations, outer_lb.datums, outer_lb.kind, outer_lb.lower, inner_ub) > 0) {
    lb_cmpval[0] = 1;
    ub_cmpval[0] = 1;
    return false;
  }
  // All other cases indicate overlapping partitions.
  lb_cmpval[0] = partition_rbound_cmp(partnatts, partsupfuncs, partcollations, outer_lb.datums, outer_lb.kind, outer_lb.lower, inner_lb);
  ub_cmpval[0] = partition_rbound_cmp(partnatts, partsupfuncs, partcollations, outer_ub.datums, outer_ub.kind, outer_ub.lower, inner_ub);
  return true;
}

/**
 * get_merged_range_bounds
 *   Given the bounds of range partitions to be joined, determine the bounds
 *   of a merged partition produced from the range partitions
 *
 * *merged_lb and *merged_ub are set to the lower and upper bounds of the
 * merged partition.
 */
export function get_merged_range_bounds(partnatts: number, partsupfuncs: FmgrInfo, partcollations: Arr<Oid>, jointype: JoinType, outer_lb: PartitionRangeBound, outer_ub: PartitionRangeBound, inner_lb: PartitionRangeBound, inner_ub: PartitionRangeBound, lb_cmpval: number, ub_cmpval: number, merged_lb: PartitionRangeBound, merged_ub: PartitionRangeBound): void {
  switch (jointype) {
    case JOIN_INNER:
    case JOIN_SEMI:
      // An INNER/SEMI join will have the rows that fit both sides, so
      // the lower bound of the merged partition will be the higher of
      // the two lower bounds, and the upper bound of the merged
      // partition will be the lower of the two upper bounds.
      merged_lb.$set(lb_cmpval > 0 ? outer_lb : inner_lb);
      merged_ub.$set(ub_cmpval < 0 ? outer_ub : inner_ub);
      break;
    case JOIN_LEFT:
    case JOIN_ANTI:
      // A LEFT/ANTI join will have all the rows from the outer side, so
      // the bounds of the merged partition will be the same as the
      // outer bounds.
      merged_lb.$set(outer_lb);
      merged_ub.$set(outer_ub);
      break;
    case JOIN_FULL:
      // A FULL join will have all the rows from both sides, so the
      // lower bound of the merged partition will be the lower of the
      // two lower bounds, and the upper bound of the merged partition
      // will be the higher of the two upper bounds.
      merged_lb.$set(lb_cmpval < 0 ? outer_lb : inner_lb);
      merged_ub.$set(ub_cmpval > 0 ? outer_ub : inner_ub);
      break;
    default:
      throw elog(21, $c, 2758, 'get_merged_range_bounds')("unrecognized join type: %d", jointype | 0);
  }
}

/**
 * add_merged_range_bounds
 *   Add the bounds of a merged partition to the lists of range bounds
 */
export function add_merged_range_bounds(partnatts: number, partsupfuncs: FmgrInfo, partcollations: Arr<Oid>, merged_lb: PartitionRangeBound, merged_ub: PartitionRangeBound, merged_index: number, merged_datums: Arr<List>, merged_kinds: Arr<List>, merged_indexes: Arr<List>): void {
  let cmpval: number = 0;
  if (merged_datums[0] === null) {
    // First merged partition
    cmpval = 1;
  } else {
    const prev_ub = new PartitionRangeBound();
    // Get the last upper bound.
    prev_ub.index = list_last_cell(merged_indexes[0]).int_value;
    prev_ub.datums = list_last_cell(merged_datums[0]).ptr_value;
    prev_ub.kind = asArr(list_last_cell(merged_kinds[0]).ptr_value, "e32");
    prev_ub.lower = false;
    // We pass lower1 = false to partition_rbound_cmp() to prevent it from
    // considering the last upper bound to be smaller than the lower bound
    // of the merged partition when the values of the two range bounds
    // compare equal.
    cmpval = partition_rbound_cmp(partnatts, partsupfuncs, partcollations, merged_lb.datums, merged_lb.kind, false, prev_ub);
  }
  // If the lower bound is higher than the last upper bound, add the lower
  // bound with the index as -1 indicating that that is a lower bound; else,
  // the last upper bound will be reused as the lower bound of the merged
  // partition, so skip this.
  if (cmpval > 0) {
    merged_datums[0] = lappend(merged_datums[0], merged_lb.datums);
    merged_kinds[0] = lappend(merged_kinds[0], typed(merged_lb.kind, "e32"));
    merged_indexes[0] = lappend_int(merged_indexes[0], -1);
  }
  // Add the upper bound and index of the merged partition.
  merged_datums[0] = lappend(merged_datums[0], merged_ub.datums);
  merged_kinds[0] = lappend(merged_kinds[0], typed(merged_ub.kind, "e32"));
  merged_indexes[0] = lappend_int(merged_indexes[0], merged_index);
}

/**
 * partitions_are_ordered
 *   Determine whether the partitions described by 'boundinfo' are ordered,
 *   that is partitions appearing earlier in the PartitionDesc sequence
 *   contain partition keys strictly less than those appearing later.
 *   Also, if NULL values are possible, they must come in the last
 *   partition defined in the PartitionDesc.  'live_parts' marks which
 *   partitions we should include when checking the ordering.  Partitions
 *   that do not appear in 'live_parts' are ignored.
 *
 * If out of order, or there is insufficient info to know the order,
 * then we return false.
 */
export function partitions_are_ordered(boundinfo: PartitionBoundInfoData, live_parts: Bitmapset): boolean {
  switch (boundinfo.strategy) {
    case PARTITION_STRATEGY_RANGE:
      // RANGE-type partitioning guarantees that the partitions can be
      // scanned in the order that they're defined in the PartitionDesc
      // to provide sequential, non-overlapping ranges of tuples.
      // However, if a DEFAULT partition exists and it's contained
      // within live_parts, then the partitions are not ordered.
      if (boundinfo.default_index === -1 || !bms_is_member(boundinfo.default_index, live_parts)) {
        return true;
      }
      break;
    case PARTITION_STRATEGY_LIST:
      // LIST partitioned are ordered providing none of live_parts
      // overlap with the partitioned table's interleaved partitions.
      if (!bms_overlap(live_parts, boundinfo.interleaved_parts)) {
        return true;
      }
      break;
    case PARTITION_STRATEGY_HASH:
      break;
  }
  return false;
}

/**
 * check_new_partition_bound
 *
 * Checks if the new partition's bound overlaps any of the existing partitions
 * of parent.  Also performs additional checks as necessary per strategy.
 */
export function check_new_partition_bound(relname: Ptr, parent: RelationData, spec: PartitionBoundSpec, pstate: ParseState): void {
  const key: PartitionKeyData = RelationGetPartitionKey(parent);
  const partdesc: PartitionDescData = RelationGetPartitionDesc(parent, false);
  const boundinfo: PartitionBoundInfoData = partdesc.boundinfo;
  let with_: number = -1;
  let overlap: boolean = false;
  let overlap_location: number = -1;
  if (spec.is_default) {
    // The default partition bound never conflicts with any other
    // partition's; if that's what we're attaching, the only possible
    // problem is that one already exists, so check for that and we're
    // done.
    if (boundinfo === null || boundinfo.default_index === -1) {
      return;
    }
    // Default partition already exists, error out.
    throw ereport(21, $c, 2910, 'check_new_partition_bound')(errcode(117833860), errmsg("partition \"%s\" conflicts with existing default partition \"%s\"", relname, get_rel_name(partdesc.oids[boundinfo.default_index])), parser_errposition(pstate, spec.location));
  }
  switch (key.strategy) {
    case PARTITION_STRATEGY_HASH:
      {
        if (partdesc.nparts > 0) {
          let greatest_modulus: bigint = 0n;
          let remainder: bigint = 0n;
          let offset: number = 0;
          // Check rule that every modulus must be a factor of the
          // next larger modulus.  (For example, if you have a bunch
          // of partitions that all have modulus 5, you can add a
          // new partition with modulus 10 or a new partition with
          // modulus 15, but you cannot add both a partition with
          // modulus 10 and a partition with modulus 15, because 10
          // is not a factor of 15.)  We need only check the next
          // smaller and next larger existing moduli, relying on
          // previous enforcement of this rule to be sure that the
          // rest are in line.
          // Get the greatest (modulus, remainder) pair contained in
          // boundinfo->datums that is less than or equal to the
          // (spec->modulus, spec->remainder) pair.
          offset = partition_hash_bsearch(boundinfo, spec.modulus, spec.remainder);
          if (offset < 0) {
            let next_modulus: number = 0;
            // All existing moduli are greater or equal, so the
            // new one must be a factor of the smallest one, which
            // is first in the boundinfo.
            next_modulus = DatumGetInt32(boundinfo.datums[0][0]);
            if (next_modulus % spec.modulus !== 0) {
              throw ereport(21, $c, 2962, 'check_new_partition_bound')(errcode(117833860), errmsg("every hash partition modulus must be a factor of the next larger modulus"), errdetail("The new modulus %d is not a factor of %d, the modulus of existing partition \"%s\".", spec.modulus, next_modulus, get_rel_name(partdesc.oids[0])));
            }
          } else {
            let prev_modulus: number = 0;
            // We found the largest (modulus, remainder) pair less
            // than or equal to the new one.  That modulus must be
            // a divisor of, or equal to, the new modulus.
            prev_modulus = DatumGetInt32(boundinfo.datums[offset][0]);
            if (spec.modulus % prev_modulus !== 0) {
              throw ereport(21, $c, 2981, 'check_new_partition_bound')(errcode(117833860), errmsg("every hash partition modulus must be a factor of the next larger modulus"), errdetail("The new modulus %d is not divisible by %d, the modulus of existing partition \"%s\".", spec.modulus, prev_modulus, get_rel_name(partdesc.oids[offset])));
            }
            if (offset + 1 < boundinfo.ndatums) {
              let next_modulus: number = 0;
              // Look at the next higher (modulus, remainder)
              // pair.  That could have the same modulus and a
              // larger remainder than the new pair, in which
              // case we're good.  If it has a larger modulus,
              // the new modulus must divide that one.
              next_modulus = DatumGetInt32(boundinfo.datums[offset + 1][0]);
              if (next_modulus % spec.modulus !== 0) {
                throw ereport(21, $c, 3003, 'check_new_partition_bound')(errcode(117833860), errmsg("every hash partition modulus must be a factor of the next larger modulus"), errdetail("The new modulus %d is not a factor of %d, the modulus of existing partition \"%s\".", spec.modulus, next_modulus, get_rel_name(partdesc.oids[offset + 1])));
              }
            }
          }
          greatest_modulus = BigInt(boundinfo.nindexes);
          remainder = BigInt(spec.remainder);
          // Normally, the lowest remainder that could conflict with
          // the new partition is equal to the remainder specified
          // for the new partition, but when the new partition has a
          // modulus higher than any used so far, we need to adjust.
          if (remainder >= greatest_modulus) {
            remainder = remainder % greatest_modulus;
          }
          // Check every potentially-conflicting remainder.
          do {
            if (boundinfo.indexes[Number(remainder)] !== -1) {
              overlap = true;
              overlap_location = spec.location;
              with_ = boundinfo.indexes[Number(remainder)];
              break;
            }
            remainder = BigInt.asIntN(64, remainder + BigInt(spec.modulus));
          } while (remainder < greatest_modulus);
        }
        break;
      }
    case PARTITION_STRATEGY_LIST:
      {
        if (partdesc.nparts > 0) {
          let cell: ListCell = null;
          for (let cell__state = { l: spec.listdatums, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
            const val: Const = cell.ptr_value;
            overlap_location = val.location;
            if (!val.constisnull) {
              let offset: number = 0;
              const equal = [false];
              offset = partition_list_bsearch(key.partsupfunc, key.partcollation, boundinfo, val.constvalue, equal);
              if (offset >= 0 && equal[0]) {
                overlap = true;
                with_ = boundinfo.indexes[offset];
                break;
              }
            } else if (boundinfo.null_index !== -1) {
              overlap = true;
              with_ = boundinfo.null_index;
              break;
            }
          }
        }
        break;
      }
    case PARTITION_STRATEGY_RANGE:
      {
        let lower: PartitionRangeBound = null;
        let upper: PartitionRangeBound = null;
        const cmpval = [0];
        lower = make_one_partition_rbound(key, -1, spec.lowerdatums, true);
        upper = make_one_partition_rbound(key, -1, spec.upperdatums, false);
        // First check if the resulting range would be empty with
        // specified lower and upper bounds.  partition_rbound_cmp
        // cannot return zero here, since the lower-bound flags are
        // different.
        cmpval[0] = partition_rbound_cmp(key.partnatts, key.partsupfunc, key.partcollation, lower.datums, lower.kind, true, upper);
        if (cmpval[0] > 0) {
          // Point to problematic key in the lower datums list.
          const datum: PartitionRangeDatum = list_nth(spec.lowerdatums, cmpval[0] - 1);
          throw ereport(21, $c, 3117, 'check_new_partition_bound')(errcode(117833860), errmsg("empty range bound specified for partition \"%s\"", relname), errdetail("Specified lower bound %s is greater than or equal to upper bound %s.", get_range_partbound_string(spec.lowerdatums), get_range_partbound_string(spec.upperdatums)), parser_errposition(pstate, datum.location));
        }
        if (partdesc.nparts > 0) {
          let offset: number = 0;
          // Test whether the new lower bound (which is treated
          // inclusively as part of the new partition) lies inside
          // an existing partition, or in a gap.
          //
          // If it's inside an existing partition, the bound at
          // offset + 1 will be the upper bound of that partition,
          // and its index will be >= 0.
          //
          // If it's in a gap, the bound at offset + 1 will be the
          // lower bound of the next partition, and its index will
          // be -1. This is also true if there is no next partition,
          // since the index array is initialised with an extra -1
          // at the end.
          offset = partition_range_bsearch(key.partnatts, key.partsupfunc, key.partcollation, boundinfo, lower, cmpval);
          if (boundinfo.indexes[offset + 1] < 0) {
            // Check that the new partition will fit in the gap.
            // For it to fit, the new upper bound must be less
            // than or equal to the lower bound of the next
            // partition, if there is one.
            if (offset + 1 < boundinfo.ndatums) {
              let datums: Arr<Datum> = null;
              let kind: Arr<PartitionRangeDatumKind> = null;
              let is_lower: boolean = false;
              datums = boundinfo.datums[offset + 1];
              kind = boundinfo.kind[offset + 1];
              is_lower = boundinfo.indexes[offset + 1] === -1;
              cmpval[0] = partition_rbound_cmp(key.partnatts, key.partsupfunc, key.partcollation, datums, kind, is_lower, upper);
              if (cmpval[0] < 0) {
                // Point to problematic key in the upper
                // datums list.
                const datum: PartitionRangeDatum = list_nth(spec.upperdatums, abs(cmpval[0]) - 1);
                // The new partition overlaps with the
                // existing partition between offset + 1 and
                // offset + 2.
                overlap = true;
                overlap_location = datum.location;
                with_ = boundinfo.indexes[offset + 2];
              }
            }
          } else {
            // The new partition overlaps with the existing
            // partition between offset and offset + 1.
            let datum: PartitionRangeDatum = null;
            // Point to problematic key in the lower datums list;
            // if we have equality, point to the first one.
            datum = cmpval[0] === 0 ? list_nth_cell(spec.lowerdatums, 0).ptr_value : list_nth(spec.lowerdatums, abs(cmpval[0]) - 1);
            overlap = true;
            overlap_location = datum.location;
            with_ = boundinfo.indexes[offset + 1];
          }
        }
        break;
      }
  }
  if (overlap) {
    throw ereport(21, $c, 3227, 'check_new_partition_bound')(errcode(117833860), errmsg("partition \"%s\" would overlap partition \"%s\"", relname, get_rel_name(partdesc.oids[with_])), parser_errposition(pstate, overlap_location));
  }
}

/**
 * check_default_partition_contents
 *
 * This function checks if there exists a row in the default partition that
 * would properly belong to the new partition being added.  If it finds one,
 * it throws an error.
 */
export function check_default_partition_contents(parent: RelationData, default_rel: RelationData, new_spec: PartitionBoundSpec): void {
  let new_part_constraints: List = null;
  let def_part_constraints: List = null;
  let all_parts: List = null;
  let lc: ListCell = null;
  new_part_constraints = new_spec.strategy === PARTITION_STRATEGY_LIST ? get_qual_for_list(parent, new_spec) : get_qual_for_range(parent, new_spec, false);
  def_part_constraints = get_proposed_default_constraint(new_part_constraints);
  // Map the Vars in the constraint expression from parent's attnos to
  // default_rel's.
  def_part_constraints = map_partition_varattnos(def_part_constraints, 1, default_rel, parent);
  // If the existing constraints on the default partition imply that it will
  // not contain any row that would belong to the new partition, we can
  // avoid scanning the default partition.
  if (PartConstraintImpliedByRelConstraint(default_rel, def_part_constraints)) {
    ereport(14, $c, 3272, 'check_default_partition_contents')?.(errmsg_internal("updated partition constraint for default partition \"%s\" is implied by existing constraints", default_rel.rd_rel.relname.data));
    return;
  }
  // Scan the default partition and its subpartitions, and check for rows
  // that do not satisfy the revised partition constraints.
  if (default_rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    all_parts = find_all_inheritors(default_rel.rd_id, AccessExclusiveLock, null);
  } else {
    all_parts = list_make1_impl(T_OidList, list_make_oid_cell(default_rel.rd_id));
  }
  for (let lc__state = { l: all_parts, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const part_relid: Oid = lc.oid_value;
    let part_rel: RelationData = null;
    let partition_constraint: Expr = null;
    let estate: EState = null;
    let partqualstate: ExprState = null;
    let snapshot: SnapshotData = null;
    let econtext: ExprContext = null;
    let scan: TableScanDescData = null;
    let oldCxt: MemoryContextData = null;
    let tupslot: TupleTableSlot = null;
    // Lock already taken above.
    if (part_relid !== default_rel.rd_id) {
      part_rel = table_open(part_relid, NoLock);
      // Map the Vars in the constraint expression from default_rel's
      // the sub-partition's.
      partition_constraint = make_ands_explicit(def_part_constraints);
      partition_constraint = map_partition_varattnos(partition_constraint as any as List, 1, part_rel, default_rel) as any as Expr;
      // If the partition constraints on default partition child imply
      // that it will not contain any row that would belong to the new
      // partition, we can avoid scanning the child table.
      if (PartConstraintImpliedByRelConstraint(part_rel, def_part_constraints)) {
        ereport(14, $c, 3323, 'check_default_partition_contents')?.(errmsg_internal("updated partition constraint for default partition \"%s\" is implied by existing constraints", part_rel.rd_rel.relname.data));
        table_close(part_rel, NoLock);
        continue;
      }
    } else {
      part_rel = default_rel;
      partition_constraint = make_ands_explicit(def_part_constraints);
    }
    // Only RELKIND_RELATION relations (i.e. leaf partitions) need to be
    // scanned.
    if (part_rel.rd_rel.relkind !== RELKIND_RELATION) {
      if (part_rel.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
        ereport(19, $c, 3344, 'check_default_partition_contents')?.(errcode(67391682), errmsg("skipped scanning foreign table \"%s\" which is a partition of default partition \"%s\"", part_rel.rd_rel.relname.data, default_rel.rd_rel.relname.data));
      }
      if (default_rel.rd_id !== part_rel.rd_id) {
        table_close(part_rel, NoLock);
      }
      continue;
    }
    estate = CreateExecutorState();
    // Build expression execution states for partition check quals
    partqualstate = ExecPrepareExpr(partition_constraint, estate);
    econtext = estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate);
    snapshot = RegisterSnapshot(GetLatestSnapshot());
    tupslot = table_slot_create(part_rel, estate.es_tupleTable$);
    scan = table_beginscan(part_rel, snapshot, 0, null, SO_NONE);
    // Switch to per-tuple memory context and reset it for each tuple
    // produced, so we don't leak memory.
    oldCxt = MemoryContextSwitchTo((estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
    while (table_scan_getnextslot(scan, ForwardScanDirection, tupslot)) {
      econtext.ecxt_scantuple = tupslot;
      if (!ExecCheck(partqualstate, econtext)) {
        throw ereport(21, $c, 3378, 'check_default_partition_contents')(errcode(67391682), errmsg("updated partition constraint for default partition \"%s\" would be violated by some row", default_rel.rd_rel.relname.data), errtable(default_rel));
      }
      MemoryContextReset(econtext.ecxt_per_tuple_memory);
      CHECK_FOR_INTERRUPTS();
    }
    MemoryContextSwitchTo(oldCxt);
    table_endscan(scan);
    UnregisterSnapshot(snapshot);
    ExecDropSingleTupleTableSlot(tupslot);
    FreeExecutorState(estate);
    if (default_rel.rd_id !== part_rel.rd_id) {
      table_close(part_rel, NoLock); // keep the lock until commit
    }
  }
}

/**
 * get_hash_partition_greatest_modulus
 *
 * Returns the greatest modulus of the hash partition bound.
 * This is no longer used in the core code, but we keep it around
 * in case external modules are using it.
 */
export function get_hash_partition_greatest_modulus(bound: PartitionBoundInfoData): number {
  return bound.nindexes;
}

/**
 * make_one_partition_rbound
 *
 * Return a PartitionRangeBound given a list of PartitionRangeDatum elements
 * and a flag telling whether the bound is lower or not.  Made into a function
 * because there are multiple sites that want to use this facility.
 */
export function make_one_partition_rbound(key: PartitionKeyData, index: number, datums: List, lower: boolean): PartitionRangeBound {
  let bound: PartitionRangeBound = null;
  let lc: ListCell = null;
  let i: number = 0;
  bound = new PartitionRangeBound();
  bound.index = index;
  bound.datums = newArray<Datum>(key.partnatts, 0);
  bound.kind = numbers(Int32Array, key.partnatts);
  bound.lower = lower;
  i = 0;
  for (let lc__state = { l: datums, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const datum: PartitionRangeDatum = lc.ptr_value;
    // What's contained in this range datum?
    bound.kind[i] = datum.kind;
    if ((datum.kind | 0) === PARTITION_RANGE_DATUM_VALUE) {
      const val: Const = datum.value as any as Const;
      if (val.constisnull) {
        throw elog(21, $c, 3448, 'make_one_partition_rbound')("invalid range bound datum");
      }
      bound.datums[i] = val.constvalue;
    }
    i++;
  }
  return bound;
}

/**
 * partition_rbound_cmp
 *
 * For two range bounds this decides whether the 1st one (specified by
 * datums1, kind1, and lower1) is <, =, or > the bound specified in *b2.
 *
 * 0 is returned if they are equal, otherwise a non-zero integer whose sign
 * indicates the ordering, and whose absolute value gives the 1-based
 * partition key number of the first mismatching column.
 *
 * partnatts, partsupfunc and partcollation give the number of attributes in the
 * bounds to be compared, comparison function to be used and the collations of
 * attributes, respectively.
 *
 * Note that if the values of the two range bounds compare equal, then we take
 * into account whether they are upper or lower bounds, and an upper bound is
 * considered to be smaller than a lower bound. This is important to the way
 * that RelationBuildPartitionDesc() builds the PartitionBoundInfoData
 * structure, which only stores the upper bound of a common boundary between
 * two contiguous partitions.
 */
export function partition_rbound_cmp(partnatts: number, partsupfunc: FmgrInfo, partcollation: Arr<Oid>, datums1: Arr<Datum>, kind1: Arr<PartitionRangeDatumKind>, lower1: boolean, b2: PartitionRangeBound): number {
  let colnum: number = 0;
  let cmpval: number = 0; // placate compiler
  let i: number = 0;
  const datums2: Arr<Datum> = b2.datums;
  const kind2: Arr<PartitionRangeDatumKind> = b2.kind;
  const lower2: boolean = b2.lower;
  for (i = 0; i < partnatts; i++) {
    // Track column number in case we need it for result
    colnum++;
    // First, handle cases where the column is unbounded, which should not
    // invoke the comparison procedure, and should not consider any later
    // columns. Note that the PartitionRangeDatumKind enum elements
    // compare the same way as the values they represent.
    if ((kind1[i] | 0) < (kind2[i] | 0)) {
      return -colnum;
    } else if ((kind1[i] | 0) > (kind2[i] | 0)) {
      return colnum;
    } else if ((kind1[i] | 0) !== PARTITION_RANGE_DATUM_VALUE) {
      // The column bounds are both MINVALUE or both MAXVALUE. No later
      // columns should be considered, but we still need to compare
      // whether they are upper or lower bounds.
      break;
    }
    cmpval = DatumGetInt32(FunctionCall2Coll(FmgrInfo.at(partsupfunc, i), partcollation[i], datums1[i], datums2[i]));
    if (cmpval !== 0) {
      break;
    }
  }
  // If the comparison is anything other than equal, we're done. If they
  // compare equal though, we still have to consider whether the boundaries
  // are inclusive or exclusive.  Exclusive one is considered smaller of the
  // two.
  if (cmpval === 0 && lower1 !== lower2) {
    cmpval = lower1 ? 1 : -1;
  }
  return cmpval === 0 ? 0 : cmpval < 0 ? -colnum : colnum;
}

/**
 * partition_rbound_datum_cmp
 *
 * Return whether range bound (specified in rb_datums and rb_kind)
 * is <, =, or > partition key of tuple (tuple_datums)
 *
 * n_tuple_datums, partsupfunc and partcollation give number of attributes in
 * the bounds to be compared, comparison function to be used and the collations
 * of attributes resp.
 */
export function partition_rbound_datum_cmp(partsupfunc: FmgrInfo, partcollation: Arr<Oid>, rb_datums: Arr<Datum>, rb_kind: Arr<PartitionRangeDatumKind>, tuple_datums: Arr<Datum>, n_tuple_datums: number): number {
  let i: number = 0;
  let cmpval: number = -1;
  for (i = 0; i < n_tuple_datums; i++) {
    if ((rb_kind[i] | 0) === PARTITION_RANGE_DATUM_MINVALUE) {
      return -1;
    } else if ((rb_kind[i] | 0) === PARTITION_RANGE_DATUM_MAXVALUE) {
      return 1;
    }
    cmpval = DatumGetInt32(FunctionCall2Coll(FmgrInfo.at(partsupfunc, i), partcollation[i], rb_datums[i], tuple_datums[i]));
    if (cmpval !== 0) {
      break;
    }
  }
  return cmpval;
}

/**
 * partition_hbound_cmp
 *
 * Compares modulus first, then remainder if modulus is equal.
 */
export function partition_hbound_cmp(modulus1: number, remainder1: number, modulus2: number, remainder2: number): number {
  if (modulus1 < modulus2) {
    return -1;
  }
  if (modulus1 > modulus2) {
    return 1;
  }
  if (modulus1 === modulus2 && remainder1 !== remainder2) {
    return remainder1 > remainder2 ? 1 : -1;
  }
  return 0;
}

/**
 * partition_list_bsearch
 *   Returns the index of the greatest bound datum that is less than equal
 *     to the given value or -1 if all of the bound datums are greater
 *
 * *is_equal is set to true if the bound datum at the returned index is equal
 * to the input value.
 */
export function partition_list_bsearch(partsupfunc: FmgrInfo, partcollation: Arr<Oid>, boundinfo: PartitionBoundInfoData, value: Datum, is_equal: Arr<boolean>): number {
  let lo: number = 0;
  let hi: number = 0;
  let mid: number = 0;
  lo = -1;
  hi = boundinfo.ndatums - 1;
  while (lo < hi) {
    let cmpval: number = 0;
    mid = Math.trunc((lo + hi + 1) / 2);
    cmpval = DatumGetInt32(FunctionCall2Coll(partsupfunc, partcollation[0], boundinfo.datums[mid][0], value));
    if (cmpval <= 0) {
      lo = mid;
      is_equal[0] = cmpval === 0;
      if (is_equal[0]) {
        break;
      }
    } else {
      hi = mid - 1;
    }
  }
  return lo;
}

/**
 * partition_range_bsearch
 *   Returns the index of the greatest range bound that is less than or
 *   equal to the given range bound or -1 if all of the range bounds are
 *   greater
 *
 * Upon return from this function, *cmpval is set to 0 if the bound at the
 * returned index matches the input range bound exactly, otherwise a
 * non-zero integer whose sign indicates the ordering, and whose absolute
 * value gives the 1-based partition key number of the first mismatching
 * column.
 */
export function partition_range_bsearch(partnatts: number, partsupfunc: FmgrInfo, partcollation: Arr<Oid>, boundinfo: PartitionBoundInfoData, probe: PartitionRangeBound, cmpval: Arr<number>): number {
  let lo: number = 0;
  let hi: number = 0;
  let mid: number = 0;
  lo = -1;
  hi = boundinfo.ndatums - 1;
  while (lo < hi) {
    mid = Math.trunc((lo + hi + 1) / 2);
    cmpval[0] = partition_rbound_cmp(partnatts, partsupfunc, partcollation, boundinfo.datums[mid], boundinfo.kind[mid], boundinfo.indexes[mid] === -1, probe);
    if (cmpval[0] <= 0) {
      lo = mid;
      if (cmpval[0] === 0) {
        break;
      }
    } else {
      hi = mid - 1;
    }
  }
  return lo;
}

/**
 * partition_range_datum_bsearch
 *   Returns the index of the greatest range bound that is less than or
 *   equal to the given tuple or -1 if all of the range bounds are greater
 *
 * *is_equal is set to true if the range bound at the returned index is equal
 * to the input tuple.
 */
export function partition_range_datum_bsearch(partsupfunc: FmgrInfo, partcollation: Arr<Oid>, boundinfo: PartitionBoundInfoData, nvalues: number, values: Arr<Datum>, is_equal: Arr<boolean>): number {
  let lo: number = 0;
  let hi: number = 0;
  let mid: number = 0;
  lo = -1;
  hi = boundinfo.ndatums - 1;
  while (lo < hi) {
    let cmpval: number = 0;
    mid = Math.trunc((lo + hi + 1) / 2);
    cmpval = partition_rbound_datum_cmp(partsupfunc, partcollation, boundinfo.datums[mid], boundinfo.kind[mid], values, nvalues);
    if (cmpval <= 0) {
      lo = mid;
      is_equal[0] = cmpval === 0;
      if (is_equal[0]) {
        break;
      }
    } else {
      hi = mid - 1;
    }
  }
  return lo;
}

/**
 * partition_hash_bsearch
 *   Returns the index of the greatest (modulus, remainder) pair that is
 *   less than or equal to the given (modulus, remainder) pair or -1 if
 *   all of them are greater
 */
export function partition_hash_bsearch(boundinfo: PartitionBoundInfoData, modulus: number, remainder: number): number {
  let lo: number = 0;
  let hi: number = 0;
  let mid: number = 0;
  lo = -1;
  hi = boundinfo.ndatums - 1;
  while (lo < hi) {
    let cmpval: number = 0;
    let bound_modulus: number = 0;
    let bound_remainder: number = 0;
    mid = Math.trunc((lo + hi + 1) / 2);
    bound_modulus = DatumGetInt32(boundinfo.datums[mid][0]);
    bound_remainder = DatumGetInt32(boundinfo.datums[mid][1]);
    cmpval = partition_hbound_cmp(bound_modulus, bound_remainder, modulus, remainder);
    if (cmpval <= 0) {
      lo = mid;
      if (cmpval === 0) {
        break;
      }
    } else {
      hi = mid - 1;
    }
  }
  return lo;
}

/**
 * qsort_partition_hbound_cmp
 *
 * Hash bounds are sorted by modulus, then by remainder.
 */
export function qsort_partition_hbound_cmp(a: any, b: any): number {
  const h1: PartitionHashBound = a;
  const h2: PartitionHashBound = b;
  return partition_hbound_cmp(h1.modulus, h1.remainder, h2.modulus, h2.remainder);
}

/**
 * qsort_partition_list_value_cmp
 *
 * Compare two list partition bound datums.
 */
export function qsort_partition_list_value_cmp(a: any, b: any, arg: any): number {
  const val1: Datum = a.value;
  const val2: Datum = b.value;
  const key: PartitionKeyData = arg;
  return DatumGetInt32(FunctionCall2Coll(key.partsupfunc, key.partcollation[0], val1, val2));
}

/**
 * qsort_partition_rbound_cmp
 *
 * Used when sorting range bounds across all range partitions.
 */
export function qsort_partition_rbound_cmp(a: any, b: any, arg: any): number {
  const b1: PartitionRangeBound = a[0];
  const b2: PartitionRangeBound = b[0];
  const key: PartitionKeyData = arg;
  return partition_rbound_cmp(key.partnatts, key.partsupfunc, key.partcollation, b1.datums, b1.kind, b1.lower, b2);
}

/**
 * get_partition_operator
 *
 * Return oid of the operator of the given strategy for the given partition
 * key column.  It is assumed that the partitioning key is of the same type as
 * the chosen partitioning opclass, or at least binary-compatible.  In the
 * latter case, *need_relabel is set to true if the opclass is not of a
 * polymorphic type (indicating a RelabelType node needed on top), otherwise
 * false.
 */
export function get_partition_operator(key: PartitionKeyData, col: number, strategy: StrategyNumber, need_relabel: Arr<boolean>): Oid {
  let operoid: Oid = 0;
  // Get the operator in the partitioning opfamily using the opclass'
  // declared input type as both left- and righttype.
  operoid = get_opfamily_member(key.partopfamily[col], key.partopcintype[col], key.partopcintype[col], toInt16(strategy));
  if (operoid === 0) {
    throw elog(21, $c, 3838, 'get_partition_operator')("missing operator %d(%u,%u) in partition opfamily %u", strategy, key.partopcintype[col], key.partopcintype[col], key.partopfamily[col]);
  }
  // If the partition key column is not of the same type as the operator
  // class and not polymorphic, tell caller to wrap the non-Const expression
  // in a RelabelType.  This matches what parse_coerce.c does.
  need_relabel[0] = key.parttypid[col] !== key.partopcintype[col] && key.partopcintype[col] !== RECORDOID && !(key.partopcintype[col] === 2283 || key.partopcintype[col] === 2277 || key.partopcintype[col] === 2776 || key.partopcintype[col] === 3500 || key.partopcintype[col] === 3831 || key.partopcintype[col] === 4537 || (key.partopcintype[col] === 5077 || key.partopcintype[col] === 5078 || key.partopcintype[col] === 5079 || key.partopcintype[col] === 5080 || key.partopcintype[col] === 4538));
  return operoid;
}

/**
 * make_partition_op_expr
 *   Returns an Expr for the given partition key column with arg1 and
 *   arg2 as its leftop and rightop, respectively
 */
export function make_partition_op_expr(key: PartitionKeyData, keynum: number, strategy: number, arg1: Expr, arg2: Expr): Expr {
  let operoid: Oid = 0;
  const need_relabel = [false];
  let result: Expr = null;
  // Get the correct btree operator for this partitioning column
  operoid = get_partition_operator(key, keynum, strategy, need_relabel);
  // Chosen operator may be such that the non-Const operand needs to be
  // coerced, so apply the same; see the comment in
  // get_partition_operator().
  if ((arg1 as any as Node).type !== T_Const && (need_relabel[0] || key.partcollation[keynum] !== key.parttypcoll[keynum])) {
    arg1 = makeRelabelType(arg1, key.partopcintype[keynum], -1, key.partcollation[keynum], COERCE_EXPLICIT_CAST);
  }
  // Generate the actual expression
  switch (key.strategy) {
    case PARTITION_STRATEGY_LIST:
      {
        const elems: List = arg2 as any as List;
        const nelems: number = list_length(elems);
        if (nelems > 1 && get_element_type(key.parttypid[keynum]) === 0) {
          let arrexpr: ArrayExpr = null;
          let saopexpr: ScalarArrayOpExpr = null;
          // Construct an ArrayExpr for the right-hand inputs
          arrexpr = makeNode(ArrayExpr, T_ArrayExpr);
          arrexpr.array_typeid = get_array_type(key.parttypid[keynum]);
          arrexpr.array_collid = key.parttypcoll[keynum];
          arrexpr.element_typeid = key.parttypid[keynum];
          arrexpr.elements = elems;
          arrexpr.multidims = false;
          arrexpr.location = -1;
          // Build leftop = ANY (rightop)
          saopexpr = makeNode(ScalarArrayOpExpr, T_ScalarArrayOpExpr);
          saopexpr.opno = operoid;
          saopexpr.opfuncid = get_opcode(operoid);
          saopexpr.hashfuncid = InvalidOid;
          saopexpr.negfuncid = InvalidOid;
          saopexpr.useOr = true;
          saopexpr.inputcollid = key.partcollation[keynum];
          saopexpr.args = list_make2_impl(T_List, list_make_ptr_cell(arg1), list_make_ptr_cell(arrexpr));
          saopexpr.location = -1;
          result = saopexpr;
        } else {
          let elemops: List = null;
          let lc: ListCell = null;
          for (let lc__state = { l: elems, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
            const elem: Expr = lc.ptr_value;
            let elemop: Expr = null;
            elemop = make_opclause(operoid, BOOLOID, false, arg1, elem, InvalidOid, key.partcollation[keynum]);
            elemops = lappend(elemops, elemop);
          }
          result = nelems > 1 ? makeBoolExpr(OR_EXPR, elemops, -1) : list_nth_cell(elemops, 0).ptr_value;
        }
        break;
      }
    case PARTITION_STRATEGY_RANGE:
      result = make_opclause(operoid, BOOLOID, false, arg1, arg2, InvalidOid, key.partcollation[keynum]);
      break;
    case PARTITION_STRATEGY_HASH:
      break;
  }
  return result;
}

/**
 * get_qual_for_hash
 *
 * Returns a CHECK constraint expression to use as a hash partition's
 * constraint, given the parent relation and partition bound structure.
 *
 * The partition constraint for a hash partition is always a call to the
 * built-in function satisfies_hash_partition().
 */
export function get_qual_for_hash(parent: RelationData, spec: PartitionBoundSpec): List {
  const key: PartitionKeyData = RelationGetPartitionKey(parent);
  let fexpr: FuncExpr = null;
  let relidConst: Node = null;
  let modulusConst: Node = null;
  let remainderConst: Node = null;
  let args: List = null;
  let partexprs_item: ListCell = null;
  let i: number = 0;
  // Fixed arguments.
  relidConst = makeConst(OIDOID, -1, InvalidOid, 4, ObjectIdGetDatum(parent.rd_id), false, true) as any as Node;
  modulusConst = makeConst(INT4OID, -1, InvalidOid, 4, Int32GetDatum(spec.modulus), false, true) as any as Node;
  remainderConst = makeConst(INT4OID, -1, InvalidOid, 4, Int32GetDatum(spec.remainder), false, true) as any as Node;
  args = list_make3_impl(T_List, list_make_ptr_cell(relidConst), list_make_ptr_cell(modulusConst), list_make_ptr_cell(remainderConst));
  partexprs_item = list_head(key.partexprs);
  // Add an argument for each key column.
  for (i = 0; i < key.partnatts; i++) {
    let keyCol: Node = null;
    // Left operand
    if (key.partattrs[i] !== 0) {
      keyCol = makeVar(1, key.partattrs[i], key.parttypid[i], key.parttypmod[i], key.parttypcoll[i], 0) as any as Node;
    } else {
      keyCol = copyObjectImpl(partexprs_item.ptr_value);
      partexprs_item = lnext(key.partexprs, partexprs_item);
    }
    args = lappend(args, keyCol);
  }
  fexpr = makeFuncExpr(F_SATISFIES_HASH_PARTITION, BOOLOID, args, InvalidOid, InvalidOid, COERCE_EXPLICIT_CALL);
  return list_make1_impl(T_List, list_make_ptr_cell(fexpr));
}

/**
 * get_qual_for_list
 *
 * Returns an implicit-AND list of expressions to use as a list partition's
 * constraint, given the parent relation and partition bound structure.
 *
 * The function returns NIL for a default partition when it's the only
 * partition since in that case there is no constraint.
 */
export function get_qual_for_list(parent: RelationData, spec: PartitionBoundSpec): List {
  const key: PartitionKeyData = RelationGetPartitionKey(parent);
  let result: List = null;
  let keyCol: Expr = null;
  let opexpr: Expr = null;
  let nulltest: NullTest = null;
  let cell: ListCell = null;
  let elems: List = null;
  let list_has_null: boolean = false;
  // Only single-column list partitioning is supported, so we are worried
  // only about the partition key with index 0.
  // Construct Var or expression representing the partition column
  if (key.partattrs[0] !== 0) {
    keyCol = makeVar(1, key.partattrs[0], key.parttypid[0], key.parttypmod[0], key.parttypcoll[0], 0);
  } else {
    keyCol = copyObjectImpl(list_nth_cell(key.partexprs, 0).ptr_value);
  }
  // For default list partition, collect datums for all the partitions. The
  // default partition constraint should check that the partition key is
  // equal to none of those.
  if (spec.is_default) {
    let i: number = 0;
    let ndatums: number = 0;
    const pdesc: PartitionDescData = RelationGetPartitionDesc(parent, false);
    const boundinfo: PartitionBoundInfoData = pdesc.boundinfo;
    if (boundinfo) {
      ndatums = boundinfo.ndatums;
      if (boundinfo.null_index !== -1) {
        list_has_null = true;
      }
    }
    // If default is the only partition, there need not be any partition
    // constraint on it.
    if (ndatums === 0 && !list_has_null) {
      return null;
    }
    for (i = 0; i < ndatums; i++) {
      let val: Const = null;
      // Construct Const from known-not-null datum.  We must be careful
      // to copy the value, because our result has to be able to outlive
      // the relcache entry we're copying from.
      val = makeConst(key.parttypid[0], key.parttypmod[0], key.parttypcoll[0], key.parttyplen[0], datumCopy(boundinfo.datums[i][0], key.parttypbyval[0], key.parttyplen[0]), false, key.parttypbyval[0]);
      // isnull
      elems = lappend(elems, val);
    }
  } else {
    // Create list of Consts for the allowed values, excluding any nulls.
    for (let cell__state = { l: spec.listdatums, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      const val: Const = cell.ptr_value;
      if (val.constisnull) {
        list_has_null = true;
      } else {
        elems = lappend(elems, copyObjectImpl(val));
      }
    }
  }
  if (elems) {
    // Generate the operator expression from the non-null partition
    // values.
    opexpr = make_partition_op_expr(key, 0, BTEqualStrategyNumber, keyCol, elems as any as Expr);
  } else {
    // If there are no partition values, we don't need an operator
    // expression.
    opexpr = null;
  }
  if (!list_has_null) {
    // Gin up a "col IS NOT NULL" test that will be ANDed with the main
    // expression.  This might seem redundant, but the partition routing
    // machinery needs it.
    nulltest = makeNode(NullTest, T_NullTest);
    nulltest.arg = keyCol;
    nulltest.nulltesttype = IS_NOT_NULL;
    nulltest.argisrow = false;
    nulltest.location = -1;
    result = opexpr ? list_make2_impl(T_List, list_make_ptr_cell(nulltest), list_make_ptr_cell(opexpr)) : list_make1_impl(T_List, list_make_ptr_cell(nulltest));
  } else {
    // Gin up a "col IS NULL" test that will be OR'd with the main
    // expression.
    nulltest = makeNode(NullTest, T_NullTest);
    nulltest.arg = keyCol;
    nulltest.nulltesttype = IS_NULL;
    nulltest.argisrow = false;
    nulltest.location = -1;
    if (opexpr) {
      let or: Expr = null;
      or = makeBoolExpr(OR_EXPR, list_make2_impl(T_List, list_make_ptr_cell(nulltest), list_make_ptr_cell(opexpr)), -1);
      result = list_make1_impl(T_List, list_make_ptr_cell(or));
    } else {
      result = list_make1_impl(T_List, list_make_ptr_cell(nulltest));
    }
  }
  // Note that, in general, applying NOT to a constraint expression doesn't
  // necessarily invert the set of rows it accepts, because NOT (NULL) is
  // NULL.  However, the partition constraints we construct here never
  // evaluate to NULL, so applying NOT works as intended.
  if (spec.is_default) {
    result = list_make1_impl(T_List, list_make_ptr_cell(make_ands_explicit(result)));
    result = list_make1_impl(T_List, list_make_ptr_cell(makeBoolExpr(NOT_EXPR, result, -1)));
  }
  return result;
}

/**
 * get_qual_for_range
 *
 * Returns an implicit-AND list of expressions to use as a range partition's
 * constraint, given the parent relation and partition bound structure.
 *
 * For a multi-column range partition key, say (a, b, c), with (al, bl, cl)
 * as the lower bound tuple and (au, bu, cu) as the upper bound tuple, we
 * generate an expression tree of the following form:
 *
 * (a IS NOT NULL) and (b IS NOT NULL) and (c IS NOT NULL)
 *   AND
 * (a > al OR (a = al AND b > bl) OR (a = al AND b = bl AND c >= cl))
 *   AND
 * (a < au OR (a = au AND b < bu) OR (a = au AND b = bu AND c < cu))
 *
 * It is often the case that a prefix of lower and upper bound tuples contains
 * the same values, for example, (al = au), in which case, we will emit an
 * expression tree of the following form:
 *
 * (a IS NOT NULL) and (b IS NOT NULL) and (c IS NOT NULL)
 *   AND
 * (a = al)
 *   AND
 * (b > bl OR (b = bl AND c >= cl))
 *   AND
 * (b < bu OR (b = bu AND c < cu))
 *
 * If a bound datum is either MINVALUE or MAXVALUE, these expressions are
 * simplified using the fact that any value is greater than MINVALUE and less
 * than MAXVALUE. So, for example, if cu = MAXVALUE, c < cu is automatically
 * true, and we need not emit any expression for it, and the last line becomes
 *
 * (b < bu) OR (b = bu), which is simplified to (b <= bu)
 *
 * In most common cases with only one partition column, say a, the following
 * expression tree will be generated: a IS NOT NULL AND a >= al AND a < au
 *
 * For default partition, it returns the negation of the constraints of all
 * the other partitions.
 *
 * External callers should pass for_default as false; we set it to true only
 * when recursing.
 */
export function get_qual_for_range(parent: RelationData, spec: PartitionBoundSpec, for_default: boolean): List {
  let result: List = null;
  let cell1: ListCell = null;
  let cell2: ListCell = null;
  const partexprs_item = [null] as Arr<ListCell>;
  let partexprs_item_saved: ListCell = null;
  let i: number = 0;
  let j: number = 0;
  let ldatum: PartitionRangeDatum = null;
  let udatum: PartitionRangeDatum = null;
  const key: PartitionKeyData = RelationGetPartitionKey(parent);
  const keyCol = [null] as Arr<Expr>;
  const lower_val = [null] as Arr<Const>;
  const upper_val = [null] as Arr<Const>;
  let lower_or_arms: List = null;
  let upper_or_arms: List = null;
  let num_or_arms: number = 0;
  let current_or_arm: number = 0;
  let lower_or_start_datum: ListCell = null;
  let upper_or_start_datum: ListCell = null;
  let need_next_lower_arm: boolean = false;
  let need_next_upper_arm: boolean = false;
  if (spec.is_default) {
    let or_expr_args: List = null;
    const pdesc: PartitionDescData = RelationGetPartitionDesc(parent, false);
    const inhoids: Arr<Oid> = pdesc.oids;
    const nparts: number = pdesc.nparts;
    let k: number = 0;
    for (k = 0; k < nparts; k++) {
      const inhrelid: Oid = inhoids[k];
      let tuple: HeapTupleData = null;
      let datum: Datum = 0;
      let bspec: PartitionBoundSpec = null;
      tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(inhrelid));
      if (tuple === null) {
        throw elog(21, $c, 4309, 'get_qual_for_range')("cache lookup failed for relation %u", inhrelid);
      }
      datum = SysCacheGetAttrNotNull(RELOID, tuple, Anum_pg_class_relpartbound);
      bspec = stringToNode(text_to_cstring(DatumGetPointer(datum)));
      if ((bspec as any as Node).type !== T_PartitionBoundSpec) {
        throw elog(21, $c, 4316, 'get_qual_for_range')("expected PartitionBoundSpec");
      }
      if (!bspec.is_default) {
        let part_qual: List = null;
        part_qual = get_qual_for_range(parent, bspec, true);
        // AND the constraints of the partition and add to
        // or_expr_args
        or_expr_args = lappend(or_expr_args, list_length(part_qual) > 1 ? makeBoolExpr(AND_EXPR, part_qual, -1) : list_nth_cell(part_qual, 0).ptr_value);
      }
      ReleaseSysCache(tuple);
    }
    if (or_expr_args !== null) {
      let other_parts_constr: Expr = null;
      // Combine the constraints obtained for non-default partitions
      // using OR.  As requested, each of the OR's args doesn't include
      // the NOT NULL test for partition keys (which is to avoid its
      // useless repetition).  Add the same now.
      other_parts_constr = makeBoolExpr(AND_EXPR, lappend(get_range_nulltest(key), list_length(or_expr_args) > 1 ? makeBoolExpr(OR_EXPR, or_expr_args, -1) : list_nth_cell(or_expr_args, 0).ptr_value), -1);
      // Finally, the default partition contains everything *NOT*
      // contained in the non-default partitions.
      result = list_make1_impl(T_List, list_make_ptr_cell(makeBoolExpr(NOT_EXPR, list_make1_impl(T_List, list_make_ptr_cell(other_parts_constr)), -1)));
    }
    return result;
  }
  // If it is the recursive call for default, we skip the get_range_nulltest
  // to avoid accumulating the NullTest on the same keys for each partition.
  if (!for_default) {
    result = get_range_nulltest(key);
  }
  // Iterate over the key columns and check if the corresponding lower and
  // upper datums are equal using the btree equality operator for the
  // column's type.  If equal, we emit single keyCol = common_value
  // expression.  Starting from the first column for which the corresponding
  // lower and upper bound datums are not equal, we generate OR expressions
  // as shown in the function's header comment.
  i = 0;
  partexprs_item[0] = list_head(key.partexprs);
  partexprs_item_saved = partexprs_item[0]; // placate compiler
  for (let cell1__state = { l1: spec.lowerdatums, l2: spec.upperdatums, i: 0 } as ForBothState; (cell1 = cell1__state.l1 !== null && cell1__state.i < cell1__state.l1.length ? ListCell.at(cell1__state.l1.elements, cell1__state.i) : null, cell2 = cell1__state.l2 !== null && cell1__state.i < cell1__state.l2.length ? ListCell.at(cell1__state.l2.elements, cell1__state.i) : null, cell1 !== null && cell2 !== null); cell1__state.i++) {
    let estate: EState = null;
    let oldcxt: MemoryContextData = null;
    let test_expr: Expr = null;
    let test_exprstate: ExprState = null;
    let test_result: Datum = 0;
    const isNull = [false];
    ldatum = cell1.ptr_value;
    udatum = cell2.ptr_value;
    // Since get_range_key_properties() modifies partexprs_item, and we
    // might need to start over from the previous expression in the later
    // part of this function, save away the current value.
    partexprs_item_saved = partexprs_item[0];
    get_range_key_properties(key, i, ldatum, udatum, partexprs_item, keyCol, lower_val, upper_val);
    // If either value is NULL, the corresponding partition bound is
    // either MINVALUE or MAXVALUE, and we treat them as unequal, because
    // even if they're the same, there is no common value to equate the
    // key column with.
    if (lower_val[0] === null || upper_val[0] === null) {
      break;
    }
    // Create the test expression
    estate = CreateExecutorState();
    oldcxt = MemoryContextSwitchTo(estate.es_query_cxt);
    test_expr = make_partition_op_expr(key, i, BTEqualStrategyNumber, lower_val[0], upper_val[0]);
    fix_opfuncids(test_expr as any as Node);
    test_exprstate = ExecInitExpr(test_expr, null);
    test_result = ExecEvalExprSwitchContext(test_exprstate, estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate), isNull);
    MemoryContextSwitchTo(oldcxt);
    FreeExecutorState(estate);
    // If not equal, go generate the OR expressions
    if (!DatumGetBool(test_result)) {
      break;
    }
    // The bounds for the last key column can't be equal, because such a
    // range partition would never be allowed to be defined (it would have
    // an empty range otherwise).
    if (i === key.partnatts - 1) {
      throw elog(21, $c, 4440, 'get_qual_for_range')("invalid range bound specification");
    }
    // Equal, so generate keyCol = lower_val expression
    result = lappend(result, make_partition_op_expr(key, i, BTEqualStrategyNumber, keyCol[0], lower_val[0]));
    i++;
  }
  // First pair of lower_val and upper_val that are not equal.
  lower_or_start_datum = cell1;
  upper_or_start_datum = cell2;
  // OR will have as many arms as there are key columns left.
  num_or_arms = key.partnatts - i;
  current_or_arm = 0;
  lower_or_arms = upper_or_arms = null;
  need_next_lower_arm = need_next_upper_arm = true;
  while (current_or_arm < num_or_arms) {
    let lower_or_arm_args: List = null;
    let upper_or_arm_args: List = null;
    // Restart scan of columns from the i'th one
    j = i;
    partexprs_item[0] = partexprs_item_saved;
    for (let cell1__state = for_both_cell_setup(spec.lowerdatums, lower_or_start_datum, spec.upperdatums, upper_or_start_datum); (cell1 = cell1__state.l1 !== null && cell1__state.i1 < cell1__state.l1.length ? ListCell.at(cell1__state.l1.elements, cell1__state.i1) : null, cell2 = cell1__state.l2 !== null && cell1__state.i2 < cell1__state.l2.length ? ListCell.at(cell1__state.l2.elements, cell1__state.i2) : null, cell1 !== null && cell2 !== null); cell1__state.i1++, cell1__state.i2++) {
      let ldatum_next: PartitionRangeDatum = null;
      let udatum_next: PartitionRangeDatum = null;
      ldatum = cell1.ptr_value;
      if (lnext(spec.lowerdatums, cell1)) {
        ldatum_next = lnext(spec.lowerdatums, cell1).ptr_value;
      }
      udatum = cell2.ptr_value;
      if (lnext(spec.upperdatums, cell2)) {
        udatum_next = lnext(spec.upperdatums, cell2).ptr_value;
      }
      get_range_key_properties(key, j, ldatum, udatum, partexprs_item, keyCol, lower_val, upper_val);
      if (need_next_lower_arm && lower_val[0] !== null) {
        let strategy: number = 0;
        // For the non-last columns of this arm, use the EQ operator.
        // For the last column of this arm, use GT, unless this is the
        // last column of the whole bound check, or the next bound
        // datum is MINVALUE, in which case use GE.
        if (j - i < current_or_arm) {
          strategy = BTEqualStrategyNumber;
        } else if (j === key.partnatts - 1 || ldatum_next !== null && (ldatum_next.kind | 0) === PARTITION_RANGE_DATUM_MINVALUE) {
          strategy = BTGreaterEqualStrategyNumber;
        } else {
          strategy = BTGreaterStrategyNumber;
        }
        lower_or_arm_args = lappend(lower_or_arm_args, make_partition_op_expr(key, j, strategy, keyCol[0], lower_val[0]));
      }
      if (need_next_upper_arm && upper_val[0] !== null) {
        let strategy: number = 0;
        // For the non-last columns of this arm, use the EQ operator.
        // For the last column of this arm, use LT, unless the next
        // bound datum is MAXVALUE, in which case use LE.
        if (j - i < current_or_arm) {
          strategy = BTEqualStrategyNumber;
        } else if (udatum_next !== null && (udatum_next.kind | 0) === PARTITION_RANGE_DATUM_MAXVALUE) {
          strategy = BTLessEqualStrategyNumber;
        } else {
          strategy = BTLessStrategyNumber;
        }
        upper_or_arm_args = lappend(upper_or_arm_args, make_partition_op_expr(key, j, strategy, keyCol[0], upper_val[0]));
      }
      // Did we generate enough of OR's arguments?  First arm considers
      // the first of the remaining columns, second arm considers first
      // two of the remaining columns, and so on.
      ++j;
      if (j - i > current_or_arm) {
        // We must not emit any more arms if the new column that will
        // be considered is unbounded, or this one was.
        if (lower_val[0] === null || ldatum_next === null || (ldatum_next.kind | 0) !== PARTITION_RANGE_DATUM_VALUE) {
          need_next_lower_arm = false;
        }
        if (upper_val[0] === null || udatum_next === null || (udatum_next.kind | 0) !== PARTITION_RANGE_DATUM_VALUE) {
          need_next_upper_arm = false;
        }
        break;
      }
    }
    if (lower_or_arm_args !== null) {
      lower_or_arms = lappend(lower_or_arms, list_length(lower_or_arm_args) > 1 ? makeBoolExpr(AND_EXPR, lower_or_arm_args, -1) : list_nth_cell(lower_or_arm_args, 0).ptr_value);
    }
    if (upper_or_arm_args !== null) {
      upper_or_arms = lappend(upper_or_arms, list_length(upper_or_arm_args) > 1 ? makeBoolExpr(AND_EXPR, upper_or_arm_args, -1) : list_nth_cell(upper_or_arm_args, 0).ptr_value);
    }
    // If no work to do in the next iteration, break away.
    if (!need_next_lower_arm && !need_next_upper_arm) {
      break;
    }
    ++current_or_arm;
  }
  // Generate the OR expressions for each of lower and upper bounds (if
  // required), and append to the list of implicitly ANDed list of
  // expressions.
  if (lower_or_arms !== null) {
    result = lappend(result, list_length(lower_or_arms) > 1 ? makeBoolExpr(OR_EXPR, lower_or_arms, -1) : list_nth_cell(lower_or_arms, 0).ptr_value);
  }
  if (upper_or_arms !== null) {
    result = lappend(result, list_length(upper_or_arms) > 1 ? makeBoolExpr(OR_EXPR, upper_or_arms, -1) : list_nth_cell(upper_or_arms, 0).ptr_value);
  }
  // As noted above, for non-default, we return list with constant TRUE. If
  // the result is NIL during the recursive call for default, it implies
  // this is the only other partition which can hold every value of the key
  // except NULL. Hence we return the NullTest result skipped earlier.
  if (result === null) {
    result = for_default ? get_range_nulltest(key) : list_make1_impl(T_List, list_make_ptr_cell(makeBoolConst(true, false)));
  }
  return result;
}

/**
 * get_range_key_properties
 *   Returns range partition key information for a given column
 *
 * This is a subroutine for get_qual_for_range, and its API is pretty
 * specialized to that caller.
 *
 * Constructs an Expr for the key column (returned in *keyCol) and Consts
 * for the lower and upper range limits (returned in *lower_val and
 * *upper_val).  For MINVALUE/MAXVALUE limits, NULL is returned instead of
 * a Const.  All of these structures are freshly palloc'd.
 *
 * *partexprs_item points to the cell containing the next expression in
 * the key->partexprs list, or NULL.  It may be advanced upon return.
 */
export function get_range_key_properties(key: PartitionKeyData, keynum: number, ldatum: PartitionRangeDatum, udatum: PartitionRangeDatum, partexprs_item: Arr<ListCell>, keyCol: Arr<Expr>, lower_val: Arr<Const>, upper_val: Arr<Const>): void {
  // Get partition key expression for this column
  if (key.partattrs[keynum] !== 0) {
    keyCol[0] = makeVar(1, key.partattrs[keynum], key.parttypid[keynum], key.parttypmod[keynum], key.parttypcoll[keynum], 0);
  } else {
    if (partexprs_item[0] === null) {
      throw elog(21, $c, 4644, 'get_range_key_properties')("wrong number of partition key expressions");
    }
    keyCol[0] = copyObjectImpl(partexprs_item[0].ptr_value);
    partexprs_item[0] = lnext(key.partexprs, partexprs_item[0]);
  }
  // Get appropriate Const nodes for the bounds
  if ((ldatum.kind | 0) === PARTITION_RANGE_DATUM_VALUE) {
    lower_val[0] = copyObjectImpl(ldatum.value);
  } else {
    lower_val[0] = null;
  }
  if ((udatum.kind | 0) === PARTITION_RANGE_DATUM_VALUE) {
    upper_val[0] = copyObjectImpl(udatum.value);
  } else {
    upper_val[0] = null;
  }
}

/**
 * get_range_nulltest
 *
 * A non-default range partition table does not currently allow partition
 * keys to be null, so emit an IS NOT NULL expression for each key column.
 */
export function get_range_nulltest(key: PartitionKeyData): List {
  let result: List = null;
  let nulltest: NullTest = null;
  let partexprs_item: ListCell = null;
  let i: number = 0;
  partexprs_item = list_head(key.partexprs);
  for (i = 0; i < key.partnatts; i++) {
    let keyCol: Expr = null;
    if (key.partattrs[i] !== 0) {
      keyCol = makeVar(1, key.partattrs[i], key.parttypid[i], key.parttypmod[i], key.parttypcoll[i], 0);
    } else {
      if (partexprs_item === null) {
        throw elog(21, $c, 4692, 'get_range_nulltest')("wrong number of partition key expressions");
      }
      keyCol = copyObjectImpl(partexprs_item.ptr_value);
      partexprs_item = lnext(key.partexprs, partexprs_item);
    }
    nulltest = makeNode(NullTest, T_NullTest);
    nulltest.arg = keyCol;
    nulltest.nulltesttype = IS_NOT_NULL;
    nulltest.argisrow = false;
    nulltest.location = -1;
    result = lappend(result, nulltest);
  }
  return result;
}

/**
 * compute_partition_hash_value
 *
 * Compute the hash value for given partition key values.
 */
export function compute_partition_hash_value(partnatts: number, partsupfunc: FmgrInfo, partcollation: Arr<Oid>, values: Arr<Datum>, isnull: Arr<boolean>): bigint {
  let i: number = 0;
  let rowHash: bigint = 0n;
  const seed: Datum = UInt64GetDatum(HASH_PARTITION_SEED);
  for (i = 0; i < partnatts; i++) {
    // Nulls are just ignored
    if (!isnull[i]) {
      let hash: Datum = 0;
      // Compute hash for each datum value by calling respective
      // datatype-specific hash functions of each partition key
      // attribute.
      hash = FunctionCall2Coll(FmgrInfo.at(partsupfunc, i), partcollation[i], values[i], seed);
      // Form a single 64-bit hash value
      rowHash = hash_combine64(rowHash, DatumGetUInt64(hash));
    }
  }
  return rowHash;
}

/**
 * satisfies_hash_partition
 *
 * This is an SQL-callable function for use in hash partition constraints.
 * The first three arguments are the parent table OID, modulus, and remainder.
 * The remaining arguments are the value of the partitioning columns (or
 * expressions); these are hashed and the results are combined into a single
 * hash value by calling hash_combine64.
 *
 * Returns true if remainder produced when this computed single hash value is
 * divided by the given modulus is equal to given remainder, otherwise false.
 * NB: it's important that this never return null, as the constraint machinery
 * would consider that to be a "pass".
 *
 * See get_qual_for_hash() for usage.
 */
export function satisfies_hash_partition(fcinfo: FunctionCallInfoBaseData): Datum {
  let parentId: Oid = 0;
  let modulus: number = 0;
  let remainder: number = 0;
  const seed: Datum = UInt64GetDatum(HASH_PARTITION_SEED);
  let my_extra: ColumnsHashData = null;
  let rowHash: bigint = 0n;
  // Return false if the parent OID, modulus, or remainder is NULL.
  if (fcinfo.args[0].isnull || fcinfo.args[1].isnull || fcinfo.args[2].isnull) {
    return BoolGetDatum(false);
  }
  parentId = DatumGetObjectId(fcinfo.args[0].value);
  modulus = DatumGetInt32(fcinfo.args[1].value);
  remainder = DatumGetInt32(fcinfo.args[2].value);
  // Sanity check modulus and remainder.
  if (modulus <= 0) {
    throw ereport(21, $c, 4792, 'satisfies_hash_partition')(errcode(50856066), errmsg("modulus for hash partition must be an integer value greater than zero"));
  }
  if (remainder < 0) {
    throw ereport(21, $c, 4796, 'satisfies_hash_partition')(errcode(50856066), errmsg("remainder for hash partition must be an integer value greater than or equal to zero"));
  }
  if (remainder >= modulus) {
    throw ereport(21, $c, 4800, 'satisfies_hash_partition')(errcode(50856066), errmsg("remainder for hash partition must be less than modulus"));
  }
  // Cache hash function information.
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null || my_extra.relid !== parentId) {
    let parent: RelationData = null;
    let key: PartitionKeyData = null;
    let j: number = 0;
    // Open parent relation and fetch partition key info
    parent = relation_open(parentId, AccessShareLock);
    key = RelationGetPartitionKey(parent);
    // Reject parent table that is not hash-partitioned.
    if (key === null || key.strategy !== PARTITION_STRATEGY_HASH) {
      throw ereport(21, $c, 4820, 'satisfies_hash_partition')(errcode(50856066), errmsg("\"%s\" is not a hash partitioned table", get_rel_name(parentId)));
    }
    if (!get_fn_expr_variadic(fcinfo.flinfo)) {
      const nargs: number = fcinfo.nargs - 3;
      // complain if wrong number of column values
      if (key.partnatts !== nargs) {
        throw ereport(21, $c, 4831, 'satisfies_hash_partition')(errcode(50856066), errmsg("number of partitioning columns (%d) does not match number of partition keys provided (%d)", key.partnatts, nargs));
      }
      // allocate space for our cache
      fcinfo.flinfo.fn_extra = allocOf(ColumnsHashData, 144 /* partsupfunc */ + FmgrInfo.$size * nargs);
      my_extra = fcinfo.flinfo.fn_extra;
      my_extra.relid = parentId;
      my_extra.nkeys = key.partnatts;
      copyNumbers(my_extra.partcollid, 0, key.partcollation, 0, "u32", key.partnatts * 4);
      // check argument types and save fmgr_infos
      for (j = 0; j < key.partnatts; ++j) {
        const argtype: Oid = get_fn_expr_argtype(fcinfo.flinfo, j + 3);
        if (argtype !== key.parttypid[j] && !IsBinaryCoercible(argtype, key.parttypid[j])) {
          throw ereport(21, $c, 4853, 'satisfies_hash_partition')(errcode(50856066), errmsg("column %d of the partition key has type %s, but supplied value is of type %s", j + 1, format_type_be(key.parttypid[j]), format_type_be(argtype)));
        }
        fmgr_info_copy(my_extra.partsupfunc[j], FmgrInfo.at(key.partsupfunc, j), fcinfo.flinfo.fn_mcxt);
      }
    } else if (fcinfo.args[3].isnull) {
      // Special case for VARIADIC NULL::sometype[]
      relation_close(parent, NoLock);
      return BoolGetDatum(false);
    } else {
      const variadic_array: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[3].value)));
      // allocate space for our cache -- just one FmgrInfo in this case
      fcinfo.flinfo.fn_extra = allocOf(ColumnsHashData, 192);
      my_extra = fcinfo.flinfo.fn_extra;
      my_extra.relid = parentId;
      my_extra.nkeys = key.partnatts;
      my_extra.variadic_type = variadic_array.elemtype;
      get_typlenbyvalalign(my_extra.variadic_type, my_extra.variadic_typlen$, my_extra.variadic_typbyval$, fieldRef(my_extra, "variadic_typalign", "i8"));
      my_extra.partcollid[0] = key.partcollation[0];
      // check argument types
      for (j = 0; j < key.partnatts; ++j) {
        if (key.parttypid[j] !== my_extra.variadic_type) {
          throw ereport(21, $c, 4891, 'satisfies_hash_partition')(errcode(50856066), errmsg("column %d of the partition key has type \"%s\", but supplied value is of type \"%s\"", j + 1, format_type_be(key.parttypid[j]), format_type_be(my_extra.variadic_type)));
        }
      }
      fmgr_info_copy(my_extra.partsupfunc[0], key.partsupfunc, fcinfo.flinfo.fn_mcxt);
    }
    // Hold lock until commit
    relation_close(parent, NoLock);
  }
  if (my_extra.variadic_type === 0) {
    const nkeys: number = my_extra.nkeys;
    let i: number = 0;
    // For a non-variadic call, neither the number of arguments nor their
    // types can change across calls, so avoid the expense of rechecking
    // here.
    for (i = 0; i < nkeys; i++) {
      let hash: Datum = 0;
      // keys start from fourth argument of function.
      const argno: number = i + 3;
      if (fcinfo.args[argno].isnull) {
        continue;
      }
      hash = FunctionCall2Coll(my_extra.partsupfunc[i], my_extra.partcollid[i], fcinfo.args[argno].value, seed);
      // Form a single 64-bit hash value
      rowHash = hash_combine64(rowHash, DatumGetUInt64(hash));
    }
  } else {
    let variadic_array: ArrayType = null;
    let i: number = 0;
    const nelems = [0];
    const datum = [null] as Arr<Arr<Datum>>;
    const isnull = [null] as Arr<Arr<boolean>>;
    // Special case for VARIADIC NULL::sometype[]
    if (fcinfo.args[3].isnull) {
      return BoolGetDatum(false);
    }
    variadic_array = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[3].value)));
    deconstruct_array(variadic_array, my_extra.variadic_type, my_extra.variadic_typlen, my_extra.variadic_typbyval, my_extra.variadic_typalign, datum, isnull, nelems);
    // complain if wrong number of column values
    if (nelems[0] !== my_extra.nkeys) {
      throw ereport(21, $c, 4960, 'satisfies_hash_partition')(errcode(50856066), errmsg("number of partitioning columns (%d) does not match number of partition keys provided (%d)", my_extra.nkeys, nelems[0]));
    }
    for (i = 0; i < nelems[0]; i++) {
      let hash: Datum = 0;
      if (isnull[0][i]) {
        continue;
      }
      hash = FunctionCall2Coll(my_extra.partsupfunc[0], my_extra.partcollid[0], datum[0][i], seed);
      // Form a single 64-bit hash value
      rowHash = hash_combine64(rowHash, DatumGetUInt64(hash));
    }
  }
  return BoolGetDatum(rowHash % BigInt.asUintN(64, BigInt(modulus)) === BigInt.asUintN(64, BigInt(remainder)));
}

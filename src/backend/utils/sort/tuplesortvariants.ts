// tuplesortvariants.c
//   Implementation of tuple sorting variants.
//
// This module handles the sorting of heap tuples, index tuples, or single
// Datums.  The implementation is based on the generalized tuple sorting
// facility given in tuplesort.c.  Support other kinds of sortable objects
// could be easily added here, another module, or even an extension.
//
//
// Copyright (c) 2022-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/sort/tuplesortvariants.c
import { heap_copy_minimal_tuple, heap_copytuple } from '../../access/common/heaptuple.ts';
import { index_deform_tuple, index_form_tuple_context } from '../../access/common/indextuple.ts';
import { _gin_compare_tuples } from '../../access/gin/gininsert.ts';
import { _hash_hashkey2bucket } from '../../access/hash/hashutil.ts';
import { BuildIndexValueDescription } from '../../access/index/genam.ts';
import { index_getprocid } from '../../access/index/indexam.ts';
import { _bt_mkscankey } from '../../access/nbtree/nbtutils.ts';
import { BuildIndexInfo, FormIndexDatum } from '../../catalog/index.ts';
import { ExecDropSingleTupleTableSlot, ExecStoreHeapTuple, ExecStoreMinimalTuple, MakeSingleTupleTableSlot, TTSOpsHeapTuple } from '../../executor/execTuples.ts';
import { CreateExecutorState, FreeExecutorState, MakePerTupleExprContext } from '../../executor/execUtils.ts';
import { datumCopy, datumGetSize } from '../adt/datum.ts';
import { format_type_be } from '../adt/format_type.ts';
import { get_typlenbyval } from '../cache/lsyscache.ts';
import { errtableconstraint } from '../cache/relcache.ts';
import { lookup_type_cache } from '../cache/typcache.ts';
import { errcode, errdetail, errmsg } from '../error/elog.ts';
import { CurrentMemoryContext, MemoryContextReset } from '../mmgr/mcxt.ts';
import { LogicalTapeRead, LogicalTapeWrite } from './logtape.ts';
import { PrepareSortSupportComparisonShim, PrepareSortSupportFromGistIndexRel, PrepareSortSupportFromIndexRel, PrepareSortSupportFromOrderingOp } from './sortsupport.ts';
import { trace_sort, tuplesort_begin_common, tuplesort_gettuple_common, tuplesort_puttuple_common, tuplesort_readtup_alloc } from './tuplesort.ts';
import { BrinTuple } from '../../../include/access/brin_tuple.ts';
import { GIN_COMPARE_PROC } from '../../../include/access/gin.ts';
import { GinTuple } from '../../../include/access/gin_tuple.ts';
import { HEAPTUPLESIZE, HeapTupleData } from '../../../include/access/htup.ts';
import { HeapTupleHeaderData, MINIMAL_TUPLE_DATA_OFFSET, MINIMAL_TUPLE_OFFSET, MinimalTupleData } from '../../../include/access/htup_details.ts';
import { heap_getattr } from '../../../include/access/htup_details.inline.ts';
import { IndexTupleData } from '../../../include/access/itup.ts';
import { IndexTupleSize, index_getattr } from '../../../include/access/itup.inline.ts';
import { SK_BT_DESC, SK_BT_NULLS_FIRST } from '../../../include/access/nbtree.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { DEFAULT_COLLATION_OID } from '../../../include/catalog/pg_collation_d.ts';
import { ExecClearTuple, ExecCopySlotMinimalTuple } from '../../../include/executor/tuptable.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber } from '../../../include/storage/itemptr.inline.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { SortSupportData } from '../../../include/utils/sortsupport.ts';
import { ApplySortAbbrevFullComparator, ApplySortComparator } from '../../../include/utils/sortsupport.inline.ts';
import { SortTuple, TUPLESORT_ALLOWBOUNDED, TUPLESORT_RANDOMACCESS } from '../../../include/utils/tuplesort.ts';
import { TYPECACHE_CMP_PROC_FINFO } from '../../../include/utils/typcache.ts';
import { Arr, Datum, FieldRef, Layout, Mem, Ptr, Struct, View, alignDown, allocObjs, allocOf, allocator, asView, bare, elemAt, firstOf, memcpy, newArray, newBytes, rawOf, reserve, reserved, scalarBox, setPlain, sizeof, toInt16, typed, word } from '../../../runtime/c.ts';
import { DatumGetPointer, DatumGetUInt32, UInt32GetDatum, packDatum, unpackDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { GetMemoryChunkSpace, pfree } from '../../../runtime/memory.ts';
import { indexColumn, minimalColumn } from '../../../runtime/tuplesort.ts';
import type { LogicalTape } from './logtape.ts';
import type { Tuplesortstate } from './tuplesort.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { Bucket } from '../../../include/access/hash.ts';
import type { BTScanInsertData } from '../../../include/access/nbtree.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { TupleTableSlot } from '../../../include/executor/tuptable.ts';
import type { EState, ExprContext, IndexInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { SortCoordinateData, TuplesortPublic } from '../../../include/utils/tuplesort.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';

/** Pointers to fields. */
class isnull1$ref extends bare(FieldRef) { constructor(s: any) { super(); this.$s = s; } get $code(): string { return 'bool'; } get 0(): any { return this.$s.isnull1; } set 0(v: any) { this.$s.isnull1 = v; } }
class datum1$ref extends bare(FieldRef) { constructor(s: any) { super(); this.$s = s; } get $code(): string { return 'datum'; } get 0(): any { return this.$s.datum1; } set 0(v: any) { this.$s.datum1 = v; } }

/**
 * Data structure pointed by "TuplesortPublic.arg" for the CLUSTER case.  Set by
 * the tuplesort_begin_cluster.
 */
export class TuplesortClusterArg extends Struct {
  tupDesc: TupleDescData = null;
  /** info about index being used for reference */
  indexInfo: IndexInfo = null;
  /** for evaluating index expressions */
  estate: EState = null;
  $copy(s: any): void { this.tupDesc = s.tupDesc; this.indexInfo = s.indexInfo; this.estate = s.estate; }
  $clear(): void { this.tupDesc = null; this.indexInfo = null; this.estate = null; }
  static at(p: TuplesortClusterArg, i: number): TuplesortClusterArg { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["tupDesc", 0, "ptr", 0], ["indexInfo", 8, "ptr", 0], ["estate", 16, "ptr", 0]];
}

/**
 * Data structure pointed by "TuplesortPublic.arg" for the IndexTuple case.
 * Set by tuplesort_begin_index_xxx and used only by the IndexTuple routines.
 */
export class TuplesortIndexArg extends Struct {
  /** table the index is being built on */
  heapRel: RelationData = null;
  /** index being built */
  indexRel: RelationData = null;
  $copy(s: any): void { this.heapRel = s.heapRel; this.indexRel = s.indexRel; }
  $clear(): void { this.heapRel = null; this.indexRel = null; }
  static at(p: TuplesortIndexArg, i: number): TuplesortIndexArg { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["heapRel", 0, "ptr", 0], ["indexRel", 8, "ptr", 0]];
}

/** Data structure pointed by "TuplesortPublic.arg" for the index_btree subcase. */
export class TuplesortIndexBTreeArg extends bare(TuplesortIndexArg) {
  /** complain if we find duplicate tuples */
  enforceUnique: boolean = false;
  /** unique constraint null treatment */
  uniqueNullsNotDistinct: boolean = false;
  constructor() { super(); this.heapRel = null; this.indexRel = null; }
  $copy(s: any): void { super.$copy(s); this.enforceUnique = s.enforceUnique; this.uniqueNullsNotDistinct = s.uniqueNullsNotDistinct; }
  $clear(): void { super.$clear(); this.enforceUnique = false; this.uniqueNullsNotDistinct = false; }
  static at(p: TuplesortIndexBTreeArg, i: number): TuplesortIndexBTreeArg { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["enforceUnique", 16, "bool", 0], ["uniqueNullsNotDistinct", 17, "bool", 0]];
}

/** Data structure pointed by "TuplesortPublic.arg" for the index_hash subcase. */
export class TuplesortIndexHashArg extends bare(TuplesortIndexArg) {
  /** masks for sortable part of hash code */
  high_mask: number = 0;
  low_mask: number = 0;
  max_buckets: number = 0;
  constructor() { super(); this.heapRel = null; this.indexRel = null; }
  $copy(s: any): void { super.$copy(s); this.high_mask = s.high_mask; this.low_mask = s.low_mask; this.max_buckets = s.max_buckets; }
  $clear(): void { super.$clear(); this.high_mask = 0; this.low_mask = 0; this.max_buckets = 0; }
  static at(p: TuplesortIndexHashArg, i: number): TuplesortIndexHashArg { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["high_mask", 16, "u32", 0], ["low_mask", 20, "u32", 0], ["max_buckets", 24, "u32", 0]];
}

/**
 * Data structure pointed by "TuplesortPublic.arg" for the Datum case.
 * Set by tuplesort_begin_datum and used only by the DatumTuple routines.
 */
export class TuplesortDatumArg extends Struct {
  datumType: Oid = 0;
  datumTypeLen: number = 0;
  $copy(s: any): void { this.datumType = s.datumType; this.datumTypeLen = s.datumTypeLen; }
  $clear(): void { this.datumType = 0; this.datumTypeLen = 0; }
  static at(p: TuplesortDatumArg, i: number): TuplesortDatumArg { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["datumType", 0, "u32", 0], ["datumTypeLen", 4, "i32", 0]];
}

/**
 * Computing BrinTuple size with only the tuple is difficult, so we want to track
 * the length referenced by the SortTuple. That's what BrinSortTuple is meant
 * to do - it's essentially a BrinTuple prefixed by its length.
 */
export class BrinSortTuple extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get tuplen(): number { return this.$m.getUn64(this.$o); }
  set tuplen(v: number) { this.$m.setUn64(this.$o, v); }
  get tuple(): BrinTuple { return new BrinTuple(this.$m, this.$o + 8); }
  set tuple(v: BrinTuple) { this.tuple.$set(v); }
  static of(p: any): BrinSortTuple { return p === null || p.constructor === BrinSortTuple ? p : p.$m !== undefined ? new BrinSortTuple(p.$m, p.$o) : asView(BrinSortTuple, p); }
  static at(p: Ptr, i: number): BrinSortTuple { return new BrinSortTuple(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): BrinSortTuple { return new BrinSortTuple(p.$m, p.$o + n); }
  static alloc(n: number = 16): BrinSortTuple { const o = reserve(n); return new BrinSortTuple(reserved, o); }
  static palloc(n: number = 16): BrinSortTuple { const o = allocator.take(allocator.current(), n); return new BrinSortTuple(reserved, o); }
  static $size = 16;
}

/** For error reports. */
const $c = 'tuplesortvariants.c';

// sort-type codes for sort__start probes

// Data structure pointed by "TuplesortPublic.arg" for the CLUSTER case.  Set by
// the tuplesort_begin_cluster.

// info about index being used for reference

// for evaluating index expressions

// Data structure pointed by "TuplesortPublic.arg" for the IndexTuple case.
// Set by tuplesort_begin_index_xxx and used only by the IndexTuple routines.

// table the index is being built on

// index being built

// Data structure pointed by "TuplesortPublic.arg" for the index_btree subcase.

// complain if we find duplicate tuples

// unique constraint null treatment

// Data structure pointed by "TuplesortPublic.arg" for the index_hash subcase.

// masks for sortable part of hash code

// Data structure pointed by "TuplesortPublic.arg" for the Datum case.
// Set by tuplesort_begin_datum and used only by the DatumTuple routines.

// the datatype oid of Datum's to be sorted

// we need typelen in order to know how to copy the Datums.

// Computing BrinTuple size with only the tuple is difficult, so we want to track
// the length referenced by the SortTuple. That's what BrinSortTuple is meant
// to do - it's essentially a BrinTuple prefixed by its length.

/** Size of the BrinSortTuple, given length of the BrinTuple. */
export function tuplesort_begin_heap(tupDesc: TupleDescData, nkeys: number, attNums: Arr<AttrNumber>, sortOperators: Arr<Oid>, sortCollations: Arr<Oid>, nullsFirstFlags: Arr<boolean>, workMem: number, coordinate: SortCoordinateData, sortopt: number): Tuplesortstate {
  const state_: Tuplesortstate = tuplesort_begin_common(workMem, coordinate, sortopt);
  const base: TuplesortPublic = state_;
  let oldcontext: MemoryContextData = null;
  let i: number = 0;
  oldcontext = MemoryContextSwitchTo(base.maincontext);
  if (trace_sort) {
    elog(15, $c, 198, 'tuplesort_begin_heap')?.("begin tuple sort: nkeys = %d, workMem = %d, randomAccess = %c", nkeys, workMem, sortopt & 1 ? 116 /* 't' */ : 102 /* 'f' */);
  }
  base.nKeys = nkeys;
  // no unique check
  base.removeabbrev = removeabbrev_heap;
  base.comparetup = comparetup_heap;
  base.comparetup_tiebreak = comparetup_heap_tiebreak;
  base.writetup = writetup_heap;
  base.readtup = readtup_heap;
  base.haveDatum1 = true;
  base.arg = tupDesc; // assume we need not copy tupDesc
  // Prepare SortSupport data for each column
  base.sortKeys = allocObjs(SortSupportData, nkeys);
  for (i = 0; i < nkeys; i++) {
    const sortKey: SortSupportData = SortSupportData.at(base.sortKeys, i);
    sortKey.ssup_cxt = CurrentMemoryContext;
    sortKey.ssup_collation = sortCollations[i];
    sortKey.ssup_nulls_first = nullsFirstFlags[i];
    sortKey.ssup_attno = attNums[i];
    // Convey if abbreviation optimization is applicable in principle
    sortKey.abbreviate = i === 0 && base.haveDatum1;
    PrepareSortSupportFromOrderingOp(sortOperators[i], sortKey);
  }
  // The "onlyKey" optimization cannot be used with abbreviated keys, since
  // tie-breaker comparisons may be required.  Typically, the optimization
  // is only of value to pass-by-value types anyway, whereas abbreviated
  // keys are typically only of value to pass-by-reference types.
  if (nkeys === 1 && base.sortKeys.abbrev_converter === null) {
    base.onlyKey = base.sortKeys;
  }
  MemoryContextSwitchTo(oldcontext);
  return state_;
}

export function tuplesort_begin_cluster(tupDesc: TupleDescData, indexRel: RelationData, workMem: number, coordinate: SortCoordinateData, sortopt: number): Tuplesortstate {
  const state_: Tuplesortstate = tuplesort_begin_common(workMem, coordinate, sortopt);
  const base: TuplesortPublic = state_;
  let indexScanKey: BTScanInsertData = null;
  let oldcontext: MemoryContextData = null;
  let arg: TuplesortClusterArg = null;
  let i: number = 0;
  oldcontext = MemoryContextSwitchTo(base.maincontext);
  arg = new TuplesortClusterArg();
  if (trace_sort) {
    elog(15, $c, 273, 'tuplesort_begin_cluster')?.("begin tuple sort: nkeys = %d, workMem = %d, randomAccess = %c", indexRel.rd_rel.relnatts, workMem, sortopt & 1 ? 116 /* 't' */ : 102 /* 'f' */);
  }
  base.nKeys = indexRel.rd_index.indnkeyatts;
  // no unique check
  base.removeabbrev = removeabbrev_cluster;
  base.comparetup = comparetup_cluster;
  base.comparetup_tiebreak = comparetup_cluster_tiebreak;
  base.writetup = writetup_cluster;
  base.readtup = readtup_cluster;
  base.freestate = freestate_cluster;
  base.arg = arg;
  arg.indexInfo = BuildIndexInfo(indexRel);
  // If we don't have a simple leading attribute, we don't currently
  // initialize datum1, so disable optimizations that require it.
  if (arg.indexInfo.ii_IndexAttrNumbers[0] === 0) {
    base.haveDatum1 = false;
  } else {
    base.haveDatum1 = true;
  }
  arg.tupDesc = tupDesc; // assume we need not copy tupDesc
  indexScanKey = _bt_mkscankey(indexRel, null);
  if (arg.indexInfo.ii_Expressions !== null) {
    let slot: TupleTableSlot = null;
    let econtext: ExprContext = null;
    // We will need to use FormIndexDatum to evaluate the index
    // expressions.  To do that, we need an EState, as well as a
    // TupleTableSlot to put the table tuples into.  The econtext's
    // scantuple has to point to that slot, too.
    arg.estate = CreateExecutorState();
    slot = MakeSingleTupleTableSlot(tupDesc, TTSOpsHeapTuple);
    econtext = arg.estate.es_per_tuple_exprcontext ? arg.estate.es_per_tuple_exprcontext : MakePerTupleExprContext(arg.estate);
    econtext.ecxt_scantuple = slot;
  }
  // Prepare SortSupport data for each column
  base.sortKeys = allocObjs(SortSupportData, base.nKeys);
  for (i = 0; i < base.nKeys; i++) {
    const sortKey: SortSupportData = SortSupportData.at(base.sortKeys, i);
    const scanKey: ScanKeyData = ScanKeyData.at(firstOf(indexScanKey.scankeys), i);
    let reverse: boolean = false;
    sortKey.ssup_cxt = CurrentMemoryContext;
    sortKey.ssup_collation = scanKey.sk_collation;
    sortKey.ssup_nulls_first = (scanKey.sk_flags & SK_BT_NULLS_FIRST) !== 0;
    sortKey.ssup_attno = scanKey.sk_attno;
    // Convey if abbreviation optimization is applicable in principle
    sortKey.abbreviate = i === 0 && base.haveDatum1;
    reverse = (scanKey.sk_flags & SK_BT_DESC) !== 0;
    PrepareSortSupportFromIndexRel(indexRel, reverse, sortKey);
  }
  pfree(indexScanKey);
  MemoryContextSwitchTo(oldcontext);
  return state_;
}

export function tuplesort_begin_index_btree(heapRel: RelationData, indexRel: RelationData, enforceUnique: boolean, uniqueNullsNotDistinct: boolean, workMem: number, coordinate: SortCoordinateData, sortopt: number): Tuplesortstate {
  const state_: Tuplesortstate = tuplesort_begin_common(workMem, coordinate, sortopt);
  const base: TuplesortPublic = state_;
  let indexScanKey: BTScanInsertData = null;
  let arg: TuplesortIndexBTreeArg = null;
  let oldcontext: MemoryContextData = null;
  let i: number = 0;
  oldcontext = MemoryContextSwitchTo(base.maincontext);
  arg = new TuplesortIndexBTreeArg();
  if (trace_sort) {
    elog(15, $c, 380, 'tuplesort_begin_index_btree')?.("begin index sort: unique = %c, workMem = %d, randomAccess = %c", enforceUnique ? 116 /* 't' */ : 102 /* 'f' */, workMem, sortopt & 1 ? 116 /* 't' */ : 102 /* 'f' */);
  }
  base.nKeys = indexRel.rd_index.indnkeyatts;
  base.removeabbrev = removeabbrev_index;
  base.comparetup = comparetup_index_btree;
  base.comparetup_tiebreak = comparetup_index_btree_tiebreak;
  base.writetup = writetup_index;
  base.readtup = readtup_index;
  base.haveDatum1 = true;
  base.arg = arg;
  arg.heapRel = heapRel;
  arg.indexRel = indexRel;
  arg.enforceUnique = enforceUnique;
  arg.uniqueNullsNotDistinct = uniqueNullsNotDistinct;
  indexScanKey = _bt_mkscankey(indexRel, null);
  // Prepare SortSupport data for each column
  base.sortKeys = allocObjs(SortSupportData, base.nKeys);
  for (i = 0; i < base.nKeys; i++) {
    const sortKey: SortSupportData = SortSupportData.at(base.sortKeys, i);
    const scanKey: ScanKeyData = ScanKeyData.at(firstOf(indexScanKey.scankeys), i);
    let reverse: boolean = false;
    sortKey.ssup_cxt = CurrentMemoryContext;
    sortKey.ssup_collation = scanKey.sk_collation;
    sortKey.ssup_nulls_first = (scanKey.sk_flags & SK_BT_NULLS_FIRST) !== 0;
    sortKey.ssup_attno = scanKey.sk_attno;
    // Convey if abbreviation optimization is applicable in principle
    sortKey.abbreviate = i === 0 && base.haveDatum1;
    reverse = (scanKey.sk_flags & SK_BT_DESC) !== 0;
    PrepareSortSupportFromIndexRel(indexRel, reverse, sortKey);
  }
  pfree(indexScanKey);
  MemoryContextSwitchTo(oldcontext);
  return state_;
}

export function tuplesort_begin_index_hash(heapRel: RelationData, indexRel: RelationData, high_mask: number, low_mask: number, max_buckets: number, workMem: number, coordinate: SortCoordinateData, sortopt: number): Tuplesortstate {
  const state_: Tuplesortstate = tuplesort_begin_common(workMem, coordinate, sortopt);
  const base: TuplesortPublic = state_;
  let oldcontext: MemoryContextData = null;
  let arg: TuplesortIndexHashArg = null;
  oldcontext = MemoryContextSwitchTo(base.maincontext);
  arg = new TuplesortIndexHashArg();
  if (trace_sort) {
    elog(15, $c, 461, 'tuplesort_begin_index_hash')?.("begin index sort: high_mask = 0x%x, low_mask = 0x%x, max_buckets = 0x%x, workMem = %d, randomAccess = %c", high_mask, low_mask, max_buckets, workMem, sortopt & 1 ? 116 /* 't' */ : 102 /* 'f' */);
  }
  base.nKeys = 1; // Only one sort column, the hash code
  base.removeabbrev = removeabbrev_index;
  base.comparetup = comparetup_index_hash;
  base.comparetup_tiebreak = comparetup_index_hash_tiebreak;
  base.writetup = writetup_index;
  base.readtup = readtup_index;
  base.haveDatum1 = true;
  base.arg = arg;
  arg.heapRel = heapRel;
  arg.indexRel = indexRel;
  arg.high_mask = high_mask;
  arg.low_mask = low_mask;
  arg.max_buckets = max_buckets;
  MemoryContextSwitchTo(oldcontext);
  return state_;
}

export function tuplesort_begin_index_gist(heapRel: RelationData, indexRel: RelationData, workMem: number, coordinate: SortCoordinateData, sortopt: number): Tuplesortstate {
  const state_: Tuplesortstate = tuplesort_begin_common(workMem, coordinate, sortopt);
  const base: TuplesortPublic = state_;
  let oldcontext: MemoryContextData = null;
  let arg: TuplesortIndexBTreeArg = null;
  let i: number = 0;
  oldcontext = MemoryContextSwitchTo(base.maincontext);
  arg = new TuplesortIndexBTreeArg();
  if (trace_sort) {
    elog(15, $c, 510, 'tuplesort_begin_index_gist')?.("begin index sort: workMem = %d, randomAccess = %c", workMem, sortopt & 1 ? 116 /* 't' */ : 102 /* 'f' */);
  }
  base.nKeys = indexRel.rd_index.indnkeyatts;
  base.removeabbrev = removeabbrev_index;
  base.comparetup = comparetup_index_btree;
  base.comparetup_tiebreak = comparetup_index_btree_tiebreak;
  base.writetup = writetup_index;
  base.readtup = readtup_index;
  base.haveDatum1 = true;
  base.arg = arg;
  arg.heapRel = heapRel;
  arg.indexRel = indexRel;
  arg.enforceUnique = false;
  arg.uniqueNullsNotDistinct = false;
  // Prepare SortSupport data for each column
  base.sortKeys = allocObjs(SortSupportData, base.nKeys);
  for (i = 0; i < base.nKeys; i++) {
    const sortKey: SortSupportData = SortSupportData.at(base.sortKeys, i);
    sortKey.ssup_cxt = CurrentMemoryContext;
    sortKey.ssup_collation = indexRel.rd_indcollation[i];
    sortKey.ssup_nulls_first = false;
    sortKey.ssup_attno = toInt16(i + 1);
    // Convey if abbreviation optimization is applicable in principle
    sortKey.abbreviate = i === 0 && base.haveDatum1;
    // Look for a sort support function
    PrepareSortSupportFromGistIndexRel(indexRel, sortKey);
  }
  MemoryContextSwitchTo(oldcontext);
  return state_;
}

export function tuplesort_begin_index_brin(workMem: number, coordinate: SortCoordinateData, sortopt: number): Tuplesortstate {
  const state_: Tuplesortstate = tuplesort_begin_common(workMem, coordinate, sortopt);
  const base: TuplesortPublic = state_;
  if (trace_sort) {
    elog(15, $c, 565, 'tuplesort_begin_index_brin')?.("begin index sort: workMem = %d, randomAccess = %c", workMem, sortopt & 1 ? 116 /* 't' */ : 102 /* 'f' */);
  }
  base.nKeys = 1; // Only one sort column, the block number
  base.removeabbrev = removeabbrev_index_brin;
  base.comparetup = comparetup_index_brin;
  base.writetup = writetup_index_brin;
  base.readtup = readtup_index_brin;
  base.haveDatum1 = true;
  base.arg = null;
  return state_;
}

export function tuplesort_begin_index_gin(heapRel: RelationData, indexRel: RelationData, workMem: number, coordinate: SortCoordinateData, sortopt: number): Tuplesortstate {
  const state_: Tuplesortstate = tuplesort_begin_common(workMem, coordinate, sortopt);
  const base: TuplesortPublic = state_;
  let oldcontext: MemoryContextData = null;
  let i: number = 0;
  const desc: TupleDescData = indexRel.rd_att;
  oldcontext = MemoryContextSwitchTo(base.maincontext);
  // Multi-column GIN indexes expand the row into a separate index entry for
  // attribute, and that's what we write into the tuplesort. But we still
  // need to initialize sortsupport for all the attributes.
  base.nKeys = indexRel.rd_index.indnkeyatts;
  // Prepare SortSupport data for each column
  base.sortKeys = allocObjs(SortSupportData, base.nKeys);
  for (i = 0; i < base.nKeys; i++) {
    const sortKey: SortSupportData = SortSupportData.at(base.sortKeys, i);
    const att: FormData_pg_attribute = TupleDescAttr(desc, i);
    let cmpFunc: Oid = 0;
    sortKey.ssup_cxt = CurrentMemoryContext;
    sortKey.ssup_collation = indexRel.rd_indcollation[i];
    sortKey.ssup_nulls_first = false;
    sortKey.ssup_attno = toInt16(i + 1);
    sortKey.abbreviate = false;
    if (sortKey.ssup_collation === 0) {
      sortKey.ssup_collation = DEFAULT_COLLATION_OID;
    }
    // If the compare proc isn't specified in the opclass definition, look
    // up the index key type's default btree comparator.
    cmpFunc = index_getprocid(indexRel, toInt16(i + 1), GIN_COMPARE_PROC);
    if (cmpFunc === InvalidOid) {
      let typentry: TypeCacheEntry = null;
      typentry = lookup_type_cache(att.atttypid, TYPECACHE_CMP_PROC_FINFO);
      if (typentry.cmp_proc_finfo.fn_oid === 0) {
        throw ereport(21, $c, 645, 'tuplesort_begin_index_gin')(errcode(52461700), errmsg("could not identify a comparison function for type %s", format_type_be(att.atttypid)));
      }
      cmpFunc = typentry.cmp_proc_finfo.fn_oid;
    }
    PrepareSortSupportComparisonShim(cmpFunc, sortKey);
  }
  base.removeabbrev = removeabbrev_index_gin;
  base.comparetup = comparetup_index_gin;
  base.writetup = writetup_index_gin;
  base.readtup = readtup_index_gin;
  base.haveDatum1 = false;
  base.arg = null;
  MemoryContextSwitchTo(oldcontext);
  return state_;
}

export function tuplesort_begin_datum(datumType: Oid, sortOperator: Oid, sortCollation: Oid, nullsFirstFlag: boolean, workMem: number, coordinate: SortCoordinateData, sortopt: number): Tuplesortstate {
  const state_: Tuplesortstate = tuplesort_begin_common(workMem, coordinate, sortopt);
  const base: TuplesortPublic = state_;
  let arg: TuplesortDatumArg = null;
  let oldcontext: MemoryContextData = null;
  const typlen = [0];
  const typbyval = [false];
  oldcontext = MemoryContextSwitchTo(base.maincontext);
  arg = new TuplesortDatumArg();
  if (trace_sort) {
    elog(15, $c, 685, 'tuplesort_begin_datum')?.("begin datum sort: workMem = %d, randomAccess = %c", workMem, sortopt & 1 ? 116 /* 't' */ : 102 /* 'f' */);
  }
  base.nKeys = 1; // always a one-column sort
  // no unique check
  base.removeabbrev = removeabbrev_datum;
  base.comparetup = comparetup_datum;
  base.comparetup_tiebreak = comparetup_datum_tiebreak;
  base.writetup = writetup_datum;
  base.readtup = readtup_datum;
  base.haveDatum1 = true;
  base.arg = arg;
  arg.datumType = datumType;
  // lookup necessary attributes of the datum type
  get_typlenbyval(datumType, typlen, typbyval);
  arg.datumTypeLen = typlen[0];
  base.tuples = !typbyval[0];
  // Prepare SortSupport data
  base.sortKeys = new SortSupportData();
  base.sortKeys.ssup_cxt = CurrentMemoryContext;
  base.sortKeys.ssup_collation = sortCollation;
  base.sortKeys.ssup_nulls_first = nullsFirstFlag;
  // Abbreviation is possible here only for by-reference types.  In theory,
  // a pass-by-value datatype could have an abbreviated form that is cheaper
  // to compare.  In a tuple sort, we could support that, because we can
  // always extract the original datum from the tuple as needed.  Here, we
  // can't, because a datum sort only stores a single copy of the datum; the
  // "tuple" field of each SortTuple is NULL.
  base.sortKeys.abbreviate = !typbyval[0];
  PrepareSortSupportFromOrderingOp(sortOperator, base.sortKeys);
  // The "onlyKey" optimization cannot be used with abbreviated keys, since
  // tie-breaker comparisons may be required.  Typically, the optimization
  // is only of value to pass-by-value types anyway, whereas abbreviated
  // keys are typically only of value to pass-by-reference types.
  if (base.sortKeys.abbrev_converter === null) {
    base.onlyKey = base.sortKeys;
  }
  MemoryContextSwitchTo(oldcontext);
  return state_;
}

/**
 * Accept one tuple while collecting input data for sort.
 *
 * Note that the input data is always copied; the caller need not save it.
 */
export function tuplesort_puttupleslot(state_: Tuplesortstate, slot: TupleTableSlot): void {
  const oldcontext = MemoryContextSwitchTo(state_.tuplecontext), key = state_.sortKeys, stup = new SortTuple();
  // copy the tuple into sort storage
  const tuple = ExecCopySlotMinimalTuple(slot), value = minimalColumn(tuple, key.ssup_attno, state_.arg);
  stup.tuple = tuple;
  stup.datum2 = undefined;
  if (value === null) stup.isnull1 = true; else stup.datum1 = value;
  // GetMemoryChunkSpace is not supported for bump contexts
  const tuplen = (state_.sortopt & TUPLESORT_ALLOWBOUNDED) === 0 ? alignDown(tuple.t_len + 7, 8) : GetMemoryChunkSpace(tuple);
  tuplesort_puttuple_common(state_, stup, key.abbrev_converter !== null && !stup.isnull1, tuplen);
  MemoryContextSwitchTo(oldcontext);
}

/**
 * Accept one tuple while collecting input data for sort.
 *
 * Note that the input data is always copied; the caller need not save it.
 */
export function tuplesort_putheaptuple(state_: Tuplesortstate, tup: HeapTupleData): void {
  const base: TuplesortPublic = state_;
  const oldcontext: MemoryContextData = MemoryContextSwitchTo(base.tuplecontext);
  const arg: TuplesortClusterArg = base.arg;
  let tuplen: number = 0;
  // NB: No need to call heap_datum_check() here: In contrast to
  // tuplesort_puttupleslot(), tuplesort_putheaptuple() is just used with
  // tuplesort_begin_cluster(), which preserves the full HeapTupleHeader,
  // including version information, even when spilling to disk. Attribute
  // access performs the necessary checks.
  //
  // Currently, callers are not expected to supply datum tuples anyway.
  // copy the tuple into sort storage
  tup = heap_copytuple(tup);
  const stup = new SortTuple();
  stup.tuple = tup;
  // set up first-column key value, and potentially abbreviate, if it's a
  // simple column
  if (base.haveDatum1) {
    stup.datum1 = heap_getattr(tup, arg.indexInfo.ii_IndexAttrNumbers[0], arg.tupDesc, new isnull1$ref(stup));
  }
  // GetMemoryChunkSpace is not supported for bump contexts
  if ((base.sortopt & 2) === 0) {
    tuplen = alignDown(24 + tup.t_len + 7, 8);
  } else {
    tuplen = GetMemoryChunkSpace(tup);
  }
  tuplesort_puttuple_common(state_, stup, base.haveDatum1 && base.sortKeys.abbrev_converter !== null && !stup.isnull1, tuplen);
  MemoryContextSwitchTo(oldcontext);
}

/**
 * Collect one index tuple while collecting input data for sort, building
 * it from caller-supplied values.
 */
export function tuplesort_putindextuplevalues(state_: Tuplesortstate, rel: RelationData, self: ItemPointerData, values: Arr<Datum>, isnull: Arr<boolean>): void {
  let tuple: IndexTupleData = null;
  const base: TuplesortPublic = state_;
  const arg: TuplesortIndexArg = base.arg;
  let tuplen: number = 0;
  const stup = new SortTuple();
  stup.tuple = index_form_tuple_context(rel.rd_att, values, isnull, base.tuplecontext);
  tuple = IndexTupleData.of(stup.tuple);
  setPlain(tuple, self, 6);
  // set up first-column key value
  stup.datum1 = index_getattr(tuple, 1, arg.indexRel.rd_att, new isnull1$ref(stup));
  // GetMemoryChunkSpace is not supported for bump contexts
  if ((base.sortopt & 2) === 0) {
    tuplen = alignDown((tuple.t_info & 0x1fff) + 7, 8);
  } else {
    tuplen = GetMemoryChunkSpace(tuple);
  }
  tuplesort_puttuple_common(state_, stup, base.sortKeys !== null && base.sortKeys.abbrev_converter !== null && !stup.isnull1, tuplen);
}

/** Collect one BRIN tuple while collecting input data for sort. */
export function tuplesort_putbrintuple(state_: Tuplesortstate, tuple: BrinTuple, size: number): void {
  let bstup: BrinSortTuple = null;
  const base: TuplesortPublic = state_;
  const oldcontext: MemoryContextData = MemoryContextSwitchTo(base.tuplecontext);
  let tuplen: number = 0;
  // allocate space for the whole BRIN sort tuple
  bstup = BrinSortTuple.palloc(8 /* tuple */ + size);
  bstup.tuplen = size;
  memcpy(bstup.tuple, tuple, size);
  const stup = new SortTuple();
  stup.tuple = bstup;
  stup.datum1 = UInt32GetDatum(tuple.bt_blkno);
  stup.isnull1 = false;
  // GetMemoryChunkSpace is not supported for bump contexts
  if ((base.sortopt & 2) === 0) {
    tuplen = alignDown(8 /* tuple */ + size + 7, 8);
  } else {
    tuplen = GetMemoryChunkSpace(bstup);
  }
  tuplesort_puttuple_common(state_, stup, base.sortKeys !== null && base.sortKeys.abbrev_converter !== null && !stup.isnull1, tuplen);
  MemoryContextSwitchTo(oldcontext);
}

export function tuplesort_putgintuple(state_: Tuplesortstate, tuple: GinTuple, size: number): void {
  let ctup: GinTuple = null;
  const base: TuplesortPublic = state_;
  const oldcontext: MemoryContextData = MemoryContextSwitchTo(base.tuplecontext);
  let tuplen: number = 0;
  // copy the GinTuple into the right memory context
  ctup = GinTuple.palloc(size);
  memcpy(ctup, tuple, size);
  const stup = new SortTuple();
  stup.tuple = ctup;
  stup.datum1 = 0;
  stup.isnull1 = false;
  // GetMemoryChunkSpace is not supported for bump contexts
  if ((base.sortopt & 2) === 0) {
    tuplen = alignDown(size + 7, 8);
  } else {
    tuplen = GetMemoryChunkSpace(ctup);
  }
  tuplesort_puttuple_common(state_, stup, base.sortKeys !== null && base.sortKeys.abbrev_converter !== null && !stup.isnull1, tuplen);
  MemoryContextSwitchTo(oldcontext);
}

/**
 * Accept one Datum while collecting input data for sort.
 *
 * If the Datum is pass-by-ref type, the value will be copied.
 */
export function tuplesort_putdatum(state_: Tuplesortstate, val: Datum, isNull: boolean): void {
  const base: TuplesortPublic = state_;
  const oldcontext: MemoryContextData = MemoryContextSwitchTo(base.tuplecontext);
  const arg: TuplesortDatumArg = base.arg;
  let tuplen: number = 0;
  const stup = new SortTuple();
  // Pass-by-value types or null values are just stored directly in
  // stup.datum1 (and stup.tuple is not used and set to NULL).
  //
  // Non-null pass-by-reference values need to be copied into memory we
  // control, and possibly abbreviated. The copied value is pointed to by
  // stup.tuple and is treated as the canonical copy (e.g. to return via
  // tuplesort_getdatum or when writing to tape); stup.datum1 gets the
  // abbreviated value if abbreviation is happening, otherwise it's
  // identical to stup.tuple.
  if (isNull || !base.tuples) {
    // Set datum1 to zeroed representation for NULLs (to be consistent,
    // and to support cheap inequality tests for NULL abbreviated keys).
    stup.datum1 = !isNull ? val : 0;
    stup.isnull1 = isNull;
    stup.tuple = null; // no separate storage
    tuplen = 0;
  } else {
    stup.isnull1 = false;
    stup.datum1 = datumCopy(val, false, arg.datumTypeLen);
    stup.tuple = DatumGetPointer(stup.datum1);
    // GetMemoryChunkSpace is not supported for bump contexts
    if ((base.sortopt & 2) === 0) {
      tuplen = alignDown(datumGetSize(stup.tuple ?? 0, false, arg.datumTypeLen) + 7, 8);
    } else {
      tuplen = GetMemoryChunkSpace(stup.tuple);
    }
  }
  tuplesort_puttuple_common(state_, stup, base.tuples && base.sortKeys.abbrev_converter !== null && !isNull, tuplen);
  MemoryContextSwitchTo(oldcontext);
}

/**
 * Fetch the next tuple in either forward or back direction.
 * If successful, put tuple in slot and return true; else, clear the slot
 * and return false.
 *
 * Caller may optionally be passed back abbreviated value (on true return
 * value) when abbreviation was used, which can be used to cheaply avoid
 * equality checks that might otherwise be required.  Caller can safely make a
 * determination of "non-equal tuple" based on simple binary inequality.  A
 * NULL value in leading attribute will set abbreviated value to zeroed
 * representation, which caller may rely on in abbreviated inequality check.
 *
 * If copy is true, the slot receives a tuple that's been copied into the
 * caller's memory context, so that it will stay valid regardless of future
 * manipulations of the tuplesort's state (up to and including deleting the
 * tuplesort).  If copy is false, the slot will just receive a pointer to a
 * tuple held within the tuplesort, which is more efficient, but only safe for
 * callers that are prepared to have any subsequent manipulation of the
 * tuplesort's state invalidate slot contents.
 */
export function tuplesort_gettupleslot(state_: Tuplesortstate, forward: boolean, copy: boolean, slot: TupleTableSlot, abbrev: Arr<Datum>): boolean {
  const base: TuplesortPublic = state_;
  const oldcontext: MemoryContextData = MemoryContextSwitchTo(base.sortcontext);
  const stup = new SortTuple();
  if (!tuplesort_gettuple_common(state_, forward, stup)) {
    stup.tuple = null;
  }
  MemoryContextSwitchTo(oldcontext);
  if (stup.tuple) {
    // Record abbreviated key for caller
    if (base.sortKeys.abbrev_converter !== null && abbrev !== null) {
      abbrev[0] = stup.datum1;
    }
    if (copy) {
      stup.tuple = heap_copy_minimal_tuple(MinimalTupleData.of(stup.tuple), 0);
    }
    ExecStoreMinimalTuple(MinimalTupleData.of(stup.tuple), slot, copy);
    return true;
  } else {
    ExecClearTuple(slot);
    return false;
  }
}

/**
 * Fetch the next tuple in either forward or back direction.
 * Returns NULL if no more tuples.  Returned tuple belongs to tuplesort memory
 * context, and must not be freed by caller.  Caller may not rely on tuple
 * remaining valid after any further manipulation of tuplesort.
 */
export function tuplesort_getheaptuple(state_: Tuplesortstate, forward: boolean): HeapTupleData {
  const base: TuplesortPublic = state_;
  const oldcontext: MemoryContextData = MemoryContextSwitchTo(base.sortcontext);
  const stup = new SortTuple();
  if (!tuplesort_gettuple_common(state_, forward, stup)) {
    stup.tuple = null;
  }
  MemoryContextSwitchTo(oldcontext);
  return stup.tuple;
}

/**
 * Fetch the next index tuple in either forward or back direction.
 * Returns NULL if no more tuples.  Returned tuple belongs to tuplesort memory
 * context, and must not be freed by caller.  Caller may not rely on tuple
 * remaining valid after any further manipulation of tuplesort.
 */
export function tuplesort_getindextuple(state_: Tuplesortstate, forward: boolean): IndexTupleData {
  const base: TuplesortPublic = state_;
  const oldcontext: MemoryContextData = MemoryContextSwitchTo(base.sortcontext);
  const stup = new SortTuple();
  if (!tuplesort_gettuple_common(state_, forward, stup)) {
    stup.tuple = null;
  }
  MemoryContextSwitchTo(oldcontext);
  return IndexTupleData.of(stup.tuple);
}

/**
 * Fetch the next BRIN tuple in either forward or back direction.
 * Returns NULL if no more tuples.  Returned tuple belongs to tuplesort memory
 * context, and must not be freed by caller.  Caller may not rely on tuple
 * remaining valid after any further manipulation of tuplesort.
 */
export function tuplesort_getbrintuple(state_: Tuplesortstate, len: Arr<number>, forward: boolean): BrinTuple {
  const base: TuplesortPublic = state_;
  const oldcontext: MemoryContextData = MemoryContextSwitchTo(base.sortcontext);
  let btup: BrinSortTuple = null;
  const stup = new SortTuple();
  if (!tuplesort_gettuple_common(state_, forward, stup)) {
    stup.tuple = null;
  }
  MemoryContextSwitchTo(oldcontext);
  if (stup.tuple === null) {
    return null;
  }
  btup = BrinSortTuple.of(stup.tuple);
  len[0] = btup.tuplen;
  return btup.tuple;
}

export function tuplesort_getgintuple(state_: Tuplesortstate, len: Arr<number>, forward: boolean): GinTuple {
  const base: TuplesortPublic = state_;
  const oldcontext: MemoryContextData = MemoryContextSwitchTo(base.sortcontext);
  let tup: GinTuple = null;
  const stup = new SortTuple();
  if (!tuplesort_gettuple_common(state_, forward, stup)) {
    stup.tuple = null;
  }
  MemoryContextSwitchTo(oldcontext);
  if (stup.tuple === null) {
    return null;
  }
  tup = GinTuple.of(stup.tuple);
  len[0] = tup.tuplen;
  return tup;
}

/**
 * Fetch the next Datum in either forward or back direction.
 * Returns false if no more datums.
 *
 * If the Datum is pass-by-ref type, the returned value is freshly palloc'd
 * in caller's context, and is now owned by the caller (this differs from
 * similar routines for other types of tuplesorts).
 *
 * Caller may optionally be passed back abbreviated value (on true return
 * value) when abbreviation was used, which can be used to cheaply avoid
 * equality checks that might otherwise be required.  Caller can safely make a
 * determination of "non-equal tuple" based on simple binary inequality.  A
 * NULL value will have a zeroed abbreviated value representation, which caller
 * may rely on in abbreviated inequality check.
 *
 * For byref Datums, if copy is true, *val is set to a copy of the Datum
 * copied into the caller's memory context, so that it will stay valid
 * regardless of future manipulations of the tuplesort's state (up to and
 * including deleting the tuplesort).  If copy is false, *val will just be
 * set to a pointer to the Datum held within the tuplesort, which is more
 * efficient, but only safe for callers that are prepared to have any
 * subsequent manipulation of the tuplesort's state invalidate slot contents.
 * For byval Datums, the value of the 'copy' parameter has no effect.
 */
export function tuplesort_getdatum(state_: Tuplesortstate, forward: boolean, copy: boolean, val: Arr<Datum>, isNull: Arr<boolean>, abbrev: Arr<Datum>): boolean {
  const base: TuplesortPublic = state_;
  const oldcontext: MemoryContextData = MemoryContextSwitchTo(base.sortcontext);
  const arg: TuplesortDatumArg = base.arg;
  const stup = new SortTuple();
  if (!tuplesort_gettuple_common(state_, forward, stup)) {
    MemoryContextSwitchTo(oldcontext);
    return false;
  }
  // Ensure we copy into caller's memory context
  MemoryContextSwitchTo(oldcontext);
  // Record abbreviated key for caller
  if (base.sortKeys.abbrev_converter !== null && abbrev !== null) {
    abbrev[0] = stup.datum1;
  }
  if (stup.isnull1 || !base.tuples) {
    val[0] = stup.datum1;
    isNull[0] = stup.isnull1;
  } else {
    // use stup.tuple because stup.datum1 may be an abbreviation
    if (copy) {
      val[0] = datumCopy(stup.tuple ?? 0, false, arg.datumTypeLen);
    } else {
      val[0] = stup.tuple ?? 0;
    }
    isNull[0] = false;
  }
  return true;
}

/** Routines specialized for HeapTuple (actually MinimalTuple) case */
export function removeabbrev_heap(state_: Tuplesortstate, stups: SortTuple, count: number): void {
  let i: number = 0;
  const base: TuplesortPublic = state_;
  for (i = 0; i < count; i++) {
    const htup = new HeapTupleData();
    htup.t_len = MinimalTupleData.of(SortTuple.at(stups, i).tuple).t_len + MINIMAL_TUPLE_OFFSET >>> 0;
    htup.t_data = HeapTupleHeaderData.from(SortTuple.at(stups, i).tuple, -MINIMAL_TUPLE_OFFSET);
    SortTuple.at(stups, i).datum1 = heap_getattr(htup, base.sortKeys.ssup_attno, base.arg, new isnull1$ref(SortTuple.at(stups, i)));
  }
}

export function comparetup_heap(a: SortTuple, b: SortTuple, state_: Tuplesortstate): number {
  const base: TuplesortPublic = state_;
  const sortKey: SortSupportData = base.sortKeys;
  let compare: number = 0;
  // Compare the leading sort key
  compare = ApplySortComparator(a.datum1, a.isnull1, b.datum1, b.isnull1, sortKey);
  if (compare !== 0) {
    return compare;
  }
  // Compare additional sort keys
  return comparetup_heap_tiebreak(a, b, state_);
}

export function comparetup_heap_tiebreak(a: SortTuple, b: SortTuple, state_: Tuplesortstate): number {
  const first = state_.sortKeys, desc: TupleDescData = state_.arg;
  if (first.abbrev_converter !== null) {
    const x = minimalColumn(a.tuple, first.ssup_attno, desc), y = minimalColumn(b.tuple, first.ssup_attno, desc);
    const compare = ApplySortAbbrevFullComparator(x, x === null, y, y === null, first);
    if (compare !== 0) {
      return compare;
    }
  }
  for (let i = 1; i < state_.nKeys; i++) {
    const key = SortSupportData.at(first, i), at = key.ssup_attno;
    let x: Datum, y: Datum;
    if (i === 1) {
      x = a.datum2 === undefined ? (a.datum2 = minimalColumn(a.tuple, at, desc)) : a.datum2;
      y = b.datum2 === undefined ? (b.datum2 = minimalColumn(b.tuple, at, desc)) : b.datum2;
    } else {
      x = minimalColumn(a.tuple, at, desc);
      y = minimalColumn(b.tuple, at, desc);
    }
    const compare = ApplySortComparator(x, x === null, y, y === null, key);
    if (compare !== 0) {
      return compare;
    }
  }
  return 0;
}

export function writetup_heap(state_: Tuplesortstate, tape: LogicalTape, stup: SortTuple): void {
  const base: TuplesortPublic = state_;
  const tuple: MinimalTupleData = MinimalTupleData.of(stup.tuple);
  // the part of the MinimalTuple we'll write:
  const tupbody: Ptr = tuple.$add(MINIMAL_TUPLE_DATA_OFFSET);
  const tupbodylen: number = tuple.t_len - MINIMAL_TUPLE_DATA_OFFSET >>> 0;
  // total on-disk footprint:
  const tuplen = word(tupbodylen + 4 >>> 0);
  LogicalTapeWrite(tape, tuplen, 4);
  LogicalTapeWrite(tape, tupbody, tupbodylen);
  if (base.sortopt & TUPLESORT_RANDOMACCESS) {
    // need trailing length word?
    LogicalTapeWrite(tape, tuplen, 4);
  }
}

export function readtup_heap(state_: Tuplesortstate, stup: SortTuple, tape: LogicalTape, len: number): void {
  const tupbodylen: number = len - 4 >>> 0;
  const tuplen = word(tupbodylen + MINIMAL_TUPLE_DATA_OFFSET >>> 0);
  const tuple: MinimalTupleData = MinimalTupleData.of(tuplesort_readtup_alloc(state_, tuplen[0]));
  const tupbody: Ptr = tuple.$add(MINIMAL_TUPLE_DATA_OFFSET);
  const base: TuplesortPublic = state_;
  // read in the tuple proper
  tuple.t_len = tuplen[0];
  if (LogicalTapeRead(tape, tupbody, tupbodylen) !== tupbodylen) {
    throw elog(21, $c, 1345, 'readtup_heap')("unexpected end of data");
  }
  if (base.sortopt & TUPLESORT_RANDOMACCESS) {
    // need trailing length word?
    if (LogicalTapeRead(tape, tuplen, 4) !== 4) {
      throw elog(21, $c, 1347, 'readtup_heap')("unexpected end of data");
    }
  }
  stup.tuple = tuple;
  stup.datum2 = undefined;
  const htup = new HeapTupleData();
  // set up first-column key value
  htup.t_len = tuple.t_len + MINIMAL_TUPLE_OFFSET >>> 0;
  htup.t_data = HeapTupleHeaderData.from(tuple, -MINIMAL_TUPLE_OFFSET);
  stup.datum1 = heap_getattr(htup, base.sortKeys.ssup_attno, base.arg, new isnull1$ref(stup));
}

/**
 * Routines specialized for the CLUSTER case (HeapTuple data, with
 * comparisons per a btree index definition)
 */
export function removeabbrev_cluster(state_: Tuplesortstate, stups: SortTuple, count: number): void {
  let i: number = 0;
  const base: TuplesortPublic = state_;
  const arg: TuplesortClusterArg = base.arg;
  for (i = 0; i < count; i++) {
    let tup: HeapTupleData = null;
    tup = SortTuple.at(stups, i).tuple;
    SortTuple.at(stups, i).datum1 = heap_getattr(tup, arg.indexInfo.ii_IndexAttrNumbers[0], arg.tupDesc, new isnull1$ref(SortTuple.at(stups, i)));
  }
}

export function comparetup_cluster(a: SortTuple, b: SortTuple, state_: Tuplesortstate): number {
  const base: TuplesortPublic = state_;
  const sortKey: SortSupportData = base.sortKeys;
  let compare: number = 0;
  // Compare the leading sort key, if it's simple
  if (base.haveDatum1) {
    compare = ApplySortComparator(a.datum1, a.isnull1, b.datum1, b.isnull1, sortKey);
    if (compare !== 0) {
      return compare;
    }
  }
  return comparetup_cluster_tiebreak(a, b, state_);
}

export function comparetup_cluster_tiebreak(a: SortTuple, b: SortTuple, state_: Tuplesortstate): number {
  const base: TuplesortPublic = state_;
  const arg: TuplesortClusterArg = base.arg;
  let sortKey: SortSupportData = base.sortKeys;
  let ltup: HeapTupleData = null;
  let rtup: HeapTupleData = null;
  let tupDesc: TupleDescData = null;
  let nkey: number = 0;
  let compare: number = 0;
  let datum1: Datum = 0;
  let datum2: Datum = 0;
  const isnull1 = [false];
  const isnull2 = [false];
  ltup = a.tuple;
  rtup = b.tuple;
  tupDesc = arg.tupDesc;
  // Compare the leading sort key, if it's simple
  if (base.haveDatum1) {
    if (sortKey.abbrev_converter) {
      const leading: AttrNumber = arg.indexInfo.ii_IndexAttrNumbers[0];
      datum1 = heap_getattr(ltup, leading, tupDesc, isnull1);
      datum2 = heap_getattr(rtup, leading, tupDesc, isnull2);
      compare = ApplySortAbbrevFullComparator(datum1, isnull1[0], datum2, isnull2[0], sortKey);
    }
    if (compare !== 0 || base.nKeys === 1) {
      return compare;
    }
    // Compare additional columns the hard way
    sortKey = SortSupportData.at(sortKey, 1);
    nkey = 1;
  } else {
    // Must compare all keys the hard way
    nkey = 0;
  }
  if (arg.indexInfo.ii_Expressions === null) {
    // If not expression index, just compare the proper heap attrs
    for (; nkey < base.nKeys; nkey++, sortKey = SortSupportData.at(sortKey, 1)) {
      const attno: AttrNumber = arg.indexInfo.ii_IndexAttrNumbers[nkey];
      datum1 = heap_getattr(ltup, attno, tupDesc, isnull1);
      datum2 = heap_getattr(rtup, attno, tupDesc, isnull2);
      compare = ApplySortComparator(datum1, isnull1[0], datum2, isnull2[0], sortKey);
      if (compare !== 0) {
        return compare;
      }
    }
  } else {
    // In the expression index case, compute the whole index tuple and
    // then compare values.  It would perhaps be faster to compute only as
    // many columns as we need to compare, but that would require
    // duplicating all the logic in FormIndexDatum.
    let ecxt_scantuple: TupleTableSlot = null;
    // Reset context each time to prevent memory leakage
    if (arg.estate.es_per_tuple_exprcontext) {
      MemoryContextReset(arg.estate.es_per_tuple_exprcontext.ecxt_per_tuple_memory);
    }
    ecxt_scantuple = (arg.estate.es_per_tuple_exprcontext ? arg.estate.es_per_tuple_exprcontext : MakePerTupleExprContext(arg.estate)).ecxt_scantuple;
    ExecStoreHeapTuple(ltup, ecxt_scantuple, false);
    const l_index_isnull = newArray(32, false);
    const l_index_values = newArray<Datum>(32, 0);
    FormIndexDatum(arg.indexInfo, ecxt_scantuple, arg.estate, l_index_values, l_index_isnull);
    ExecStoreHeapTuple(rtup, ecxt_scantuple, false);
    const r_index_isnull = newArray(32, false);
    const r_index_values = newArray<Datum>(32, 0);
    FormIndexDatum(arg.indexInfo, ecxt_scantuple, arg.estate, r_index_values, r_index_isnull);
    for (; nkey < base.nKeys; nkey++, sortKey = SortSupportData.at(sortKey, 1)) {
      compare = ApplySortComparator(l_index_values[nkey], l_index_isnull[nkey], r_index_values[nkey], r_index_isnull[nkey], sortKey);
      if (compare !== 0) {
        return compare;
      }
    }
  }
  return 0;
}

export function writetup_cluster(state_: Tuplesortstate, tape: LogicalTape, stup: SortTuple): void {
  const base: TuplesortPublic = state_;
  const tuple: HeapTupleData = stup.tuple;
  const tuplen = word(tuple.t_len + sizeof(ItemPointerData) + 4 >>> 0);
  // We need to store t_self, but not other fields of HeapTupleData
  LogicalTapeWrite(tape, tuplen, 4);
  LogicalTapeWrite(tape, tuple.t_self, sizeof(ItemPointerData));
  LogicalTapeWrite(tape, tuple.t_data, tuple.t_len);
  if (base.sortopt & TUPLESORT_RANDOMACCESS) {
    // need trailing length word?
    LogicalTapeWrite(tape, tuplen, 4);
  }
}

export function readtup_cluster(state_: Tuplesortstate, stup: SortTuple, tape: LogicalTape, tuplen_in: number): void {
  const tuplen = word(tuplen_in);
  const base: TuplesortPublic = state_;
  const arg: TuplesortClusterArg = base.arg;
  const t_len: number = tuplen[0] - sizeof(ItemPointerData) - 4 >>> 0;
  const tuple: HeapTupleData = allocOf(HeapTupleData, t_len + HEAPTUPLESIZE);
  // Reconstruct the HeapTupleData header
  tuple.t_data = HeapTupleHeaderData.from(rawOf(tuple), HEAPTUPLESIZE);
  tuple.t_len = t_len;
  if (LogicalTapeRead(tape, tuple.t_self, sizeof(ItemPointerData)) !== sizeof(ItemPointerData)) {
    throw elog(21, $c, 1538, 'readtup_cluster')("unexpected end of data");
  }
  // We don't currently bother to reconstruct t_tableOid
  tuple.t_tableOid = InvalidOid;
  // Read in the tuple body
  if (LogicalTapeRead(tape, tuple.t_data, tuple.t_len) !== tuple.t_len) {
    throw elog(21, $c, 1542, 'readtup_cluster')("unexpected end of data");
  }
  if (base.sortopt & TUPLESORT_RANDOMACCESS) {
    // need trailing length word?
    if (LogicalTapeRead(tape, tuplen, 4) !== 4) {
      throw elog(21, $c, 1544, 'readtup_cluster')("unexpected end of data");
    }
  }
  stup.tuple = tuple;
  stup.datum2 = undefined;
  // set up first-column key value, if it's a simple column
  if (base.haveDatum1) {
    stup.datum1 = heap_getattr(tuple, arg.indexInfo.ii_IndexAttrNumbers[0], arg.tupDesc, new isnull1$ref(stup));
  }
}

export function freestate_cluster(state_: Tuplesortstate): void {
  const base: TuplesortPublic = state_;
  const arg: TuplesortClusterArg = base.arg;
  // Free any execution state created for CLUSTER case
  if (arg.estate !== null) {
    const econtext: ExprContext = arg.estate.es_per_tuple_exprcontext ? arg.estate.es_per_tuple_exprcontext : MakePerTupleExprContext(arg.estate);
    ExecDropSingleTupleTableSlot(econtext.ecxt_scantuple);
    FreeExecutorState(arg.estate);
  }
}

/**
 * Routines specialized for IndexTuple case
 *
 * The btree and hash cases require separate comparison functions, but the
 * IndexTuple representation is the same so the copy/write/read support
 * functions can be shared.
 */
export function removeabbrev_index(state_: Tuplesortstate, stups: SortTuple, count: number): void {
  const base: TuplesortPublic = state_;
  const arg: TuplesortIndexArg = base.arg;
  let i: number = 0;
  for (i = 0; i < count; i++) {
    let tuple: IndexTupleData = null;
    tuple = IndexTupleData.of(SortTuple.at(stups, i).tuple);
    SortTuple.at(stups, i).datum1 = index_getattr(tuple, 1, arg.indexRel.rd_att, new isnull1$ref(SortTuple.at(stups, i)));
  }
}

export function comparetup_index_btree(a: SortTuple, b: SortTuple, state_: Tuplesortstate): number {
  // This is similar to comparetup_heap(), but expects index tuples.  There
  // is also special handling for enforcing uniqueness, and special
  // treatment for equal keys at the end.
  const base: TuplesortPublic = state_;
  const sortKey: SortSupportData = base.sortKeys;
  let compare: number = 0;
  // Compare the leading sort key
  compare = ApplySortComparator(a.datum1, a.isnull1, b.datum1, b.isnull1, sortKey);
  if (compare !== 0) {
    return compare;
  }
  // Compare additional sort keys
  return comparetup_index_btree_tiebreak(a, b, state_);
}

export function comparetup_index_btree_tiebreak(a: SortTuple, b: SortTuple, state_: Tuplesortstate): number {
  const first = state_.sortKeys, arg: TuplesortIndexBTreeArg = state_.arg, desc = arg.indexRel.rd_att, tuple1: Ptr = a.tuple, tuple2: Ptr = b.tuple;
  // Compare additional sort keys, and whether any of them is null
  let equal_hasnull = a.isnull1;
  if (first.abbrev_converter !== null) {
    const x = indexColumn(tuple1, 1, desc), y = indexColumn(tuple2, 1, desc);
    const compare = ApplySortAbbrevFullComparator(x, x === null, y, y === null, first);
    if (compare !== 0) {
      return compare;
    }
  }
  for (let i = 1; i < state_.nKeys; i++) {
    let x: Datum, y: Datum;
    if (i === 1) {
      x = a.datum2 === undefined ? (a.datum2 = indexColumn(tuple1, 2, desc)) : a.datum2;
      y = b.datum2 === undefined ? (b.datum2 = indexColumn(tuple2, 2, desc)) : b.datum2;
    } else {
      x = indexColumn(tuple1, i + 1, desc);
      y = indexColumn(tuple2, i + 1, desc);
    }
    const compare = ApplySortComparator(x, x === null, y, y === null, SortSupportData.at(first, i));
    if (compare !== 0) {
      // done when we find unequal attributes
      return compare;
    }
    // they are equal, so we only need to examine one null flag
    if (x === null) {
      equal_hasnull = true;
    }
  }
  // If btree has asked us to enforce uniqueness, complain if two equal tuples
  // are detected (unless there was at least one NULL field and NULLS NOT
  // DISTINCT was not set).
  if (arg.enforceUnique && !(!arg.uniqueNullsNotDistinct && equal_hasnull)) {
    const isnull = newArray(32, false), values = newArray<Datum>(32, 0);
    index_deform_tuple(IndexTupleData.of(tuple1), desc, values, isnull);
    const key_desc = BuildIndexValueDescription(arg.indexRel, values, isnull);
    throw ereport(21, $c, 1706, 'comparetup_index_btree_tiebreak')(errcode(83906754), errmsg("could not create unique index \"%s\"", arg.indexRel.rd_rel.relname.data), key_desc ? errdetail("Key %s is duplicated.", key_desc) : errdetail("Duplicate keys exist."), errtableconstraint(arg.heapRel, arg.indexRel.rd_rel.relname.data));
  }
  // If key values are equal, we sort on ItemPointer. This is required for btree
  // indexes, since heap TID is an implicit last key attribute in order to
  // ensure that all keys in the index are physically unique.
  const dv1 = tuple1.$m.dv, dv2 = tuple2.$m.dv, o1 = tuple1.$o, o2 = tuple2.$o;
  const blk1 = dv1.getUint16(o1, true) * 65536 + dv1.getUint16(o1 + 2, true), blk2 = dv2.getUint16(o2, true) * 65536 + dv2.getUint16(o2 + 2, true);
  if (blk1 !== blk2) {
    return blk1 < blk2 ? -1 : 1;
  }
  return dv1.getUint16(o1 + 4, true) - dv2.getUint16(o2 + 4, true);
}

export function comparetup_index_hash(a: SortTuple, b: SortTuple, state_: Tuplesortstate): number {
  let bucket1: Bucket = 0;
  let bucket2: Bucket = 0;
  let hash1: number = 0;
  let hash2: number = 0;
  let tuple1: IndexTupleData = null;
  let tuple2: IndexTupleData = null;
  const base: TuplesortPublic = state_;
  const arg: TuplesortIndexHashArg = base.arg;
  // Fetch hash keys and mask off bits we don't want to sort by, so that the
  // initial sort is just on the bucket number.  We know that the first
  // column of the index tuple is the hash key.
  bucket1 = _hash_hashkey2bucket(DatumGetUInt32(a.datum1), arg.max_buckets, arg.high_mask, arg.low_mask);
  bucket2 = _hash_hashkey2bucket(DatumGetUInt32(b.datum1), arg.max_buckets, arg.high_mask, arg.low_mask);
  if (bucket1 > bucket2) {
    return 1;
  } else if (bucket1 < bucket2) {
    return -1;
  }
  // If bucket values are equal, sort by hash values.  This allows us to
  // insert directly onto bucket/overflow pages, where the index tuples are
  // stored in hash order to allow fast binary search within each page.
  hash1 = DatumGetUInt32(a.datum1);
  hash2 = DatumGetUInt32(b.datum1);
  if (hash1 > hash2) {
    return 1;
  } else if (hash1 < hash2) {
    return -1;
  }
  // If hash values are equal, we sort on ItemPointer.  This does not affect
  // validity of the finished index, but it may be useful to have index
  // scans in physical order.
  tuple1 = IndexTupleData.of(a.tuple);
  tuple2 = IndexTupleData.of(b.tuple);
  {
    const blk1: BlockNumber = ItemPointerGetBlockNumber(tuple1);
    const blk2: BlockNumber = ItemPointerGetBlockNumber(tuple2);
    if (blk1 !== blk2) {
      return blk1 < blk2 ? -1 : 1;
    }
  }
  {
    const pos1: OffsetNumber = ItemPointerGetOffsetNumber(tuple1);
    const pos2: OffsetNumber = ItemPointerGetOffsetNumber(tuple2);
    if (pos1 !== pos2) {
      return pos1 < pos2 ? -1 : 1;
    }
  }
  // ItemPointer values should never be equal
  return 0;
}

/**
 * Sorting for hash indexes only uses one sort key, so this shouldn't ever be
 * called. It's only here for consistency.
 */
export function comparetup_index_hash_tiebreak(a: SortTuple, b: SortTuple, state_: Tuplesortstate): number {
  return 0;
}

export function writetup_index(state_: Tuplesortstate, tape: LogicalTape, stup: SortTuple): void {
  const base: TuplesortPublic = state_;
  const tuple: IndexTupleData = IndexTupleData.of(stup.tuple);
  const tuplen = word(0);
  tuplen[0] = IndexTupleSize(tuple) + 4 >>> 0;
  LogicalTapeWrite(tape, tuplen, 4);
  LogicalTapeWrite(tape, tuple, IndexTupleSize(tuple));
  if (base.sortopt & TUPLESORT_RANDOMACCESS) {
    // need trailing length word?
    LogicalTapeWrite(tape, tuplen, 4);
  }
}

export function readtup_index(state_: Tuplesortstate, stup: SortTuple, tape: LogicalTape, len: number): void {
  const base: TuplesortPublic = state_;
  const arg: TuplesortIndexArg = base.arg;
  const tuplen = word(len - 4 >>> 0);
  const tuple: IndexTupleData = IndexTupleData.of(tuplesort_readtup_alloc(state_, tuplen[0]));
  if (LogicalTapeRead(tape, tuple, tuplen[0]) !== tuplen[0]) {
    throw elog(21, $c, 1851, 'readtup_index')("unexpected end of data");
  }
  if (base.sortopt & TUPLESORT_RANDOMACCESS) {
    // need trailing length word?
    if (LogicalTapeRead(tape, tuplen, 4) !== 4) {
      throw elog(21, $c, 1853, 'readtup_index')("unexpected end of data");
    }
  }
  stup.tuple = tuple;
  stup.datum2 = undefined;
  // set up first-column key value
  stup.datum1 = index_getattr(tuple, 1, arg.indexRel.rd_att, new isnull1$ref(stup));
}

/** Routines specialized for BrinTuple case */
export function removeabbrev_index_brin(state_: Tuplesortstate, stups: SortTuple, count: number): void {
  let i: number = 0;
  for (i = 0; i < count; i++) {
    let tuple: BrinSortTuple = null;
    tuple = BrinSortTuple.of(SortTuple.at(stups, i).tuple);
    SortTuple.at(stups, i).datum1 = UInt32GetDatum(tuple.$m.getU32(tuple.$o + 8 /* tuple.bt_blkno */));
  }
}

export function comparetup_index_brin(a: SortTuple, b: SortTuple, state_: Tuplesortstate): number {
  if (DatumGetUInt32(a.datum1) > DatumGetUInt32(b.datum1)) {
    return 1;
  }
  if (DatumGetUInt32(a.datum1) < DatumGetUInt32(b.datum1)) {
    return -1;
  }
  // silence compilers
  return 0;
}

export function writetup_index_brin(state_: Tuplesortstate, tape: LogicalTape, stup: SortTuple): void {
  const base: TuplesortPublic = state_;
  const tuple: BrinSortTuple = BrinSortTuple.of(stup.tuple);
  const tuplen = word(tuple.tuplen >>> 0);
  tuplen[0] = tuplen[0] + 4 >>> 0;
  LogicalTapeWrite(tape, tuplen, 4);
  LogicalTapeWrite(tape, tuple.tuple, tuple.tuplen);
  if (base.sortopt & TUPLESORT_RANDOMACCESS) {
    // need trailing length word?
    LogicalTapeWrite(tape, tuplen, 4);
  }
}

export function readtup_index_brin(state_: Tuplesortstate, stup: SortTuple, tape: LogicalTape, len: number): void {
  let tuple: BrinSortTuple = null;
  const base: TuplesortPublic = state_;
  const tuplen = word(len - 4 >>> 0);
  // Allocate space for the BRIN sort tuple, which is BrinTuple with an
  // extra length field.
  tuple = BrinSortTuple.of(tuplesort_readtup_alloc(state_, 8 /* tuple */ + tuplen[0]));
  tuple.tuplen = tuplen[0];
  if (LogicalTapeRead(tape, tuple.tuple, tuplen[0]) !== tuplen[0]) {
    throw elog(21, $c, 1927, 'readtup_index_brin')("unexpected end of data");
  }
  if (base.sortopt & TUPLESORT_RANDOMACCESS) {
    // need trailing length word?
    if (LogicalTapeRead(tape, tuplen, 4) !== 4) {
      throw elog(21, $c, 1929, 'readtup_index_brin')("unexpected end of data");
    }
  }
  stup.tuple = tuple;
  stup.datum2 = undefined;
  // set up first-column key value, which is block number
  stup.datum1 = UInt32GetDatum(tuple.$m.getU32(tuple.$o + 8 /* tuple.bt_blkno */));
}

/** Routines specialized for GIN case */
export function removeabbrev_index_gin(state_: Tuplesortstate, stups: SortTuple, count: number): void {
  throw elog(21, $c, 1944, 'removeabbrev_index_gin')("removeabbrev_index_gin not implemented");
}

export function comparetup_index_gin(a: SortTuple, b: SortTuple, state_: Tuplesortstate): number {
  const base: TuplesortPublic = state_;
  return _gin_compare_tuples(GinTuple.of(a.tuple), GinTuple.of(b.tuple), base.sortKeys);
}

export function writetup_index_gin(state_: Tuplesortstate, tape: LogicalTape, stup: SortTuple): void {
  const base: TuplesortPublic = state_;
  const tuple: GinTuple = GinTuple.of(stup.tuple);
  const tuplen = word(tuple.tuplen >>> 0);
  tuplen[0] = tuplen[0] + 4 >>> 0;
  LogicalTapeWrite(tape, tuplen, 4);
  LogicalTapeWrite(tape, tuple, tuple.tuplen);
  if (base.sortopt & TUPLESORT_RANDOMACCESS) {
    // need trailing length word?
    LogicalTapeWrite(tape, tuplen, 4);
  }
}

export function readtup_index_gin(state_: Tuplesortstate, stup: SortTuple, tape: LogicalTape, len: number): void {
  let tuple: GinTuple = null;
  const base: TuplesortPublic = state_;
  const tuplen = word(len - 4 >>> 0);
  // Allocate space for the GIN sort tuple, which already has the proper
  // length included in the header.
  tuple = GinTuple.of(tuplesort_readtup_alloc(state_, tuplen[0]));
  tuple.tuplen = tuplen[0] | 0;
  if (LogicalTapeRead(tape, tuple, tuplen[0]) !== tuplen[0]) {
    throw elog(21, $c, 1990, 'readtup_index_gin')("unexpected end of data");
  }
  if (base.sortopt & TUPLESORT_RANDOMACCESS) {
    // need trailing length word?
    if (LogicalTapeRead(tape, tuplen, 4) !== 4) {
      throw elog(21, $c, 1992, 'readtup_index_gin')("unexpected end of data");
    }
  }
  stup.tuple = tuple;
  stup.datum2 = undefined;
  // no abbreviations (FIXME maybe use attrnum for this?)
  stup.datum1 = 0;
}

/** Routines specialized for DatumTuple case */
export function removeabbrev_datum(state_: Tuplesortstate, stups: SortTuple, count: number): void {
  let i: number = 0;
  for (i = 0; i < count; i++) {
    SortTuple.at(stups, i).datum1 = SortTuple.at(stups, i).tuple ?? 0;
  }
}

export function comparetup_datum(a: SortTuple, b: SortTuple, state_: Tuplesortstate): number {
  const base: TuplesortPublic = state_;
  let compare: number = 0;
  compare = ApplySortComparator(a.datum1, a.isnull1, b.datum1, b.isnull1, base.sortKeys);
  if (compare !== 0) {
    return compare;
  }
  return comparetup_datum_tiebreak(a, b, state_);
}

export function comparetup_datum_tiebreak(a: SortTuple, b: SortTuple, state_: Tuplesortstate): number {
  const base: TuplesortPublic = state_;
  let compare: number = 0;
  // if we have abbreviations, then "tuple" has the original value
  if (base.sortKeys.abbrev_converter) {
    compare = ApplySortAbbrevFullComparator(a.tuple ?? 0, a.isnull1, b.tuple ?? 0, b.isnull1, base.sortKeys);
  }
  return compare;
}

export function writetup_datum(state_: Tuplesortstate, tape: LogicalTape, stup: SortTuple): void {
  const base: TuplesortPublic = state_;
  const arg: TuplesortDatumArg = base.arg;
  let waddr: any = null;
  let tuplen: number = 0;
  const writtenlen = word(0);
  if (stup.isnull1) {
    waddr = null;
    tuplen = 0;
  } else if (!base.tuples) {
    waddr = packDatum(stup.datum1);
    tuplen = 9;
  } else {
    waddr = stup.tuple;
    tuplen = datumGetSize(stup.tuple ?? 0, false, arg.datumTypeLen) >>> 0;
  }
  writtenlen[0] = tuplen + 4 >>> 0;
  LogicalTapeWrite(tape, writtenlen, 4);
  LogicalTapeWrite(tape, waddr, tuplen);
  if (base.sortopt & TUPLESORT_RANDOMACCESS) {
    // need trailing length word?
    LogicalTapeWrite(tape, writtenlen, 4);
  }
}

export function readtup_datum(state_: Tuplesortstate, stup: SortTuple, tape: LogicalTape, len: number): void {
  const base: TuplesortPublic = state_;
  const tuplen = word(len - 4 >>> 0);
  if (tuplen[0] === 0) {
    // it's NULL
    stup.datum1 = 0;
    stup.isnull1 = true;
    stup.tuple = null;
  } else if (!base.tuples) {
    const bytes = newBytes(9); const n = LogicalTapeRead(tape, bytes, tuplen[0]);
    stup.datum1 = unpackDatum(bytes);
    if (n !== tuplen[0]) {
      throw elog(21, $c, 2093, 'readtup_datum')("unexpected end of data");
    }
    stup.isnull1 = false;
    stup.tuple = null;
  } else {
    const raddr: any = tuplesort_readtup_alloc(state_, tuplen[0]);
    if (LogicalTapeRead(tape, raddr, tuplen[0]) !== tuplen[0]) {
      throw elog(21, $c, 2101, 'readtup_datum')("unexpected end of data");
    }
    stup.datum1 = raddr ?? 0;
    stup.isnull1 = false;
    stup.tuple = raddr;
  }
  if (base.sortopt & TUPLESORT_RANDOMACCESS) {
    // need trailing length word?
    if (LogicalTapeRead(tape, tuplen, 4) !== 4) {
      throw elog(21, $c, 2108, 'readtup_datum')("unexpected end of data");
    }
  }
}

// mcv.c
//   POSTGRES multivariate MCV lists
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/statistics/mcv.c
import { heap_form_tuple } from '../access/common/heaptuple.ts';
import { BlessTupleDesc, TupleDescGetAttInMetadata } from '../executor/execTuples.ts';
import { bms_member_index, bms_num_members } from '../nodes/bitmapset.ts';
import { equal } from '../nodes/equalfuncs.ts';
import { list_make1_impl } from '../nodes/list.ts';
import { exprCollation } from '../nodes/nodeFuncs.ts';
import { build_sorted_items, compare_datums_simple, compare_scalars_simple, examine_opclause_args, multi_sort_add_dimension, multi_sort_compare, multi_sort_init } from './extended_stats.ts';
import { accumArrayResult, deconstruct_array, makeArrayResult } from '../utils/adt/arrayfuncs.ts';
import { byteaout, byteasend } from '../utils/adt/bytea.ts';
import { cstring_to_text, text_to_cstring } from '../utils/adt/varlena.ts';
import { getTypeInputInfo, getTypeOutputInfo, get_opcode, get_typlenbyvalalign } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache2, SearchSysCacheCopy, SysCacheGetAttr } from '../utils/cache/syscache.ts';
import { lookup_type_cache } from '../utils/cache/typcache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { FunctionCall1Coll, FunctionCall2Coll, InputFunctionCallSafe, fmgr_info, pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { end_MultiFuncCall, get_call_result_type, init_MultiFuncCall, per_MultiFuncCall } from '../utils/fmgr/funcapi.ts';
import { CurrentMemoryContext } from '../utils/mmgr/mcxt.ts';
import { PrepareSortSupportFromOrderingOp } from '../utils/sort/sortsupport.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { VARHDRSZ } from '../../include/c.ts';
import { Anum_pg_statistic_ext_data_stxdmcv } from '../../include/catalog/pg_statistic_ext_data_d.ts';
import { FormData_pg_type } from '../../include/catalog/pg_type.ts';
import { BOOLOID, TEXTOID } from '../../include/catalog/pg_type_d.ts';
import { STATEXTDATASTXOID, TYPEOID } from '../../include/catalog/syscache_ids.ts';
import { VacAttrStats } from '../../include/commands/vacuum.ts';
import { FmgrInfo } from '../../include/fmgr.ts';
import { TYPEFUNC_COMPOSITE } from '../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../include/nodes/execnodes.ts';
import { ErrorSaveContext } from '../../include/nodes/miscnodes.ts';
import { is_andclause, is_notclause, is_opclause, is_orclause } from '../../include/nodes/nodeFuncs.inline.ts';
import { T_ErrorSaveContext, T_List, T_NullTest, T_RestrictInfo, T_ScalarArrayOpExpr, T_Var } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_make_ptr_cell } from '../../include/nodes/pg_list.inline.ts';
import { IS_NOT_NULL, IS_NULL } from '../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { DimensionInfo, MultiSortSupportData, SortItem } from '../../include/statistics/extended_stats_internal.ts';
import { MCVItem, MCVList, STATS_MAX_DIMENSIONS, STATS_MCVLIST_MAX_ITEMS, STATS_MCV_MAGIC, STATS_MCV_TYPE_BASIC } from '../../include/statistics/statistics.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { SortSupportData } from '../../include/utils/sortsupport.ts';
import { ApplySortComparator } from '../../include/utils/sortsupport.inline.ts';
import { TYPECACHE_LT_OPR } from '../../include/utils/typcache.ts';
import { Arr, Datum, Mem, Ptr, alignDown, allocObjs, allocOf, arrAt, arrDiff, asObj, byteBox, copyAs, fillAs, memOf, memcpy, newArray, numbers, offOf, peek, poke, ptrTo, rawOf, reallocOf, scalarBox, subArr, toInt16, typed } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetCString, DatumGetPointer, Float8GetDatum, Int32GetDatum, ObjectIdGetDatum, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE_ANY, VARSIZE_ANY_EXHDR, fetch_att, store_att_byval } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { bsearch_arg, strlen } from '../../runtime/libc.ts';
import { palloc, palloc0, pfree } from '../../runtime/memory.ts';
import { qsort_interruptible } from '../../runtime/sort.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { FuncCallContext } from '../../include/funcapi.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { JoinType, Node, Selectivity } from '../../include/nodes/nodes.ts';
import type { RangeTblEntry } from '../../include/nodes/parsenodes.ts';
import type { PlannerInfo, RelOptInfo, RestrictInfo, SpecialJoinInfo, StatisticExtInfo } from '../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { BoolExpr, Const, NullTest, OpExpr, ScalarArrayOpExpr, Var } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { StatsBuildData } from '../../include/statistics/extended_stats_internal.ts';
import type { ArrayBuildState } from '../../include/utils/array.ts';
import type { TypeCacheEntry } from '../../include/utils/typcache.ts';

export const MinSizeOfMCVList = 18;

/** For error reports. */
const $c = 'mcv.c';

// Computes size of a serialized MCV item, depending on the number of
// dimensions (columns) the statistic is defined on. The datum values are
// stored in a separate array (deduplicated, to minimize the size), and
// so the serialized items only store uint16 indexes into that array.
//
// Each serialized item stores (in this order):
//
// - indexes to values    (ndim * sizeof(uint16))
// - null flags        (ndim * sizeof(bool))
// - frequency        (sizeof(double))
// - base_frequency      (sizeof(double))
//
// There is no alignment padding within an MCV item.
// So in total each MCV item requires this many bytes:
//
//  ndim * (sizeof(uint16) + sizeof(bool)) + 2 * sizeof(double)

// Used to compute size of serialized MCV list representation.

// Size of the serialized MCV list, excluding the space needed for
// deduplicated per-dimension values. The macro is meant to be used
// when it's not yet safe to access the serialized info about amount
// of data for each column.

// Compute new value for bitmap item, considering whether it's used for
// clauses connected by AND/OR.

// When processing a list of clauses, the bitmap item may get set to a value
// such that additional clauses can't change it. For example, when processing
// a list of clauses connected to AND, as soon as the item gets set to 'false'
// then it'll remain like that. Similarly clauses connected by OR and 'true'.
//
// Returns true when the value in the bitmap can't change no matter how the
// remaining clauses are evaluated.

/**
 * get_mincount_for_mcv_list
 *     Determine the minimum number of times a value needs to appear in
 *     the sample for it to be included in the MCV list.
 *
 * We want to keep only values that appear sufficiently often in the
 * sample that it is reasonable to extrapolate their sample frequencies to
 * the entire table.  We do this by placing an upper bound on the relative
 * standard error of the sample frequency, so that any estimates the
 * planner generates from the MCV statistics can be expected to be
 * reasonably accurate.
 *
 * Since we are sampling without replacement, the sample frequency of a
 * particular value is described by a hypergeometric distribution.  A
 * common rule of thumb when estimating errors in this situation is to
 * require at least 10 instances of the value in the sample, in which case
 * the distribution can be approximated by a normal distribution, and
 * standard error analysis techniques can be applied.  Given a sample size
 * of n, a population size of N, and a sample frequency of p=cnt/n, the
 * standard error of the proportion p is given by
 *   SE = sqrt(p*(1-p)/n) * sqrt((N-n)/(N-1))
 * where the second term is the finite population correction.  To get
 * reasonably accurate planner estimates, we impose an upper bound on the
 * relative standard error of 20% -- i.e., SE/p < 0.2.  This 20% relative
 * error bound is fairly arbitrary, but has been found empirically to work
 * well.  Rearranging this formula gives a lower bound on the number of
 * instances of the value seen:
 *   cnt > n*(N-n) / (N-n+0.04*n*(N-1))
 * This bound is at most 25, and approaches 0 as n approaches 0 or N. The
 * case where n approaches 0 cannot happen in practice, since the sample
 * size is at least 300.  The case where n approaches N corresponds to
 * sampling the whole table, in which case it is reasonable to keep
 * the whole MCV list (have no lower bound), so it makes sense to apply
 * this formula for all inputs, even though the above derivation is
 * technically only valid when the right hand side is at least around 10.
 *
 * An alternative way to look at this formula is as follows -- assume that
 * the number of instances of the value seen scales up to the entire
 * table, so that the population count is K=N*cnt/n. Then the distribution
 * in the sample is a hypergeometric distribution parameterised by N, n
 * and K, and the bound above is mathematically equivalent to demanding
 * that the standard deviation of that distribution is less than 20% of
 * its mean.  Thus the relative errors in any planner estimates produced
 * from the MCV statistics are likely to be not too large.
 */
export function get_mincount_for_mcv_list(samplerows: number, totalrows: number): number {
  const n: number = samplerows;
  const N: number = totalrows;
  let numer: number = 0;
  let denom: number = 0;
  numer = n * (N - n);
  denom = N - n + 0.04 * n * (N - 1);
  // Guard against division by zero (possible if n = N = 1)
  if (denom === 0) {
    return 0;
  }
  return numer / denom;
}

/**
 * Builds MCV list from the set of sampled rows.
 *
 * The algorithm is quite simple:
 *
 *    (1) sort the data (default collation, '<' for the data type)
 *
 *    (2) count distinct groups, decide how many to keep
 *
 *    (3) build the MCV list using the threshold determined in (2)
 *
 *    (4) remove rows represented by the MCV from the sample
 */
export function statext_mcv_build(data: StatsBuildData, totalrows: number, stattarget: number): MCVList {
  let i: number = 0;
  let numattrs: number = 0;
  let numrows: number = 0;
  const ngroups = [0];
  const nitems = [0];
  let mincount: number = 0;
  let items: SortItem = null;
  let groups: SortItem = null;
  let mcvlist: MCVList = null;
  let mss: MultiSortSupportData = null;
  // comparator for all the columns
  mss = build_mss(data);
  // sort the rows
  items = build_sorted_items(data, nitems, mss, data.nattnums, data.attnums);
  if (items === null) {
    return null;
  }
  // for convenience
  numattrs = data.nattnums;
  numrows = data.numrows;
  // transform the sorted rows into groups (sorted by frequency)
  groups = build_distinct_groups(nitems[0], items, mss, ngroups);
  // The maximum number of MCV items to store, based on the statistics
  // target we computed for the statistics object (from the target set for
  // the object itself, attributes and the system default). In any case, we
  // can't keep more groups than we have available.
  nitems[0] = stattarget;
  if (nitems[0] > ngroups[0]) {
    nitems[0] = ngroups[0];
  }
  // Decide how many items to keep in the MCV list. We can't use the same
  // algorithm as per-column MCV lists, because that only considers the
  // actual group frequency - but we're primarily interested in how the
  // actual frequency differs from the base frequency (product of simple
  // per-column frequencies, as if the columns were independent).
  //
  // Using the same algorithm might exclude items that are close to the
  // "average" frequency of the sample. But that does not say whether the
  // observed frequency is close to the base frequency or not. We also need
  // to consider unexpectedly uncommon items (again, compared to the base
  // frequency), and the single-column algorithm does not have to.
  //
  // We simply decide how many items to keep by computing the minimum count
  // using get_mincount_for_mcv_list() and then keep all items that seem to
  // be more common than that.
  mincount = get_mincount_for_mcv_list(numrows, totalrows);
  // Walk the groups until we find the first group with a count below the
  // mincount threshold (the index of that group is the number of groups we
  // want to keep).
  for (i = 0; i < nitems[0]; i++) {
    if (SortItem.at(groups, i).count < mincount) {
      nitems[0] = i;
      break;
    }
  }
  // At this point, we know the number of items for the MCV list. There
  // might be none (for uniform distribution with many groups), and in that
  // case, there will be no MCV list. Otherwise, construct the MCV list.
  if (nitems[0] > 0) {
    let j: number = 0;
    let tmp: MultiSortSupportData = null;
    // frequencies for values in each attribute
    let freqs: Arr<SortItem> = null;
    let nfreqs: Arr<number> = null;
    // used to search values
    tmp = allocOf(MultiSortSupportData, 72);
    // compute frequencies for values in each column
    nfreqs = numbers(Int32Array, numattrs);
    freqs = build_column_frequencies(groups, ngroups[0], mss, nfreqs);
    // Allocate the MCV list structure, set the global parameters.
    mcvlist = allocOf(MCVList, 48 /* items */ + MCVItem.$size * nitems[0]);
    mcvlist.magic = STATS_MCV_MAGIC;
    mcvlist.type = STATS_MCV_TYPE_BASIC;
    mcvlist.ndimensions = toInt16(numattrs);
    mcvlist.nitems = nitems[0] >>> 0;
    // store info about data type OIDs
    for (i = 0; i < numattrs; i++) {
      mcvlist.types[i] = data.stats[i].attrtypid;
    }
    const key = new SortItem();
    // Copy the first chunk of groups into the result.
    for (i = 0; i < nitems[0]; i++) {
      // just point to the proper place in the list
      const item: MCVItem = mcvlist.items[i];
      item.values = newArray<Datum>(numattrs, 0);
      item.isnull = newArray(numattrs, false);
      // copy values for the group
      copyAs(item.values, "datum", SortItem.at(groups, i).values, "datum", 8 * numattrs);
      copyAs(item.isnull, "bool", SortItem.at(groups, i).isnull, "bool", 1 * numattrs);
      // groups should be sorted by frequency in descending order
      // group frequency
      item.frequency = SortItem.at(groups, i).count / numrows;
      // base frequency, if the attributes were independent
      item.base_frequency = 1;
      for (j = 0; j < numattrs; j++) {
        let freq: SortItem = null;
        // single dimension
        tmp.ndims = 1;
        tmp.ssup[0].$set(mss.ssup[j]);
        // fill search key
        key.values = subArr(SortItem.at(groups, i).values, j);
        key.isnull = subArr(SortItem.at(groups, i).isnull, j);
        freq = bsearch_arg(key, freqs[j], nfreqs[j], SortItem.$size, multi_sort_compare, tmp);
        item.base_frequency *= freq.count / numrows;
      }
    }
    pfree(typed(nfreqs, "i32"));
    pfree(freqs);
  }
  pfree(items);
  pfree(groups);
  return mcvlist;
}

/**
 * build_mss
 *   Build a MultiSortSupport for the given StatsBuildData.
 */
export function build_mss(data: StatsBuildData): MultiSortSupportData {
  let i: number = 0;
  const numattrs: number = data.nattnums;
  // Sort by multiple columns (using array of SortSupport)
  const mss: MultiSortSupportData = multi_sort_init(numattrs);
  // prepare the sort functions for all the attributes
  for (i = 0; i < numattrs; i++) {
    const colstat: VacAttrStats = data.stats[i];
    let type: TypeCacheEntry = null;
    type = lookup_type_cache(colstat.attrtypid, TYPECACHE_LT_OPR);
    if (type.lt_opr === InvalidOid) {
      // shouldn't happen
      throw elog(21, $c, 361, 'build_mss')("cache lookup failed for ordering operator for type %u", colstat.attrtypid);
    }
    multi_sort_add_dimension(mss, i, type.lt_opr, colstat.attrcollid);
  }
  return mss;
}

/**
 * count_distinct_groups
 *   Count distinct combinations of SortItems in the array.
 *
 * The array is assumed to be sorted according to the MultiSortSupport.
 */
export function count_distinct_groups(numrows: number, items: SortItem, mss: MultiSortSupportData): number {
  let i: number = 0;
  let ndistinct: number = 0;
  ndistinct = 1;
  for (i = 1; i < numrows; i++) {
    // make sure the array really is sorted
    if (multi_sort_compare(SortItem.at(items, i), SortItem.at(items, i - 1), mss) !== 0) {
      ndistinct += 1;
    }
  }
  return ndistinct;
}

/**
 * compare_sort_item_count
 *   Comparator for sorting items by count (frequencies) in descending
 *   order.
 */
export function compare_sort_item_count(a: any, b: any, arg: any): number {
  const ia: SortItem = a;
  const ib: SortItem = b;
  if (ia.count === ib.count) {
    return 0;
  } else if (ia.count > ib.count) {
    return -1;
  }
  return 1;
}

/**
 * build_distinct_groups
 *   Build an array of SortItems for distinct groups and counts matching
 *   items.
 *
 * The 'items' array is assumed to be sorted.
 */
export function build_distinct_groups(numrows: number, items: SortItem, mss: MultiSortSupportData, ndistinct: Arr<number>): SortItem {
  let i: number = 0;
  let j: number = 0;
  const ngroups: number = count_distinct_groups(numrows, items, mss);
  const groups: SortItem = allocObjs(SortItem, ngroups);
  j = 0;
  groups.$set(items);
  groups.count = 1;
  for (i = 1; i < numrows; i++) {
    // Assume sorted in ascending order.
    // New distinct group detected.
    if (multi_sort_compare(SortItem.at(items, i), SortItem.at(items, i - 1), mss) !== 0) {
      SortItem.at(groups, ++j).$set(SortItem.at(items, i));
      SortItem.at(groups, j).count = 0;
    }
    SortItem.at(groups, j).count++;
  }
  // ensure we filled the expected number of distinct groups
  // Sort the distinct groups by frequency (in descending order).
  qsort_interruptible(groups, ngroups, SortItem.$size, compare_sort_item_count, null);
  ndistinct[0] = ngroups;
  return groups;
}

/** compare sort items (single dimension) */
export function sort_item_compare(a: any, b: any, arg: any): number {
  const ssup: SortSupportData = arg;
  const ia: SortItem = a;
  const ib: SortItem = b;
  return ApplySortComparator(ia.values[0], ia.isnull[0], ib.values[0], ib.isnull[0], ssup);
}

/**
 * build_column_frequencies
 *   Compute frequencies of values in each column.
 *
 * This returns an array of SortItems for each attribute the MCV is built
 * on, with a frequency (number of occurrences) for each value. This is
 * then used to compute "base" frequency of MCV items.
 *
 * All the memory is allocated in a single chunk, so that a single pfree
 * is enough to release it. We do not allocate space for values/isnull
 * arrays in the SortItems, because we can simply point into the input
 * groups directly.
 */
export function build_column_frequencies(groups: SortItem, ngroups: number, mss: MultiSortSupportData, ncounts: Arr<number>): Arr<SortItem> {
  let $tmp: Ptr;
  let i: number = 0;
  let dim: number = 0;
  let result: Arr<SortItem> = null;
  let ptr$: Mem = null, ptr = 0;
  // allocate arrays for all columns as a single chunk
  ptr$ = memOf($tmp = palloc(alignDown(8 * mss.ndims + 7, 8) + mss.ndims * alignDown(SortItem.$size * ngroups + 7, 8))), ptr = offOf($tmp);
  // initial array of pointers
  result = arrAt(ptrTo(ptr$, ptr), "ptr");
  ptr += alignDown(8 * mss.ndims + 7, 8);
  for (dim = 0; dim < mss.ndims; dim++) {
    const ssup: SortSupportData = mss.ssup[dim];
    // array of values for a single column
    result[dim] = asObj(SortItem, ptrTo(ptr$, ptr));
    ptr += alignDown(SortItem.$size * ngroups + 7, 8);
    // extract data for the dimension
    for (i = 0; i < ngroups; i++) {
      // point into the input groups
      SortItem.at(result[dim], i).values = subArr(SortItem.at(groups, i).values, dim);
      SortItem.at(result[dim], i).isnull = subArr(SortItem.at(groups, i).isnull, dim);
      SortItem.at(result[dim], i).count = SortItem.at(groups, i).count;
    }
    // sort the values, deduplicate
    qsort_interruptible(result[dim], ngroups, SortItem.$size, sort_item_compare, ssup);
    // Identify distinct values, compute frequency (there might be
    // multiple MCV items containing this value, so we need to sum counts
    // from all of them.
    ncounts[dim] = 1;
    for (i = 1; i < ngroups; i++) {
      if (sort_item_compare(SortItem.at(result[dim], i - 1), SortItem.at(result[dim], i), ssup) === 0) {
        SortItem.at(result[dim], ncounts[dim] - 1).count += SortItem.at(result[dim], i).count;
        continue;
      }
      SortItem.at(result[dim], ncounts[dim]).$set(SortItem.at(result[dim], i));
      ncounts[dim]++;
    }
  }
  return result;
}

/**
 * statext_mcv_load
 *   Load the MCV list for the indicated pg_statistic_ext_data tuple.
 */
export function statext_mcv_load(mvoid: Oid, inh: boolean): MCVList {
  let result: MCVList = null;
  const isnull = [false];
  let mcvlist: Datum = 0;
  const htup: HeapTupleData = SearchSysCache2(STATEXTDATASTXOID, ObjectIdGetDatum(mvoid), BoolGetDatum(inh));
  if (htup === null) {
    throw elog(21, $c, 565, 'statext_mcv_load')("cache lookup failed for statistics object %u", mvoid);
  }
  mcvlist = SysCacheGetAttr(STATEXTDATASTXOID, htup, Anum_pg_statistic_ext_data_stxdmcv, isnull);
  if (isnull[0]) {
    throw elog(21, $c, 571, 'statext_mcv_load')("requested statistics kind \"%c\" is not yet built for statistics object %u", 109 /* 'm' */, mvoid);
  }
  result = statext_mcv_deserialize(pg_detoast_datum(DatumGetPointer(mcvlist)));
  ReleaseSysCache(htup);
  return result;
}

/**
 * statext_mcv_serialize
 *   Serialize MCV list into a pg_mcv_list value.
 *
 * The MCV items may include values of various data types, and it's reasonable
 * to expect redundancy (values for a given attribute, repeated for multiple
 * MCV list items). So we deduplicate the values into arrays, and then replace
 * the values by indexes into those arrays.
 *
 * The overall structure of the serialized representation looks like this:
 *
 * +---------------+----------------+---------------------+-------+
 * | header fields | dimension info | deduplicated values | items |
 * +---------------+----------------+---------------------+-------+
 *
 * Where dimension info stores information about the type of the K-th
 * attribute (e.g. typlen, typbyval and length of deduplicated values).
 * Deduplicated values store deduplicated values for each attribute.  And
 * items store the actual MCV list items, with values replaced by indexes into
 * the arrays.
 *
 * When serializing the items, we use uint16 indexes. The number of MCV items
 * is limited by the statistics target (which is capped to 10k at the moment).
 * We might increase this to 65k and still fit into uint16, so there's a bit of
 * slack. Furthermore, this limit is on the number of distinct values per column,
 * and we usually have few of those (and various combinations of them for the
 * those MCV list). So uint16 seems fine for now.
 *
 * We don't really expect the serialization to save as much space as for
 * histograms, as we are not doing any bucket splits (which is the source
 * of high redundancy in histograms).
 *
 * TODO: Consider packing boolean flags (NULL) for each item into a single char
 * (or a longer type) instead of using an array of bool items.
 */
export function statext_mcv_serialize(mcvlist: MCVList, stats: Arr<VacAttrStats>): Ptr {
  let $tmp: Ptr;
  let i: number = 0;
  let dim: number = 0;
  const ndims: number = mcvlist.ndimensions;
  let ssup: SortSupportData = null;
  let info: DimensionInfo = null;
  let total_length: number = 0;
  // serialized items (indexes into arrays, etc.)
  let raw: Ptr = null;
  let ptr$: Mem = null, ptr = 0;
  let endptr: Ptr = null;
  // values per dimension (and number of non-NULL values)
  const values: Arr<Arr<Datum>> = newArray(ndims, null);
  const counts: Arr<number> = numbers(Int32Array, ndims);
  // We'll include some rudimentary information about the attribute types
  // (length, by-val flag), so that we don't have to look them up while
  // deserializing the MCV list (we already have the type OID in the
  // header).  This is safe because when changing the type of the attribute
  // the statistics gets dropped automatically.  We need to store the info
  // about the arrays of deduplicated values anyway.
  info = allocObjs(DimensionInfo, ndims);
  // sort support data for all attributes included in the MCV list
  ssup = allocObjs(SortSupportData, ndims);
  // collect and deduplicate values for each dimension (attribute)
  for (dim = 0; dim < ndims; dim++) {
    let ndistinct: number = 0;
    let typentry: TypeCacheEntry = null;
    // Lookup the LT operator (can't get it from stats extra_data, as we
    // don't know how to interpret that - scalar vs. array etc.).
    typentry = lookup_type_cache(stats[dim].attrtypid, TYPECACHE_LT_OPR);
    // copy important info about the data type (length, by-value)
    DimensionInfo.at(info, dim).typlen = stats[dim].attrtype.typlen;
    DimensionInfo.at(info, dim).typbyval = stats[dim].attrtype.typbyval;
    // allocate space for values in the attribute and collect them
    values[dim] = newArray<Datum>(mcvlist.nitems, 0);
    for (i = 0; i >>> 0 < mcvlist.nitems; i++) {
      // skip NULL values - we don't need to deduplicate those
      if (mcvlist.items[i].isnull[dim]) {
        continue;
      }
      // append the value at the end
      values[dim][counts[dim]] = mcvlist.items[i].values[dim];
      counts[dim] += 1;
    }
    // if there are just NULL values in this dimension, we're done
    if (counts[dim] === 0) {
      continue;
    }
    // sort and deduplicate the data
    SortSupportData.at(ssup, dim).ssup_cxt = CurrentMemoryContext;
    SortSupportData.at(ssup, dim).ssup_collation = stats[dim].attrcollid;
    SortSupportData.at(ssup, dim).ssup_nulls_first = false;
    PrepareSortSupportFromOrderingOp(typentry.lt_opr, SortSupportData.at(ssup, dim));
    qsort_interruptible(values[dim], counts[dim], 8, compare_scalars_simple, SortSupportData.at(ssup, dim));
    // Walk through the array and eliminate duplicate values, but keep the
    // ordering (so that we can do a binary search later). We know there's
    // at least one item as (counts[dim] != 0), so we can skip the first
    // element.
    ndistinct = 1; // number of distinct values
    for (i = 1; i < counts[dim]; i++) {
      // expect sorted array
      // if the value is the same as the previous one, we can skip it
      if (compare_datums_simple(values[dim][i - 1], values[dim][i], SortSupportData.at(ssup, dim)) === 0) {
        continue;
      }
      values[dim][ndistinct] = values[dim][i];
      ndistinct += 1;
    }
    // we must not exceed PG_UINT16_MAX, as we use uint16 indexes
    // Store additional info about the attribute - number of deduplicated
    // values, and also size of the serialized data. For fixed-length data
    // types this is trivial to compute, for varwidth types we need to
    // actually walk the array and sum the sizes.
    DimensionInfo.at(info, dim).nvalues = ndistinct;
    if (DimensionInfo.at(info, dim).typbyval) { // by-value data types
      DimensionInfo.at(info, dim).nbytes = DimensionInfo.at(info, dim).nvalues * DimensionInfo.at(info, dim).typlen;
      // We copy the data into the MCV item during deserialization, so
      // we don't need to allocate any extra space.
      DimensionInfo.at(info, dim).nbytes_aligned = 0;
    } else if (DimensionInfo.at(info, dim).typlen > 0) {
      // fixed-length by-ref
      // We don't care about alignment in the serialized data, so we
      // pack the data as much as possible. But we also track how much
      // data will be needed after deserialization, and in that case we
      // need to account for alignment of each item.
      //
      // Note: As the items are fixed-length, we could easily compute
      // this during deserialization, but we do it here anyway.
      DimensionInfo.at(info, dim).nbytes = DimensionInfo.at(info, dim).nvalues * DimensionInfo.at(info, dim).typlen;
      DimensionInfo.at(info, dim).nbytes_aligned = DimensionInfo.at(info, dim).nvalues * alignDown(DimensionInfo.at(info, dim).typlen + 7, 8) | 0;
    } else if (DimensionInfo.at(info, dim).typlen === -1) {
      // varlena
      DimensionInfo.at(info, dim).nbytes = 0;
      DimensionInfo.at(info, dim).nbytes_aligned = 0;
      for (i = 0; i < DimensionInfo.at(info, dim).nvalues; i++) {
        let len: number = 0;
        // For varlena values, we detoast the values and store the
        // length and data separately. We don't bother with alignment
        // here, which means that during deserialization we need to
        // copy the fields and only access the copies.
        values[dim][i] = pg_detoast_datum(DatumGetPointer(values[dim][i])) ?? 0;
        // serialized length (uint32 length + data)
        len = VARSIZE_ANY_EXHDR(DatumGetPointer(values[dim][i]));
        DimensionInfo.at(info, dim).nbytes = DimensionInfo.at(info, dim).nbytes + 4 | 0; // length
        DimensionInfo.at(info, dim).nbytes = DimensionInfo.at(info, dim).nbytes + len | 0; // value (no header)
        // During deserialization we'll build regular varlena values
        // with full headers, and we need to align them properly.
        DimensionInfo.at(info, dim).nbytes_aligned = DimensionInfo.at(info, dim).nbytes_aligned + alignDown(4 + len + 7, 8) | 0;
      }
    } else if (DimensionInfo.at(info, dim).typlen === -2) {
      // cstring
      DimensionInfo.at(info, dim).nbytes = 0;
      DimensionInfo.at(info, dim).nbytes_aligned = 0;
      for (i = 0; i < DimensionInfo.at(info, dim).nvalues; i++) {
        let len: number = 0;
        // cstring is handled similar to varlena - first we store the
        // length as uint32 and then the data. We don't care about
        // alignment, which means that during deserialization we need
        // to copy the fields and only access the copies.
        // c-strings include terminator, so +1 byte
        len = strlen(DatumGetCString(values[dim][i])) + 1;
        DimensionInfo.at(info, dim).nbytes = DimensionInfo.at(info, dim).nbytes + 4 | 0; // length
        DimensionInfo.at(info, dim).nbytes = DimensionInfo.at(info, dim).nbytes + len | 0; // value
        // space needed for properly aligned deserialized copies
        DimensionInfo.at(info, dim).nbytes_aligned = DimensionInfo.at(info, dim).nbytes_aligned + alignDown(len + 7, 8) | 0;
      }
    }
    // we know (count>0) so there must be some data
  }
  // Now we can finally compute how much space we'll actually need for the
  // whole serialized MCV list (varlena header, MCV header, dimension info
  // for each attribute, deduplicated values and items).
  total_length = 14 + ndims * 4;
  // magic + type + nitems
  // ndimensions
  // attribute types
  // dimension info
  total_length += ndims * DimensionInfo.$size;
  // add space for the arrays of deduplicated values
  for (i = 0; i < ndims; i++) {
    total_length += DimensionInfo.at(info, i).nbytes;
  }
  // And finally account for the items (those are fixed-length, thanks to
  // replacing values with uint16 indexes into the deduplicated arrays).
  total_length += mcvlist.nitems * (dim * 3 + 16);
  // Allocate space for the whole serialized MCV list (we'll skip bytes, so
  // we set them to zero to make the result more compressible).
  raw = palloc0(VARHDRSZ + total_length);
  SET_VARSIZE(raw, VARHDRSZ + total_length);
  ptr$ = memOf($tmp = VARDATA(raw)), ptr = offOf($tmp);
  endptr = ptrTo(ptr$, ptr + total_length);
  // copy the MCV list header fields, one by one
  poke(ptrTo(ptr$, ptr), "u32", mcvlist.magic);
  ptr += 4;
  poke(ptrTo(ptr$, ptr), "u32", mcvlist.type);
  ptr += 4;
  poke(ptrTo(ptr$, ptr), "u32", mcvlist.nitems);
  ptr += 4;
  poke(ptrTo(ptr$, ptr), "i16", mcvlist.ndimensions);
  ptr += 2;
  copyAs(ptrTo(ptr$, ptr), "mem", mcvlist.types, "u32", 4 * ndims);
  ptr += 4 * ndims;
  // store information about the attributes (data amounts, ...)
  copyAs(ptrTo(ptr$, ptr), "mem", info, "obj", DimensionInfo.$size * ndims);
  ptr += DimensionInfo.$size * ndims;
  // Copy the deduplicated values for all attributes to the output.
  for (dim = 0; dim < ndims; dim++) {
    // remember the starting point for Asserts later
    const start: Ptr = ptrTo(ptr$, ptr);
    for (i = 0; i < DimensionInfo.at(info, dim).nvalues; i++) {
      const value: Datum = values[dim][i];
      if (DimensionInfo.at(info, dim).typbyval) { // passed by value
        const tmp: Datum[] = [0];
        // For byval types, we need to copy just the significant bytes
        // - we can't use memcpy directly, as that assumes
        // little-endian behavior.  store_att_byval does almost what
        // we need, but it requires a properly aligned buffer - the
        // output buffer does not guarantee that. So we simply use a
        // local Datum variable (which guarantees proper alignment),
        // and then copy the value from it.
        store_att_byval(ptrTo(ptr$, ptr), value, DimensionInfo.at(info, dim).typlen);
        ptr += DimensionInfo.at(info, dim).typlen;
      } else if (DimensionInfo.at(info, dim).typlen > 0) {
        // passed by reference
        // no special alignment needed, treated as char array
        copyAs(ptrTo(ptr$, ptr), "mem", DatumGetPointer(value), "any", DimensionInfo.at(info, dim).typlen);
        ptr += DimensionInfo.at(info, dim).typlen;
      } else if (DimensionInfo.at(info, dim).typlen === -1) {
        // varlena
        const len = scalarBox("u32", VARSIZE_ANY_EXHDR(DatumGetPointer(value)) >>> 0);
        // copy the length
        poke(ptrTo(ptr$, ptr), "u32", len[0]);
        ptr += 4;
        // data from the varlena value (without the header)
        memcpy(ptrTo(ptr$, ptr), VARDATA_ANY(DatumGetPointer(value)), len[0]);
        ptr += len[0];
      } else if (DimensionInfo.at(info, dim).typlen === -2) {
        // cstring
        const len = scalarBox("u32", ((strlen(DatumGetCString(value)) >>> 0) + 1) >>> 0);
        // copy the length
        poke(ptrTo(ptr$, ptr), "u32", len[0]);
        ptr += 4;
        // value
        memcpy(ptrTo(ptr$, ptr), DatumGetCString(value), len[0]);
        ptr += len[0];
      }
      // no underflows or overflows
    }
    // we should get exactly nbytes of data for this dimension
  }
  // Serialize the items, with uint16 indexes instead of the values.
  for (i = 0; i >>> 0 < mcvlist.nitems; i++) {
    const mcvitem: MCVItem = mcvlist.items[i];
    // don't write beyond the allocated space
    // copy NULL and frequency flags into the serialized MCV
    copyAs(ptrTo(ptr$, ptr), "mem", mcvitem.isnull, "bool", 1 * ndims);
    ptr += 1 * ndims;
    poke(ptrTo(ptr$, ptr), "f64", mcvitem.frequency);
    ptr += 8;
    poke(ptrTo(ptr$, ptr), "f64", mcvitem.base_frequency);
    ptr += 8;
    // store the indexes last
    for (dim = 0; dim < ndims; dim++) {
      const index = scalarBox("u16", 0);
      let value: Arr<Datum> = null;
      // do the lookup only for non-NULL values
      if (!mcvitem.isnull[dim]) {
        value = bsearch_arg(subArr(mcvitem.values, dim), values[dim], DimensionInfo.at(info, dim).nvalues, 8, compare_scalars_simple, SortSupportData.at(ssup, dim));
        // serialization or deduplication
        // error
        // compute index within the deduplicated array
        index[0] = arrDiff(value, 0, values[dim], 0) & 0xffff;
        // check the index is within expected bounds
      }
      // copy the index into the serialized MCV
      poke(ptrTo(ptr$, ptr), "u16", index[0]);
      ptr += 2;
    }
    // make sure we don't overflow the allocated value
  }
  // at this point we expect to match the total_length exactly
  pfree(values);
  pfree(typed(counts, "i32"));
  return raw;
}

/**
 * statext_mcv_deserialize
 *   Reads serialized MCV list into MCVList structure.
 *
 * All the memory needed by the MCV list is allocated as a single chunk, so
 * it's possible to simply pfree() it at once.
 */
export function statext_mcv_deserialize(data: Ptr): MCVList {
  let $tmp: Ptr;
  let dim: number = 0;
  let i: number = 0;
  let expected_size: number = 0;
  let mcvlist: MCVList = null;
  let raw: Ptr = null;
  let ptr$: Mem = null, ptr = 0;
  let endptr: Ptr = null;
  let ndims: number = 0;
  let nitems: number = 0;
  let info: DimensionInfo = null;
  // local allocation buffer (used only for deserialization)
  let map: Arr<Arr<Datum>> = null;
  // MCV list
  let mcvlen: number = 0;
  // buffer used for the result
  let datalen: number = 0;
  let dataptr$: Mem = null, dataptr = 0;
  let valuesptr$: Mem = null, valuesptr = 0;
  let isnullptr$: Mem = null, isnullptr = 0;
  if (data === null) {
    return null;
  }
  // We can't possibly deserialize a MCV list if there's not even a complete
  // header. We need an explicit formula here, because we serialize the
  // header fields one by one, so we need to ignore struct alignment.
  if (VARSIZE_ANY(data) < MinSizeOfMCVList) {
    throw elog(21, $c, 1029, 'statext_mcv_deserialize')("invalid MCV size %zu (expected at least %zu)", VARSIZE_ANY(data), 18);
  }
  // read the MCV list header
  mcvlist = allocOf(MCVList, 48 /* items */);
  // pointer to the data part (skip the varlena header)
  raw = data;
  ptr$ = memOf($tmp = VARDATA_ANY(raw)), ptr = offOf($tmp);
  endptr = raw.$add(VARSIZE_ANY(data));
  // get the header and perform further sanity checks
  mcvlist.magic = peek(ptrTo(ptr$, ptr), "u32");
  ptr += 4;
  mcvlist.type = peek(ptrTo(ptr$, ptr), "u32");
  ptr += 4;
  mcvlist.nitems = peek(ptrTo(ptr$, ptr), "u32");
  ptr += 4;
  mcvlist.ndimensions = peek(ptrTo(ptr$, ptr), "i16");
  ptr += 2;
  if (mcvlist.magic !== STATS_MCV_MAGIC) {
    throw elog(21, $c, 1054, 'statext_mcv_deserialize')("invalid MCV magic %u (expected %u)", mcvlist.magic, 0xe1a651c2);
  }
  if (mcvlist.type !== STATS_MCV_TYPE_BASIC) {
    throw elog(21, $c, 1058, 'statext_mcv_deserialize')("invalid MCV type %u (expected %u)", mcvlist.type, 1);
  }
  if (mcvlist.ndimensions === 0) {
    throw elog(21, $c, 1062, 'statext_mcv_deserialize')("invalid zero-length dimension array in MCVList");
  } else if (mcvlist.ndimensions > STATS_MAX_DIMENSIONS || mcvlist.ndimensions < 0) {
    throw elog(21, $c, 1065, 'statext_mcv_deserialize')("invalid length (%d) dimension array in MCVList", mcvlist.ndimensions);
  }
  if (mcvlist.nitems === 0) {
    throw elog(21, $c, 1069, 'statext_mcv_deserialize')("invalid zero-length item array in MCVList");
  } else if (mcvlist.nitems > STATS_MCVLIST_MAX_ITEMS) {
    throw elog(21, $c, 1071, 'statext_mcv_deserialize')("invalid length (%u) item array in MCVList", mcvlist.nitems);
  }
  nitems = mcvlist.nitems | 0;
  ndims = mcvlist.ndimensions;
  // Check amount of data including DimensionInfo for all dimensions and
  // also the serialized items (including uint16 indexes). Also, walk
  // through the dimension information and add it to the sum.
  expected_size = 18 + 4 * ndims + ndims * DimensionInfo.$size + nitems * (ndims * 3 + 16);
  // Check that we have at least the dimension and info records, along with
  // the items. We don't know the size of the serialized values yet. We need
  // to do this check first, before accessing the dimension info.
  if (VARSIZE_ANY(data) < expected_size) {
    throw elog(21, $c, 1090, 'statext_mcv_deserialize')("invalid MCV size %zu (expected %zu)", VARSIZE_ANY(data), expected_size);
  }
  // Now copy the array of type Oids.
  copyAs(mcvlist.types, "u32", ptrTo(ptr$, ptr), "mem", 4 * ndims);
  ptr += 4 * ndims;
  // Now it's safe to access the dimension info.
  info = allocObjs(DimensionInfo, ndims);
  copyAs(info, "obj", ptrTo(ptr$, ptr), "mem", ndims * DimensionInfo.$size);
  ptr += ndims * DimensionInfo.$size;
  // account for the value arrays
  for (dim = 0; dim < ndims; dim++) {
    // XXX I wonder if we can/should rely on asserts here. Maybe those
    // checks should be done every time?
    expected_size += DimensionInfo.at(info, dim).nbytes;
  }
  // Now we know the total expected MCV size, including all the pieces
  // (header, dimension info. items and deduplicated data). So do the final
  // check on size.
  if (VARSIZE_ANY(data) !== expected_size) {
    throw elog(21, $c, 1122, 'statext_mcv_deserialize')("invalid MCV size %zu (expected %zu)", VARSIZE_ANY(data), expected_size);
  }
  // We need an array of Datum values for each dimension, so that we can
  // easily translate the uint16 indexes later. We also need a top-level
  // array of pointers to those per-dimension arrays.
  //
  // While allocating the arrays for dimensions, compute how much space we
  // need for a copy of the by-ref data, as we can't simply point to the
  // original values (it might go away).
  datalen = 0; // space for by-ref data
  map = newArray(ndims, null);
  for (dim = 0; dim < ndims; dim++) {
    map[dim] = newArray<Datum>(DimensionInfo.at(info, dim).nvalues, 0);
    // space needed for a copy of data for by-ref types
    datalen += DimensionInfo.at(info, dim).nbytes_aligned;
  }
  // Now resize the MCV list so that the allocation includes all the data.
  //
  // Allocate space for a copy of the data, as we can't simply reference the
  // serialized data - it's not aligned properly, and it may disappear while
  // we're still using the MCV list, e.g. due to catcache release.
  //
  // We do care about alignment here, because we will allocate all the
  // pieces at once, but then use pointers to different parts.
  mcvlen = alignDown(48 /* items */ + MCVItem.$size * nitems + 7, 8);
  // arrays of values and isnull flags for all MCV items
  mcvlen += nitems * alignDown(8 * ndims + 7, 8);
  mcvlen += nitems * alignDown(1 * ndims + 7, 8);
  // we don't quite need to align this, but it makes some asserts easier
  mcvlen += alignDown(datalen + 7, 8);
  // now resize the deserialized MCV list, and compute pointers to parts
  mcvlist = reallocOf(mcvlist, MCVList, mcvlen);
  // pointer to the beginning of values/isnull arrays
  valuesptr$ = memOf($tmp = rawOf(mcvlist).$add(alignDown(48 /* items */ + MCVItem.$size * nitems + 7, 8))), valuesptr = offOf($tmp);
  isnullptr$ = valuesptr$, isnullptr = valuesptr + nitems * alignDown(8 * ndims + 7, 8);
  dataptr$ = isnullptr$, dataptr = isnullptr + nitems * alignDown(1 * ndims + 7, 8);
  // Build mapping (index => value) for translating the serialized data into
  // the in-memory representation.
  for (dim = 0; dim < ndims; dim++) {
    // remember start position in the input array
    const start: Ptr = ptrTo(ptr$, ptr);
    if (DimensionInfo.at(info, dim).typbyval) {
      // for by-val types we simply copy data into the mapping
      for (i = 0; i < DimensionInfo.at(info, dim).nvalues; i++) {
        const v: Datum[] = [0];
        
        ptr += DimensionInfo.at(info, dim).typlen;
        map[dim][i] = fetch_att(ptrTo(ptr$, ptr - DimensionInfo.at(info, dim).typlen), true, DimensionInfo.at(info, dim).typlen);
        // no under/overflow of input array
      }
    } else {
      // for by-ref types we need to also make a copy of the data
      // passed by reference, but fixed length (name, tid, ...)
      if (DimensionInfo.at(info, dim).typlen > 0) {
        for (i = 0; i < DimensionInfo.at(info, dim).nvalues; i++) {
          memcpy(ptrTo(dataptr$, dataptr), ptrTo(ptr$, ptr), DimensionInfo.at(info, dim).typlen);
          ptr += DimensionInfo.at(info, dim).typlen;
          // just point into the array
          map[dim][i] = ptrTo(dataptr$, dataptr) ?? 0;
          dataptr += alignDown(DimensionInfo.at(info, dim).typlen + 7, 8);
        }
      } else if (DimensionInfo.at(info, dim).typlen === -1) {
        // varlena
        for (i = 0; i < DimensionInfo.at(info, dim).nvalues; i++) {
          const len = scalarBox("u32", 0);
          // read the uint32 length
          len[0] = peek(ptrTo(ptr$, ptr), "u32");
          ptr += 4;
          // the length is data-only
          SET_VARSIZE(ptrTo(dataptr$, dataptr), (len[0] + VARHDRSZ) >>> 0);
          memcpy(VARDATA(ptrTo(dataptr$, dataptr)), ptrTo(ptr$, ptr), len[0]);
          ptr += len[0];
          // just point into the array
          map[dim][i] = ptrTo(dataptr$, dataptr) ?? 0;
          // skip to place of the next deserialized value
          dataptr += alignDown(((len[0] + 4) >>> 0) + 7, 8);
        }
      } else if (DimensionInfo.at(info, dim).typlen === -2) {
        // cstring
        for (i = 0; i < DimensionInfo.at(info, dim).nvalues; i++) {
          const len = scalarBox("u32", 0);
          len[0] = peek(ptrTo(ptr$, ptr), "u32");
          ptr += 4;
          memcpy(ptrTo(dataptr$, dataptr), ptrTo(ptr$, ptr), len[0]);
          ptr += len[0];
          // just point into the array
          map[dim][i] = ptrTo(dataptr$, dataptr) ?? 0;
          dataptr += alignDown(len[0] + 7, 8);
        }
      }
      // no under/overflow of input array
      // no overflow of the output mcv value
    }
    // check we consumed input data for this dimension exactly
  }
  // we should have also filled the MCV list exactly
  // deserialize the MCV items and translate the indexes to Datums
  for (i = 0; i < nitems; i++) {
    const item: MCVItem = mcvlist.items[i];
    item.values = arrAt(ptrTo(valuesptr$, valuesptr), "datum");
    valuesptr += alignDown(8 * ndims + 7, 8);
    item.isnull = arrAt(ptrTo(isnullptr$, isnullptr), "bool");
    isnullptr += alignDown(1 * ndims + 7, 8);
    copyAs(item.isnull, "bool", ptrTo(ptr$, ptr), "mem", 1 * ndims);
    ptr += 1 * ndims;
    item.frequency = peek(ptrTo(ptr$, ptr), "f64");
    ptr += 8;
    item.base_frequency = peek(ptrTo(ptr$, ptr), "f64");
    ptr += 8;
    // finally translate the indexes (for non-NULL only)
    for (dim = 0; dim < ndims; dim++) {
      const index = scalarBox("u16", 0);
      index[0] = peek(ptrTo(ptr$, ptr), "u16");
      ptr += 2;
      if (item.isnull[dim]) {
        continue;
      }
      item.values[dim] = map[dim][index[0]];
    }
    // check we're not overflowing the input
  }
  // check that we processed all the data
  // release the buffers used for mapping
  for (dim = 0; dim < ndims; dim++) {
    pfree(map[dim]);
  }
  pfree(map);
  return mcvlist;
}

/**
 * SRF with details about buckets of a histogram:
 *
 * - item ID (0...nitems)
 * - values (string array)
 * - nulls only (boolean array)
 * - frequency (double precision)
 * - base_frequency (double precision)
 *
 * The input is the OID of the statistics, and there are no rows returned if
 * the statistics contains no histogram.
 */
export function pg_stats_ext_mcvlist_items(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  // stuff done only on the first call of the function
  if (fcinfo.flinfo.fn_extra === null) {
    let oldcontext: MemoryContextData = null;
    let mcvlist: MCVList = null;
    const tupdesc = [null] as Arr<TupleDescData>;
    // create a function context for cross-call persistence
    funcctx = init_MultiFuncCall(fcinfo);
    // switch to memory context appropriate for multiple function calls
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    mcvlist = statext_mcv_deserialize(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
    funcctx.user_fctx = mcvlist;
    // total number of tuples to be returned
    funcctx.max_calls = 0n;
    if (funcctx.user_fctx !== null) {
      funcctx.max_calls = BigInt(mcvlist.nitems);
    }
    // Build a tuple descriptor for our result type
    if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
      throw ereport(21, $c, 1364, 'pg_stats_ext_mcvlist_items')(errcode(1088), errmsg("function returning record called in context that cannot accept type record"));
    }
    tupdesc[0] = BlessTupleDesc(tupdesc[0]);
    // generate attribute metadata needed later to produce tuples from raw
    // C strings
    funcctx.attinmeta = TupleDescGetAttInMetadata(tupdesc[0]);
    MemoryContextSwitchTo(oldcontext);
  }
  // stuff done on every call of the function
  funcctx = per_MultiFuncCall(fcinfo);
  if (funcctx.call_cntr < funcctx.max_calls) {
    // do when there is more
    // left to send
    let tuple: HeapTupleData = null;
    let result: Datum = 0;
    let astate_values: ArrayBuildState = null;
    let astate_nulls: ArrayBuildState = null;
    let i: number = 0;
    let mcvlist: MCVList = null;
    let item: MCVItem = null;
    mcvlist = funcctx.user_fctx;
    item = mcvlist.items[Number(funcctx.call_cntr)];
    for (i = 0; i < mcvlist.ndimensions; i++) {
      astate_nulls = accumArrayResult(astate_nulls, BoolGetDatum(item.isnull[i]), false, BOOLOID, CurrentMemoryContext);
      if (!item.isnull[i]) {
        const isvarlena = [false];
        const outfunc = [0];
        let val: Datum = 0;
        let txt: Ptr = null;
        // lookup output func for the type
        getTypeOutputInfo(mcvlist.types[i], outfunc, isvarlena);
        const fmgrinfo = new FmgrInfo();
        fmgr_info(outfunc[0], fmgrinfo);
        val = FunctionCall1Coll(fmgrinfo, 0, item.values[i]);
        txt = cstring_to_text(DatumGetPointer(val));
        astate_values = accumArrayResult(astate_values, txt ?? 0, false, TEXTOID, CurrentMemoryContext);
      } else {
        astate_values = accumArrayResult(astate_values, 0, true, TEXTOID, CurrentMemoryContext);
      }
    }
    const values = newArray<Datum>(5, 0);
    values[0] = Int32GetDatum(Number(BigInt.asIntN(32, funcctx.call_cntr)));
    values[1] = makeArrayResult(astate_values, CurrentMemoryContext);
    values[2] = makeArrayResult(astate_nulls, CurrentMemoryContext);
    values[3] = Float8GetDatum(item.frequency);
    values[4] = Float8GetDatum(item.base_frequency);
    const nulls = newArray(5, false);
    // no NULLs in the tuple
    fillAs(nulls, "bool", 0, 5);
    // build a tuple
    tuple = heap_form_tuple(funcctx.attinmeta.tupdesc, values, nulls);
    // make the tuple into a datum
    result = HeapTupleGetDatum(tuple);
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return result;
    }
  } else {
    // do when there is no more left
    {
      let rsi: ReturnSetInfo = null;
      end_MultiFuncCall(fcinfo, funcctx);
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprEndResult;
      fcinfo.isnull = true;
      return 0;
    }
  }
}

/**
 * pg_mcv_list_in    - input routine for type pg_mcv_list.
 *
 * pg_mcv_list is real enough to be a table column, but it has no operations
 * of its own, and disallows input too
 */
export function pg_mcv_list_in(fcinfo: FunctionCallInfoBaseData): Datum {
  // pg_mcv_list stores the data in binary form and parsing text input is
  // not needed, so disallow this.
  throw ereport(21, $c, 1476, 'pg_mcv_list_in')(errcode(1088), errmsg("cannot accept a value of type %s", "pg_mcv_list"));
  return 0; // keep compiler quiet
}

/**
 * pg_mcv_list_out    - output routine for type pg_mcv_list.
 *
 * MCV lists are serialized into a bytea value, so we simply call byteaout()
 * to serialize the value into text. But it'd be nice to serialize that into
 * a meaningful representation (e.g. for inspection by people).
 *
 * XXX This should probably return something meaningful, similar to what
 * pg_dependencies_out does. Not sure how to deal with the deduplicated
 * values, though - do we want to expand that or not?
 */
export function pg_mcv_list_out(fcinfo: FunctionCallInfoBaseData): Datum {
  return byteaout(fcinfo);
}

/** pg_mcv_list_recv    - binary input routine for type pg_mcv_list. */
export function pg_mcv_list_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 1507, 'pg_mcv_list_recv')(errcode(1088), errmsg("cannot accept a value of type %s", "pg_mcv_list"));
  return 0; // keep compiler quiet
}

/**
 * pg_mcv_list_send    - binary output routine for type pg_mcv_list.
 *
 * MCV lists are serialized in a bytea value (although the type is named
 * differently), so let's just send that.
 */
export function pg_mcv_list_send(fcinfo: FunctionCallInfoBaseData): Datum {
  return byteasend(fcinfo);
}

/**
 * match the attribute/expression to a dimension of the statistic
 *
 * Returns the zero-based index of the matching statistics dimension.
 * Optionally determines the collation.
 */
export function mcv_match_expression(expr: Node, keys: Bitmapset, exprs: List, collid: Arr<Oid>): number {
  let idx: number = 0;
  if (expr.type === T_Var) {
    // simple Var, so just lookup using varattno
    const var_: Var = expr as any as Var;
    if (collid) {
      collid[0] = var_.varcollid;
    }
    idx = bms_member_index(keys, var_.varattno);
    if (idx < 0) {
      throw elog(21, $c, 1548, 'mcv_match_expression')("variable not found in statistics object");
    }
  } else {
    // expression - lookup in stats expressions
    let lc: ListCell = null;
    if (collid) {
      collid[0] = exprCollation(expr);
    }
    // expressions are stored after the simple columns
    idx = bms_num_members(keys);
    for (let lc__state = { l: exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const stat_expr: Node = lc.ptr_value;
      if (equal(expr, stat_expr)) {
        break;
      }
      idx++;
    }
    if (lc === null) {
      throw elog(21, $c, 1571, 'mcv_match_expression')("expression not found in statistics object");
    }
  }
  return idx;
}

/**
 * mcv_get_match_bitmap
 * Evaluate clauses using the MCV list, and update the match bitmap.
 *
 * A match bitmap keeps match/mismatch status for each MCV item, and we
 * update it based on additional clauses. We also use it to skip items
 * that can't possibly match (e.g. item marked as "mismatch" can't change
 * to "match" when evaluating AND clause list).
 *
 * The function also returns a flag indicating whether there was an
 * equality condition for all attributes, the minimum frequency in the MCV
 * list, and a total MCV frequency (sum of frequencies for all items).
 *
 * XXX Currently the match bitmap uses a bool for each MCV item, which is
 * somewhat wasteful as we could do with just a single bit, thus reducing
 * the size to ~1/8. It would also allow us to combine bitmaps simply using
 * & and |, which should be faster than min/max. The bitmaps are fairly
 * small, though (thanks to the cap on the MCV list size).
 */
export function mcv_get_match_bitmap(root: PlannerInfo, clauses: List, keys: Bitmapset, exprs: List, mcvlist: MCVList, is_or: boolean): Arr<boolean> {
  let l: ListCell = null;
  let matches: Arr<boolean> = null;
  // The bitmap may be partially built.
  matches = newArray(mcvlist.nitems, false);
  fillAs(matches, "bool", +!is_or, 1 * mcvlist.nitems);
  // Loop through the list of clauses, and for each of them evaluate all the
  // MCV items not yet eliminated by the preceding clauses.
  for (let l__state = { l: clauses, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    let clause: Node = l.ptr_value;
    // if it's a RestrictInfo, then extract the clause
    if (clause.type === T_RestrictInfo) {
      clause = (clause as any as RestrictInfo).clause as any as Node;
    }
    // Handle the various types of clauses - OpClause, NullTest and
    // AND/OR/NOT
    if (is_opclause(clause)) {
      const expr: OpExpr = clause as any as OpExpr;
      // valid only after examine_opclause_args returns true
      const clause_expr = [null] as Arr<Node>;
      const cst = [null] as Arr<Const>;
      const expronleft = [false];
      let idx: number = 0;
      const collid = [0];
      const opproc = new FmgrInfo();
      fmgr_info(get_opcode(expr.opno), opproc);
      // extract the var/expr and const from the expression
      if (!examine_opclause_args(expr.args, clause_expr, cst, expronleft)) {
        throw elog(21, $c, 1645, 'mcv_get_match_bitmap')("incompatible clause");
      }
      // match the attribute/expression to a dimension of the statistic
      idx = mcv_match_expression(clause_expr[0], keys, exprs, collid);
      // Walk through the MCV items and evaluate the current clause. We
      // can skip items that were already ruled out, and terminate if
      // there are no remaining MCV items that might possibly match.
      for (let i: number = 0; i >>> 0 < mcvlist.nitems; i++) {
        let match: boolean = true;
        const item: MCVItem = mcvlist.items[i];
        // When the MCV item or the Const value is NULL we can treat
        // this as a mismatch. We must not call the operator because
        // of strictness.
        if (item.isnull[idx] || cst[0].constisnull) {
          matches[i] = is_or ? matches[i] || false : matches[i] && false;
          continue;
        }
        // Skip MCV items that can't change result in the bitmap. Once
        // the value gets false for AND-lists, or true for OR-lists,
        // we don't need to look at more clauses.
        if (is_or ? matches[i] : !matches[i]) {
          continue;
        }
        // First check whether the constant is below the lower
        // boundary (in that case we can skip the bucket, because
        // there's no overlap).
        //
        // We don't store collations used to build the statistics, but
        // we can use the collation for the attribute itself, as
        // stored in varcollid. We do reset the statistics after a
        // type change (including collation change), so this is OK.
        // For expressions, we use the collation extracted from the
        // expression itself.
        if (expronleft[0]) {
          match = DatumGetBool(FunctionCall2Coll(opproc, collid[0], item.values[idx], cst[0].constvalue));
        } else {
          match = DatumGetBool(FunctionCall2Coll(opproc, collid[0], cst[0].constvalue, item.values[idx]));
        }
        // update the match bitmap with the result
        matches[i] = is_or ? matches[i] || match : matches[i] && match;
      }
    } else if (clause.type === T_ScalarArrayOpExpr) {
      const expr: ScalarArrayOpExpr = clause as any as ScalarArrayOpExpr;
      // valid only after examine_opclause_args returns true
      const clause_expr = [null] as Arr<Node>;
      const cst = [null] as Arr<Const>;
      const expronleft = [false];
      const collid = [0];
      let idx: number = 0;
      // array evaluation
      let arrayval: ArrayType = null;
      const elmlen = [0];
      const elmbyval = [false];
      const elmalign = byteBox(0);
      const num_elems = [0];
      const elem_values = [null] as Arr<Arr<Datum>>;
      const elem_nulls = [null] as Arr<Arr<boolean>>;
      const opproc = new FmgrInfo();
      fmgr_info(get_opcode(expr.opno), opproc);
      // extract the var/expr and const from the expression
      if (!examine_opclause_args(expr.args, clause_expr, cst, expronleft)) {
        throw elog(21, $c, 1733, 'mcv_get_match_bitmap')("incompatible clause");
      }
      // We expect Var on left
      if (!expronleft[0]) {
        throw elog(21, $c, 1737, 'mcv_get_match_bitmap')("incompatible clause");
      }
      // Deconstruct the array constant, unless it's NULL (we'll cover
      // that case below)
      if (!cst[0].constisnull) {
        arrayval = ArrayType.of(pg_detoast_datum(DatumGetPointer(cst[0].constvalue)));
        get_typlenbyvalalign(arrayval.elemtype, elmlen, elmbyval, elmalign);
        deconstruct_array(arrayval, arrayval.elemtype, elmlen[0], elmbyval[0], elmalign.$m.i8[elmalign.$o], elem_values, elem_nulls, num_elems);
      }
      // match the attribute/expression to a dimension of the statistic
      idx = mcv_match_expression(clause_expr[0], keys, exprs, collid);
      // Walk through the MCV items and evaluate the current clause. We
      // can skip items that were already ruled out, and terminate if
      // there are no remaining MCV items that might possibly match.
      for (let i: number = 0; i >>> 0 < mcvlist.nitems; i++) {
        let j: number = 0;
        let match: boolean = !expr.useOr;
        const item: MCVItem = mcvlist.items[i];
        // When the MCV item or the Const value is NULL we can treat
        // this as a mismatch. We must not call the operator because
        // of strictness.
        if (item.isnull[idx] || cst[0].constisnull) {
          matches[i] = is_or ? matches[i] || false : matches[i] && false;
          continue;
        }
        // Skip MCV items that can't change result in the bitmap. Once
        // the value gets false for AND-lists, or true for OR-lists,
        // we don't need to look at more clauses.
        if (is_or ? matches[i] : !matches[i]) {
          continue;
        }
        for (j = 0; j < num_elems[0]; j++) {
          const elem_value: Datum = elem_values[0][j];
          const elem_isnull: boolean = elem_nulls[0][j];
          let elem_match: boolean = false;
          // NULL values always evaluate as not matching.
          if (elem_isnull) {
            match = expr.useOr ? match || false : match && false;
            continue;
          }
          // Stop evaluating the array elements once we reach a
          // matching value that can't change - ALL() is the same as
          // AND-list, ANY() is the same as OR-list.
          if (expr.useOr ? match : !match) {
            break;
          }
          elem_match = DatumGetBool(FunctionCall2Coll(opproc, collid[0], item.values[idx], elem_value));
          match = expr.useOr ? match || elem_match : match && elem_match;
        }
        // update the match bitmap with the result
        matches[i] = is_or ? matches[i] || match : matches[i] && match;
      }
    } else if (clause.type === T_NullTest) {
      const expr: NullTest = clause as any as NullTest;
      const clause_expr: Node = expr.arg as any as Node;
      // match the attribute/expression to a dimension of the statistic
      const idx: number = mcv_match_expression(clause_expr, keys, exprs, null);
      // Walk through the MCV items and evaluate the current clause. We
      // can skip items that were already ruled out, and terminate if
      // there are no remaining MCV items that might possibly match.
      for (let i: number = 0; i >>> 0 < mcvlist.nitems; i++) {
        let match: boolean = false; // assume mismatch
        const item: MCVItem = mcvlist.items[i];
        // if the clause mismatches the MCV item, update the bitmap
        switch (expr.nulltesttype) {
          case IS_NULL:
            match = item.isnull[idx] ? true : match;
            break;
          case IS_NOT_NULL:
            match = !item.isnull[idx] ? true : match;
            break;
        }
        // now, update the match bitmap, depending on OR/AND type
        matches[i] = is_or ? matches[i] || match : matches[i] && match;
      }
    } else if (is_orclause(clause) || is_andclause(clause)) {
      // AND/OR clause, with all subclauses being compatible
      let i: number = 0;
      const bool_clause: BoolExpr = clause as any as BoolExpr;
      const bool_clauses: List = bool_clause.args;
      // match/mismatch bitmap for each MCV item
      let bool_matches: Arr<boolean> = null;
      // build the match bitmap for the OR-clauses
      bool_matches = mcv_get_match_bitmap(root, bool_clauses, keys, exprs, mcvlist, is_orclause(clause));
      // Merge the bitmap produced by mcv_get_match_bitmap into the
      // current one. We need to consider if we're evaluating AND or OR
      // condition when merging the results.
      for (i = 0; i >>> 0 < mcvlist.nitems; i++) {
        matches[i] = is_or ? matches[i] || bool_matches[i] : matches[i] && bool_matches[i];
      }
      pfree(typed(bool_matches, "bool"));
    } else if (is_notclause(clause)) {
      // NOT clause, with all subclauses compatible
      let i: number = 0;
      const not_clause: BoolExpr = clause as any as BoolExpr;
      const not_args: List = not_clause.args;
      // match/mismatch bitmap for each MCV item
      let not_matches: Arr<boolean> = null;
      // build the match bitmap for the NOT-clause
      not_matches = mcv_get_match_bitmap(root, not_args, keys, exprs, mcvlist, false);
      // Merge the bitmap produced by mcv_get_match_bitmap into the
      // current one. We're handling a NOT clause, so invert the result
      // before merging it into the global bitmap.
      for (i = 0; i >>> 0 < mcvlist.nitems; i++) {
        matches[i] = is_or ? matches[i] || !not_matches[i] : matches[i] && !not_matches[i];
      }
      pfree(typed(not_matches, "bool"));
    } else if (clause.type === T_Var) {
      // Var (has to be a boolean Var, possibly from below NOT)
      const var_: Var = clause as any as Var;
      // match the attribute to a dimension of the statistic
      const idx: number = bms_member_index(keys, var_.varattno);
      // Walk through the MCV items and evaluate the current clause. We
      // can skip items that were already ruled out, and terminate if
      // there are no remaining MCV items that might possibly match.
      for (let i: number = 0; i >>> 0 < mcvlist.nitems; i++) {
        const item: MCVItem = mcvlist.items[i];
        let match: boolean = false;
        // if the item is NULL, it's a mismatch
        if (!item.isnull[idx] && DatumGetBool(item.values[idx])) {
          match = true;
        }
        // update the result bitmap
        matches[i] = is_or ? matches[i] || match : matches[i] && match;
      }
    } else {
      // Otherwise, it must be a bare boolean-returning expression
      let idx: number = 0;
      // match the expression to a dimension of the statistic
      idx = mcv_match_expression(clause, keys, exprs, null);
      // Walk through the MCV items and evaluate the current clause. We
      // can skip items that were already ruled out, and terminate if
      // there are no remaining MCV items that might possibly match.
      for (let i: number = 0; i >>> 0 < mcvlist.nitems; i++) {
        let match: boolean = false;
        const item: MCVItem = mcvlist.items[i];
        // "match" just means it's bool TRUE
        match = !item.isnull[idx] && DatumGetBool(item.values[idx]);
        // now, update the match bitmap, depending on OR/AND type
        matches[i] = is_or ? matches[i] || match : matches[i] && match;
      }
    }
  }
  return matches;
}

/**
 * mcv_combine_selectivities
 *     Combine per-column and multi-column MCV selectivity estimates.
 *
 * simple_sel is a "simple" selectivity estimate (produced without using any
 * extended statistics, essentially assuming independence of columns/clauses).
 *
 * mcv_sel and mcv_basesel are sums of the frequencies and base frequencies of
 * all matching MCV items.  The difference (mcv_sel - mcv_basesel) is then
 * essentially interpreted as a correction to be added to simple_sel, as
 * described below.
 *
 * mcv_totalsel is the sum of the frequencies of all MCV items (not just the
 * matching ones).  This is used as an upper bound on the portion of the
 * selectivity estimates not covered by the MCV statistics.
 *
 * Note: While simple and base selectivities are defined in a quite similar
 * way, the values are computed differently and are not therefore equal. The
 * simple selectivity is computed as a product of per-clause estimates, while
 * the base selectivity is computed by adding up base frequencies of matching
 * items of the multi-column MCV list. So the values may differ for two main
 * reasons - (a) the MCV list may not cover 100% of the data and (b) some of
 * the MCV items did not match the estimated clauses.
 *
 * As both (a) and (b) reduce the base selectivity value, it generally holds
 * that (simple_sel >= mcv_basesel). If the MCV list covers all the data, the
 * values may be equal.
 *
 * So, other_sel = (simple_sel - mcv_basesel) is an estimate for the part not
 * covered by the MCV list, and (mcv_sel - mcv_basesel) may be seen as a
 * correction for the part covered by the MCV list. Those two statements are
 * actually equivalent.
 */
export function mcv_combine_selectivities(simple_sel: Selectivity, mcv_sel: Selectivity, mcv_basesel: Selectivity, mcv_totalsel: Selectivity): Selectivity {
  let other_sel: Selectivity = 0;
  let sel: Selectivity = 0;
  // estimated selectivity of values not covered by MCV matches
  other_sel = simple_sel - mcv_basesel;
  if (other_sel < 0) {
    other_sel = 0;
  } else if (other_sel > 1) {
    other_sel = 1;
  }
  // this non-MCV selectivity cannot exceed 1 - mcv_totalsel
  if (other_sel > 1 - mcv_totalsel) {
    other_sel = 1 - mcv_totalsel;
  }
  // overall selectivity is the sum of the MCV and non-MCV parts
  sel = mcv_sel + other_sel;
  if (sel < 0) {
    sel = 0;
  } else if (sel > 1) {
    sel = 1;
  }
  return sel;
}

/**
 * mcv_clauselist_selectivity
 *   Use MCV statistics to estimate the selectivity of an implicitly-ANDed
 *   list of clauses.
 *
 * This determines which MCV items match every clause in the list and returns
 * the sum of the frequencies of those items.
 *
 * In addition, it returns the sum of the base frequencies of each of those
 * items (that is the sum of the selectivities that each item would have if
 * the columns were independent of one another), and the total selectivity of
 * all the MCV items (not just the matching ones).  These are expected to be
 * used together with a "simple" selectivity estimate (one based only on
 * per-column statistics) to produce an overall selectivity estimate that
 * makes use of both per-column and multi-column statistics --- see
 * mcv_combine_selectivities().
 */
export function mcv_clauselist_selectivity(root: PlannerInfo, stat: StatisticExtInfo, clauses: List, varRelid: number, jointype: JoinType, sjinfo: SpecialJoinInfo, rel: RelOptInfo, basesel: Arr<Selectivity>, totalsel: Arr<Selectivity>): Selectivity {
  let i: number = 0;
  let mcv: MCVList = null;
  let s: Selectivity = 0;
  const rte: RangeTblEntry = root.simple_rte_array[rel.relid];
  // match/mismatch bitmap for each MCV item
  let matches: Arr<boolean> = null;
  // load the MCV list stored in the statistics object
  mcv = statext_mcv_load(stat.statOid, rte.inh);
  // build a match bitmap for the clauses
  matches = mcv_get_match_bitmap(root, clauses, stat.keys, stat.exprs, mcv, false);
  // sum frequencies for all the matching MCV items
  basesel[0] = 0;
  totalsel[0] = 0;
  for (i = 0; i >>> 0 < mcv.nitems; i++) {
    totalsel[0] += mcv.items[i].frequency;
    if (matches[i] !== false) {
      basesel[0] += mcv.items[i].base_frequency;
      s += mcv.items[i].frequency;
    }
  }
  return s;
}

/**
 * mcv_clause_selectivity_or
 *   Use MCV statistics to estimate the selectivity of a clause that
 *   appears in an ORed list of clauses.
 *
 * As with mcv_clauselist_selectivity() this determines which MCV items match
 * the clause and returns both the sum of the frequencies and the sum of the
 * base frequencies of those items, as well as the sum of the frequencies of
 * all MCV items (not just the matching ones) so that this information can be
 * used by mcv_combine_selectivities() to produce a selectivity estimate that
 * makes use of both per-column and multi-column statistics.
 *
 * Additionally, we return information to help compute the overall selectivity
 * of the ORed list of clauses assumed to contain this clause.  This function
 * is intended to be called for each clause in the ORed list of clauses,
 * allowing the overall selectivity to be computed using the following
 * algorithm:
 *
 * Suppose P[n] = P(C[1] OR C[2] OR ... OR C[n]) is the combined selectivity
 * of the first n clauses in the list.  Then the combined selectivity taking
 * into account the next clause C[n+1] can be written as
 *
 *   P[n+1] = P[n] + P(C[n+1]) - P((C[1] OR ... OR C[n]) AND C[n+1])
 *
 * The final term above represents the overlap between the clauses examined so
 * far and the (n+1)'th clause.  To estimate its selectivity, we track the
 * match bitmap for the ORed list of clauses examined so far and examine its
 * intersection with the match bitmap for the (n+1)'th clause.
 *
 * We then also return the sums of the MCV item frequencies and base
 * frequencies for the match bitmap intersection corresponding to the overlap
 * term above, so that they can be combined with a simple selectivity estimate
 * for that term.
 *
 * The parameter "or_matches" is an in/out parameter tracking the match bitmap
 * for the clauses examined so far.  The caller is expected to set it to NULL
 * the first time it calls this function.
 */
export function mcv_clause_selectivity_or(root: PlannerInfo, stat: StatisticExtInfo, mcv: MCVList, clause: Node, or_matches: Arr<Arr<boolean>>, basesel: Arr<Selectivity>, overlap_mcvsel: Arr<Selectivity>, overlap_basesel: Arr<Selectivity>, totalsel: Arr<Selectivity>): Selectivity {
  let s: Selectivity = 0;
  let new_matches: Arr<boolean> = null;
  let i: number = 0;
  // build the OR-matches bitmap, if not built already
  if (or_matches[0] === null) {
    or_matches[0] = newArray(mcv.nitems, false);
  }
  // build the match bitmap for the new clause
  new_matches = mcv_get_match_bitmap(root, list_make1_impl(T_List, list_make_ptr_cell(clause)), stat.keys, stat.exprs, mcv, false);
  // Sum the frequencies for all the MCV items matching this clause and also
  // those matching the overlap between this clause and any of the preceding
  // clauses as described above.
  basesel[0] = 0;
  overlap_mcvsel[0] = 0;
  overlap_basesel[0] = 0;
  totalsel[0] = 0;
  for (i = 0; i >>> 0 < mcv.nitems; i++) {
    totalsel[0] += mcv.items[i].frequency;
    if (new_matches[i]) {
      s += mcv.items[i].frequency;
      basesel[0] += mcv.items[i].base_frequency;
      if (or_matches[0][i]) {
        overlap_mcvsel[0] += mcv.items[i].frequency;
        overlap_basesel[0] += mcv.items[i].base_frequency;
      }
    }
    // update the OR-matches bitmap for the next clause
    or_matches[0][i] = or_matches[0][i] || new_matches[i];
  }
  pfree(typed(new_matches, "bool"));
  return s;
}

/** Free allocations of a MCVList. */
export function statext_mcv_free(mcvlist: MCVList): void {
  for (let i: number = 0; i >>> 0 < mcvlist.nitems; i++) {
    const item: MCVItem = mcvlist.items[i];
    pfree(item.values);
    pfree(typed(item.isnull, "bool"));
  }
  pfree(mcvlist);
}

/**
 * Create the MCV composite datum, which is a serialization of an array of
 * MCVItems.
 *
 * The inputs consist of four separate arrays of equal length "numitems"
 * (mcv_elems, mcv_nulls, freqs and base_freqs) that form the basics of
 * what is stored in the catalogs.  These form an array of composite
 * records defined by the three atttypX arrays of equal length "numattrs".
 *
 * If any data element fails to convert to the input type specified for that
 * attribute, then function will return a NULL Datum if elevel < ERROR.
 */
export function statext_mcv_import(elevel: number, numattrs: number, atttypids: Arr<Oid>, atttypmods: Arr<number>, atttypcolls: Arr<Oid>, nitems: number, mcv_elems: Arr<Datum>, mcv_nulls: Arr<boolean>, freqs: Arr<number>, base_freqs: Arr<number>): Datum {
  let mcvlist: MCVList = null;
  let bytes: Ptr = null;
  let vastats: Arr<VacAttrStats> = null;
  error: {
    // Allocate the MCV list structure, set the global parameters.
    mcvlist = allocOf(MCVList, 48 /* items */ + MCVItem.$size * nitems);
    mcvlist.magic = STATS_MCV_MAGIC;
    mcvlist.type = STATS_MCV_TYPE_BASIC;
    mcvlist.ndimensions = toInt16(numattrs);
    mcvlist.nitems = nitems >>> 0;
    // Set the values for the 1-D arrays and allocate space for the 2-D arrays
    for (let i: number = 0; i < nitems; i++) {
      const item: MCVItem = mcvlist.items[i];
      item.frequency = freqs[i];
      item.base_frequency = base_freqs[i];
      item.values = newArray<Datum>(numattrs, 0);
      item.isnull = newArray(numattrs, false);
    }
    // Walk through each dimension, determine the input function for that
    // type, and then attempt to convert all values in that column via that
    // function.  We approach this column-wise because it is simpler to deal
    // with one input function at time, and possibly more cache-friendly.
    for (let j: number = 0; j < numattrs; j++) {
      const ioparam = [0];
      const infunc = [0];
      let index: number = j;
      getTypeInputInfo(atttypids[j], infunc, ioparam);
      const finfo = new FmgrInfo();
      fmgr_info(infunc[0], finfo);
      // store info about data type OIDs
      mcvlist.types[j] = atttypids[j];
      for (let i: number = 0; i < nitems; i++) {
        const item: MCVItem = mcvlist.items[i];
        if (mcv_nulls[index]) {
          // NULL value detected, hence no input to process
          item.values[j] = 0;
          item.isnull[j] = true;
        } else {
          const s: Ptr = text_to_cstring(DatumGetPointer(mcv_elems[index]));
          const escontext = new ErrorSaveContext();
          escontext.type = T_ErrorSaveContext;
          if (!InputFunctionCallSafe(finfo, s, ioparam[0], atttypmods[j], escontext as any as Node, subArr(item.values, j))) {
            ereport(elevel, $c, 2272, 'statext_mcv_import')?.(errcode(50856066), errmsg("could not parse MCV element \"%s\": incorrect value", s));
            pfree(s);
            break error;
          }
          pfree(s);
        }
        index += numattrs;
      }
    }
    // The function statext_mcv_serialize() requires an array of pointers to
    // VacAttrStats records, but only a few fields within those records have
    // to be filled out.
    vastats = newArray(numattrs, null);
    for (let i: number = 0; i < numattrs; i++) {
      const typid: Oid = atttypids[i];
      let typtuple: HeapTupleData = null;
      typtuple = SearchSysCacheCopy(TYPEOID, ObjectIdGetDatum(typid), 0, 0, 0);
      if (typtuple === null) {
        throw elog(21, $c, 2301, 'statext_mcv_import')("cache lookup failed for type %u", typid);
      }
      vastats[i] = new VacAttrStats();
      vastats[i].attrtype = FormData_pg_type.of(GETSTRUCT(typtuple));
      vastats[i].attrtypid = typid;
      vastats[i].attrcollid = atttypcolls[i];
    }
    bytes = statext_mcv_serialize(mcvlist, vastats);
    for (let i: number = 0; i < numattrs; i++) {
      pfree(vastats[i]);
    }
    pfree(vastats);
    pfree(mcv_elems);
    pfree(typed(mcv_nulls, "bool"));
    if (bytes === null) {
      ereport(elevel, $c, 2323, 'statext_mcv_import')?.(errcode(50856066), errmsg("could not import MCV list"));
      break error;
    }
    return bytes ?? 0;
  }
  statext_mcv_free(mcvlist);
  return 0;
}

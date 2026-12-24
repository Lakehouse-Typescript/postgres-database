// mvdistinct.c
//   POSTGRES multivariate ndistinct coefficients
//
// Estimating number of groups in a combination of columns (e.g. for GROUP BY)
// is tricky, and the estimation error is often significant.
//
// The multivariate ndistinct coefficients address this by storing ndistinct
// estimates for combinations of the user-specified columns.  So for example
// given a statistics object on three columns (a,b,c), this module estimates
// and stores n-distinct for (a,b), (a,c), (b,c) and (a,b,c).  The per-column
// estimates are already available in pg_statistic.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/statistics/mvdistinct.c
import { multi_sort_add_dimension, multi_sort_compare, multi_sort_init } from './extended_stats.ts';
import { ReleaseSysCache, SearchSysCache2, SysCacheGetAttr } from '../utils/cache/syscache.ts';
import { lookup_type_cache } from '../utils/cache/typcache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { pg_detoast_datum_packed } from '../utils/fmgr/fmgr.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset } from '../utils/mmgr/mcxt.ts';
import { VARHDRSZ } from '../../include/c.ts';
import { Anum_pg_statistic_ext_data_stxdndistinct } from '../../include/catalog/pg_statistic_ext_data_d.ts';
import { STATEXTDATASTXOID } from '../../include/catalog/syscache_ids.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { SortItem } from '../../include/statistics/extended_stats_internal.ts';
import { MVNDistinct, MVNDistinctItem, STATS_NDISTINCT_MAGIC, STATS_NDISTINCT_TYPE_BASIC } from '../../include/statistics/statistics.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { TYPECACHE_LT_OPR } from '../../include/utils/typcache.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, allocObjs, allocOf, copyAs, copyNumbers, elemAt, memOf, newArray, numbers, offOf, peek, poke, ptrTo, scalarBox, subArr, typed } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetPointer, ObjectIdGetDatum, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { floor } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, palloc, pfree } from '../../runtime/memory.ts';
import { qsort_interruptible } from '../../runtime/sort.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { int2vector } from '../../include/c.ts';
import type { VacAttrStats } from '../../include/commands/vacuum.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { MultiSortSupportData, StatsBuildData } from '../../include/statistics/extended_stats_internal.ts';
import type { TypeCacheEntry } from '../../include/utils/typcache.ts';

export const SizeOfHeader = 12;

/** internal state for generator of k-combinations of n elements */
export class CombinationGenerator extends Struct {
  /** size of the combination */
  k: number = 0;
  /** total number of elements */
  n: number = 0;
  /** index of the next combination to return */
  current: number = 0;
  /** number of combinations (size of array) */
  ncombinations: number = 0;
  /** array of pre-built combinations */
  combinations: Arr<number> = null;
  $copy(s: any): void { this.k = s.k; this.n = s.n; this.current = s.current; this.ncombinations = s.ncombinations; this.combinations = s.combinations; }
  $clear(): void { this.k = 0; this.n = 0; this.current = 0; this.ncombinations = 0; this.combinations = null; }
  static at(p: CombinationGenerator, i: number): CombinationGenerator { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["k", 0, "i32", 0], ["n", 4, "i32", 0], ["current", 8, "i32", 0], ["ncombinations", 12, "i32", 0], ["combinations", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'mvdistinct.c';

// size of the struct header fields (magic, type, nitems)

// size of a serialized ndistinct item (coefficient, natts, atts)

// minimal size of a ndistinct item (with two attributes)

// minimal size of mvndistinct, when all items are minimal

// Combination generator API

// internal state for generator of k-combinations of n elements

// size of the combination

// total number of elements

// index of the next combination to return

// number of combinations (size of array)

// array of pre-built combinations

/**
 * statext_ndistinct_build
 *   Compute ndistinct coefficient for the combination of attributes.
 *
 * This computes the ndistinct estimate using the same estimator used
 * in analyze.c and then computes the coefficient.
 *
 * To handle expressions easily, we treat them as system attributes with
 * negative attnums, and offset everything by number of expressions to
 * allow using Bitmapsets.
 */
export function statext_ndistinct_build(totalrows: number, data: StatsBuildData): MVNDistinct {
  let result: MVNDistinct = null;
  let k: number = 0;
  let itemcnt: number = 0;
  const numattrs: number = data.nattnums;
  const numcombs: number = num_combinations(numattrs);
  let cxt: MemoryContextData = null;
  result = allocOf(MVNDistinct, 16 /* items */ + numcombs * MVNDistinctItem.$size);
  result.magic = STATS_NDISTINCT_MAGIC;
  result.type = STATS_NDISTINCT_TYPE_BASIC;
  result.nitems = numcombs >>> 0;
  cxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("ndistinct_for_combination cxt"), 0, 8192, 8388608);
  itemcnt = 0;
  for (k = 2; k <= numattrs; k++) {
    let combination: Arr<number> = null;
    let generator: CombinationGenerator = null;
    // generate combinations of K out of N elements
    generator = generator_init(numattrs, k);
    while (combination = generator_next(generator)) {
      const item: MVNDistinctItem = result.items[itemcnt];
      let j: number = 0;
      let oldcxt: MemoryContextData = null;
      item.attributes = numbers(Int16Array, k);
      item.nattributes = k;
      // translate the indexes to attnums
      for (j = 0; j < k; j++) {
        item.attributes[j] = data.attnums[combination[j]];
      }
      // release memory used by ndistinct calculation
      oldcxt = MemoryContextSwitchTo(cxt);
      item.ndistinct = ndistinct_for_combination(totalrows, data, k, combination);
      MemoryContextSwitchTo(oldcxt);
      MemoryContextReset(cxt);
      itemcnt++;
    }
    generator_free(generator);
  }
  MemoryContextDelete(cxt);
  // must consume exactly the whole output array
  return result;
}

/**
 * statext_ndistinct_load
 *   Load the ndistinct value for the indicated pg_statistic_ext tuple
 */
export function statext_ndistinct_load(mvoid: Oid, inh: boolean): MVNDistinct {
  let result: MVNDistinct = null;
  const isnull = [false];
  let ndist: Datum = 0;
  let htup: HeapTupleData = null;
  htup = SearchSysCache2(STATEXTDATASTXOID, ObjectIdGetDatum(mvoid), BoolGetDatum(inh));
  if (htup === null) {
    throw elog(21, $c, 168, 'statext_ndistinct_load')("cache lookup failed for statistics object %u", mvoid);
  }
  ndist = SysCacheGetAttr(STATEXTDATASTXOID, htup, Anum_pg_statistic_ext_data_stxdndistinct, isnull);
  if (isnull[0]) {
    throw elog(21, $c, 173, 'statext_ndistinct_load')("requested statistics kind \"%c\" is not yet built for statistics object %u", 100 /* 'd' */, mvoid);
  }
  result = statext_ndistinct_deserialize(pg_detoast_datum_packed(DatumGetPointer(ndist)));
  ReleaseSysCache(htup);
  return result;
}

/**
 * statext_ndistinct_serialize
 *   serialize ndistinct to the on-disk bytea format
 */
export function statext_ndistinct_serialize(ndistinct: MVNDistinct): Ptr {
  let $tmp: Ptr;
  let i: number = 0;
  let output: Ptr = null;
  let tmp$: Mem = null, tmp = 0;
  let len: number = 0;
  // Base size is size of scalar fields in the struct, plus one base struct
  // for each item, including number of items for each.
  len = VARHDRSZ + SizeOfHeader;
  // and also include space for the actual attribute numbers
  for (i = 0; i >>> 0 < ndistinct.nitems; i++) {
    let nmembers: number = 0;
    nmembers = ndistinct.items[i].nattributes;
    len += 12 + nmembers * 2;
  }
  output = palloc(len);
  SET_VARSIZE(output, len);
  tmp$ = memOf($tmp = VARDATA(output)), tmp = offOf($tmp);
  // Store the base struct values (magic, type, nitems)
  poke(ptrTo(tmp$, tmp), "u32", ndistinct.magic);
  tmp += 4;
  poke(ptrTo(tmp$, tmp), "u32", ndistinct.type);
  tmp += 4;
  poke(ptrTo(tmp$, tmp), "u32", ndistinct.nitems);
  tmp += 4;
  // store number of attributes and attribute numbers for each entry
  for (i = 0; i >>> 0 < ndistinct.nitems; i++) {
    const item = ndistinct.items[i].$clone();
    const nmembers = scalarBox("i32", item.nattributes);
    poke(ptrTo(tmp$, tmp), "f64", item.ndistinct);
    tmp += 8;
    poke(ptrTo(tmp$, tmp), "i32", nmembers[0]);
    tmp += 4;
    copyAs(ptrTo(tmp$, tmp), "mem", item.attributes, "i16", 2 * nmembers[0]);
    tmp += nmembers[0] * 2;
    // protect against overflows
  }
  // check we used exactly the expected space
  return output;
}

/**
 * statext_ndistinct_deserialize
 *   Read an on-disk bytea format MVNDistinct to in-memory format
 */
export function statext_ndistinct_deserialize(data: Ptr): MVNDistinct {
  let $tmp: Ptr;
  let i: number = 0;
  let minimum_size: number = 0;
  let ndistinct: MVNDistinct = null;
  let tmp$: Mem = null, tmp = 0;
  if (data === null) {
    return null;
  }
  // we expect at least the basic fields of MVNDistinct struct
  if (VARSIZE_ANY_EXHDR(data) < SizeOfHeader) {
    throw elog(21, $c, 273, 'statext_ndistinct_deserialize')("invalid MVNDistinct size %zu (expected at least %zu)", VARSIZE_ANY_EXHDR(data), 12);
  }
  // initialize pointer to the data part (skip the varlena header)
  tmp$ = memOf($tmp = VARDATA_ANY(data)), tmp = offOf($tmp);
  const ndist = new MVNDistinct();
  // read the header fields and perform basic sanity checks
  ndist.magic = peek(ptrTo(tmp$, tmp), "u32");
  tmp += 4;
  ndist.type = peek(ptrTo(tmp$, tmp), "u32");
  tmp += 4;
  ndist.nitems = peek(ptrTo(tmp$, tmp), "u32");
  tmp += 4;
  if (ndist.magic !== STATS_NDISTINCT_MAGIC) {
    throw elog(21, $c, 288, 'statext_ndistinct_deserialize')("invalid ndistinct magic %08x (expected %08x)", ndist.magic, 0xa352bfa4);
  }
  if (ndist.type !== STATS_NDISTINCT_TYPE_BASIC) {
    throw elog(21, $c, 291, 'statext_ndistinct_deserialize')("invalid ndistinct type %d (expected %d)", ndist.type, 1);
  }
  if (ndist.nitems === 0) {
    throw elog(21, $c, 294, 'statext_ndistinct_deserialize')("invalid zero-length item array in MVNDistinct");
  }
  // what minimum bytea size do we expect for those parameters
  minimum_size = 12 + ndist.nitems * 16;
  if (VARSIZE_ANY_EXHDR(data) < minimum_size) {
    throw elog(21, $c, 299, 'statext_ndistinct_deserialize')("invalid MVNDistinct size %zu (expected at least %zu)", VARSIZE_ANY_EXHDR(data), minimum_size);
  }
  // Allocate space for the ndistinct items (no space for each item's
  // attnos: those live in bitmapsets allocated separately)
  ndistinct = allocOf(MVNDistinct, 16 + ndist.nitems * MVNDistinctItem.$size);
  ndistinct.magic = ndist.magic;
  ndistinct.type = ndist.type;
  ndistinct.nitems = ndist.nitems;
  for (i = 0; i >>> 0 < ndistinct.nitems; i++) {
    const item: MVNDistinctItem = ndistinct.items[i];
    // ndistinct value
    item.ndistinct = peek(ptrTo(tmp$, tmp), "f64");
    tmp += 8;
    // number of attributes
    item.nattributes = peek(ptrTo(tmp$, tmp), "i32");
    tmp += 4;
    item.attributes = numbers(Int16Array, item.nattributes);
    copyAs(item.attributes, "i16", ptrTo(tmp$, tmp), "mem", 2 * item.nattributes);
    tmp += 2 * item.nattributes;
    // still within the bytea
  }
  // we should have consumed the whole bytea exactly
  return ndistinct;
}

/** Free allocations of a MVNDistinct. */
export function statext_ndistinct_free(ndistinct: MVNDistinct): void {
  for (let i: number = 0; i >>> 0 < ndistinct.nitems; i++) {
    pfree(ndistinct.items[i].attributes);
  }
  pfree(ndistinct);
}

/**
 * Validate a set of MVNDistincts against the extended statistics object
 * definition.
 *
 * Every MVNDistinctItem must be checked to ensure that the attnums in the
 * attributes list correspond to attnums/expressions defined by the extended
 * statistics object.
 *
 * Positive attnums are attributes which must be found in the stxkeys,
 * while negative attnums correspond to an expression number, no attribute
 * number can be below (0 - numexprs).
 */
export function statext_ndistinct_validate(ndistinct: MVNDistinct, stxkeys: int2vector, numexprs: number, elevel: number): boolean {
  const attnum_expr_lowbound: number = 0 - numexprs;
  // Scan through each MVNDistinct entry
  for (let i: number = 0; i >>> 0 < ndistinct.nitems; i++) {
    const item = ndistinct.items[i].$clone();
    // Cross-check each attribute in a MVNDistinct entry with the extended
    // stats object definition.
    for (let j: number = 0; j < item.nattributes; j++) {
      const attnum: AttrNumber = item.attributes[j];
      let ok: boolean = false;
      if (attnum > 0) {
        // attribute number in stxkeys
        for (let k: number = 0; k < stxkeys.dim1; k++) {
          if (attnum === stxkeys.values$at(k)) {
            ok = true;
            break;
          }
        }
      } else if (attnum < 0 && attnum >= attnum_expr_lowbound) {
        // attribute number for an expression
        ok = true;
      }
      if (!ok) {
        ereport(elevel, $c, 405, 'statext_ndistinct_validate')?.(errcode(33685634), errmsg("could not validate \"%s\" object: invalid attribute number %d found", "pg_ndistinct", attnum));
        return false;
      }
    }
  }
  return true;
}

/**
 * ndistinct_for_combination
 *   Estimates number of distinct values in a combination of columns.
 *
 * This uses the same ndistinct estimator as compute_scalar_stats() in
 * ANALYZE, i.e.,
 *   n*d / (n - f1 + f1*n/N)
 *
 * except that instead of values in a single column we are dealing with
 * combination of multiple columns.
 */
export function ndistinct_for_combination(totalrows: number, data: StatsBuildData, k: number, combination: Arr<number>): number {
  let i: number = 0;
  let j: number = 0;
  let f1: number = 0;
  let cnt: number = 0;
  let d: number = 0;
  let isnull: Arr<boolean> = null;
  let values: Arr<Datum> = null;
  let items: SortItem = null;
  let mss: MultiSortSupportData = null;
  const numrows: number = data.numrows;
  mss = multi_sort_init(k);
  // In order to determine the number of distinct elements, create separate
  // values[]/isnull[] arrays with all the data we have, then sort them
  // using the specified column combination as dimensions.  We could try to
  // sort in place, but it'd probably be more complex and bug-prone.
  items = allocObjs(SortItem, numrows);
  values = newArray<Datum>(numrows * k, 0);
  isnull = newArray(numrows * k, false);
  for (i = 0; i < numrows; i++) {
    SortItem.at(items, i).values = subArr(values, i * k);
    SortItem.at(items, i).isnull = subArr(isnull, i * k);
  }
  // For each dimension, set up sort-support and fill in the values from the
  // sample data.
  //
  // We use the column data types' default sort operators and collations;
  // perhaps at some point it'd be worth using column-specific collations?
  for (i = 0; i < k; i++) {
    let typid: Oid = 0;
    let type: TypeCacheEntry = null;
    let collid: Oid = InvalidOid;
    const colstat: VacAttrStats = data.stats[combination[i]];
    typid = colstat.attrtypid;
    collid = colstat.attrcollid;
    type = lookup_type_cache(typid, TYPECACHE_LT_OPR);
    if (type.lt_opr === InvalidOid) {
      // shouldn't happen
      throw elog(21, $c, 480, 'ndistinct_for_combination')("cache lookup failed for ordering operator for type %u", typid);
    }
    // prepare the sort function for this dimension
    multi_sort_add_dimension(mss, i, type.lt_opr, collid);
    // accumulate all the data for this dimension into the arrays
    for (j = 0; j < numrows; j++) {
      SortItem.at(items, j).values[i] = data.values[combination[i]][j];
      SortItem.at(items, j).isnull[i] = data.nulls[combination[i]][j];
    }
  }
  // We can sort the array now ...
  qsort_interruptible(items, numrows, SortItem.$size, multi_sort_compare, mss);
  // ... and count the number of distinct combinations
  f1 = 0;
  cnt = 1;
  d = 1;
  for (i = 1; i < numrows; i++) {
    if (multi_sort_compare(SortItem.at(items, i), SortItem.at(items, i - 1), mss) !== 0) {
      if (cnt === 1) {
        f1 += 1;
      }
      d++;
      cnt = 0;
    }
    cnt += 1;
  }
  if (cnt === 1) {
    f1 += 1;
  }
  return estimate_ndistinct(totalrows, numrows, d, f1);
}

/** The Duj1 estimator (already used in analyze.c). */
export function estimate_ndistinct(totalrows: number, numrows: number, d: number, f1: number): number {
  let numer: number = 0;
  let denom: number = 0;
  let ndistinct: number = 0;
  numer = numrows * d;
  denom = numrows - f1 + f1 * numrows / totalrows;
  ndistinct = numer / denom;
  // Clamp to sane range in case of roundoff error
  if (ndistinct < d) {
    ndistinct = d;
  }
  if (ndistinct > totalrows) {
    ndistinct = totalrows;
  }
  return floor(ndistinct + 0.5);
}

/**
 * n_choose_k
 *   computes binomial coefficients using an algorithm that is both
 *   efficient and prevents overflows
 */
export function n_choose_k(n: number, k: number): number {
  let d: number = 0;
  let r: number = 0;
  // use symmetry of the binomial coefficients
  k = k < n - k ? k : n - k;
  r = 1;
  for (d = 1; d <= k; ++d) {
    r = r * n--;
    r = Math.trunc(r / d);
  }
  return r;
}

/**
 * num_combinations
 *   number of combinations, excluding single-value combinations
 */
export function num_combinations(n: number): number {
  return (1 << n) - (n + 1);
}

/**
 * generator_init
 *   initialize the generator of combinations
 *
 * The generator produces combinations of K elements in the interval (0..N).
 * We prebuild all the combinations in this method, which is simpler than
 * generating them on the fly.
 */
export function generator_init(n: number, k: number): CombinationGenerator {
  let state_: CombinationGenerator = null;
  // allocate the generator state as a single chunk of memory
  state_ = new CombinationGenerator();
  state_.ncombinations = n_choose_k(n, k);
  // pre-allocate space for all combinations
  state_.combinations = numbers(Int32Array, k * state_.ncombinations);
  state_.current = 0;
  state_.k = k;
  state_.n = n;
  // now actually pre-generate all the combinations of K elements
  generate_combinations(state_);
  // make sure we got the expected number of combinations
  // reset the number, so we start with the first one
  state_.current = 0;
  return state_;
}

/**
 * generator_next
 *   returns the next combination from the prebuilt list
 *
 * Returns a combination of K array indexes (0 .. N), as specified to
 * generator_init), or NULL when there are no more combination.
 */
export function generator_next(state_: CombinationGenerator): Arr<number> {
  if (state_.current === state_.ncombinations) {
    return null;
  }
  return subArr(state_.combinations, state_.k * state_.current++);
}

/**
 * generator_free
 *   free the internal state of the generator
 *
 * Releases the generator internal state (pre-built combinations).
 */
export function generator_free(state_: CombinationGenerator): void {
  pfree(typed(state_.combinations, "i32"));
  pfree(state_);
}

/**
 * generate_combinations_recurse
 *   given a prefix, generate all possible combinations
 *
 * Given a prefix (first few elements of the combination), generate following
 * elements recursively. We generate the combinations in lexicographic order,
 * which eliminates permutations of the same combination.
 */
export function generate_combinations_recurse(state_: CombinationGenerator, index: number, start: number, current: Arr<number>): void {
  // If we haven't filled all the elements, simply recurse.
  if (index < state_.k) {
    let i: number = 0;
    // The values have to be in ascending order, so make sure we start
    // with the value passed by parameter.
    for (i = start; i < state_.n; i++) {
      current[index] = i;
      generate_combinations_recurse(state_, index + 1, i + 1, current);
    }
    return;
  } else {
    // we got a valid combination, add it to the array
    copyNumbers(state_.combinations, state_.k * state_.current, current, 0, "i32", state_.k * 4);
    state_.current++;
  }
}

/**
 * generate_combinations
 *   generate all k-combinations of N elements
 */
export function generate_combinations(state_: CombinationGenerator): void {
  const current: Arr<number> = numbers(Int32Array, state_.k);
  generate_combinations_recurse(state_, 0, 0, current);
  pfree(typed(current, "i32"));
}

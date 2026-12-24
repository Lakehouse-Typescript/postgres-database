// dependencies.c
//   POSTGRES functional dependencies
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/statistics/dependencies.c
import { bms_add_member, bms_del_member, bms_free, bms_is_member, bms_member_index, bms_membership, bms_next_member, bms_num_members } from '../nodes/bitmapset.ts';
import { equal } from '../nodes/equalfuncs.ts';
import { lappend } from '../nodes/list.ts';
import { clauselist_selectivity_ext } from '../optimizer/path/clausesel.ts';
import { is_pseudo_constant_clause } from '../optimizer/util/clauses.ts';
import { build_sorted_items, has_stats_of_kind, multi_sort_add_dimension, multi_sort_compare_dim, multi_sort_compare_dims, multi_sort_init } from './extended_stats.ts';
import { get_oprrest } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache2, SysCacheGetAttr } from '../utils/cache/syscache.ts';
import { lookup_type_cache } from '../utils/cache/typcache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { pg_detoast_datum_packed } from '../utils/fmgr/fmgr.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset } from '../utils/mmgr/mcxt.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { VARHDRSZ } from '../../include/c.ts';
import { STATS_EXT_DEPENDENCIES } from '../../include/catalog/pg_statistic_ext_d.ts';
import { Anum_pg_statistic_ext_data_stxddependencies } from '../../include/catalog/pg_statistic_ext_data_d.ts';
import { STATEXTDATASTXOID } from '../../include/catalog/syscache_ids.ts';
import { BMS_MULTIPLE, BMS_SINGLETON } from '../../include/nodes/bitmapset.ts';
import { get_notclausearg, is_notclause, is_opclause, is_orclause } from '../../include/nodes/nodeFuncs.inline.ts';
import { T_RelabelType, T_RestrictInfo, T_ScalarArrayOpExpr, T_Var } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { SortItem } from '../../include/statistics/extended_stats_internal.ts';
import { MVDependencies, MVDependency, STATS_DEPS_MAGIC, STATS_DEPS_TYPE_BASIC } from '../../include/statistics/statistics.ts';
import { F_EQSEL } from '../../include/utils/fmgroids.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { TYPECACHE_LT_OPR } from '../../include/utils/typcache.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, allocOf, copyAs, copyNumbers, elemAt, memOf, newArray, numbers, offOf, peek, poke, ptrTo, reallocArr, reallocOf, scalarBox, subArr, toInt16, typed } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetPointer, ObjectIdGetDatum, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { AllocSetContextCreateInternal, palloc0, pfree } from '../../runtime/memory.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { Index, int2vector } from '../../include/c.ts';
import type { VacAttrStats } from '../../include/commands/vacuum.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { JoinType, Node, Selectivity } from '../../include/nodes/nodes.ts';
import type { RangeTblEntry } from '../../include/nodes/parsenodes.ts';
import type { PlannerInfo, RelOptInfo, RestrictInfo, SpecialJoinInfo, StatisticExtInfo } from '../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { BoolExpr, OpExpr, RelabelType, ScalarArrayOpExpr, Var } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { MultiSortSupportData, StatsBuildData } from '../../include/statistics/extended_stats_internal.ts';
import type { TypeCacheEntry } from '../../include/utils/typcache.ts';

export const SizeOfHeader = 12;

/**
 * Internal state for DependencyGenerator of dependencies. Dependencies are similar to
 * k-permutations of n elements, except that the order does not matter for the
 * first (k-1) elements. That is, (a,b=>c) and (b,a=>c) are equivalent.
 */
export class DependencyGeneratorData extends Struct {
  /** size of the dependency */
  k: number = 0;
  /** number of possible attributes */
  n: number = 0;
  /** next dependency to return (index) */
  current: number = 0;
  /** number of dependencies generated */
  ndependencies: AttrNumber = 0;
  /** array of pre-generated dependencies */
  dependencies: Arr<AttrNumber> = null;
  $copy(s: any): void { this.k = s.k; this.n = s.n; this.current = s.current; this.ndependencies = s.ndependencies; this.dependencies = s.dependencies; }
  $clear(): void { this.k = 0; this.n = 0; this.current = 0; this.ndependencies = 0; this.dependencies = null; }
  static at(p: DependencyGeneratorData, i: number): DependencyGeneratorData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["k", 0, "i32", 0], ["n", 4, "i32", 0], ["current", 8, "i32", 0], ["ndependencies", 12, "i16", 0], ["dependencies", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'dependencies.c';

// size of the struct header fields (magic, type, ndeps)

// size of a serialized dependency (degree, natts, atts)

// minimal size of a dependency (with two attributes)

// minimal size of dependencies, when all deps are minimal

// Internal state for DependencyGenerator of dependencies. Dependencies are similar to
// k-permutations of n elements, except that the order does not matter for the
// first (k-1) elements. That is, (a,b=>c) and (b,a=>c) are equivalent.

// size of the dependency

// number of possible attributes

// next dependency to return (index)

// number of dependencies generated

/** array of pre-generated dependencies */
export function generate_dependencies_recurse(state_: DependencyGeneratorData, index: number, start: AttrNumber, current: Arr<AttrNumber>): void {
  // The generator handles the first (k-1) elements differently from the
  // last element.
  if (index < state_.k - 1) {
    let i: AttrNumber = 0;
    // The first (k-1) values have to be in ascending order, which we
    // generate recursively.
    for (i = start; i < state_.n; i++) {
      current[index] = i;
      generate_dependencies_recurse(state_, index + 1, toInt16(i + 1), current);
    }
  } else {
    let i: number = 0;
    // the last element is the implied value, which does not respect the
    // ascending order. We just need to check that the value is not in the
    // first (k-1) elements.
    for (i = 0; i < state_.n; i++) {
      let j: number = 0;
      let match: boolean = false;
      current[index] = toInt16(i);
      for (j = 0; j < index; j++) {
        if (current[j] === i) {
          match = true;
          break;
        }
      }
      // If the value is not found in the first part of the dependency,
      // we're done.
      if (!match) {
        state_.dependencies = reallocArr(state_.dependencies, "i16", state_.k * (state_.ndependencies + 1) * 2);
        copyNumbers(state_.dependencies, state_.k * state_.ndependencies, current, 0, "i16", state_.k * 2);
        state_.ndependencies++;
      }
    }
  }
}

/** generate all dependencies (k-permutations of n elements) */
export function generate_dependencies(state_: DependencyGeneratorData): void {
  const current: Arr<AttrNumber> = numbers(Int16Array, state_.k);
  generate_dependencies_recurse(state_, 0, 0, current);
  pfree(typed(current, "i16"));
}

/**
 * initialize the DependencyGenerator of variations, and prebuild the variations
 *
 * This pre-builds all the variations. We could also generate them in
 * DependencyGenerator_next(), but this seems simpler.
 */
export function DependencyGenerator_init(n: number, k: number): DependencyGeneratorData {
  let state_: DependencyGeneratorData = null;
  // allocate the DependencyGenerator state
  state_ = new DependencyGeneratorData();
  state_.dependencies = numbers(Int16Array, k);
  state_.ndependencies = 0;
  state_.current = 0;
  state_.k = k;
  state_.n = n;
  // now actually pre-generate all the variations
  generate_dependencies(state_);
  return state_;
}

/** free the DependencyGenerator state */
export function DependencyGenerator_free(state_: DependencyGeneratorData): void {
  pfree(typed(state_.dependencies, "i16"));
  pfree(state_);
}

/** generate next combination */
export function DependencyGenerator_next(state_: DependencyGeneratorData): Arr<AttrNumber> {
  if (state_.current === state_.ndependencies) {
    return null;
  }
  return subArr(state_.dependencies, state_.k * state_.current++);
}

/**
 * validates functional dependency on the data
 *
 * An actual work horse of detecting functional dependencies. Given a variation
 * of k attributes, it checks that the first (k-1) are sufficient to determine
 * the last one.
 */
export function dependency_degree(data: StatsBuildData, k: number, dependency: Arr<AttrNumber>): number {
  let i: number = 0;
  const nitems = [0];
  let mss: MultiSortSupportData = null;
  let items: SortItem = null;
  let attnums_dep: Arr<AttrNumber> = null;
  // counters valid within a group
  let group_size: number = 0;
  let n_violations: number = 0;
  // total number of rows supporting (consistent with) the dependency
  let n_supporting_rows: number = 0;
  // Make sure we have at least two input attributes.
  // sort info for all attributes columns
  mss = multi_sort_init(k);
  // Translate the array of indexes to regular attnums for the dependency
  // (we will need this to identify the columns in StatsBuildData).
  attnums_dep = numbers(Int16Array, k);
  for (i = 0; i < k; i++) {
    attnums_dep[i] = data.attnums[dependency[i]];
  }
  // Verify the dependency (a,b,...)->z, using a rather simple algorithm:
  //
  // (a) sort the data lexicographically
  //
  // (b) split the data into groups by first (k-1) columns
  //
  // (c) for each group count different values in the last column
  //
  // We use the column data types' default sort operators and collations;
  // perhaps at some point it'd be worth using column-specific collations?
  // prepare the sort function for the dimensions
  for (i = 0; i < k; i++) {
    const colstat: VacAttrStats = data.stats[dependency[i]];
    let type: TypeCacheEntry = null;
    type = lookup_type_cache(colstat.attrtypid, TYPECACHE_LT_OPR);
    if (type.lt_opr === InvalidOid) {
      // shouldn't happen
      throw elog(21, $c, 265, 'dependency_degree')("cache lookup failed for ordering operator for type %u", colstat.attrtypid);
    }
    // prepare the sort function for this dimension
    multi_sort_add_dimension(mss, i, type.lt_opr, colstat.attrcollid);
  }
  // build an array of SortItem(s) sorted using the multi-sort support
  //
  // XXX This relies on all stats entries pointing to the same tuple
  // descriptor.  For now that assumption holds, but it might change in the
  // future for example if we support statistics on multiple tables.
  items = build_sorted_items(data, nitems, mss, k, attnums_dep);
  // Walk through the sorted array, split it into rows according to the
  // first (k-1) columns. If there's a single value in the last column, we
  // count the group as 'supporting' the functional dependency. Otherwise we
  // count it as contradicting.
  // start with the first row forming a group
  group_size = 1;
  // loop 1 beyond the end of the array so that we count the final group
  for (i = 1; i <= nitems[0]; i++) {
    // Check if the group ended, which may be either because we processed
    // all the items (i==nitems), or because the i-th item is not equal to
    // the preceding one.
    if (i === nitems[0] || multi_sort_compare_dims(0, k - 2, SortItem.at(items, i - 1), SortItem.at(items, i), mss) !== 0) {
      // If no violations were found in the group then track the rows of
      // the group as supporting the functional dependency.
      if (n_violations === 0) {
        n_supporting_rows += group_size;
      }
      // Reset counters for the new group
      n_violations = 0;
      group_size = 1;
      continue;
    // first columns match, but the last one does not (so contradicting)
    } else if (multi_sort_compare_dim(k - 1, SortItem.at(items, i - 1), SortItem.at(items, i), mss) !== 0) {
      n_violations++;
    }
    group_size++;
  }
  // Compute the 'degree of validity' as (supporting/total).
  return n_supporting_rows * 1 / data.numrows;
}

/**
 * detects functional dependencies between groups of columns
 *
 * Generates all possible subsets of columns (variations) and computes
 * the degree of validity for each one. For example when creating statistics
 * on three columns (a,b,c) there are 9 possible dependencies
 *
 *    two columns        three columns
 *    -----------        -------------
 *    (a) -> b          (a,b) -> c
 *    (a) -> c          (a,c) -> b
 *    (b) -> a          (b,c) -> a
 *    (b) -> c
 *    (c) -> a
 *    (c) -> b
 */
export function statext_dependencies_build(data: StatsBuildData): MVDependencies {
  let i: number = 0;
  let k: number = 0;
  // result
  let dependencies: MVDependencies = null;
  let cxt: MemoryContextData = null;
  // tracks memory allocated by dependency_degree calls
  cxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("dependency_degree cxt"), 0, 8192, 8388608);
  // We'll try build functional dependencies starting from the smallest ones
  // covering just 2 columns, to the largest ones, covering all columns
  // included in the statistics object.  We start from the smallest ones
  // because we want to be able to skip already implied ones.
  for (k = 2; k <= data.nattnums; k++) {
    let dependency: Arr<AttrNumber> = null; // array with k elements
    // prepare a DependencyGenerator of variation
    const DependencyGenerator: DependencyGeneratorData = DependencyGenerator_init(data.nattnums, k);
    // generate all possible variations of k values (out of n)
    while (dependency = DependencyGenerator_next(DependencyGenerator)) {
      let degree: number = 0;
      let d: MVDependency = null;
      let oldcxt: MemoryContextData = null;
      // release memory used by dependency degree calculation
      oldcxt = MemoryContextSwitchTo(cxt);
      // compute how valid the dependency seems
      degree = dependency_degree(data, k, dependency);
      MemoryContextSwitchTo(oldcxt);
      MemoryContextReset(cxt);
      // if the dependency seems entirely invalid, don't store it
      if (degree === 0) {
        continue;
      }
      d = allocOf(MVDependency, 10 /* attributes */ + k * 2);
      // copy the dependency (and keep the indexes into stxkeys)
      d.degree = degree;
      d.nattributes = toInt16(k);
      for (i = 0; i < k; i++) {
        d.attributes[i] = data.attnums[dependency[i]];
      }
      // initialize the list of dependencies
      if (dependencies === null) {
        dependencies = new MVDependencies();
        dependencies.magic = STATS_DEPS_MAGIC;
        dependencies.type = STATS_DEPS_TYPE_BASIC;
        dependencies.ndeps = 0;
      }
      dependencies.ndeps = (dependencies.ndeps + 1) >>> 0;
      dependencies = reallocOf(dependencies, MVDependencies, 16 /* deps */ + dependencies.ndeps * 8);
      dependencies.deps[(dependencies.ndeps - 1) >>> 0] = d;
    }
    // we're done with variations of k elements, so free the
    // DependencyGenerator
    DependencyGenerator_free(DependencyGenerator);
  }
  MemoryContextDelete(cxt);
  return dependencies;
}

/** Serialize list of dependencies into a bytea value. */
export function statext_dependencies_serialize(dependencies: MVDependencies): Ptr {
  let $tmp: Ptr;
  let i: number = 0;
  let output: Ptr = null;
  let tmp$: Mem = null, tmp = 0;
  let len: number = 0;
  // we need to store ndeps, with a number of attributes for each one
  len = VARHDRSZ + SizeOfHeader;
  // and also include space for the actual attribute numbers and degrees
  for (i = 0; i >>> 0 < dependencies.ndeps; i++) {
    len += 8 + 2 * (1 + dependencies.deps[i].nattributes);
  }
  output = palloc0(len);
  SET_VARSIZE(output, len);
  tmp$ = memOf($tmp = VARDATA(output)), tmp = offOf($tmp);
  // Store the base struct values (magic, type, ndeps)
  poke(ptrTo(tmp$, tmp), "u32", dependencies.magic);
  tmp += 4;
  poke(ptrTo(tmp$, tmp), "u32", dependencies.type);
  tmp += 4;
  poke(ptrTo(tmp$, tmp), "u32", dependencies.ndeps);
  tmp += 4;
  // store number of attributes and attribute numbers for each dependency
  for (i = 0; i >>> 0 < dependencies.ndeps; i++) {
    const d: MVDependency = dependencies.deps[i];
    poke(ptrTo(tmp$, tmp), "f64", d.degree);
    tmp += 8;
    poke(ptrTo(tmp$, tmp), "i16", d.nattributes);
    tmp += 2;
    copyAs(ptrTo(tmp$, tmp), "mem", d.attributes, "i16", 2 * d.nattributes);
    tmp += 2 * d.nattributes;
    // protect against overflow
  }
  // make sure we've produced exactly the right amount of data
  return output;
}

/** Reads serialized dependencies into MVDependencies structure. */
export function statext_dependencies_deserialize(data: Ptr): MVDependencies {
  let $tmp: Ptr;
  let i: number = 0;
  let min_expected_size: number = 0;
  let dependencies: MVDependencies = null;
  let tmp$: Mem = null, tmp = 0;
  if (data === null) {
    return null;
  }
  if (VARSIZE_ANY_EXHDR(data) < SizeOfHeader) {
    throw elog(21, $c, 503, 'statext_dependencies_deserialize')("invalid MVDependencies size %zu (expected at least %zu)", VARSIZE_ANY_EXHDR(data), 12);
  }
  // read the MVDependencies header
  dependencies = new MVDependencies();
  // initialize pointer to the data part (skip the varlena header)
  tmp$ = memOf($tmp = VARDATA_ANY(data)), tmp = offOf($tmp);
  // read the header fields and perform basic sanity checks
  dependencies.magic = peek(ptrTo(tmp$, tmp), "u32");
  tmp += 4;
  dependencies.type = peek(ptrTo(tmp$, tmp), "u32");
  tmp += 4;
  dependencies.ndeps = peek(ptrTo(tmp$, tmp), "u32");
  tmp += 4;
  if (dependencies.magic !== STATS_DEPS_MAGIC) {
    throw elog(21, $c, 521, 'statext_dependencies_deserialize')("invalid dependency magic %d (expected %d)", dependencies.magic, 0xb4549a2c);
  }
  if (dependencies.type !== STATS_DEPS_TYPE_BASIC) {
    throw elog(21, $c, 525, 'statext_dependencies_deserialize')("invalid dependency type %d (expected %d)", dependencies.type, 1);
  }
  if (dependencies.ndeps === 0) {
    throw elog(21, $c, 529, 'statext_dependencies_deserialize')("invalid zero-length item array in MVDependencies");
  }
  // what minimum bytea size do we expect for those parameters
  min_expected_size = 12 + dependencies.ndeps * 14;
  if (VARSIZE_ANY_EXHDR(data) < min_expected_size) {
    throw elog(21, $c, 535, 'statext_dependencies_deserialize')("invalid dependencies size %zu (expected at least %zu)", VARSIZE_ANY_EXHDR(data), min_expected_size);
  }
  // allocate space for the MCV items
  dependencies = reallocOf(dependencies, MVDependencies, 16 /* deps */ + dependencies.ndeps * 8);
  for (i = 0; i >>> 0 < dependencies.ndeps; i++) {
    const degree = scalarBox("f64", 0);
    const k = scalarBox("i16", 0);
    let d: MVDependency = null;
    // degree of validity
    degree[0] = peek(ptrTo(tmp$, tmp), "f64");
    tmp += 8;
    // number of attributes
    k[0] = peek(ptrTo(tmp$, tmp), "i16");
    tmp += 2;
    // is the number of attributes valid?
    // now that we know the number of attributes, allocate the dependency
    d = allocOf(MVDependency, 10 /* attributes */ + k[0] * 2);
    d.degree = degree[0];
    d.nattributes = k[0];
    // copy attribute numbers
    copyAs(d.attributes, "i16", ptrTo(tmp$, tmp), "mem", 2 * d.nattributes);
    tmp += 2 * d.nattributes;
    dependencies.deps[i] = d;
    // still within the bytea
  }
  // we should have consumed the whole bytea exactly
  return dependencies;
}

/** Free allocations of a MVDependencies. */
export function statext_dependencies_free(dependencies: MVDependencies): void {
  for (let i: number = 0; i >>> 0 < dependencies.ndeps; i++) {
    pfree(dependencies.deps[i]);
  }
  pfree(dependencies);
}

/**
 * Validate a set of MVDependencies against the extended statistics object
 * definition.
 *
 * Every MVDependencies must be checked to ensure that the attnums in the
 * attributes list correspond to attnums/expressions defined by the
 * extended statistics object.
 *
 * Positive attnums are attributes which must be found in the stxkeys, while
 * negative attnums correspond to an expression number, no attribute number
 * can be below (0 - numexprs).
 */
export function statext_dependencies_validate(dependencies: MVDependencies, stxkeys: int2vector, numexprs: number, elevel: number): boolean {
  const attnum_expr_lowbound: number = 0 - numexprs;
  // Scan through each dependency entry
  for (let i: number = 0; i >>> 0 < dependencies.ndeps; i++) {
    const dep: MVDependency = dependencies.deps[i];
    // Cross-check each attribute in a dependency entry with the extended
    // stats object definition.
    for (let j: number = 0; j < dep.nattributes; j++) {
      const attnum: AttrNumber = dep.attributes[j];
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
        ereport(elevel, $c, 646, 'statext_dependencies_validate')?.(errcode(33685634), errmsg("could not validate \"%s\" object: invalid attribute number %d found", "pg_dependencies", attnum));
        return false;
      }
    }
  }
  return true;
}

/**
 * dependency_is_fully_matched
 *   checks that a functional dependency is fully matched given clauses on
 *   attributes (assuming the clauses are suitable equality clauses)
 */
export function dependency_is_fully_matched(dependency: MVDependency, attnums: Bitmapset): boolean {
  let j: number = 0;
  // Check that the dependency actually is fully covered by clauses. We have
  // to translate all attribute numbers, as those are referenced
  for (j = 0; j < dependency.nattributes; j++) {
    const attnum: number = dependency.attributes[j];
    if (!bms_is_member(attnum, attnums)) {
      return false;
    }
  }
  return true;
}

/**
 * statext_dependencies_load
 *   Load the functional dependencies for the indicated pg_statistic_ext tuple
 */
export function statext_dependencies_load(mvoid: Oid, inh: boolean): MVDependencies {
  let result: MVDependencies = null;
  const isnull = [false];
  let deps: Datum = 0;
  let htup: HeapTupleData = null;
  htup = SearchSysCache2(STATEXTDATASTXOID, ObjectIdGetDatum(mvoid), BoolGetDatum(inh));
  if (htup === null) {
    throw elog(21, $c, 699, 'statext_dependencies_load')("cache lookup failed for statistics object %u", mvoid);
  }
  deps = SysCacheGetAttr(STATEXTDATASTXOID, htup, Anum_pg_statistic_ext_data_stxddependencies, isnull);
  if (isnull[0]) {
    throw elog(21, $c, 704, 'statext_dependencies_load')("requested statistics kind \"%c\" is not yet built for statistics object %u", 102 /* 'f' */, mvoid);
  }
  result = statext_dependencies_deserialize(pg_detoast_datum_packed(DatumGetPointer(deps)));
  ReleaseSysCache(htup);
  return result;
}

/**
 * dependency_is_compatible_clause
 *   Determines if the clause is compatible with functional dependencies
 *
 * Only clauses that have the form of equality to a pseudoconstant, or can be
 * interpreted that way, are currently accepted.  Furthermore the variable
 * part of the clause must be a simple Var belonging to the specified
 * relation, whose attribute number we return in *attnum on success.
 */
export function dependency_is_compatible_clause(clause: Node, relid: Index, attnum: Arr<AttrNumber>): boolean {
  let var_: Var = null;
  let clause_expr: Node = null;
  if (clause.type === T_RestrictInfo) {
    const rinfo: RestrictInfo = clause as any as RestrictInfo;
    // Pseudoconstants are not interesting (they couldn't contain a Var)
    if (rinfo.pseudoconstant) {
      return false;
    }
    // Clauses referencing multiple, or no, varnos are incompatible
    if (bms_membership(rinfo.clause_relids) !== BMS_SINGLETON) {
      return false;
    }
    clause = rinfo.clause as any as Node;
  }
  if (is_opclause(clause)) {
    // If it's an opclause, check for Var = Const or Const = Var.
    const expr: OpExpr = clause as any as OpExpr;
    // Only expressions with two arguments are candidates.
    if (list_length(expr.args) !== 2) {
      return false;
    }
    // Make sure non-selected argument is a pseudoconstant.
    if (is_pseudo_constant_clause(list_nth_cell(expr.args, 1).ptr_value)) {
      clause_expr = list_nth_cell(expr.args, 0).ptr_value;
    } else if (is_pseudo_constant_clause(list_nth_cell(expr.args, 0).ptr_value)) {
      clause_expr = list_nth_cell(expr.args, 1).ptr_value;
    } else {
      return false;
    }
    // If it's not an "=" operator, just ignore the clause, as it's not
    // compatible with functional dependencies.
    //
    // This uses the function for estimating selectivity, not the operator
    // directly (a bit awkward, but well ...).
    //
    // XXX this is pretty dubious; probably it'd be better to check btree
    // or hash opclass membership, so as not to be fooled by custom
    // selectivity functions, and to be more consistent with decisions
    // elsewhere in the planner.
    if (get_oprrest(expr.opno) !== F_EQSEL) {
      return false;
    }
    // OK to proceed with checking "var"
  } else if (clause.type === T_ScalarArrayOpExpr) {
    // If it's a scalar array operator, check for Var IN Const.
    const expr: ScalarArrayOpExpr = clause as any as ScalarArrayOpExpr;
    // Reject ALL() variant, we only care about ANY/IN.
    //
    // XXX Maybe we should check if all the values are the same, and allow
    // ALL in that case? Doesn't seem very practical, though.
    if (!expr.useOr) {
      return false;
    }
    // Only expressions with two arguments are candidates.
    if (list_length(expr.args) !== 2) {
      return false;
    }
    // We know it's always (Var IN Const), so we assume the var is the
    // first argument, and pseudoconstant is the second one.
    if (!is_pseudo_constant_clause(list_nth_cell(expr.args, 1).ptr_value)) {
      return false;
    }
    clause_expr = list_nth_cell(expr.args, 0).ptr_value;
    // If it's not an "=" operator, just ignore the clause, as it's not
    // compatible with functional dependencies. The operator is identified
    // simply by looking at which function it uses to estimate
    // selectivity. That's a bit strange, but it's what other similar
    // places do.
    if (get_oprrest(expr.opno) !== F_EQSEL) {
      return false;
    }
    // OK to proceed with checking "var"
  } else if (is_orclause(clause)) {
    const bool_expr: BoolExpr = clause as any as BoolExpr;
    let lc: ListCell = null;
    // start with no attribute number
    attnum[0] = InvalidAttrNumber;
    for (let lc__state = { l: bool_expr.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const clause_attnum = [0];
      // Had we found incompatible clause in the arguments, treat the
      // whole clause as incompatible.
      if (!dependency_is_compatible_clause(lc.ptr_value, relid, clause_attnum)) {
        return false;
      }
      if (attnum[0] === InvalidAttrNumber) {
        attnum[0] = clause_attnum[0];
      }
      // ensure all the variables are the same (same attnum)
      if (attnum[0] !== clause_attnum[0]) {
        return false;
      }
    }
    // the Var is already checked by the recursive call
    return true;
  } else if (is_notclause(clause)) {
    // "NOT x" can be interpreted as "x = false", so get the argument and
    // proceed with seeing if it's a suitable Var.
    clause_expr = get_notclausearg(clause) as any as Node;
  } else {
    // A boolean expression "x" can be interpreted as "x = true", so
    // proceed with seeing if it's a suitable Var.
    clause_expr = clause;
  }
  // We may ignore any RelabelType node above the operand.  (There won't be
  // more than one, since eval_const_expressions has been applied already.)
  if (clause_expr.type === T_RelabelType) {
    clause_expr = (clause_expr as any as RelabelType).arg as any as Node;
  }
  // We only support plain Vars for now
  if (clause_expr.type !== T_Var) {
    return false;
  }
  // OK, we know we have a Var
  var_ = clause_expr as any as Var;
  // Ensure Var is from the correct relation
  if (var_.varno >>> 0 !== relid) {
    return false;
  }
  // We also better ensure the Var is from the current level
  if (var_.varlevelsup !== 0) {
    return false;
  }
  // Also ignore system attributes (we don't allow stats on those)
  if (!(var_.varattno > 0)) {
    return false;
  }
  attnum[0] = var_.varattno;
  return true;
}

/**
 * find_strongest_dependency
 *   find the strongest dependency on the attributes
 *
 * When applying functional dependencies, we start with the strongest
 * dependencies. That is, we select the dependency that:
 *
 * (a) has all attributes covered by equality clauses
 *
 * (b) has the most attributes
 *
 * (c) has the highest degree of validity
 *
 * This guarantees that we eliminate the most redundant conditions first
 * (see the comment in dependencies_clauselist_selectivity).
 */
export function find_strongest_dependency(dependencies: Arr<MVDependencies>, ndependencies: number, attnums: Bitmapset): MVDependency {
  let i: number = 0;
  let j: number = 0;
  let strongest: MVDependency = null;
  // number of attnums in clauses
  const nattnums: number = bms_num_members(attnums);
  // Iterate over the MVDependency items and find the strongest one from the
  // fully-matched dependencies. We do the cheap checks first, before
  // matching it against the attnums.
  for (i = 0; i < ndependencies; i++) {
    for (j = 0; j >>> 0 < dependencies[i].ndeps; j++) {
      const dependency: MVDependency = dependencies[i].deps[j];
      // Skip dependencies referencing more attributes than available
      // clauses, as those can't be fully matched.
      if (dependency.nattributes > nattnums) {
        continue;
      }
      if (strongest) {
        // skip dependencies on fewer attributes than the strongest.
        if (dependency.nattributes < strongest.nattributes) {
          continue;
        }
        // also skip weaker dependencies when attribute count matches
        if (strongest.nattributes === dependency.nattributes && strongest.degree > dependency.degree) {
          continue;
        }
      }
      // this dependency is stronger, but we must still check that it's
      // fully matched to these attnums. We perform this check last as
      // it's slightly more expensive than the previous checks.
      if (dependency_is_fully_matched(dependency, attnums)) {
        strongest = dependency; // save new best match
      }
    }
  }
  return strongest;
}

/**
 * clauselist_apply_dependencies
 *   Apply the specified functional dependencies to a list of clauses and
 *   return the estimated selectivity of the clauses that are compatible
 *   with any of the given dependencies.
 *
 * This will estimate all not-already-estimated clauses that are compatible
 * with functional dependencies, and which have an attribute mentioned by any
 * of the given dependencies (either as an implying or implied attribute).
 *
 * Given (lists of) clauses on attributes (a,b) and a functional dependency
 * (a=>b), the per-column selectivities P(a) and P(b) are notionally combined
 * using the formula
 *
 *   P(a,b) = f * P(a) + (1-f) * P(a) * P(b)
 *
 * where 'f' is the degree of dependency.  This reflects the fact that we
 * expect a fraction f of all rows to be consistent with the dependency
 * (a=>b), and so have a selectivity of P(a), while the remaining rows are
 * treated as independent.
 *
 * In practice, we use a slightly modified version of this formula, which uses
 * a selectivity of Min(P(a), P(b)) for the dependent rows, since the result
 * should obviously not exceed either column's individual selectivity.  I.e.,
 * we actually combine selectivities using the formula
 *
 *   P(a,b) = f * Min(P(a), P(b)) + (1-f) * P(a) * P(b)
 *
 * This can make quite a difference if the specific values matching the
 * clauses are not consistent with the functional dependency.
 */
export function clauselist_apply_dependencies(root: PlannerInfo, clauses: List, varRelid: number, jointype: JoinType, sjinfo: SpecialJoinInfo, dependencies: Arr<MVDependency>, ndependencies: number, list_attnums: Arr<AttrNumber>, estimatedclauses: Arr<Bitmapset>): Selectivity {
  let attnums: Bitmapset = null;
  let i: number = 0;
  let j: number = 0;
  let nattrs: number = 0;
  let attr_sel: Arr<Selectivity> = null;
  let attidx: number = 0;
  let listidx: number = 0;
  let l: ListCell = null;
  let s1: Selectivity = 0;
  // Extract the attnums of all implying and implied attributes from all the
  // given dependencies.  Each of these attributes is expected to have at
  // least 1 not-already-estimated compatible clause that we will estimate
  // here.
  attnums = null;
  for (i = 0; i < ndependencies; i++) {
    for (j = 0; j < dependencies[i].nattributes; j++) {
      const attnum: AttrNumber = dependencies[i].attributes[j];
      attnums = bms_add_member(attnums, attnum);
    }
  }
  // Compute per-column selectivity estimates for each of these attributes,
  // and mark all the corresponding clauses as estimated.
  nattrs = bms_num_members(attnums);
  attr_sel = numbers(Float64Array, nattrs);
  attidx = 0;
  i = -1;
  while ((i = bms_next_member(attnums, i)) >= 0) {
    let attr_clauses: List = null;
    let simple_sel: Selectivity = 0;
    listidx = -1;
    for (let l__state = { l: clauses, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const clause: Node = l.ptr_value;
      listidx++;
      if (list_attnums[listidx] === i) {
        attr_clauses = lappend(attr_clauses, clause);
        estimatedclauses[0] = bms_add_member(estimatedclauses[0], listidx);
      }
    }
    simple_sel = clauselist_selectivity_ext(root, attr_clauses, varRelid, jointype, sjinfo, false);
    attr_sel[attidx++] = simple_sel;
  }
  // Now combine these selectivities using the dependency information.  For
  // chains of dependencies such as a -> b -> c, the b -> c dependency will
  // come before the a -> b dependency in the array, so we traverse the
  // array backwards to ensure such chains are computed in the right order.
  //
  // As explained above, pairs of selectivities are combined using the
  // formula
  //
  // P(a,b) = f * Min(P(a), P(b)) + (1-f) * P(a) * P(b)
  //
  // to ensure that the combined selectivity is never greater than either
  // individual selectivity.
  //
  // Where multiple dependencies apply (e.g., a -> b -> c), we use
  // conditional probabilities to compute the overall result as follows:
  //
  // P(a,b,c) = P(c|a,b) * P(a,b) = P(c|a,b) * P(b|a) * P(a)
  //
  // so we replace the selectivities of all implied attributes with
  // conditional probabilities, that are conditional on all their implying
  // attributes.  The selectivities of all other non-implied attributes are
  // left as they are.
  for (i = ndependencies - 1; i >= 0; i--) {
    const dependency: MVDependency = dependencies[i];
    let attnum: AttrNumber = 0;
    let s2: Selectivity = 0;
    let f: number = 0;
    // Selectivity of all the implying attributes
    s1 = 1;
    for (j = 0; j < dependency.nattributes - 1; j++) {
      attnum = dependency.attributes[j];
      attidx = bms_member_index(attnums, attnum);
      s1 *= attr_sel[attidx];
    }
    // Original selectivity of the implied attribute
    attnum = dependency.attributes[j];
    attidx = bms_member_index(attnums, attnum);
    s2 = attr_sel[attidx];
    // Replace s2 with the conditional probability s2 given s1, computed
    // using the formula P(b|a) = P(a,b) / P(a), which simplifies to
    //
    // P(b|a) = f * Min(P(a), P(b)) / P(a) + (1-f) * P(b)
    //
    // where P(a) = s1, the selectivity of the implying attributes, and
    // P(b) = s2, the selectivity of the implied attribute.
    f = dependency.degree;
    if (s1 <= s2) {
      attr_sel[attidx] = f + (1 - f) * s2;
    } else {
      attr_sel[attidx] = f * s2 / s1 + (1 - f) * s2;
    }
  }
  // The overall selectivity of all the clauses on all these attributes is
  // then the product of all the original (non-implied) probabilities and
  // the new conditional (implied) probabilities.
  s1 = 1;
  for (i = 0; i < nattrs; i++) {
    s1 *= attr_sel[i];
  }
  if (s1 < 0) {
    s1 = 0;
  } else if (s1 > 1) {
    s1 = 1;
  }
  pfree(typed(attr_sel, "f64"));
  bms_free(attnums);
  return s1;
}

/**
 * dependency_is_compatible_expression
 *   Determines if the expression is compatible with functional dependencies
 *
 * Similar to dependency_is_compatible_clause, but doesn't enforce that the
 * expression is a simple Var.  On success, return the matching statistics
 * expression into *expr.
 */
export function dependency_is_compatible_expression(clause: Node, relid: Index, statlist: List, expr: Arr<Node>): boolean {
  let lc: ListCell = null;
  let lc2: ListCell = null;
  let clause_expr: Node = null;
  if (clause.type === T_RestrictInfo) {
    const rinfo: RestrictInfo = clause as any as RestrictInfo;
    // Pseudoconstants are not interesting (they couldn't contain a Var)
    if (rinfo.pseudoconstant) {
      return false;
    }
    // Clauses referencing multiple, or no, varnos are incompatible
    if (bms_membership(rinfo.clause_relids) !== BMS_SINGLETON) {
      return false;
    }
    clause = rinfo.clause as any as Node;
  }
  if (is_opclause(clause)) {
    // If it's an opclause, check for Var = Const or Const = Var.
    const expr: OpExpr = clause as any as OpExpr;
    // Only expressions with two arguments are candidates.
    if (list_length(expr.args) !== 2) {
      return false;
    }
    // Make sure non-selected argument is a pseudoconstant.
    if (is_pseudo_constant_clause(list_nth_cell(expr.args, 1).ptr_value)) {
      clause_expr = list_nth_cell(expr.args, 0).ptr_value;
    } else if (is_pseudo_constant_clause(list_nth_cell(expr.args, 0).ptr_value)) {
      clause_expr = list_nth_cell(expr.args, 1).ptr_value;
    } else {
      return false;
    }
    // If it's not an "=" operator, just ignore the clause, as it's not
    // compatible with functional dependencies.
    //
    // This uses the function for estimating selectivity, not the operator
    // directly (a bit awkward, but well ...).
    //
    // XXX this is pretty dubious; probably it'd be better to check btree
    // or hash opclass membership, so as not to be fooled by custom
    // selectivity functions, and to be more consistent with decisions
    // elsewhere in the planner.
    if (get_oprrest(expr.opno) !== F_EQSEL) {
      return false;
    }
    // OK to proceed with checking "var"
  } else if (clause.type === T_ScalarArrayOpExpr) {
    // If it's a scalar array operator, check for Var IN Const.
    const expr: ScalarArrayOpExpr = clause as any as ScalarArrayOpExpr;
    // Reject ALL() variant, we only care about ANY/IN.
    //
    // FIXME Maybe we should check if all the values are the same, and
    // allow ALL in that case? Doesn't seem very practical, though.
    if (!expr.useOr) {
      return false;
    }
    // Only expressions with two arguments are candidates.
    if (list_length(expr.args) !== 2) {
      return false;
    }
    // We know it's always (Var IN Const), so we assume the var is the
    // first argument, and pseudoconstant is the second one.
    if (!is_pseudo_constant_clause(list_nth_cell(expr.args, 1).ptr_value)) {
      return false;
    }
    clause_expr = list_nth_cell(expr.args, 0).ptr_value;
    // If it's not an "=" operator, just ignore the clause, as it's not
    // compatible with functional dependencies. The operator is identified
    // simply by looking at which function it uses to estimate
    // selectivity. That's a bit strange, but it's what other similar
    // places do.
    if (get_oprrest(expr.opno) !== F_EQSEL) {
      return false;
    }
    // OK to proceed with checking "var"
  } else if (is_orclause(clause)) {
    const bool_expr: BoolExpr = clause as any as BoolExpr;
    // start with no expression (we'll use the first match)
    expr[0] = null;
    for (let lc__state = { l: bool_expr.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const or_expr = [null] as Arr<Node>;
      // Had we found incompatible expression in the arguments, treat
      // the whole expression as incompatible.
      if (!dependency_is_compatible_expression(lc.ptr_value, relid, statlist, or_expr)) {
        return false;
      }
      if (expr[0] === null) {
        expr[0] = or_expr[0];
      }
      // ensure all the expressions are the same
      if (!equal(or_expr[0], expr[0])) {
        return false;
      }
    }
    // the expression is already checked by the recursive call
    return true;
  } else if (is_notclause(clause)) {
    // "NOT x" can be interpreted as "x = false", so get the argument and
    // proceed with seeing if it's a suitable Var.
    clause_expr = get_notclausearg(clause) as any as Node;
  } else {
    // A boolean expression "x" can be interpreted as "x = true", so
    // proceed with seeing if it's a suitable Var.
    clause_expr = clause;
  }
  // We may ignore any RelabelType node above the operand.  (There won't be
  // more than one, since eval_const_expressions has been applied already.)
  if (clause_expr.type === T_RelabelType) {
    clause_expr = (clause_expr as any as RelabelType).arg as any as Node;
  }
  // Search for a matching statistics expression.
  for (let lc__state = { l: statlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const info: StatisticExtInfo = lc.ptr_value;
    // ignore stats without dependencies
    if (info.kind !== STATS_EXT_DEPENDENCIES) {
      continue;
    }
    for (let lc2__state = { l: info.exprs, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const stat_expr: Node = lc2.ptr_value;
      if (equal(clause_expr, stat_expr)) {
        expr[0] = stat_expr;
        return true;
      }
    }
  }
  return false;
}

/**
 * dependencies_clauselist_selectivity
 *   Return the estimated selectivity of (a subset of) the given clauses
 *   using functional dependency statistics, or 1.0 if no useful functional
 *   dependency statistic exists.
 *
 * 'estimatedclauses' is an input/output argument that gets a bit set
 * corresponding to the (zero-based) list index of each clause that is included
 * in the estimated selectivity.
 *
 * Given equality clauses on attributes (a,b) we find the strongest dependency
 * between them, i.e. either (a=>b) or (b=>a). Assuming (a=>b) is the selected
 * dependency, we then combine the per-clause selectivities using the formula
 *
 *    P(a,b) = f * P(a) + (1-f) * P(a) * P(b)
 *
 * where 'f' is the degree of the dependency.  (Actually we use a slightly
 * modified version of this formula -- see clauselist_apply_dependencies()).
 *
 * With clauses on more than two attributes, the dependencies are applied
 * recursively, starting with the widest/strongest dependencies. For example
 * P(a,b,c) is first split like this:
 *
 *    P(a,b,c) = f * P(a,b) + (1-f) * P(a,b) * P(c)
 *
 * assuming (a,b=>c) is the strongest dependency.
 */
export function dependencies_clauselist_selectivity(root: PlannerInfo, clauses: List, varRelid: number, jointype: JoinType, sjinfo: SpecialJoinInfo, rel: RelOptInfo, estimatedclauses: Arr<Bitmapset>): Selectivity {
  let s1: Selectivity = 1;
  let l: ListCell = null;
  let clauses_attnums: Bitmapset = null;
  let list_attnums: Arr<AttrNumber> = null;
  let listidx: number = 0;
  let func_dependencies: Arr<MVDependencies> = null;
  let nfunc_dependencies: number = 0;
  let total_ndeps: number = 0;
  let dependencies: Arr<MVDependency> = null;
  let ndependencies: number = 0;
  let i: number = 0;
  let attnum_offset: AttrNumber = 0;
  const rte: RangeTblEntry = root.simple_rte_array ? root.simple_rte_array[rel.relid] : list_nth(root.parse.rtable, (rel.relid - 1) >>> 0 | 0);
  // unique expressions
  let unique_exprs: Arr<Node> = null;
  let unique_exprs_cnt: number = 0;
  // check if there's any stats that might be useful for us.
  if (!has_stats_of_kind(rel.statlist, STATS_EXT_DEPENDENCIES)) {
    return 1;
  }
  list_attnums = numbers(Int16Array, list_length(clauses));
  // We allocate space as if every clause was a unique expression, although
  // that's probably overkill. Some will be simple column references that
  // we'll translate to attnums, and there might be duplicates. But it's
  // easier and cheaper to just do one allocation than repalloc later.
  unique_exprs = newArray(list_length(clauses), null);
  unique_exprs_cnt = 0;
  // Pre-process the clauses list to extract the attnums seen in each item.
  // We need to determine if there's any clauses which will be useful for
  // dependency selectivity estimations. Along the way we'll record all of
  // the attnums for each clause in a list which we'll reference later so we
  // don't need to repeat the same work again. We'll also keep track of all
  // attnums seen.
  //
  // We also skip clauses that we already estimated using different types of
  // statistics (we treat them as incompatible).
  //
  // To handle expressions, we assign them negative attnums, as if it was a
  // system attribute (this is fine, as we only allow extended stats on user
  // attributes). And then we offset everything by the number of
  // expressions, so that we can store the values in a bitmapset.
  listidx = 0;
  for (let l__state = { l: clauses, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const clause: Node = l.ptr_value;
    const attnum = [0];
    const expr = [null] as Arr<Node>;
    // ignore clause by default
    list_attnums[listidx] = InvalidAttrNumber;
    if (!bms_is_member(listidx, estimatedclauses[0])) {
      // If it's a simple column reference, just extract the attnum. If
      // it's an expression, assign a negative attnum as if it was a
      // system attribute.
      if (dependency_is_compatible_clause(clause, rel.relid, attnum)) {
        list_attnums[listidx] = attnum[0];
      } else if (dependency_is_compatible_expression(clause, rel.relid, rel.statlist, expr)) {
        // special attnum assigned to this expression
        attnum[0] = InvalidAttrNumber;
        // If the expression is duplicate, use the same attnum.
        for (i = 0; i < unique_exprs_cnt; i++) {
          if (equal(unique_exprs[i], expr[0])) {
            // negative attribute number to expression
            attnum[0] = toInt16(-(i + 1));
            break;
          }
        }
        // not found in the list, so add it
        if (attnum[0] === InvalidAttrNumber) {
          unique_exprs[unique_exprs_cnt++] = expr[0];
          // after incrementing the value, to get -1, -2, ...
          attnum[0] = toInt16(-unique_exprs_cnt);
        }
        // remember which attnum was assigned to this clause
        list_attnums[listidx] = attnum[0];
      }
    }
    listidx++;
  }
  // How much we need to offset the attnums? If there are no expressions,
  // then no offset is needed. Otherwise we need to offset enough for the
  // lowest value (-unique_exprs_cnt) to become 1.
  if (unique_exprs_cnt > 0) {
    attnum_offset = toInt16(unique_exprs_cnt + 1);
  } else {
    attnum_offset = 0;
  }
  // Now that we know how many expressions there are, we can offset the
  // values just enough to build the bitmapset.
  for (i = 0; i < list_length(clauses); i++) {
    let attnum: AttrNumber = 0;
    // ignore incompatible or already estimated clauses
    if (list_attnums[i] === InvalidAttrNumber) {
      continue;
    }
    // make sure the attnum is in the expected range
    // make sure the attnum is positive (valid AttrNumber)
    attnum = toInt16(list_attnums[i] + attnum_offset);
    // Remember the offset attnum, both for attributes and expressions.
    // We'll pass list_attnums to clauselist_apply_dependencies, which
    // uses it to identify clauses in a bitmap. We could also pass the
    // offset, but this is more convenient.
    list_attnums[i] = attnum;
    clauses_attnums = bms_add_member(clauses_attnums, attnum);
  }
  // If there's not at least two distinct attnums and expressions, then
  // reject the whole list of clauses. We must return 1.0 so the calling
  // function's selectivity is unaffected.
  if (bms_membership(clauses_attnums) !== BMS_MULTIPLE) {
    bms_free(clauses_attnums);
    pfree(typed(list_attnums, "i16"));
    return 1;
  }
  // Load all functional dependencies matching at least two parameters. We
  // can simply consider all dependencies at once, without having to search
  // for the best statistics object.
  //
  // To not waste cycles and memory, we deserialize dependencies only for
  // statistics that match at least two attributes. The array is allocated
  // with the assumption that all objects match - we could grow the array to
  // make it just the right size, but it's likely wasteful anyway thanks to
  // moving the freed chunks to freelists etc.
  func_dependencies = newArray(list_length(rel.statlist), null);
  nfunc_dependencies = 0;
  total_ndeps = 0;
  for (let l__state = { l: rel.statlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const stat: StatisticExtInfo = l.ptr_value;
    let nmatched: number = 0;
    let nexprs: number = 0;
    let k: number = 0;
    let deps: MVDependencies = null;
    // skip statistics that are not of the correct type
    if (stat.kind !== STATS_EXT_DEPENDENCIES) {
      continue;
    }
    // skip statistics with mismatching stxdinherit value
    if (stat.inherit !== rte.inh) {
      continue;
    }
    // Count matching attributes - we have to undo the attnum offsets. The
    // input attribute numbers are not offset (expressions are not
    // included in stat->keys, so it's not necessary). But we need to
    // offset it before checking against clauses_attnums.
    nmatched = 0;
    k = -1;
    while ((k = bms_next_member(stat.keys, k)) >= 0) {
      let attnum: AttrNumber = toInt16(k);
      // skip expressions
      if (!(attnum > 0)) {
        continue;
      }
      // apply the same offset as above
      attnum = toInt16(attnum + attnum_offset);
      if (bms_is_member(attnum, clauses_attnums)) {
        nmatched++;
      }
    }
    // count matching expressions
    nexprs = 0;
    for (i = 0; i < unique_exprs_cnt; i++) {
      let lc: ListCell = null;
      for (let lc__state = { l: stat.exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const stat_expr: Node = lc.ptr_value;
        // try to match it
        if (equal(stat_expr, unique_exprs[i])) {
          nexprs++;
        }
      }
    }
    // Skip objects matching fewer than two attributes/expressions from
    // clauses.
    if (nmatched + nexprs < 2) {
      continue;
    }
    deps = statext_dependencies_load(stat.statOid, rte.inh);
    // The expressions may be represented by different attnums in the
    // stats, we need to remap them to be consistent with the clauses.
    // That will make the later steps (e.g. picking the strongest item and
    // so on) much simpler and cheaper, because it won't need to care
    // about the offset at all.
    //
    // When we're at it, we can ignore dependencies that are not fully
    // matched by clauses (i.e. referencing attributes or expressions that
    // are not in the clauses).
    //
    // We have to do this for all statistics, as long as there are any
    // expressions - we need to shift the attnums in all dependencies.
    //
    // XXX Maybe we should do this always, because it also eliminates some
    // of the dependencies early. It might be cheaper than having to walk
    // the longer list in find_strongest_dependency later, especially as
    // we need to do that repeatedly?
    //
    // XXX We have to do this even when there are no expressions in
    // clauses, otherwise find_strongest_dependency may fail for stats
    // with expressions (due to lookup of negative value in bitmap). So we
    // need to at least filter out those dependencies. Maybe we could do
    // it in a cheaper way (if there are no expr clauses, we can just
    // discard all negative attnums without any lookups).
    if (unique_exprs_cnt > 0 || stat.exprs !== null) {
      let ndeps: number = 0;
      for (i = 0; i >>> 0 < deps.ndeps; i++) {
        let skip: boolean = false;
        const dep: MVDependency = deps.deps[i];
        let j: number = 0;
        for (j = 0; j < dep.nattributes; j++) {
          let idx: number = 0;
          let expr: Node = null;
          let unique_attnum: AttrNumber = InvalidAttrNumber;
          let attnum: AttrNumber = 0;
          // undo the per-statistics offset
          attnum = dep.attributes[j];
          // For regular attributes we can simply check if it
          // matches any clause. If there's no matching clause, we
          // can just ignore it. We need to offset the attnum
          // though.
          if (attnum > 0) {
            dep.attributes[j] = toInt16(attnum + attnum_offset);
            if (!bms_is_member(dep.attributes[j], clauses_attnums)) {
              skip = true;
              break;
            }
            continue;
          }
          // the attnum should be a valid system attnum (-1, -2,
          // ...)
          // For expressions, we need to do two translations. First
          // we have to translate the negative attnum to index in
          // the list of expressions (in the statistics object).
          // Then we need to see if there's a matching clause. The
          // index of the unique expression determines the attnum
          // (and we offset it).
          idx = -(1 + attnum);
          // Is the expression index is valid?
          expr = list_nth(stat.exprs, idx);
          // try to find the expression in the unique list
          for (let m: number = 0; m < unique_exprs_cnt; m++) {
            // found a matching unique expression, use the attnum
            // (derived from index of the unique expression)
            if (equal(unique_exprs[m], expr)) {
              unique_attnum = toInt16(-(m + 1) + attnum_offset);
              break;
            }
          }
          // Found no matching expression, so we can simply skip
          // this dependency, because there's no chance it will be
          // fully covered.
          if (unique_attnum === InvalidAttrNumber) {
            skip = true;
            break;
          }
          // otherwise remap it to the new attnum
          dep.attributes[j] = unique_attnum;
        }
        // if found a matching dependency, keep it
        if (!skip) {
          // maybe we've skipped something earlier, so move it
          if (ndeps !== i) {
            deps.deps[ndeps] = deps.deps[i];
          }
          ndeps++;
        }
      }
      deps.ndeps = ndeps >>> 0;
    }
    // It's possible we've removed all dependencies, in which case we
    // don't bother adding it to the list.
    if (deps.ndeps > 0) {
      func_dependencies[nfunc_dependencies] = deps;
      total_ndeps = ((total_ndeps >>> 0) + deps.ndeps) >>> 0 | 0;
      nfunc_dependencies++;
    }
  }
  // if no matching stats could be found then we've nothing to do
  if (nfunc_dependencies === 0) {
    pfree(func_dependencies);
    bms_free(clauses_attnums);
    pfree(typed(list_attnums, "i16"));
    pfree(unique_exprs);
    return 1;
  }
  // Work out which dependencies we can apply, starting with the
  // widest/strongest ones, and proceeding to smaller/weaker ones.
  dependencies = newArray(total_ndeps, null);
  ndependencies = 0;
  while (true) {
    let dependency: MVDependency = null;
    let attnum: AttrNumber = 0;
    // the widest/strongest dependency, fully matched by clauses
    dependency = find_strongest_dependency(func_dependencies, nfunc_dependencies, clauses_attnums);
    if (dependency === null) {
      break;
    }
    dependencies[ndependencies++] = dependency;
    // Ignore dependencies using this implied attribute in later loops
    attnum = dependency.attributes[dependency.nattributes - 1];
    clauses_attnums = bms_del_member(clauses_attnums, attnum);
  }
  // If we found applicable dependencies, use them to estimate all
  // compatible clauses on attributes that they refer to.
  if (ndependencies !== 0) {
    s1 = clauselist_apply_dependencies(root, clauses, varRelid, jointype, sjinfo, dependencies, ndependencies, list_attnums, estimatedclauses);
  }
  // free deserialized functional dependencies (and then the array)
  for (i = 0; i < nfunc_dependencies; i++) {
    pfree(func_dependencies[i]);
  }
  pfree(dependencies);
  pfree(func_dependencies);
  bms_free(clauses_attnums);
  pfree(typed(list_attnums, "i16"));
  pfree(unique_exprs);
  return s1;
}

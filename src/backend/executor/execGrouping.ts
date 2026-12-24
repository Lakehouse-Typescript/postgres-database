// execGrouping.c
//   executor utility routines for grouping, hashing, and aggregation
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/execGrouping.c
import { CreateTupleDescCopy } from '../access/common/tupdesc.ts';
import { ParallelWorkerNumber } from '../access/transam/parallel.ts';
import { ExecBuildGroupingEqual, ExecBuildHash32FromAttrs } from './execExpr.ts';
import { ExecStoreMinimalTuple, MakeSingleTupleTableSlot, TTSOpsMinimalTuple } from './execTuples.ts';
import { CreateStandaloneExprContext } from './execUtils.ts';
import { get_hash_memory_limit } from './nodeHash.ts';
import { get_op_hash_functions, get_opcode } from '../utils/cache/lsyscache.ts';
import { fmgr_info } from '../utils/fmgr/fmgr.ts';
import { MemoryContextReset } from '../utils/mmgr/mcxt.ts';
import { PG_UINT32_MAX, PG_UINT64_MAX } from '../../include/c.ts';
import { murmurhash32 } from '../../include/common/hashfn.inline.ts';
import { ExecEvalExpr, ExecQualAndReset, TupleHashEntrySize } from '../../include/executor/executor.inline.ts';
import { ExecCopySlotMinimalTuple } from '../../include/executor/tuptable.inline.ts';
import { FmgrInfo } from '../../include/fmgr.ts';
import { tuplehash_hash } from '../../include/lib/generated_types.ts';
import { TupleHashEntryData, TupleHashTableData } from '../../include/nodes/execnodes.ts';
import { pg_nextpower2_64 } from '../../include/port/pg_bitutils.inline.ts';
import { SIZE_MAX } from '../../include/system.ts';
import { MCXT_ALLOC_HUGE, MCXT_ALLOC_ZERO } from '../../include/utils/palloc.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { Arr, alignDown, allocObjs, fillAs, numbers } from '../../runtime/c.ts';
import { DatumGetUInt32 } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { GroupTable, MAX_DISTANCE, MAX_MOVE } from '../../runtime/groups.ts';
import { MemoryContextAllocExtended, pfree } from '../../runtime/memory.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { MinimalTupleData } from '../../include/access/htup_details.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { TupleTableSlot, TupleTableSlotOps } from '../../include/executor/tuptable.ts';
import type { tuplehash_iterator } from '../../include/lib/generated_types.ts';
import type { ExprContext, ExprState, PlanState } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';

export const SH_STATUS_IN_USE = 1;
export const SH_STATUS_EMPTY = 0;
export const SH_FILLFACTOR = 0.9;
export const SH_MAX_SIZE = 4294967296;
export const SH_MAX_FILLFACTOR = 0.98;
export const SH_GROW_MIN_FILLFACTOR = 0.1;

/** For error reports. */
const $c = 'execGrouping.c';

export function tuplehash_compute_size(newsize: bigint): bigint {
  let size: bigint = 0n;
  size = newsize > 2n ? newsize : 2n;
  size = pg_nextpower2_64(size);
  if (BigInt.asUintN(64, 24n * size) >= 9223372036854775807n) {
    throw elog(21, 'simplehash.h', 332, 'tuplehash_compute_size')("hash table too large");
  }
  return size;
}

export function tuplehash_update_parameters(tb: tuplehash_hash, newsize: bigint): void {
  const size: bigint = tuplehash_compute_size(newsize);
  tb.size = size;
  tb.sizemask = Number(BigInt.asUintN(32, BigInt.asUintN(64, size - 1n)));
  if (tb.size === 4294967296n) {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_MAX_FILLFACTOR) >>> 0;
  } else {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_FILLFACTOR) >>> 0;
  }
}

export function tuplehash_initial_bucket(tb: tuplehash_hash, hash: number): number {
  return (hash & tb.sizemask) >>> 0;
}

export function tuplehash_next(tb: tuplehash_hash, curelem: number, startelem: number): number {
  curelem = ((curelem + 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function tuplehash_prev(tb: tuplehash_hash, curelem: number, startelem: number): number {
  curelem = ((curelem - 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function tuplehash_distance(tb: tuplehash_hash, optimal: number, bucket: number): number {
  if (optimal <= bucket) {
    return (bucket - optimal) >>> 0;
  } else {
    return Number(BigInt.asUintN(32, BigInt.asUintN(64, BigInt.asUintN(64, tb.size + BigInt(bucket)) - BigInt(optimal))));
  }
}

export function tuplehash_entry_hash(tb: tuplehash_hash, entry: TupleHashEntryData): number {
  return entry.hash;
}

export function tuplehash_allocate(type: tuplehash_hash, size: number): any {
  return MemoryContextAllocExtended(type.ctx, size, MCXT_ALLOC_HUGE | MCXT_ALLOC_ZERO);
}

export function tuplehash_free(type: tuplehash_hash, pointer: any): void {
  pfree(pointer);
}

export function tuplehash_create(ctx: MemoryContextData, nelements: number, private_data: any): tuplehash_hash {
  let tb: tuplehash_hash = null;
  let size: bigint = 0n;
  tb = new tuplehash_hash();
  tb.ctx = ctx;
  tb.private_data = private_data;
  size = BigInt(Math.trunc(4294967296 < nelements / 0.9 ? 4294967296 : nelements / 0.9));
  size = tuplehash_compute_size(size);
  tb.data = new GroupTable(Number(size));
  tuplehash_update_parameters(tb, size);
  return tb;
}

export function tuplehash_destroy(tb: tuplehash_hash): void {
  pfree(tb);
}

export function tuplehash_reset(tb: tuplehash_hash): void {
  tb.data.clear();
  tb.members = 0;
}

export function tuplehash_grow(tb: tuplehash_hash, newsize: bigint): void {
  const old: GroupTable = tb.data;
  // round up size to the next power of 2, that's how bucketing works
  newsize = tuplehash_compute_size(newsize);
  tb.data = new GroupTable(Number(newsize));
  tuplehash_update_parameters(tb, newsize);
  tb.data.take(old);
}

export function tuplehash_insert_hash_internal(tb: tuplehash_hash, key: MinimalTupleData, hash: number, found: Arr<boolean>): TupleHashEntryData {
  for (;;) {
    // We do the grow check even if the key is actually present, to avoid doing
    // the check inside the loop.
    if (tb.members >= tb.grow_threshold) {
      if (tb.size === 4294967296n) {
        throw elog(21, 'simplehash.h', 635, 'tuplehash_insert_hash_internal')("hash table size exceeded");
      }
      // When optimizing, it can be very useful to print these out.
      tuplehash_grow(tb, tb.size * 2n);
    }
    const table: GroupTable = tb.data, { mask, used, hashes, entries } = table;
    let at = (hash & mask) >>> 0, distance = 0;
    for (;;) {
      if (used[at] === 0) {
        break;
      }
      const other = hashes[at];
      if (other === hash && TupleHashTableMatch(tb, entries[at].firstTuple, key) === 0) {
        found[0] = true;
        return entries[at];
      }
      // whoever is closer to where they belong makes room
      if (distance > ((at - (other & mask)) & mask) >>> 0) {
        let free = at, passed = 0;
        do {
          free = ((free + 1) & mask) >>> 0;
        } while (used[free] !== 0 && ++passed <= MAX_MOVE);
        if (passed > MAX_MOVE) {
          if (tb.members / (mask + 1) >= SH_GROW_MIN_FILLFACTOR) {
            tb.grow_threshold = 0;
            break;
          }
          while (used[free] !== 0) {
            free = ((free + 1) & mask) >>> 0;
          }
        }
        table.shift(at, free);
        break;
      }
      at = ((at + 1) & mask) >>> 0;
      // Upon a certain number of collisions grow, if the table isn't nearly empty
      if (++distance > MAX_DISTANCE && tb.members / (mask + 1) >= SH_GROW_MIN_FILLFACTOR) {
        tb.grow_threshold = 0;
        break;
      }
    }
    if (tb.grow_threshold === 0) {
      continue;
    }
    const entry = new TupleHashEntryData();
    entry.firstTuple = key;
    entry.hash = hash;
    entry.status = SH_STATUS_IN_USE;
    table.put(at, hash, entry);
    tb.members++;
    found[0] = false;
    return entry;
  }
}

export function tuplehash_insert(tb: tuplehash_hash, key: MinimalTupleData, found: Arr<boolean>): TupleHashEntryData {
  const hash: number = TupleHashTableHash_internal(tb, key);
  return tuplehash_insert_hash_internal(tb, key, hash, found);
}

export function tuplehash_insert_hash(tb: tuplehash_hash, key: MinimalTupleData, hash: number, found: Arr<boolean>): TupleHashEntryData {
  return tuplehash_insert_hash_internal(tb, key, hash, found);
}

export function tuplehash_lookup_hash_internal(tb: tuplehash_hash, key: MinimalTupleData, hash: number): TupleHashEntryData {
  const { mask, used, hashes, entries }: GroupTable = tb.data;
  for (let at = (hash & mask) >>> 0; used[at] !== 0; at = ((at + 1) & mask) >>> 0) {
    if (hashes[at] === hash && TupleHashTableMatch(tb, entries[at].firstTuple, key) === 0) {
      return entries[at];
    }
  }
  return null;
}

export function tuplehash_lookup(tb: tuplehash_hash, key: MinimalTupleData): TupleHashEntryData {
  const hash: number = TupleHashTableHash_internal(tb, key);
  return tuplehash_lookup_hash_internal(tb, key, hash);
}

export function tuplehash_lookup_hash(tb: tuplehash_hash, key: MinimalTupleData, hash: number): TupleHashEntryData {
  return tuplehash_lookup_hash_internal(tb, key, hash);
}

export function tuplehash_start_iterate(tb: tuplehash_hash, iter: tuplehash_iterator): void {
  // Search for the first empty element. As deletions during iterations are
  // supported, we want to start/end at an element that cannot be affected by
  // elements being shifted.
  iter.cur = tb.data.used.indexOf(0) >>> 0;
  iter.end = iter.cur;
  iter.done = false;
}

export function tuplehash_start_iterate_at(tb: tuplehash_hash, iter: tuplehash_iterator, at: number): void {
  iter.cur = (at & tb.sizemask) >>> 0;
  iter.end = iter.cur;
  iter.done = false;
}

export function tuplehash_iterate(tb: tuplehash_hash, iter: tuplehash_iterator): TupleHashEntryData {
  const { mask, used, entries }: GroupTable = tb.data;
  while (!iter.done) {
    const at = iter.cur;
    // next element in backward direction
    iter.cur = ((at - 1) & mask) >>> 0;
    if (iter.cur === (iter.end & mask) >>> 0) {
      iter.done = true;
    }
    if (used[at] !== 0) {
      return entries[at];
    }
  }
  return null;
}

export function tuplehash_estimate_space(nentries: number): number {
  let size: bigint = 0n;
  let space: bigint = 0n;
  nentries = nentries / SH_FILLFACTOR;
  if (nentries >= SH_MAX_SIZE) {
    return SIZE_MAX;
  }
  size = BigInt(Math.trunc(nentries));
  size = size > 2n ? size : 2n;
  size = pg_nextpower2_64(size);
  space = BigInt.asUintN(64, 24n * size);
  if (space >= 9223372036854775807n) {
    return SIZE_MAX;
  }
  return Number(space) + tuplehash_hash.$size;
}

// Define parameters for tuple hash table code generation. The interface is
// *also* declared in execnodes.h (to generate the types, which are externally
// visible).

// Utility routines for grouping tuples together

/**
 * execTuplesMatchPrepare
 *   Build expression that can be evaluated using ExecQual(), returning
 *   whether an ExprContext's inner/outer tuples are NOT DISTINCT
 */
export function execTuplesMatchPrepare(desc: TupleDescData, numCols: number, keyColIdx: Arr<AttrNumber>, eqOperators: Arr<Oid>, collations: Arr<Oid>, parent: PlanState): ExprState {
  let eqFunctions: Arr<Oid> = null;
  let i: number = 0;
  let expr: ExprState = null;
  if (numCols === 0) {
    return null;
  }
  eqFunctions = numbers(Uint32Array, numCols);
  // lookup equality functions
  for (i = 0; i < numCols; i++) {
    eqFunctions[i] = get_opcode(eqOperators[i]);
  }
  // build actual expression
  expr = ExecBuildGroupingEqual(desc, desc, null, null, numCols, keyColIdx, eqFunctions, collations, parent);
  return expr;
}

/**
 * execTuplesHashPrepare
 *   Look up the equality and hashing functions needed for a TupleHashTable.
 *
 * This is similar to execTuplesMatchPrepare, but we also need to find the
 * hash functions associated with the equality operators.  *eqFunctions and
 * *hashFunctions receive the palloc'd result arrays.
 *
 * Note: we expect that the given operators are not cross-type comparisons.
 */
export function execTuplesHashPrepare(numCols: number, eqOperators: Arr<Oid>, eqFuncOids: Arr<Arr<Oid>>, hashFunctions: Arr<FmgrInfo>): void {
  let i: number = 0;
  eqFuncOids[0] = numbers(Uint32Array, numCols);
  hashFunctions[0] = allocObjs(FmgrInfo, numCols);
  for (i = 0; i < numCols; i++) {
    const eq_opr: Oid = eqOperators[i];
    let eq_function: Oid = 0;
    const left_hash_function = [0];
    const right_hash_function = [0];
    eq_function = get_opcode(eq_opr);
    if (!get_op_hash_functions(eq_opr, left_hash_function, right_hash_function)) {
      throw elog(21, $c, 120, 'execTuplesHashPrepare')("could not find hash function for hash operator %u", eq_opr);
    }
    // We're not supporting cross-type cases here
    eqFuncOids[0][i] = eq_function;
    fmgr_info(right_hash_function[0], FmgrInfo.at(hashFunctions[0], i));
  }
}

//   Utility routines for all-in-memory hash tables
//
// These routines build hash tables for grouping tuples together (eg, for
// hash aggregation).  There is one entry for each not-distinct set of tuples
// presented.

/**
 * Construct an empty TupleHashTable
 *
 * parent: PlanState node that will own this hash table
 * inputDesc: tuple descriptor for input tuples
 * inputOps: slot ops for input tuples, or NULL if unknown or not fixed
 * numCols: number of columns to be compared (length of next 4 arrays)
 * keyColIdx: indexes of tuple columns to compare
 * eqfuncoids: OIDs of equality comparison functions to use
 * hashfunctions: FmgrInfos of datatype-specific hashing functions to use
 * collations: collations to use in comparisons
 * nelements: initial estimate of hashtable size
 * additionalsize: size of data that may be stored along with the hash entry
 * metacxt: memory context for long-lived data and the simplehash table
 * tuplescxt: memory context in which to store the hashed tuples themselves
 * tempcxt: short-lived context for evaluation hash and comparison functions
 * use_variable_hash_iv: if true, adjust hash IV per-parallel-worker
 *
 * The hashfunctions array may be made with execTuplesHashPrepare().  Note they
 * are not cross-type functions, but expect to see the table datatype(s)
 * on both sides.
 *
 * Note that the keyColIdx, hashfunctions, and collations arrays must be
 * allocated in storage that will live as long as the hashtable does.
 *
 * The metacxt and tuplescxt are separate because it's usually desirable for
 * tuplescxt to be a BumpContext to avoid memory wastage, while metacxt must
 * support pfree in case the simplehash table needs to be enlarged.  (We could
 * simplify the API of TupleHashTables by managing the tuplescxt internally.
 * But that would be disadvantageous to nodeAgg.c and nodeSubplan.c, which use
 * a single tuplescxt for multiple TupleHashTables that are reset together.)
 *
 * LookupTupleHashEntry, FindTupleHashEntry, and related functions may leak
 * memory in the tempcxt.  It is caller's responsibility to reset that context
 * reasonably often, typically once per tuple.  (We do it that way, rather
 * than managing an extra context within the hashtable, because in many cases
 * the caller can specify a tempcxt that it needs to reset per-tuple anyway.)
 *
 * We don't currently provide DestroyTupleHashTable functionality; the hash
 * table will be cleaned up at destruction of the metacxt.  (Some callers
 * bother to delete the tuplescxt explicitly, though it'd be sufficient to
 * ensure it's a child of the metacxt.)  There's not much point in working
 * harder than this so long as the expression-evaluation infrastructure
 * behaves similarly.
 */
export function BuildTupleHashTable(parent: PlanState, inputDesc: TupleDescData, inputOps: TupleTableSlotOps, numCols: number, keyColIdx: Arr<AttrNumber>, eqfuncoids: Arr<Oid>, hashfunctions: FmgrInfo, collations: Arr<Oid>, nelements: number, additionalsize: number, metacxt: MemoryContextData, tuplescxt: MemoryContextData, tempcxt: MemoryContextData, use_variable_hash_iv: boolean): TupleHashTableData {
  let hashtable: TupleHashTableData = null;
  let nbuckets: number = 0;
  let oldcontext: MemoryContextData = null;
  let hash_iv: number = 0;
  // tuplehash_create requires a uint32 element count, so we had better
  // clamp the given nelements to fit in that.  We'd also better do
  // something sane when faced with a zero or NaN estimate.  There are
  // various reasons why the planner might not be able to provide a good
  // estimate here; for example, recursive CTEs don't base their estimate on
  // anything reliable and can yield some rather large estimates.  Here we
  // cap nbuckets to hash_mem to help prevent insane memory allocations. The
  // hash table can still grow when the bucket count is insufficient. That
  // will make the query a little slower, but that's better than outright
  // failing due to OOM if we were to request an insane bucket count.
  // Queries being slightly slower with smaller work_mem values is also
  // aligned to user expectations.  We purposefully don't include the tuple
  // width in this calculation, as that would make the cap depend on planner
  // estimates for the tuple width, which could also be unreliable.
  if (Number.isNaN(nelements) || nelements <= 0) {
    nbuckets = 1;
  } else {
    let entrysize: number = 0;
    let hash_mem_limit: number = 0;
    if (nelements >= PG_UINT32_MAX) {
      nbuckets = PG_UINT32_MAX;
    } else {
      nbuckets = Math.trunc(nelements) >>> 0;
    }
    entrysize = TupleHashEntrySize() + additionalsize;
    hash_mem_limit = Math.trunc(get_hash_memory_limit() / entrysize);
    if (nbuckets > hash_mem_limit) {
      nbuckets = hash_mem_limit >>> 0;
    }
  }
  // tuplescxt must be separate, else ResetTupleHashTable breaks things
  // ensure additionalsize is maxalign'ed
  additionalsize = alignDown(additionalsize + 7, 8);
  oldcontext = MemoryContextSwitchTo(metacxt);
  hashtable = new TupleHashTableData();
  hashtable.numCols = numCols;
  hashtable.keyColIdx = keyColIdx;
  hashtable.tab_collations = collations;
  hashtable.tuplescxt = tuplescxt;
  hashtable.tempcxt = tempcxt;
  hashtable.additionalsize = additionalsize;
  hashtable.tableslot = null; // will be made on first lookup
  hashtable.inputslot = null;
  hashtable.in_hash_expr = null;
  hashtable.cur_eq_func = null;
  // If parallelism is in use, even if the leader backend is performing the
  // scan itself, we don't want to create the hashtable exactly the same way
  // in all workers. As hashtables are iterated over in keyspace-order,
  // doing so in all processes in the same way is likely to lead to
  // "unbalanced" hashtables when the table size initially is
  // underestimated.
  if (use_variable_hash_iv) {
    hash_iv = murmurhash32(ParallelWorkerNumber >>> 0);
  }
  hashtable.hashtab = tuplehash_create(metacxt, nbuckets, hashtable);
  // We copy the input tuple descriptor just for safety --- we assume all
  // input tuples will have equivalent descriptors.
  hashtable.tableslot = MakeSingleTupleTableSlot(CreateTupleDescCopy(inputDesc), TTSOpsMinimalTuple);
  // build hash ExprState for all columns
  hashtable.tab_hash_expr = ExecBuildHash32FromAttrs(inputDesc, inputOps, hashfunctions, collations, numCols, keyColIdx, parent, hash_iv);
  // build comparator for all columns
  hashtable.tab_eq_func = ExecBuildGroupingEqual(inputDesc, inputDesc, inputOps, TTSOpsMinimalTuple, numCols, keyColIdx, eqfuncoids, collations, parent);
  // While not pretty, it's ok to not shut down this context, but instead
  // rely on the containing memory context being reset, as
  // ExecBuildGroupingEqual() only builds a very simple expression calling
  // functions (i.e. nothing that'd employ RegisterExprContextCallback()).
  hashtable.exprcontext = CreateStandaloneExprContext();
  MemoryContextSwitchTo(oldcontext);
  return hashtable;
}

/**
 * Reset contents of the hashtable to be empty, preserving all the non-content
 * state.
 *
 * Note: in usages where several TupleHashTables share a tuplescxt, all must
 * be reset together, as the first one's reset call will destroy all their
 * data.  The additional reset calls for the rest will redundantly reset the
 * tuplescxt.  But because of mcxt.c's isReset flag, that's cheap enough that
 * we need not avoid it.
 */
export function ResetTupleHashTable(hashtable: TupleHashTableData): void {
  tuplehash_reset(hashtable.hashtab);
  MemoryContextReset(hashtable.tuplescxt);
}

/**
 * Estimate the amount of space needed for a TupleHashTable with nentries
 * entries, if the tuples have average data width tupleWidth and the caller
 * requires additionalsize extra space per entry.
 *
 * Return SIZE_MAX if it'd overflow size_t.
 *
 * nentries is "double" because this is meant for use by the planner,
 * which typically works with double rowcount estimates.  So we'd need to
 * clamp to integer somewhere and that might as well be here.  We do expect
 * the value not to be NaN or negative, else the result will be garbage.
 */
export function EstimateTupleHashTableSpace(nentries: number, tupleWidth: number, additionalsize: number): number {
  let sh_space: number = 0;
  let tuples_space: number = 0;
  // First estimate the space needed for the simplehash table
  sh_space = tuplehash_estimate_space(nentries);
  // Give up if that's already too big
  if (sh_space >= SIZE_MAX) {
    return sh_space;
  }
  // Compute space needed for hashed tuples with additional data.  nentries
  // must be somewhat sane, so it should be safe to compute this product.
  //
  // We assume that the hashed tuples will be kept in a BumpContext so that
  // there is not additional per-tuple overhead.
  //
  // (Note that this is only accurate if MEMORY_CONTEXT_CHECKING is off,
  // else bump.c will add a MemoryChunk header to each tuple.  However, it
  // seems undesirable for debug builds to make different planning choices
  // than production builds, so we assume the production behavior always.)
  tuples_space = nentries * (16 + alignDown(tupleWidth + 7, 8) + alignDown(additionalsize + 7, 8));
  // Check for size_t overflow.  This coding is trickier than it may appear,
  // because on 64-bit machines SIZE_MAX cannot be represented exactly as a
  // double.  We must cast it explicitly to suppress compiler warnings about
  // an inexact conversion, and we must trust that any double value that
  // compares strictly less than "(double) SIZE_MAX" will cast to a
  // representable size_t value.
  if (sh_space + tuples_space >= SIZE_MAX) {
    return SIZE_MAX;
  }
  // We don't bother estimating size of the miscellaneous overhead data
  return Math.trunc(sh_space + tuples_space);
}

/**
 * Find or create a hashtable entry for the tuple group containing the
 * given tuple.  The tuple must be the same type as the hashtable entries.
 *
 * If isnew is NULL, we do not create new entries; we return NULL if no
 * match is found.
 *
 * If hash is not NULL, we set it to the calculated hash value. This allows
 * callers access to the hash value even if no entry is returned.
 *
 * If isnew isn't NULL, then a new entry is created if no existing entry
 * matches.  On return, *isnew is true if the entry is newly created,
 * false if it existed already.  The additional data in the new entry has
 * been zeroed.
 */
export function LookupTupleHashEntry(hashtable: TupleHashTableData, slot: TupleTableSlot, isnew: Arr<boolean>, hash: Arr<number>): TupleHashEntryData {
  let entry: TupleHashEntryData = null;
  let oldContext: MemoryContextData = null;
  let local_hash: number = 0;
  // Need to run the hash functions in short-lived context
  oldContext = MemoryContextSwitchTo(hashtable.tempcxt);
  // set up data needed by hash and match functions
  hashtable.inputslot = slot;
  hashtable.in_hash_expr = hashtable.tab_hash_expr;
  hashtable.cur_eq_func = hashtable.tab_eq_func;
  local_hash = TupleHashTableHash_internal(hashtable.hashtab, null);
  entry = LookupTupleHashEntry_internal(hashtable, slot, isnew, local_hash);
  if (hash !== null) {
    hash[0] = local_hash;
  }
  MemoryContextSwitchTo(oldContext);
  return entry;
}

/** Compute the hash value for a tuple */
export function TupleHashTableHash(hashtable: TupleHashTableData, slot: TupleTableSlot): number {
  let oldContext: MemoryContextData = null;
  let hash: number = 0;
  hashtable.inputslot = slot;
  hashtable.in_hash_expr = hashtable.tab_hash_expr;
  // Need to run the hash functions in short-lived context
  oldContext = MemoryContextSwitchTo(hashtable.tempcxt);
  hash = TupleHashTableHash_internal(hashtable.hashtab, null);
  MemoryContextSwitchTo(oldContext);
  return hash;
}

/**
 * A variant of LookupTupleHashEntry for callers that have already computed
 * the hash value.
 */
export function LookupTupleHashEntryHash(hashtable: TupleHashTableData, slot: TupleTableSlot, isnew: Arr<boolean>, hash: number): TupleHashEntryData {
  let entry: TupleHashEntryData = null;
  let oldContext: MemoryContextData = null;
  // Need to run the hash functions in short-lived context
  oldContext = MemoryContextSwitchTo(hashtable.tempcxt);
  // set up data needed by hash and match functions
  hashtable.inputslot = slot;
  hashtable.in_hash_expr = hashtable.tab_hash_expr;
  hashtable.cur_eq_func = hashtable.tab_eq_func;
  entry = LookupTupleHashEntry_internal(hashtable, slot, isnew, hash);
  MemoryContextSwitchTo(oldContext);
  return entry;
}

/**
 * Search for a hashtable entry matching the given tuple.  No entry is
 * created if there's not a match.  This is similar to the non-creating
 * case of LookupTupleHashEntry, except that it supports cross-type
 * comparisons, in which the given tuple is not of the same type as the
 * table entries.  The caller must provide the hash ExprState to use for
 * the input tuple, as well as the equality ExprState, since these may be
 * different from the table's internal functions.
 */
export function FindTupleHashEntry(hashtable: TupleHashTableData, slot: TupleTableSlot, eqcomp: ExprState, hashexpr: ExprState): TupleHashEntryData {
  let entry: TupleHashEntryData = null;
  let oldContext: MemoryContextData = null;
  let key: MinimalTupleData = null;
  // Need to run the hash functions in short-lived context
  oldContext = MemoryContextSwitchTo(hashtable.tempcxt);
  // Set up data needed by hash and match functions
  hashtable.inputslot = slot;
  hashtable.in_hash_expr = hashexpr;
  hashtable.cur_eq_func = eqcomp;
  // Search the hash table
  key = null; // flag to reference inputslot
  entry = tuplehash_lookup(hashtable.hashtab, key);
  MemoryContextSwitchTo(oldContext);
  return entry;
}

/**
 * If tuple is NULL, use the input slot instead. This convention avoids the
 * need to materialize virtual input tuples unless they actually need to get
 * copied into the table.
 *
 * Also, the caller must select an appropriate memory context for running
 * the hash functions.
 */
export function TupleHashTableHash_internal(tb: tuplehash_hash, tuple: MinimalTupleData): number {
  const hashtable: TupleHashTableData = tb.private_data;
  let hashkey: number = 0;
  let slot: TupleTableSlot = null;
  const isnull = [false];
  if (tuple === null) {
    // Process the current input tuple for the table
    hashtable.exprcontext.ecxt_innertuple = hashtable.inputslot;
    hashkey = DatumGetUInt32(ExecEvalExpr(hashtable.in_hash_expr, hashtable.exprcontext, isnull));
  } else {
    // Process a tuple already stored in the table.
    //
    // (this case never actually occurs due to the way simplehash.h is
    // used, as the hash-value is stored in the entries)
    slot = hashtable.exprcontext.ecxt_innertuple = hashtable.tableslot;
    ExecStoreMinimalTuple(tuple, slot, false);
    hashkey = DatumGetUInt32(ExecEvalExpr(hashtable.tab_hash_expr, hashtable.exprcontext, isnull));
  }
  // The hashing done above, even with an initial value, doesn't tend to
  // result in good hash perturbation.  Running the value produced above
  // through murmurhash32 leads to near perfect hash perturbation.
  return murmurhash32(hashkey);
}

/**
 * Does the work of LookupTupleHashEntry and LookupTupleHashEntryHash. Useful
 * so that we can avoid switching the memory context multiple times for
 * LookupTupleHashEntry.
 *
 * NB: This function may or may not change the memory context. Caller is
 * expected to change it back.
 */
export function LookupTupleHashEntry_internal(hashtable: TupleHashTableData, slot: TupleTableSlot, isnew: Arr<boolean>, hash: number): TupleHashEntryData {
  let entry: TupleHashEntryData = null;
  const found = [false];
  let key: MinimalTupleData = null;
  key = null; // flag to reference inputslot
  if (isnew) {
    entry = tuplehash_insert_hash(hashtable.hashtab, key, hash, found);
    if (found[0]) {
      // found pre-existing entry
      isnew[0] = false;
    } else {
      // created new entry
      isnew[0] = true;
      MemoryContextSwitchTo(hashtable.tuplescxt);
      // Copy the first tuple into the tuples context, and request
      // additionalsize extra bytes before the allocation.
      //
      // The caller can get a pointer to the additional data with
      // TupleHashEntryGetAdditional(), and store arbitrary data there.
      // Placing both the tuple and additional data in the same
      // allocation avoids the need to store an extra pointer in
      // TupleHashEntryData or allocate an additional chunk.
      entry.firstTuple = ExecCopySlotMinimalTuple(slot);
      entry.additional = null;
    }
  } else {
    entry = tuplehash_lookup_hash(hashtable.hashtab, key, hash);
  }
  return entry;
}

/** See whether two tuples (presumably of the same hash value) match */
export function TupleHashTableMatch(tb: tuplehash_hash, tuple1: MinimalTupleData, tuple2: MinimalTupleData): number {
  let slot1: TupleTableSlot = null;
  let slot2: TupleTableSlot = null;
  const hashtable: TupleHashTableData = tb.private_data;
  const econtext: ExprContext = hashtable.exprcontext;
  // We assume that simplehash.h will only ever call us with the first
  // argument being an actual table entry, and the second argument being
  // LookupTupleHashEntry's dummy TupleHashEntryData.  The other direction
  // could be supported too, but is not currently required.
  slot1 = hashtable.tableslot;
  ExecStoreMinimalTuple(tuple1, slot1, false);
  slot2 = hashtable.inputslot;
  // For crosstype comparisons, the inputslot must be first
  econtext.ecxt_innertuple = slot2;
  econtext.ecxt_outertuple = slot1;
  return +!ExecQualAndReset(hashtable.cur_eq_func, econtext);
}

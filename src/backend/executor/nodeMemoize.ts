// nodeMemoize.c
//   Routines to handle caching of results from parameterized nodes
//
// Portions Copyright (c) 2021-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeMemoize.c
//
// Memoize nodes are intended to sit above parameterized nodes in the plan
// tree in order to cache results from them.  The intention here is that a
// repeat scan with a parameter value that has already been seen by the node
// can fetch tuples from the cache rather than having to re-scan the inner
// node all over again.  The query planner may choose to make use of one of
// these when it thinks rescans for previously seen values are likely enough
// to warrant adding the additional node.
//
// The method of cache we use is a hash table.  When the cache fills, we never
// spill tuples to disk, instead, we choose to evict the least recently used
// cache entry from the cache.  We remember the least recently used entry by
// always pushing new entries and entries we look for onto the tail of a
// doubly linked list.  This means that older items always bubble to the top
// of this LRU list.
//
// Sometimes our callers won't run their scans to completion. For example a
// semi-join only needs to run until it finds a matching tuple, and once it
// does, the join operator skips to the next outer tuple and does not execute
// the inner side again on that scan.  Because of this, we must keep track of
// when a cache entry is complete, and by default, we know it is when we run
// out of tuples to read during the scan.  However, there are cases where we
// can mark the cache entry as complete without exhausting the scan of all
// tuples.  One case is unique joins, where the join operator knows that there
// will only be at most one match for any given outer tuple.  In order to
// support such cases we allow the "singlerow" option to be set for the cache.
// This option marks the cache entry as complete after we read the first tuple
// from the subnode.
//
// It's possible when we're filling the cache for a given set of parameters
// that we're unable to free enough memory to store any more tuples.  If this
// happens then we'll have already evicted all other cache entries.  When
// caching another tuple would cause us to exceed our memory budget, we must
// free the entry that we're currently populating and move the state machine
// into MEMO_CACHE_BYPASS_MODE.  This means that we'll not attempt to cache
// any further tuples for this particular scan.  We don't have the memory for
// it.  The state machine will be reset again on the next rescan.  If the
// memory requirements to cache the next parameter's tuples are less
// demanding, then that may allow us to start putting useful entries back into
// the cache again.
//
//
// INTERFACE ROUTINES
//   ExecMemoize      - lookup cache, exec subplan when not found
//   ExecInitMemoize    - initialize node and subnodes
//   ExecEndMemoize    - shutdown node and subnodes
//   ExecReScanMemoize  - rescan the memoize node
//
//   ExecMemoizeEstimate    estimates DSM space needed for parallel plan
//   ExecMemoizeInitializeDSM initialize DSM for parallel plan
//   ExecMemoizeInitializeWorker attach to DSM info in parallel worker
//   ExecMemoizeRetrieveInstrumentation get instrumentation from worker
import { ParallelWorkerNumber } from '../access/transam/parallel.ts';
import { ExecReScan } from './execAmi.ts';
import { ExecBuildParamSetEqual, ExecInitExpr } from './execExpr.ts';
import { ExecEndNode, ExecInitNode } from './execProcnode.ts';
import { ExecInitResultTupleSlotTL, ExecStoreMinimalTuple, ExecStoreVirtualTuple, ExecTypeFromExprList, MakeSingleTupleTableSlot, TTSOpsMinimalTuple, TTSOpsVirtual } from './execTuples.ts';
import { ExecAssignExprContext, ExecCreateScanSlotFromOuterPlan } from './execUtils.ts';
import { get_hash_memory_limit } from './nodeHash.ts';
import { bms_nonempty_difference } from '../nodes/bitmapset.ts';
import { shm_toc_allocate, shm_toc_insert, shm_toc_lookup } from '../storage/ipc/shm_toc.ts';
import { datum_image_eq, datum_image_hash } from '../utils/adt/datum.ts';
import { get_op_hash_functions, get_opcode } from '../utils/cache/lsyscache.ts';
import { FunctionCall1Coll, fmgr_info } from '../utils/fmgr/fmgr.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset, add_size, mul_size } from '../utils/mmgr/mcxt.ts';
import { TupleDescCompactAttr } from '../../include/access/tupdesc.inline.ts';
import { murmurhash32 } from '../../include/common/hashfn.inline.ts';
import { ExecEvalExpr, ExecProcNode, ExecQual } from '../../include/executor/executor.inline.ts';
import { MemoizeInstrumentation, SharedMemoizeInfo } from '../../include/executor/instrument_node.ts';
import { ExecClearTuple, ExecCopySlot, ExecCopySlotMinimalTuple, slot_getallattrs } from '../../include/executor/tuptable.inline.ts';
import { FmgrInfo } from '../../include/fmgr.ts';
import { memoize_SH_IN_USE, memoize_hash } from '../../include/lib/generated_types.ts';
import { dlist_mutable_iter, dlist_node } from '../../include/lib/ilist.ts';
import { dlist_delete, dlist_init, dlist_move_tail, dlist_push_tail } from '../../include/lib/ilist.inline.ts';
import { MemoizeState } from '../../include/nodes/execnodes.ts';
import { T_MemoizeState } from '../../include/nodes/nodes.ts';
import { list_nth } from '../../include/nodes/pg_list.inline.ts';
import { pg_nextpower2_64, pg_rotate_left32 } from '../../include/port/pg_bitutils.inline.ts';
import { MCXT_ALLOC_HUGE, MCXT_ALLOC_ZERO } from '../../include/utils/palloc.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Layout, Struct, alignDown, allocObjs, containerOf, copyAs, elemAt, indexOf, makeNode, memcpy, memset, newArray, numbers, owned, samePtr, subArr, typed } from '../../runtime/c.ts';
import { DatumGetUInt32 } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { AllocSetContextCreateInternal, MemoryContextAllocExtended, pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { MinimalTupleData } from '../../include/access/htup_details.ts';
import type { ParallelContext, ParallelWorkerContext } from '../../include/access/parallel.ts';
import type { CompactAttribute } from '../../include/access/tupdesc.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, ExprContext, PlanState } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Memoize, Plan } from '../../include/nodes/plannodes.ts';
import type { Expr } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';

export const MEMO_CACHE_LOOKUP = 1;
export const MEMO_CACHE_FETCH_NEXT_TUPLE = 2;
export const MEMO_END_OF_SCAN = 5;
export const MEMO_CACHE_BYPASS_MODE = 4;
export const MEMO_FILLING_CACHE = 3;
export const SH_STATUS_IN_USE = 1;
export const SH_STATUS_EMPTY = 0;
export const SH_MAX_SIZE = 4294967296;
export const SH_MAX_FILLFACTOR = 0.98;
export const SH_FILLFACTOR = 0.9;
export const SH_GROW_MIN_FILLFACTOR = 0.1;

/** MemoizeTuple Stores an individually cached tuple */
export class MemoizeTuple extends Struct {
  /** Cached tuple */
  mintuple: MinimalTupleData = null;
  next: MemoizeTuple = null;
  $copy(s: any): void { this.mintuple = s.mintuple; this.next = s.next; }
  $clear(): void { this.mintuple = null; this.next = null; }
  static at(p: MemoizeTuple, i: number): MemoizeTuple { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["mintuple", 0, "ptr", 0], ["next", 8, "ptr", 0]];
}

/**
 * MemoizeKey
 * The hash table key for cached entries plus the LRU list link
 */
export class MemoizeKey extends Struct {
  params: MinimalTupleData = null;
  /** Pointer to next/prev key in LRU list */
  lru_node: dlist_node = owned(new dlist_node(), this);
  $copy(s: any): void { this.params = s.params; this.lru_node.$set(s.lru_node); }
  $clear(): void { this.params = null; this.lru_node.$zero(); }
  static at(p: MemoizeKey, i: number): MemoizeKey { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["params", 0, "ptr", 0], ["lru_node", 8, "obj", 0, () => dlist_node]];
}

/**
 * MemoizeEntry
 *   The data struct that the cache hash table stores
 */
export class MemoizeEntry extends Struct {
  /** Hash key for hash table lookups */
  key: MemoizeKey = null;
  tuplehead: MemoizeTuple = null;
  /** Hash value (cached) */
  hash: number = 0;
  /** Hash status */
  status: number = 0;
  /** Did we read the outer plan to completion? */
  complete: boolean = false;
  $copy(s: any): void { this.key = s.key; this.tuplehead = s.tuplehead; this.hash = s.hash; this.status = s.status; this.complete = s.complete; }
  $clear(): void { this.key = null; this.tuplehead = null; this.hash = 0; this.status = 0; this.complete = false; }
  static at(p: MemoizeEntry, i: number): MemoizeEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["key", 0, "ptr", 0], ["tuplehead", 8, "ptr", 0], ["hash", 16, "u32", 0], ["status", 20, "i8", 0], ["complete", 21, "bool", 0]];
}

/** For error reports. */
const $c = 'nodeMemoize.c';

export function memoize_compute_size(newsize: bigint): bigint {
  let size: bigint = 0n;
  size = newsize > 2n ? newsize : 2n;
  size = pg_nextpower2_64(size);
  if (BigInt.asUintN(64, 24n * size) >= 9223372036854775807n) {
    throw elog(21, 'simplehash.h', 332, 'memoize_compute_size')("hash table too large");
  }
  return size;
}

export function memoize_update_parameters(tb: memoize_hash, newsize: bigint): void {
  const size: bigint = memoize_compute_size(newsize);
  tb.size = size;
  tb.sizemask = Number(BigInt.asUintN(32, BigInt.asUintN(64, size - 1n)));
  if (tb.size === 4294967296n) {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_MAX_FILLFACTOR) >>> 0;
  } else {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_FILLFACTOR) >>> 0;
  }
}

export function memoize_initial_bucket(tb: memoize_hash, hash: number): number {
  return (hash & tb.sizemask) >>> 0;
}

export function memoize_next(tb: memoize_hash, curelem: number, startelem: number): number {
  curelem = ((curelem + 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function memoize_prev(tb: memoize_hash, curelem: number, startelem: number): number {
  curelem = ((curelem - 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function memoize_distance(tb: memoize_hash, optimal: number, bucket: number): number {
  if (optimal <= bucket) {
    return (bucket - optimal) >>> 0;
  } else {
    return Number(BigInt.asUintN(32, BigInt.asUintN(64, BigInt.asUintN(64, tb.size + BigInt(bucket)) - BigInt(optimal))));
  }
}

export function memoize_entry_hash(tb: memoize_hash, entry: MemoizeEntry): number {
  return entry.hash;
}

export function memoize_allocate(type: memoize_hash, size: number): any {
  return MemoryContextAllocExtended(type.ctx, size, MCXT_ALLOC_HUGE | MCXT_ALLOC_ZERO);
}

export function memoize_free(type: memoize_hash, pointer: any): void {
  pfree(pointer);
}

export function memoize_create(ctx: MemoryContextData, nelements: number, private_data: any): memoize_hash {
  let tb: memoize_hash = null;
  let size: bigint = 0n;
  tb = new memoize_hash();
  tb.ctx = ctx;
  tb.private_data = private_data;
  size = BigInt(Math.trunc(4294967296 < nelements / 0.9 ? 4294967296 : nelements / 0.9));
  size = memoize_compute_size(size);
  tb.data = allocObjs(MemoizeEntry, Number(size));
  memoize_update_parameters(tb, size);
  return tb;
}

export function memoize_grow(tb: memoize_hash, newsize: bigint): void {
  const oldsize: bigint = tb.size;
  const olddata: MemoizeEntry = tb.data;
  let newdata: MemoizeEntry = null;
  let i: number = 0;
  let startelem: number = 0;
  let copyelem: number = 0;
  newsize = memoize_compute_size(newsize);
  tb.data = allocObjs(MemoizeEntry, Number(newsize));
  memoize_update_parameters(tb, newsize);
  newdata = tb.data;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: MemoizeEntry = MemoizeEntry.at(olddata, i);
    let hash: number = 0;
    let optimal: number = 0;
    if (oldentry.status !== SH_STATUS_IN_USE) {
      startelem = i;
      break;
    }
    hash = memoize_entry_hash(tb, oldentry);
    optimal = memoize_initial_bucket(tb, hash);
    if (optimal === i) {
      startelem = i;
      break;
    }
  }
  copyelem = startelem;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: MemoizeEntry = MemoizeEntry.at(olddata, copyelem);
    if (oldentry.status === SH_STATUS_IN_USE) {
      let hash: number = 0;
      let startelem2: number = 0;
      let curelem: number = 0;
      let newentry: MemoizeEntry = null;
      hash = memoize_entry_hash(tb, oldentry);
      startelem2 = memoize_initial_bucket(tb, hash);
      curelem = startelem2;
      while (true) {
        newentry = MemoizeEntry.at(newdata, curelem);
        if (newentry.status === SH_STATUS_EMPTY) {
          break;
        }
        curelem = memoize_next(tb, curelem, startelem2);
      }
      newentry.$set(oldentry);
    }
    copyelem = (copyelem + 1) >>> 0;
    if (BigInt(copyelem) >= oldsize) {
      copyelem = 0;
    }
  }
  memoize_free(tb, olddata);
}

export function memoize_insert_hash_internal(tb: memoize_hash, key: MemoizeKey, hash: number, found: Arr<boolean>): MemoizeEntry {
  let startelem: number = 0;
  let curelem: number = 0;
  let data: MemoizeEntry = null;
  let insertdist: number = 0;
  restart$again: for (;;) {
    insertdist = 0;
    if (tb.members >= tb.grow_threshold) {
      if (tb.size === 4294967296n) {
        throw elog(21, 'simplehash.h', 635, 'memoize_insert_hash_internal')("hash table size exceeded");
      }
      memoize_grow(tb, BigInt.asUintN(64, tb.size * 2n));
    }
    data = tb.data;
    startelem = memoize_initial_bucket(tb, hash);
    curelem = startelem;
    while (true) {
      let curdist: number = 0;
      let curhash: number = 0;
      let curoptimal: number = 0;
      const entry: MemoizeEntry = MemoizeEntry.at(data, curelem);
      if (entry.status === SH_STATUS_EMPTY) {
        tb.members = (tb.members + 1) >>> 0;
        entry.key = key;
        entry.hash = hash;
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      if (hash === entry.hash && MemoizeHash_equal(tb, entry.key, key)) {
        found[0] = true;
        return entry;
      }
      curhash = memoize_entry_hash(tb, entry);
      curoptimal = memoize_initial_bucket(tb, curhash);
      curdist = memoize_distance(tb, curoptimal, curelem);
      if (insertdist > curdist) {
        let lastentry: MemoizeEntry = entry;
        let emptyelem: number = curelem;
        let moveelem: number = 0;
        let emptydist: number = 0;
        while (true) {
          let emptyentry: MemoizeEntry = null;
          emptyelem = memoize_next(tb, emptyelem, startelem);
          emptyentry = MemoizeEntry.at(data, emptyelem);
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
          let moveentry: MemoizeEntry = null;
          moveelem = memoize_prev(tb, moveelem, startelem);
          moveentry = MemoizeEntry.at(data, moveelem);
          lastentry.$set(moveentry);
          lastentry = moveentry;
        }
        tb.members = (tb.members + 1) >>> 0;
        entry.key = key;
        entry.hash = hash;
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      curelem = memoize_next(tb, curelem, startelem);
      insertdist = (insertdist + 1) >>> 0;
      if (insertdist > 25 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
        tb.grow_threshold = 0;
        continue restart$again;
      }
    }
    break;
  }
}

export function memoize_insert(tb: memoize_hash, key: MemoizeKey, found: Arr<boolean>): MemoizeEntry {
  const hash: number = MemoizeHash_hash(tb, key);
  return memoize_insert_hash_internal(tb, key, hash, found);
}

export function memoize_lookup_hash_internal(tb: memoize_hash, key: MemoizeKey, hash: number): MemoizeEntry {
  const startelem: number = memoize_initial_bucket(tb, hash);
  let curelem: number = startelem;
  while (true) {
    const entry: MemoizeEntry = MemoizeEntry.at(tb.data, curelem);
    if (entry.status === SH_STATUS_EMPTY) {
      return null;
    }
    if (hash === entry.hash && MemoizeHash_equal(tb, entry.key, key)) {
      return entry;
    }
    curelem = memoize_next(tb, curelem, startelem);
  }
}

export function memoize_lookup(tb: memoize_hash, key: MemoizeKey): MemoizeEntry {
  const hash: number = MemoizeHash_hash(tb, key);
  return memoize_lookup_hash_internal(tb, key, hash);
}

export function memoize_delete_item(tb: memoize_hash, entry: MemoizeEntry): void {
  let lastentry: MemoizeEntry = entry;
  const hash: number = memoize_entry_hash(tb, entry);
  const startelem: number = memoize_initial_bucket(tb, hash);
  let curelem: number = 0;
  curelem = indexOf(entry) - indexOf(tb.data) >>> 0;
  tb.members = (tb.members - 1) >>> 0;
  while (true) {
    let curentry: MemoizeEntry = null;
    let curhash: number = 0;
    let curoptimal: number = 0;
    curelem = memoize_next(tb, curelem, startelem);
    curentry = MemoizeEntry.at(tb.data, curelem);
    if (curentry.status !== SH_STATUS_IN_USE) {
      lastentry.status = SH_STATUS_EMPTY;
      break;
    }
    curhash = memoize_entry_hash(tb, curentry);
    curoptimal = memoize_initial_bucket(tb, curhash);
    if (curoptimal === curelem) {
      lastentry.status = SH_STATUS_EMPTY;
      break;
    }
    lastentry.$set(curentry);
    lastentry = curentry;
  }
}

// States of the ExecMemoize state machine

// Attempt to perform a cache lookup

// Get another tuple from the cache

// Read outer node to fill cache

// Bypass mode.  Just read from our
// subplan without caching anything

// Ready for rescan

// Helper macros for memory accounting

// MemoizeTuple Stores an individually cached tuple

// Cached tuple

// The next tuple with the same parameter
// values or NULL if it's the last one

// MemoizeKey
// The hash table key for cached entries plus the LRU list link

// Pointer to next/prev key in LRU list

// MemoizeEntry
//   The data struct that the cache hash table stores

// Hash key for hash table lookups

// Pointer to the first tuple or NULL if no
// tuples are cached for this entry

// Hash value (cached)

// Hash status

// Did we read the outer plan to completion?

/**
 * MemoizeHash_hash
 *   Hash function for simplehash hashtable.  'key' is unused here as we
 *   require that all table lookups first populate the MemoizeState's
 *   probeslot with the key values to be looked up.
 */
export function MemoizeHash_hash(tb: memoize_hash, key: MemoizeKey): number {
  const mstate: MemoizeState = tb.private_data;
  const econtext: ExprContext = mstate.ps_ExprContext;
  let oldcontext: MemoryContextData = null;
  const pslot: TupleTableSlot = mstate.probeslot;
  let hashkey: number = 0;
  const numkeys: number = mstate.nkeys;
  oldcontext = MemoryContextSwitchTo(econtext.ecxt_per_tuple_memory);
  if (mstate.binary_mode) {
    for (let i: number = 0; i < numkeys; i++) {
      // combine successive hashkeys by rotating
      hashkey = pg_rotate_left32(hashkey, 1);
      if (!pslot.tts_isnull[i]) { // treat nulls as having hash key 0
        let attr: CompactAttribute = null;
        let hkey: number = 0;
        attr = TupleDescCompactAttr(pslot.tts_tupleDescriptor, i);
        hkey = datum_image_hash(pslot.tts_values[i], attr.attbyval, attr.attlen);
        hashkey = (hashkey ^ hkey) >>> 0;
      }
    }
  } else {
    const hashfunctions: FmgrInfo = mstate.hashfunctions;
    const collations: Arr<Oid> = mstate.collations;
    for (let i: number = 0; i < numkeys; i++) {
      // combine successive hashkeys by rotating
      hashkey = pg_rotate_left32(hashkey, 1);
      if (!pslot.tts_isnull[i]) { // treat nulls as having hash key 0
        let hkey: number = 0;
        hkey = DatumGetUInt32(FunctionCall1Coll(FmgrInfo.at(hashfunctions, i), collations[i], pslot.tts_values[i]));
        hashkey = (hashkey ^ hkey) >>> 0;
      }
    }
  }
  MemoryContextSwitchTo(oldcontext);
  return murmurhash32(hashkey);
}

/**
 * MemoizeHash_equal
 *   Equality function for confirming hash value matches during a hash
 *   table lookup.  'key2' is never used.  Instead the MemoizeState's
 *   probeslot is always populated with details of what's being looked up.
 */
export function MemoizeHash_equal(tb: memoize_hash, key1: MemoizeKey, key2: MemoizeKey): boolean {
  const mstate: MemoizeState = tb.private_data;
  const econtext: ExprContext = mstate.ps_ExprContext;
  const tslot: TupleTableSlot = mstate.tableslot;
  const pslot: TupleTableSlot = mstate.probeslot;
  // probeslot should have already been prepared by prepare_probe_slot()
  ExecStoreMinimalTuple(key1.params, tslot, false);
  if (mstate.binary_mode) {
    let oldcontext: MemoryContextData = null;
    const numkeys: number = mstate.nkeys;
    let match: boolean = true;
    oldcontext = MemoryContextSwitchTo(econtext.ecxt_per_tuple_memory);
    slot_getallattrs(tslot);
    slot_getallattrs(pslot);
    for (let i: number = 0; i < numkeys; i++) {
      let attr: CompactAttribute = null;
      if (tslot.tts_isnull[i] !== pslot.tts_isnull[i]) {
        match = false;
        break;
      }
      // both NULL? they're equal
      if (tslot.tts_isnull[i]) {
        continue;
      }
      // perform binary comparison on the two datums
      attr = TupleDescCompactAttr(tslot.tts_tupleDescriptor, i);
      if (!datum_image_eq(tslot.tts_values[i], pslot.tts_values[i], attr.attbyval, attr.attlen)) {
        match = false;
        break;
      }
    }
    MemoryContextSwitchTo(oldcontext);
    return match;
  } else {
    econtext.ecxt_innertuple = tslot;
    econtext.ecxt_outertuple = pslot;
    return ExecQual(mstate.cache_eq_expr, econtext);
  }
}

/**
 * Initialize the hash table to empty.  The MemoizeState's hashtable field
 * must point to NULL.
 */
export function build_hash_table(mstate: MemoizeState, size: number): void {
  // Make a guess at a good size when we're not given a valid size.
  if (size === 0) {
    size = 1024;
  }
  // memoize_create will convert the size to a power of 2
  mstate.hashtable = memoize_create(mstate.tableContext, size, mstate);
}

/**
 * prepare_probe_slot
 *   Populate mstate's probeslot with the values from the tuple stored
 *   in 'key'.  If 'key' is NULL, then perform the population by evaluating
 *   mstate's param_exprs.
 */
export function prepare_probe_slot(mstate: MemoizeState, key: MemoizeKey): void {
  const pslot: TupleTableSlot = mstate.probeslot;
  const tslot: TupleTableSlot = mstate.tableslot;
  const numKeys: number = mstate.nkeys;
  ExecClearTuple(pslot);
  if (key === null) {
    const econtext: ExprContext = mstate.ps_ExprContext;
    let oldcontext: MemoryContextData = null;
    oldcontext = MemoryContextSwitchTo(econtext.ecxt_per_tuple_memory);
    // Set the probeslot's values based on the current parameter values
    for (let i: number = 0; i < numKeys; i++) {
      pslot.tts_values[i] = ExecEvalExpr(mstate.param_exprs[i], econtext, subArr(pslot.tts_isnull, i));
    }
    MemoryContextSwitchTo(oldcontext);
  } else {
    // Process the key's MinimalTuple and store the values in probeslot
    ExecStoreMinimalTuple(key.params, tslot, false);
    slot_getallattrs(tslot);
    copyAs(pslot.tts_values, "datum", tslot.tts_values, "datum", 8 * numKeys);
    copyAs(pslot.tts_isnull, "bool", tslot.tts_isnull, "bool", 1 * numKeys);
  }
  ExecStoreVirtualTuple(pslot);
}

/**
 * entry_purge_tuples
 *   Remove all tuples from the cache entry pointed to by 'entry'.  This
 *   leaves an empty cache entry.  Also, update the memory accounting to
 *   reflect the removal of the tuples.
 */
export function entry_purge_tuples(mstate: MemoizeState, entry: MemoizeEntry): void {
  let tuple: MemoizeTuple = entry.tuplehead;
  let freed_mem: bigint = 0n;
  while (tuple !== null) {
    const next: MemoizeTuple = tuple.next;
    freed_mem = BigInt.asUintN(64, freed_mem + BigInt(MemoizeTuple.$size + tuple.mintuple.t_len));
    // Free memory used for this tuple
    pfree(tuple.mintuple);
    pfree(tuple);
    tuple = next;
  }
  entry.complete = false;
  entry.tuplehead = null;
  // Update the memory accounting
  mstate.mem_used = BigInt.asUintN(64, mstate.mem_used - freed_mem);
}

/**
 * remove_cache_entry
 *   Remove 'entry' from the cache and free memory used by it.
 */
export function remove_cache_entry(mstate: MemoizeState, entry: MemoizeEntry): void {
  const key: MemoizeKey = entry.key;
  dlist_delete(entry.key.lru_node);
  // Remove all of the tuples from this entry
  entry_purge_tuples(mstate, entry);
  // Update memory accounting. entry_purge_tuples should have already
  // subtracted the memory used for each cached tuple.  Here we just update
  // the amount used by the entry itself.
  mstate.mem_used = BigInt.asUintN(64, mstate.mem_used - BigInt(48 + entry.key.params.t_len));
  // Remove the entry from the cache
  memoize_delete_item(mstate.hashtable, entry);
  pfree(key.params);
  pfree(key);
}

/**
 * cache_purge_all
 *   Remove all items from the cache
 */
export function cache_purge_all(mstate: MemoizeState): void {
  let evictions: bigint = 0n;
  if (mstate.hashtable !== null) {
    evictions = BigInt(mstate.hashtable.members);
  }
  // Likely the most efficient way to remove all items is to just reset the
  // memory context for the cache and then rebuild a fresh hash table.  This
  // saves having to remove each item one by one and pfree each cached tuple
  MemoryContextReset(mstate.tableContext);
  // NULLify so we recreate the table on the next call
  mstate.hashtable = null;
  // reset the LRU list
  dlist_init(mstate.lru_list);
  mstate.last_tuple = null;
  mstate.entry = null;
  mstate.mem_used = 0n;
  // XXX should we add something new to track these purges?
  mstate.stats.cache_evictions = BigInt.asUintN(64, mstate.stats.cache_evictions + evictions); // Update Stats
}

/**
 * cache_reduce_memory
 *   Evict older and less recently used items from the cache in order to
 *   reduce the memory consumption back to something below the
 *   MemoizeState's mem_limit.
 *
 * 'specialkey', if not NULL, causes the function to return false if the entry
 * which the key belongs to is removed from the cache.
 */
export function cache_reduce_memory(mstate: MemoizeState, specialkey: MemoizeKey): boolean {
  let specialkey_intact: boolean = true; // for now
  let evictions: bigint = 0n;
  // Update peak memory usage
  if (mstate.mem_used > mstate.stats.mem_peak) {
    mstate.stats.mem_peak = mstate.mem_used;
  }
  // We expect only to be called when we've gone over budget on memory
  const iter = new dlist_mutable_iter();
  // Start the eviction process starting at the head of the LRU list.
  for (iter.end = mstate.lru_list, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    const key: MemoizeKey = containerOf(iter.cur, MemoizeKey, 8);
    let entry: MemoizeEntry = null;
    // Populate the hash probe slot in preparation for looking up this LRU
    // entry.
    prepare_probe_slot(mstate, key);
    // Ideally the LRU list pointers would be stored in the entry itself
    // rather than in the key.  Unfortunately, we can't do that as the
    // simplehash.h code may resize the table and allocate new memory for
    // entries which would result in those pointers pointing to the old
    // buckets.  However, it's fine to use the key to store this as that's
    // only referenced by a pointer in the entry, which of course follows
    // the entry whenever the hash table is resized.  Since we only have a
    // pointer to the key here, we must perform a hash table lookup to
    // find the entry that the key belongs to.
    entry = memoize_lookup(mstate.hashtable, null);
    // Sanity check that we found the entry belonging to the LRU list
    // item.  A misbehaving hash or equality function could cause the
    // entry not to be found or the wrong entry to be found.
    if (entry === null || entry.key !== key) {
      throw elog(21, $c, 485, 'cache_reduce_memory')("could not find memoization table entry");
    }
    // If we're being called to free memory while the cache is being
    // populated with new tuples, then we'd better take some care as we
    // could end up freeing the entry which 'specialkey' belongs to.
    // Generally callers will pass 'specialkey' as the key for the cache
    // entry which is currently being populated, so we must set
    // 'specialkey_intact' to false to inform the caller the specialkey
    // entry has been removed.
    if (key === specialkey) {
      specialkey_intact = false;
    }
    // Finally remove the entry.  This will remove from the LRU list too.
    remove_cache_entry(mstate, entry);
    evictions++;
    // Exit if we've freed enough memory
    if (mstate.mem_used <= mstate.mem_limit) {
      break;
    }
  }
  mstate.stats.cache_evictions = BigInt.asUintN(64, mstate.stats.cache_evictions + evictions); // Update Stats
  return specialkey_intact;
}

/**
 * cache_lookup
 *   Perform a lookup to see if we've already cached tuples based on the
 *   scan's current parameters.  If we find an existing entry we move it to
 *   the end of the LRU list, set *found to true then return it.  If we
 *   don't find an entry then we create a new one and add it to the end of
 *   the LRU list.  We also update cache memory accounting and remove older
 *   entries if we go over the memory budget.  If we managed to free enough
 *   memory we return the new entry, else we return NULL.
 *
 * Callers can assume we'll never return NULL when *found is true.
 */
export function cache_lookup(mstate: MemoizeState, found: Arr<boolean>): MemoizeEntry {
  let key: MemoizeKey = null;
  let entry: MemoizeEntry = null;
  let oldcontext: MemoryContextData = null;
  // prepare the probe slot with the current scan parameters
  prepare_probe_slot(mstate, null);
  // Add the new entry to the cache.  No need to pass a valid key since the
  // hash function uses mstate's probeslot, which we populated above.
  entry = memoize_insert(mstate.hashtable, null, found);
  if (found[0]) {
    // Move existing entry to the tail of the LRU list to mark it as the
    // most recently used item.
    dlist_move_tail(mstate.lru_list, entry.key.lru_node);
    return entry;
  }
  oldcontext = MemoryContextSwitchTo(mstate.tableContext);
  // Allocate a new key
  entry.key = key = new MemoizeKey();
  key.params = ExecCopySlotMinimalTuple(mstate.probeslot);
  // Update the total cache memory utilization
  mstate.mem_used = BigInt.asUintN(64, mstate.mem_used + BigInt(48 + entry.key.params.t_len));
  // Initialize this entry
  entry.complete = false;
  entry.tuplehead = null;
  // Since this is the most recently used entry, push this entry onto the
  // end of the LRU list.
  dlist_push_tail(mstate.lru_list, entry.key.lru_node);
  mstate.last_tuple = null;
  MemoryContextSwitchTo(oldcontext);
  // If we've gone over our memory budget, then we'll free up some space in
  // the cache.
  if (mstate.mem_used > mstate.mem_limit) {
    // Try to free up some memory.  It's highly unlikely that we'll fail
    // to do so here since the entry we've just added is yet to contain
    // any tuples and we're able to remove any other entry to reduce the
    // memory consumption.
    if (!cache_reduce_memory(mstate, key)) {
      return null;
    }
    // The process of removing entries from the cache may have caused the
    // code in simplehash.h to shuffle elements to earlier buckets in the
    // hash table.  If it has, we'll need to find the entry again by
    // performing a lookup.  Fortunately, we can detect if this has
    // happened by seeing if the entry is still in use and that the key
    // pointer matches our expected key.
    if (entry.status !== memoize_SH_IN_USE || entry.key !== key) {
      // We need to repopulate the probeslot as lookups performed during
      // the cache evictions above will have stored some other key.
      prepare_probe_slot(mstate, key);
      // Re-find the newly added entry
      entry = memoize_lookup(mstate.hashtable, null);
    }
  }
  return entry;
}

/**
 * cache_store_tuple
 *   Add the tuple stored in 'slot' to the mstate's current cache entry.
 *   The cache entry must have already been made with cache_lookup().
 *   mstate's last_tuple field must point to the tail of mstate->entry's
 *   list of tuples.
 */
export function cache_store_tuple(mstate: MemoizeState, slot: TupleTableSlot): boolean {
  let tuple: MemoizeTuple = null;
  let entry: MemoizeEntry = mstate.entry;
  let oldcontext: MemoryContextData = null;
  oldcontext = MemoryContextSwitchTo(mstate.tableContext);
  tuple = new MemoizeTuple();
  tuple.mintuple = ExecCopySlotMinimalTuple(slot);
  tuple.next = null;
  // Account for the memory we just consumed
  mstate.mem_used = BigInt.asUintN(64, mstate.mem_used + BigInt(MemoizeTuple.$size + tuple.mintuple.t_len));
  if (entry.tuplehead === null) {
    // This is the first tuple for this entry, so just point the list head
    // to it.
    entry.tuplehead = tuple;
  } else {
    // push this tuple onto the tail of the list
    mstate.last_tuple.next = tuple;
  }
  mstate.last_tuple = tuple;
  MemoryContextSwitchTo(oldcontext);
  // If we've gone over our memory budget then free up some space in the
  // cache.
  if (mstate.mem_used > mstate.mem_limit) {
    const key: MemoizeKey = entry.key;
    if (!cache_reduce_memory(mstate, key)) {
      return false;
    }
    // The process of removing entries from the cache may have caused the
    // code in simplehash.h to shuffle elements to earlier buckets in the
    // hash table.  If it has, we'll need to find the entry again by
    // performing a lookup.  Fortunately, we can detect if this has
    // happened by seeing if the entry is still in use and that the key
    // pointer matches our expected key.
    if (entry.status !== memoize_SH_IN_USE || entry.key !== key) {
      // We need to repopulate the probeslot as lookups performed during
      // the cache evictions above will have stored some other key.
      prepare_probe_slot(mstate, key);
      // Re-find the entry
      mstate.entry = entry = memoize_lookup(mstate.hashtable, null);
    }
  }
  return true;
}

export function ExecMemoize(pstate: PlanState): TupleTableSlot {
  const node: MemoizeState = pstate as any as MemoizeState;
  const econtext: ExprContext = node.ps_ExprContext;
  let outerNode: PlanState = null;
  let slot: TupleTableSlot = null;
  CHECK_FOR_INTERRUPTS();
  // Reset per-tuple memory context to free any expression evaluation
  // storage allocated in the previous tuple cycle.
  MemoryContextReset(econtext.ecxt_per_tuple_memory);
  switch (node.mstatus) {
    case MEMO_CACHE_LOOKUP:
      {
        let entry: MemoizeEntry = null;
        let outerslot: TupleTableSlot = null;
        const found = [false];
        // first call? we'll need a hash table.
        if (node.hashtable === null) {
          build_hash_table(node, (pstate.plan as any as Memoize).est_entries);
        }
        // We're only ever in this state for the first call of the
        // scan.  Here we have a look to see if we've already seen the
        // current parameters before and if we have already cached a
        // complete set of records that the outer plan will return for
        // these parameters.
        //
        // When we find a valid cache entry, we'll return the first
        // tuple from it. If not found, we'll create a cache entry and
        // then try to fetch a tuple from the outer scan.  If we find
        // one there, we'll try to cache it.
        // see if we've got anything cached for the current parameters
        entry = cache_lookup(node, found);
        if (found[0] && entry.complete) {
          node.stats.cache_hits = BigInt.asUintN(64, node.stats.cache_hits + 1n); // stats update
          // Set last_tuple and entry so that the state
          // MEMO_CACHE_FETCH_NEXT_TUPLE can easily find the next
          // tuple for these parameters.
          node.last_tuple = entry.tuplehead;
          node.entry = entry;
          // Fetch the first cached tuple, if there is one
          if (entry.tuplehead) {
            node.mstatus = MEMO_CACHE_FETCH_NEXT_TUPLE;
            slot = node.ps_ResultTupleSlot;
            ExecStoreMinimalTuple(entry.tuplehead.mintuple, slot, false);
            return slot;
          }
          // The cache entry is void of any tuples.
          node.mstatus = MEMO_END_OF_SCAN;
          return null;
        }
        // Handle cache miss
        node.stats.cache_misses = BigInt.asUintN(64, node.stats.cache_misses + 1n); // stats update
        if (found[0]) {
          // A cache entry was found, but the scan for that entry
          // did not run to completion.  We'll just remove all
          // tuples and start again.  It might be tempting to
          // continue where we left off, but there's no guarantee
          // the outer node will produce the tuples in the same
          // order as it did last time.
          entry_purge_tuples(node, entry);
        }
        // Scan the outer node for a tuple to cache
        outerNode = node.lefttree;
        outerslot = ExecProcNode(outerNode);
        if (outerslot === null || (outerslot.tts_flags & 2) !== 0) {
          // cache_lookup may have returned NULL due to failure to
          // free enough cache space, so ensure we don't do anything
          // here that assumes it worked. There's no need to go into
          // bypass mode here as we're setting mstatus to end of
          // scan.
          if (entry !== null) {
            entry.complete = true;
          }
          node.mstatus = MEMO_END_OF_SCAN;
          return null;
        }
        node.entry = entry;
        // If we failed to create the entry or failed to store the
        // tuple in the entry, then go into bypass mode.
        if (entry === null || !cache_store_tuple(node, outerslot)) {
          node.stats.cache_overflows = BigInt.asUintN(64, node.stats.cache_overflows + 1n); // stats update
          node.mstatus = MEMO_CACHE_BYPASS_MODE;
          // No need to clear out last_tuple as we'll stay in bypass
          // mode until the end of the scan.
        } else {
          // If we only expect a single row from this scan then we
          // can mark that we're not expecting more.  This allows
          // cache lookups to work even when the scan has not been
          // executed to completion.
          node.entry.complete = node.singlerow;
          node.mstatus = MEMO_FILLING_CACHE;
        }
        slot = node.ps_ResultTupleSlot;
        ExecCopySlot(slot, outerslot);
        return slot;
      }
    case MEMO_CACHE_FETCH_NEXT_TUPLE:
      {
        // We shouldn't be in this state if these are not set
        // Skip to the next tuple to output
        node.last_tuple = node.last_tuple.next;
        // No more tuples in the cache
        if (node.last_tuple === null) {
          node.mstatus = MEMO_END_OF_SCAN;
          return null;
        }
        slot = node.ps_ResultTupleSlot;
        ExecStoreMinimalTuple(node.last_tuple.mintuple, slot, false);
        return slot;
      }
    case MEMO_FILLING_CACHE:
      {
        let outerslot: TupleTableSlot = null;
        const entry: MemoizeEntry = node.entry;
        // entry should already have been set by MEMO_CACHE_LOOKUP
        // When in the MEMO_FILLING_CACHE state, we've just had a
        // cache miss and are populating the cache with the current
        // scan tuples.
        outerNode = node.lefttree;
        outerslot = ExecProcNode(outerNode);
        if (outerslot === null || (outerslot.tts_flags & 2) !== 0) {
          // No more tuples.  Mark it as complete
          entry.complete = true;
          node.mstatus = MEMO_END_OF_SCAN;
          return null;
        }
        // Validate if the planner properly set the singlerow flag. It
        // should only set that if each cache entry can, at most,
        // return 1 row.
        if (entry.complete) {
          throw elog(21, $c, 894, 'ExecMemoize')("cache entry already complete");
        }
        // Record the tuple in the current cache entry
        if (!cache_store_tuple(node, outerslot)) {
          // Couldn't store it?  Handle overflow
          node.stats.cache_overflows = BigInt.asUintN(64, node.stats.cache_overflows + 1n); // stats update
          node.mstatus = MEMO_CACHE_BYPASS_MODE;
          // No need to clear out entry or last_tuple as we'll stay
          // in bypass mode until the end of the scan.
        }
        slot = node.ps_ResultTupleSlot;
        ExecCopySlot(slot, outerslot);
        return slot;
      }
    case MEMO_CACHE_BYPASS_MODE:
      {
        let outerslot: TupleTableSlot = null;
        // When in bypass mode we just continue to read tuples without
        // caching.  We need to wait until the next rescan before we
        // can come out of this mode.
        outerNode = node.lefttree;
        outerslot = ExecProcNode(outerNode);
        if (outerslot === null || (outerslot.tts_flags & 2) !== 0) {
          node.mstatus = MEMO_END_OF_SCAN;
          return null;
        }
        slot = node.ps_ResultTupleSlot;
        ExecCopySlot(slot, outerslot);
        return slot;
      }
    case MEMO_END_OF_SCAN:
      // We've already returned NULL for this scan, but just in case
      // something calls us again by mistake.
      return null;
    default:
      throw elog(21, $c, 946, 'ExecMemoize')("unrecognized memoize state: %d", node.mstatus);
      return null;
  }
  // switch
}

export function ExecInitMemoize(node: Memoize, estate: EState, eflags: number): MemoizeState {
  const mstate: MemoizeState = makeNode(MemoizeState, T_MemoizeState);
  let outerNode: Plan = null;
  let i: number = 0;
  let nkeys: number = 0;
  let eqfuncoids: Arr<Oid> = null;
  // check for unsupported flags
  mstate.plan = node;
  mstate.state = estate;
  mstate.ExecProcNode = ExecMemoize;
  // Miscellaneous initialization
  //
  // create expression context for node
  ExecAssignExprContext(estate, mstate);
  outerNode = node.lefttree;
  mstate.lefttree = ExecInitNode(outerNode, estate, eflags);
  // Initialize return slot and type. No need to initialize projection info
  // because this node doesn't do projections.
  ExecInitResultTupleSlotTL(mstate, TTSOpsMinimalTuple);
  mstate.ps_ProjInfo = null;
  // Initialize scan slot and type.
  ExecCreateScanSlotFromOuterPlan(estate, mstate, TTSOpsMinimalTuple);
  // Set the state machine to lookup the cache.  We won't find anything
  // until we cache something, but this saves a special case to create the
  // first entry.
  mstate.mstatus = MEMO_CACHE_LOOKUP;
  mstate.nkeys = nkeys = node.numKeys;
  mstate.hashkeydesc = ExecTypeFromExprList(node.param_exprs);
  mstate.tableslot = MakeSingleTupleTableSlot(mstate.hashkeydesc, TTSOpsMinimalTuple);
  mstate.probeslot = MakeSingleTupleTableSlot(mstate.hashkeydesc, TTSOpsVirtual);
  mstate.param_exprs = newArray(nkeys, null);
  mstate.collations = node.collations;
  // Just point directly to the plan
  // data
  mstate.hashfunctions = allocObjs(FmgrInfo, nkeys);
  eqfuncoids = numbers(Uint32Array, nkeys);
  for (i = 0; i < nkeys; i++) {
    const hashop: Oid = node.hashOperators[i];
    const left_hashfn = [0];
    const right_hashfn = [0];
    const param_expr: Expr = list_nth(node.param_exprs, i);
    if (!get_op_hash_functions(hashop, left_hashfn, right_hashfn)) {
      throw elog(21, $c, 1019, 'ExecInitMemoize')("could not find hash function for hash operator %u", hashop);
    }
    fmgr_info(left_hashfn[0], FmgrInfo.at(mstate.hashfunctions, i));
    mstate.param_exprs[i] = ExecInitExpr(param_expr, mstate);
    eqfuncoids[i] = get_opcode(hashop);
  }
  mstate.cache_eq_expr = ExecBuildParamSetEqual(mstate.hashkeydesc, TTSOpsMinimalTuple, TTSOpsVirtual, eqfuncoids, node.collations, node.param_exprs, mstate);
  pfree(typed(eqfuncoids, "u32"));
  mstate.mem_used = 0n;
  // Limit the total memory consumed by the cache to this
  mstate.mem_limit = BigInt(get_hash_memory_limit());
  // A memory context dedicated for the cache
  mstate.tableContext = AllocSetContextCreateInternal(CurrentMemoryContext, $("MemoizeHashTable"), 0, 8192, 8388608);
  dlist_init(mstate.lru_list);
  mstate.last_tuple = null;
  mstate.entry = null;
  // Mark if we can assume the cache entry is completed after we get the
  // first record for it.  Some callers might not call us again after
  // getting the first match. e.g. A join operator performing a unique join
  // is able to skip to the next outer tuple after getting the first
  // matching inner tuple.  In this case, the cache entry is complete after
  // getting the first tuple.  This allows us to mark it as so.
  mstate.singlerow = node.singlerow;
  mstate.keyparamids = node.keyparamids;
  // Record if the cache keys should be compared bit by bit, or logically
  // using the type's hash equality operator
  mstate.binary_mode = node.binary_mode;
  // Zero the statistics counters
  memset(mstate.stats, 0, MemoizeInstrumentation.$size);
  // Because it may require a large allocation, we delay building of the
  // hash table until executor run.
  mstate.hashtable = null;
  return mstate;
}

export function ExecEndMemoize(node: MemoizeState): void {
  // When ending a parallel worker, copy the statistics gathered by the
  // worker back into shared memory so that it can be picked up by the main
  // process to report in EXPLAIN ANALYZE.
  if (node.shared_info !== null && ParallelWorkerNumber >= 0) {
    let si: MemoizeInstrumentation = null;
    // Make mem_peak available for EXPLAIN
    if (node.stats.mem_peak === 0n) {
      node.stats.mem_peak = node.mem_used;
    }
    si = MemoizeInstrumentation.at(node.shared_info.sinstrument, ParallelWorkerNumber);
    // Gather and GatherMerge spin up new workers on rescan, so add these
    // counters to accumulate the values over all scans.
    si.cache_hits = BigInt.asUintN(64, si.cache_hits + node.stats.cache_hits);
    si.cache_misses = BigInt.asUintN(64, si.cache_misses + node.stats.cache_misses);
    si.cache_evictions = BigInt.asUintN(64, si.cache_evictions + node.stats.cache_evictions);
    si.cache_overflows = BigInt.asUintN(64, si.cache_overflows + node.stats.cache_overflows);
    si.mem_peak = si.mem_peak > node.stats.mem_peak ? si.mem_peak : node.stats.mem_peak;
  }
  // Remove the cache context
  MemoryContextDelete(node.tableContext);
  // shut down the subplan
  ExecEndNode(node.lefttree);
}

export function ExecReScanMemoize(node: MemoizeState): void {
  const outerPlan: PlanState = node.lefttree;
  // Mark that we must lookup the cache for a new set of parameters
  node.mstatus = MEMO_CACHE_LOOKUP;
  // nullify pointers used for the last scan
  node.entry = null;
  node.last_tuple = null;
  // if chgParam of subnode is not null then plan will be re-scanned by
  // first ExecProcNode.
  if (outerPlan.chgParam === null) {
    ExecReScan(outerPlan);
  }
  // Purge the entire cache if a parameter changed that is not part of the
  // cache key.
  if (bms_nonempty_difference(outerPlan.chgParam, node.keyparamids)) {
    cache_purge_all(node);
  }
}

/**
 * ExecEstimateCacheEntryOverheadBytes
 *   For use in the query planner to help it estimate the amount of memory
 *   required to store a single entry in the cache.
 */
export function ExecEstimateCacheEntryOverheadBytes(ntuples: number): number {
  return 48 + MemoizeTuple.$size * ntuples;
}

// Parallel Query Support

/**
 *   ExecMemoizeEstimate
 *
 *   Estimate space required to propagate memoize statistics.
 */
export function ExecMemoizeEstimate(node: MemoizeState, pcxt: ParallelContext): void {
  let size: number = 0;
  // don't need this if not instrumenting or no workers
  if (node.instrument === null || pcxt.nworkers === 0) {
    return;
  }
  size = mul_size(pcxt.nworkers, MemoizeInstrumentation.$size);
  size = add_size(size, 8 /* sinstrument */);
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(size + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
}

/**
 *   ExecMemoizeInitializeDSM
 *
 *   Initialize DSM space for memoize statistics.
 */
export function ExecMemoizeInitializeDSM(node: MemoizeState, pcxt: ParallelContext): void {
  let size: number = 0;
  // don't need this if not instrumenting or no workers
  if (node.instrument === null || pcxt.nworkers === 0) {
    return;
  }
  size = 8 /* sinstrument */ + pcxt.nworkers * MemoizeInstrumentation.$size;
  node.shared_info = SharedMemoizeInfo.of(shm_toc_allocate(pcxt.toc, size));
  // ensure any unfilled slots will contain zeroes
  memset(node.shared_info, 0, size);
  node.shared_info.num_workers = pcxt.nworkers;
  shm_toc_insert(pcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id)), node.shared_info);
}

/**
 *   ExecMemoizeInitializeWorker
 *
 *   Attach worker to DSM space for memoize statistics.
 */
export function ExecMemoizeInitializeWorker(node: MemoizeState, pwcxt: ParallelWorkerContext): void {
  node.shared_info = SharedMemoizeInfo.of(shm_toc_lookup(pwcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id)), true));
}

/**
 *   ExecMemoizeRetrieveInstrumentation
 *
 *   Transfer memoize statistics from DSM to private memory.
 */
export function ExecMemoizeRetrieveInstrumentation(node: MemoizeState): void {
  let size: number = 0;
  let si: SharedMemoizeInfo = null;
  if (node.shared_info === null) {
    return;
  }
  size = 8 /* sinstrument */ + node.shared_info.num_workers * MemoizeInstrumentation.$size;
  si = SharedMemoizeInfo.palloc(size);
  memcpy(si, node.shared_info, size);
  node.shared_info = si;
}

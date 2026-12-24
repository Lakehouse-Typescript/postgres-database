// nodeHash.c
//   Routines to hash relations for hashjoin
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeHash.c
//
// See note on parallelism in nodeHashjoin.c.
import { heap_compute_data_size, heap_free_minimal_tuple } from '../access/common/heaptuple.ts';
import { ParallelWorkerNumber } from '../access/transam/parallel.ts';
import { PrepareTempTablespaces } from '../commands/tablespace.ts';
import { ExecReScan } from './execAmi.ts';
import { ExecEndNode, ExecInitNode } from './execProcnode.ts';
import { ExecFetchSlotMinimalTuple, ExecInitResultTupleSlotTL, ExecStoreMinimalTuple, TTSOpsMinimalTuple, TTSOpsVirtual } from './execTuples.ts';
import { ExecAssignExprContext } from './execUtils.ts';
import { InstrStartNode, InstrStopNode } from './instrument.ts';
import { ExecHashJoinSaveTuple } from './nodeHashjoin.ts';
import { BufFileClose } from '../storage/file/buffile.ts';
import { BarrierArriveAndDetach, BarrierArriveAndDetachExceptLast, BarrierArriveAndWait, BarrierAttach, BarrierDetach, BarrierInit, BarrierPhase } from '../storage/ipc/barrier.ts';
import { shm_toc_allocate, shm_toc_insert, shm_toc_lookup } from '../storage/ipc/shm_toc.ts';
import { LWLockAcquire, LWLockRelease } from '../storage/lmgr/lwlock.ts';
import { free_attstatsslot, get_attstatsslot } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache3 } from '../utils/cache/syscache.ts';
import { FunctionCall1Coll } from '../utils/fmgr/fmgr.ts';
import { hash_mem_multiplier, work_mem } from '../utils/init/globals.ts';
import { dsa_allocate_extended, dsa_free, dsa_get_address } from '../utils/mmgr/dsa.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset, add_size, mul_size } from '../utils/mmgr/mcxt.ts';
import { SharedTuplestore, sts_attach, sts_begin_parallel_scan, sts_end_parallel_scan, sts_end_write, sts_estimate, sts_initialize, sts_parallel_scan_next, sts_puttuple } from '../utils/sort/sharedtuplestore.ts';
import { tuplestore_begin_heap, tuplestore_puttupleslot } from '../utils/sort/tuplestore.ts';
import { HEAP_TUPLE_HAS_MATCH, MaxTupleAttributeNumber, MinimalTupleData } from '../../include/access/htup_details.ts';
import { HeapTupleHeaderClearMatch, HeapTupleHeaderHasMatch } from '../../include/access/htup_details.inline.ts';
import { STATISTIC_KIND_MCV } from '../../include/catalog/pg_statistic_d.ts';
import { STATRELATTINH } from '../../include/catalog/syscache_ids.ts';
import { ExecEvalExprSwitchContext, ExecProcNode, ExecQualAndReset } from '../../include/executor/executor.inline.ts';
import { HASH_CHUNK_HEADER_SIZE, HASH_CHUNK_SIZE, HASH_CHUNK_THRESHOLD, HJTUPLE_OVERHEAD, HashJoinTableData, HashJoinTupleData, HashMemoryChunkData, HashSkewBucket, INVALID_SKEW_BUCKET_NO, PHJ_BATCH_PROBE, PHJ_BUILD_ALLOCATE, PHJ_BUILD_ELECT, PHJ_BUILD_FREE, PHJ_BUILD_HASH_INNER, PHJ_BUILD_RUN, PHJ_GROWTH_DISABLED, PHJ_GROWTH_NEED_MORE_BATCHES, PHJ_GROWTH_NEED_MORE_BUCKETS, PHJ_GROWTH_OK, PHJ_GROW_BATCHES_DECIDE, PHJ_GROW_BATCHES_ELECT, PHJ_GROW_BATCHES_FINISH, PHJ_GROW_BATCHES_REALLOCATE, PHJ_GROW_BATCHES_REPARTITION, PHJ_GROW_BUCKETS_ELECT, PHJ_GROW_BUCKETS_REALLOCATE, PHJ_GROW_BUCKETS_REINSERT, ParallelHashJoinBatch, ParallelHashJoinBatchAccessor, SKEW_BUCKET_OVERHEAD, SKEW_HASH_MEM_PERCENT, SKEW_MIN_OUTER_FRACTION } from '../../include/executor/hashjoin.ts';
import { HashInstrumentation, SharedHashInfo } from '../../include/executor/instrument_node.ts';
import { HashState } from '../../include/nodes/execnodes.ts';
import { T_HashState } from '../../include/nodes/nodes.ts';
import { BLCKSZ } from '../../include/pg_config.ts';
import { pg_atomic_uint32 } from '../../include/port/atomics.ts';
import { pg_ceil_log2_32, pg_nextpower2_32, pg_nextpower2_64, pg_prevpower2_32, pg_prevpower2_64, pg_rotate_right32 } from '../../include/port/pg_bitutils.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { LW_EXCLUSIVE } from '../../include/storage/lwlock.ts';
import { INT_MAX, SIZE_MAX } from '../../include/system.ts';
import { InvalidDsaPointer } from '../../include/utils/dsa.ts';
import { ATTSTATSSLOT_NUMBERS, ATTSTATSSLOT_VALUES, AttStatsSlot } from '../../include/utils/lsyscache.ts';
import { MaxAllocSize } from '../../include/utils/memutils.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { SHARED_TUPLESTORE_SINGLE_PASS } from '../../include/utils/sharedtuplestore.ts';
import { WAIT_EVENT_HASH_BUILD_ALLOCATE, WAIT_EVENT_HASH_BUILD_ELECT, WAIT_EVENT_HASH_BUILD_HASH_INNER, WAIT_EVENT_HASH_GROW_BATCHES_DECIDE, WAIT_EVENT_HASH_GROW_BATCHES_ELECT, WAIT_EVENT_HASH_GROW_BATCHES_FINISH, WAIT_EVENT_HASH_GROW_BATCHES_REALLOCATE, WAIT_EVENT_HASH_GROW_BATCHES_REPARTITION, WAIT_EVENT_HASH_GROW_BUCKETS_ELECT, WAIT_EVENT_HASH_GROW_BUCKETS_REALLOCATE, WAIT_EVENT_HASH_GROW_BUCKETS_REINSERT } from '../../include/utils/wait_event_types.ts';
import { pg_atomic_compare_exchange_u32, pg_atomic_init_u32, pg_atomic_read_u32, pg_atomic_write_u32 } from '../../runtime/atomics.ts';
import { $, Arr, Datum, Ptr, alignDown, allocObjs, fillAs, makeNode, memcpy, memset, newArray, newBytes, numbers, reallocArr, refAt, scalarBox, subArr, typed } from '../../runtime/c.ts';
import { TupleChains } from '../../runtime/chains.ts';
import { BoolGetDatum, DatumGetUInt32, Int16GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { ceil } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import { formMinimal, minimalStart } from '../../runtime/tuple.ts';
import type { SharedTuplestoreAccessor } from '../utils/sort/sharedtuplestore.ts';
import type { Tuplestorestate } from '../utils/sort/tuplestore.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { ParallelContext, ParallelWorkerContext } from '../../include/access/parallel.ts';
import type { ParallelHashGrowth, ParallelHashJoinState } from '../../include/executor/hashjoin.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, ExprContext, ExprState, HashJoinState, PlanState } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { Hash, Plan } from '../../include/nodes/plannodes.ts';
import type { Barrier } from '../../include/storage/barrier.ts';
import type { dsa_pointer } from '../../include/utils/dsa.ts';

export const NTUP_PER_BUCKET = 1;

/** For error reports. */
const $c = 'nodeHash.c';

// INTERFACE ROUTINES
//   MultiExecHash  - generate an in-memory hash table of the relation
//   ExecInitHash  - initialize node and subnodes
//   ExecEndHash    - shutdown node and subnodes

/**
 *   ExecHash
 *
 *   stub for pro forma compliance
 */
export function ExecHash(pstate: PlanState): TupleTableSlot {
  throw elog(21, $c, 94, 'ExecHash')("Hash node does not support ExecProcNode call convention");
  return null;
}

/**
 *   MultiExecHash
 *
 *   build hash table for hashjoin, doing partitioning if more
 *   than one batch is required.
 */
export function MultiExecHash(node: HashState): Node {
  // must provide our own instrumentation support
  if (node.instrument) {
    InstrStartNode(node.instrument);
  }
  if (node.parallel_state !== null) {
    MultiExecParallelHash(node);
  } else {
    MultiExecPrivateHash(node);
  }
  // must provide our own instrumentation support
  if (node.instrument) {
    InstrStopNode(node.instrument, node.hashtable.reportTuples);
  }
  // We do not return the hash table directly because it's not a subtype of
  // Node, and so would violate the MultiExecProcNode API.  Instead, our
  // parent Hashjoin node is expected to know how to fish it out of our node
  // state.  Ugly but not really worth cleaning up, since Hashjoin knows
  // quite a bit more about Hash besides that.
  return null;
}

/**
 *   MultiExecPrivateHash
 *
 *   parallel-oblivious version, building a backend-private
 *   hash table and (if necessary) batch files.
 */
export function MultiExecPrivateHash(node: HashState): void {
  let outerNode: PlanState = null;
  let hashtable: HashJoinTableData = null;
  let slot: TupleTableSlot = null;
  let econtext: ExprContext = null;
  let nullTuples: number = 0;
  // get state info from node
  outerNode = node.lefttree;
  hashtable = node.hashtable;
  // set expression context
  econtext = node.ps_ExprContext;
  // Get all tuples from the node below the Hash node and insert the
  // potentially-matchable ones into the hash table (or temp files).  Tuples
  // that can't possibly match because they have null join keys are dumped
  // into a separate tuplestore, or just summarily discarded if we don't
  // need to emit them with null-extension.
  for (;;) {
    const isnull = [false];
    let hashdatum: Datum = 0;
    slot = ExecProcNode(outerNode);
    if (slot === null || (slot.tts_flags & 2) !== 0) {
      break;
    }
    // We have to compute the hash value
    econtext.ecxt_outertuple = slot;
    MemoryContextReset(econtext.ecxt_per_tuple_memory);
    hashdatum = ExecEvalExprSwitchContext(node.hash_expr, econtext, isnull);
    if (!isnull[0]) {
      // normal case with a non-null join key
      const hashvalue: number = DatumGetUInt32(hashdatum);
      let bucketNumber: number = 0;
      bucketNumber = ExecHashGetSkewBucket(hashtable, hashvalue);
      if (bucketNumber !== INVALID_SKEW_BUCKET_NO) {
        // It's a skew tuple, so put it into that hash table
        ExecHashSkewTableInsert(hashtable, slot, hashvalue, bucketNumber);
      } else {
        // Not subject to skew optimization, so insert normally
        ExecHashTableInsert(hashtable, slot, hashvalue);
      }
      hashtable.totalTuples += 1;
    } else if (node.keep_null_tuples) {
      // null join key, but we must save tuple to be emitted later
      if (node.null_tuple_store === null) {
        node.null_tuple_store = ExecHashBuildNullTupleStore(hashtable);
      }
      tuplestore_puttupleslot(node.null_tuple_store, slot);
      nullTuples += 1;
    }
    // else we can discard the tuple immediately
  }
  // resize the hash table if needed (NTUP_PER_BUCKET exceeded)
  if (hashtable.nbuckets !== hashtable.nbuckets_optimal) {
    ExecHashIncreaseNumBuckets(hashtable);
  }
  // Account for the buckets in spaceUsed (reported in EXPLAIN ANALYZE)
  hashtable.spaceUsed += hashtable.nbuckets * 8;
  if (hashtable.spaceUsed > hashtable.spacePeak) {
    hashtable.spacePeak = hashtable.spaceUsed;
  }
  // Report total number of tuples output (but not those discarded)
  hashtable.reportTuples = hashtable.totalTuples + nullTuples;
}

/**
 *   MultiExecParallelHash
 *
 *   parallel-aware version, building a shared hash table and
 *   (if necessary) batch files using the combined effort of
 *   a set of co-operating backends.
 */
export function MultiExecParallelHash(node: HashState): void {
  let pstate: ParallelHashJoinState = null;
  let outerNode: PlanState = null;
  let hashtable: HashJoinTableData = null;
  let slot: TupleTableSlot = null;
  let econtext: ExprContext = null;
  let build_barrier: Barrier = null;
  let i: number = 0;
  // get state info from node
  outerNode = node.lefttree;
  hashtable = node.hashtable;
  // set expression context
  econtext = node.ps_ExprContext;
  // Synchronize the parallel hash table build.  At this stage we know that
  // the shared hash table has been or is being set up by
  // ExecHashTableCreate(), but we don't know if our peers have returned
  // from there or are here in MultiExecParallelHash(), and if so how far
  // through they are.  To find out, we check the build_barrier phase then
  // and jump to the right step in the build algorithm.
  pstate = hashtable.parallel_state;
  build_barrier = pstate.build_barrier;
  switch (BarrierPhase(build_barrier)) {
    case PHJ_BUILD_ALLOCATE:
      // Either I just allocated the initial hash table in
      // ExecHashTableCreate(), or someone else is doing that.  Either
      // way, wait for everyone to arrive here so we can proceed.
      BarrierArriveAndWait(build_barrier, WAIT_EVENT_HASH_BUILD_ALLOCATE);
    case PHJ_BUILD_HASH_INNER:
      // It's time to begin hashing, or if we just arrived here then
      // hashing is already underway, so join in that effort.  While
      // hashing we have to be prepared to help increase the number of
      // batches or buckets at any time, and if we arrived here when
      // that was already underway we'll have to help complete that work
      // immediately so that it's safe to access batches and buckets
      // below.
      if (BarrierAttach(pstate.grow_batches_barrier) % 5 !== PHJ_GROW_BATCHES_ELECT) {
        ExecParallelHashIncreaseNumBatches(hashtable);
      }
      if (BarrierAttach(pstate.grow_buckets_barrier) % 3 !== PHJ_GROW_BUCKETS_ELECT) {
        ExecParallelHashIncreaseNumBuckets(hashtable);
      }
      ExecParallelHashEnsureBatchAccessors(hashtable);
      ExecParallelHashTableSetCurrentBatch(hashtable, 0);
      for (;;) {
        const isnull = [false];
        let hashvalue: number = 0;
        slot = ExecProcNode(outerNode);
        if (slot === null || (slot.tts_flags & 2) !== 0) {
          break;
        }
        econtext.ecxt_outertuple = slot;
        MemoryContextReset(econtext.ecxt_per_tuple_memory);
        hashvalue = DatumGetUInt32(ExecEvalExprSwitchContext(node.hash_expr, econtext, isnull));
        if (!isnull[0]) {
          // normal case with a non-null join key
          ExecParallelHashTableInsert(hashtable, slot, hashvalue);
          hashtable.reportTuples++;
        } else if (node.keep_null_tuples) {
          // null join key, but save tuple to be emitted later
          if (node.null_tuple_store === null) {
            node.null_tuple_store = ExecHashBuildNullTupleStore(hashtable);
          }
          tuplestore_puttupleslot(node.null_tuple_store, slot);
          hashtable.reportTuples++;
        }
        // else we can discard the tuple immediately
      }
      // Make sure that any tuples we wrote to disk are visible to
      // others before anyone tries to load them.
      for (i = 0; i < hashtable.nbatch; ++i) {
        sts_end_write(ParallelHashJoinBatchAccessor.at(hashtable.batches, i).inner_tuples);
      }
      // Update shared counters.  We need an accurate total tuple count
      // to control the empty table optimization.
      ExecParallelHashMergeCounters(hashtable);
      BarrierDetach(pstate.grow_buckets_barrier);
      BarrierDetach(pstate.grow_batches_barrier);
      // Wait for everyone to finish building and flushing files and
      // counters.
      if (BarrierArriveAndWait(build_barrier, WAIT_EVENT_HASH_BUILD_HASH_INNER)) {
        // Elect one backend to disable any further growth.  Batches
        // are now fixed.  While building them we made sure they'd fit
        // in our memory budget when we load them back in later (or we
        // tried to do that and gave up because we detected extreme
        // skew).
        pstate.growth = PHJ_GROWTH_DISABLED;
      }
  }
  // We're not yet attached to a batch.  We all agree on the dimensions and
  // number of inner tuples.  (In parallel mode, totalTuples isn't used in
  // this module, but we must report it for nodeHashjoin.c's empty-table
  // optimization.)
  hashtable.curbatch = -1;
  hashtable.nbuckets = pstate.nbuckets;
  hashtable.log2_nbuckets = pg_ceil_log2_32(hashtable.nbuckets >>> 0) | 0;
  hashtable.totalTuples = pstate.total_tuples;
  // Unless we're completely done and the batch state has been freed, make
  // sure we have accessors.
  if (BarrierPhase(build_barrier) < PHJ_BUILD_FREE) {
    ExecParallelHashEnsureBatchAccessors(hashtable);
  }
  // The next synchronization point is in ExecHashJoin's HJ_BUILD_HASHTABLE
  // case, which will bring the build phase to PHJ_BUILD_RUN (if it isn't
  // there already).
}

/**
 *   ExecInitHash
 *
 *   Init routine for Hash node
 */
export function ExecInitHash(node: Hash, estate: EState, eflags: number): HashState {
  let hashstate: HashState = null;
  // check for unsupported flags
  // create state structure
  hashstate = makeNode(HashState, T_HashState);
  hashstate.plan = node;
  hashstate.state = estate;
  hashstate.ExecProcNode = ExecHash;
  // delay building hashtable until ExecHashTableCreate() in executor run
  hashstate.hashtable = null;
  // Miscellaneous initialization
  //
  // create expression context for node
  ExecAssignExprContext(estate, hashstate);
  // initialize child nodes
  hashstate.lefttree = ExecInitNode(node.lefttree, estate, eflags);
  // initialize our result slot and type. No need to build projection
  // because this node doesn't do projections.
  ExecInitResultTupleSlotTL(hashstate, TTSOpsMinimalTuple);
  hashstate.ps_ProjInfo = null;
  // these fields will be filled by ExecInitHashJoin()
  hashstate.hash_expr = null;
  hashstate.null_tuple_store = null;
  hashstate.keep_null_tuples = false;
  return hashstate;
}

/**
 *   ExecEndHash
 *
 *   clean up routine for Hash node
 */
export function ExecEndHash(node: HashState): void {
  let outerPlan: PlanState = null;
  // shut down the subplan
  outerPlan = node.lefttree;
  ExecEndNode(outerPlan);
}

/**
 *   ExecHashTableCreate
 *
 *   create an empty hashtable data structure for hashjoin.
 */
export function ExecHashTableCreate(state_: HashState): HashJoinTableData {
  let node: Hash = null;
  let hashtable: HashJoinTableData = null;
  let outerNode: Plan = null;
  const space_allowed = [0];
  const nbuckets = [0];
  const nbatch = [0];
  let rows: number = 0;
  const num_skew_mcvs = [0];
  let log2_nbuckets: number = 0;
  let oldcxt: MemoryContextData = null;
  // Get information about the size of the relation to be hashed (it's the
  // "outer" subtree of this node, but the inner relation of the hashjoin).
  // Compute the appropriate size of the hash table.
  node = state_.plan as any as Hash;
  outerNode = node.lefttree;
  // If this is shared hash table with a partial plan, then we can't use
  // outerNode->plan_rows to estimate its size.  We need an estimate of the
  // total number of rows across all copies of the partial plan.
  rows = node.parallel_aware ? node.rows_total : outerNode.plan_rows;
  ExecChooseHashTableSize(rows, outerNode.plan_width, node.skewTable !== 0, state_.parallel_state !== null, state_.parallel_state !== null ? state_.parallel_state.nparticipants - 1 : 0, space_allowed, nbuckets, nbatch, num_skew_mcvs);
  // nbuckets must be a power of 2
  log2_nbuckets = pg_ceil_log2_32(nbuckets[0] >>> 0) | 0;
  // Initialize the hash table control block.
  //
  // The hashtable control block is just palloc'd from the executor's
  // per-query memory context.  Everything else should be kept inside the
  // subsidiary hashCxt, batchCxt or spillCxt.
  hashtable = new HashJoinTableData();
  hashtable.nbuckets = nbuckets[0];
  hashtable.nbuckets_original = nbuckets[0];
  hashtable.nbuckets_optimal = nbuckets[0];
  hashtable.log2_nbuckets = log2_nbuckets;
  hashtable.log2_nbuckets_optimal = log2_nbuckets;
  hashtable.buckets.unshared = null;
  hashtable.skewEnabled = false;
  hashtable.skewBucket = null;
  hashtable.skewBucketLen = 0;
  hashtable.nSkewBuckets = 0;
  hashtable.skewBucketNums = null;
  hashtable.nbatch = nbatch[0];
  hashtable.curbatch = 0;
  hashtable.nbatch_original = nbatch[0];
  hashtable.nbatch_outstart = nbatch[0];
  hashtable.growEnabled = true;
  hashtable.totalTuples = 0;
  hashtable.reportTuples = 0;
  hashtable.skewTuples = 0;
  hashtable.innerBatchFile = null;
  hashtable.outerBatchFile = null;
  hashtable.spaceUsed = 0;
  hashtable.spacePeak = 0;
  hashtable.spaceAllowed = space_allowed[0];
  hashtable.spaceUsedSkew = 0;
  hashtable.spaceAllowedSkew = Math.trunc(hashtable.spaceAllowed * SKEW_HASH_MEM_PERCENT / 100);
  hashtable.chunks = null;
  hashtable.current_chunk = null;
  hashtable.parallel_state = state_.parallel_state;
  hashtable.area = state_.state.es_query_dsa;
  hashtable.batches = null;
  // Create temporary memory contexts in which to keep the hashtable working
  // storage.  See notes in executor/hashjoin.h.
  hashtable.hashCxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("HashTableContext"), 0, 8192, 8388608);
  hashtable.batchCxt = AllocSetContextCreateInternal(hashtable.hashCxt, $("HashBatchContext"), 0, 8192, 8388608);
  hashtable.spillCxt = AllocSetContextCreateInternal(hashtable.hashCxt, $("HashSpillContext"), 0, 8192, 8388608);
  // Allocate data that will live for the life of the hashjoin
  oldcxt = MemoryContextSwitchTo(hashtable.hashCxt);
  if (nbatch[0] > 1 && hashtable.parallel_state === null) {
    let oldctx: MemoryContextData = null;
    // allocate and initialize the file arrays in hashCxt (not needed for
    // parallel case which uses shared tuplestores instead of raw files)
    oldctx = MemoryContextSwitchTo(hashtable.spillCxt);
    hashtable.innerBatchFile = newArray(nbatch[0], null);
    hashtable.outerBatchFile = newArray(nbatch[0], null);
    MemoryContextSwitchTo(oldctx);
    // The files will not be opened until needed...
    // ... but make sure we have temp tablespaces established for them
    PrepareTempTablespaces();
  }
  MemoryContextSwitchTo(oldcxt);
  if (hashtable.parallel_state) {
    const pstate: ParallelHashJoinState = hashtable.parallel_state;
    let build_barrier: Barrier = null;
    // Attach to the build barrier.  The corresponding detach operation is
    // in ExecHashTableDetach.  Note that we won't attach to the
    // batch_barrier for batch 0 yet.  We'll attach later and start it out
    // in PHJ_BATCH_PROBE phase, because batch 0 is allocated up front and
    // then loaded while hashing (the standard hybrid hash join
    // algorithm), and we'll coordinate that using build_barrier.
    build_barrier = pstate.build_barrier;
    BarrierAttach(build_barrier);
    // So far we have no idea whether there are any other participants,
    // and if so, what phase they are working on.  The only thing we care
    // about at this point is whether someone has already created the
    // SharedHashJoinBatch objects and the hash table for batch 0.  One
    // backend will be elected to do that now if necessary.
    if (BarrierPhase(build_barrier) === PHJ_BUILD_ELECT && BarrierArriveAndWait(build_barrier, WAIT_EVENT_HASH_BUILD_ELECT)) {
      pstate.nbatch = nbatch[0];
      pstate.space_allowed = space_allowed[0];
      pstate.growth = PHJ_GROWTH_OK;
      // Set up the shared state for coordinating batches.
      ExecParallelHashJoinSetUpBatches(hashtable, nbatch[0]);
      // Allocate batch 0's hash table up front so we can load it
      // directly while hashing.
      pstate.nbuckets = nbuckets[0];
      ExecParallelHashTableAlloc(hashtable, 0);
    }
    // The next Parallel Hash synchronization point is in
    // MultiExecParallelHash(), which will progress it all the way to
    // PHJ_BUILD_RUN.  The caller must not return control from this
    // executor node between now and then.
  } else {
    // Prepare context for the first-scan space allocations; allocate the
    // hashbucket array therein, and set each bucket "empty".
    MemoryContextSwitchTo(hashtable.batchCxt);
    hashtable.buckets.unshared = new TupleChains(nbuckets[0]);
    // Set up for skew optimization, if possible and there's a need for
    // more than one batch.  (In a one-batch join, there's no point in
    // it.)
    if (nbatch[0] > 1) {
      ExecHashBuildSkewHash(state_, hashtable, node, num_skew_mcvs[0]);
    }
    MemoryContextSwitchTo(oldcxt);
  }
  return hashtable;
}

// Compute appropriate size for hashtable given the estimated size of the
// relation to be hashed (number of rows and average row width).
//
// This is exported so that the planner's costsize.c can use it.

/** Target bucket loading (tuples per bucket) */
export function ExecChooseHashTableSize(ntuples: number, tupwidth: number, useskew: boolean, try_combined_hash_mem: boolean, parallel_workers: number, space_allowed: Arr<number>, numbuckets: Arr<number>, numbatches: Arr<number>, num_skew_mcvs: Arr<number>): void {
  let tupsize: number = 0;
  let inner_rel_bytes: number = 0;
  let hash_table_bytes: number = 0;
  let bucket_bytes: number = 0;
  let max_pointers: number = 0;
  let nbatch: number = 1;
  let nbuckets: number = 0;
  let dbuckets: number = 0;
  // Force a plausible relation size if no info
  if (ntuples <= 0) {
    ntuples = 1000;
  }
  // Estimate tupsize based on footprint of tuple in hashtable... note this
  // does not allow for any palloc overhead.  The manipulations of spaceUsed
  // don't count palloc overhead either.
  tupsize = HJTUPLE_OVERHEAD + 16 + alignDown(tupwidth + 7, 8) | 0;
  inner_rel_bytes = ntuples * tupsize;
  // Compute in-memory hashtable size limit from GUCs.
  hash_table_bytes = get_hash_memory_limit();
  // Parallel Hash tries to use the combined hash_mem of all workers to
  // avoid the need to batch.  If that won't work, it falls back to hash_mem
  // per worker and tries to process batches in parallel.
  if (try_combined_hash_mem) {
    // Careful, this could overflow size_t
    let newlimit: number = 0;
    newlimit = hash_table_bytes * (parallel_workers + 1);
    newlimit = newlimit < 18446744073709551615 ? newlimit : 18446744073709551615;
    hash_table_bytes = Math.trunc(newlimit);
  }
  space_allowed[0] = hash_table_bytes;
  // If skew optimization is possible, estimate the number of skew buckets
  // that will fit in the memory allowed, and decrement the assumed space
  // available for the main hash table accordingly.
  //
  // We make the optimistic assumption that each skew bucket will contain
  // one inner-relation tuple.  If that turns out to be low, we will recover
  // at runtime by reducing the number of skew buckets.
  //
  // hashtable->skewBucket will have up to 8 times as many HashSkewBucket
  // pointers as the number of MCVs we allow, since ExecHashBuildSkewHash
  // will round up to the next power of 2 and then multiply by 4 to reduce
  // collisions.
  if (useskew) {
    let bytes_per_mcv: number = 0;
    let skew_mcvs: number = 0;
    // Compute number of MCVs we could hold in hash_table_bytes
    //
    // Divisor is:
    // size of a hash tuple +
    // worst-case size of skewBucket[] per MCV +
    // size of skewBucketNums[] entry +
    // size of skew bucket struct itself
    bytes_per_mcv = tupsize + 64 + 4 + SKEW_BUCKET_OVERHEAD;
    skew_mcvs = Math.trunc(hash_table_bytes / bytes_per_mcv);
    // Now scale by SKEW_HASH_MEM_PERCENT (we do it in this order so as
    // not to worry about size_t overflow in the multiplication)
    skew_mcvs = Math.trunc(skew_mcvs * SKEW_HASH_MEM_PERCENT / 100);
    // Now clamp to integer range
    skew_mcvs = skew_mcvs < 2147483647 ? skew_mcvs : 2147483647;
    num_skew_mcvs[0] = skew_mcvs | 0;
    // Reduce hash_table_bytes by the amount needed for the skew table
    if (skew_mcvs > 0) {
      hash_table_bytes -= skew_mcvs * bytes_per_mcv;
    }
  } else {
    num_skew_mcvs[0] = 0;
  }
  // Set nbuckets to achieve an average bucket load of NTUP_PER_BUCKET when
  // memory is filled, assuming a single batch; but limit the value so that
  // the pointer arrays we'll try to allocate do not exceed hash_table_bytes
  // nor MaxAllocSize.
  //
  // Note that both nbuckets and nbatch must be powers of 2 to make
  // ExecHashGetBucketAndBatch fast.
  max_pointers = Math.trunc(hash_table_bytes / 8);
  max_pointers = max_pointers < 134217727 ? max_pointers : 134217727;
  // If max_pointers isn't a power of 2, must round it down to one
  max_pointers = Number(pg_prevpower2_64(BigInt(max_pointers)));
  // Also ensure we avoid integer overflow in nbatch and nbuckets
  // (this step is redundant given the current value of MaxAllocSize)
  max_pointers = max_pointers < 1073741824 ? max_pointers : 1073741824;
  dbuckets = ceil(ntuples / NTUP_PER_BUCKET);
  dbuckets = dbuckets < max_pointers ? dbuckets : max_pointers;
  nbuckets = Math.trunc(dbuckets);
  // don't let nbuckets be really small, though ...
  nbuckets = nbuckets > 1024 ? nbuckets : 1024;
  // ... and force it to be a power of 2.
  nbuckets = pg_nextpower2_32(nbuckets >>> 0) | 0;
  // If there's not enough space to store the projected number of tuples and
  // the required bucket headers, we will need multiple batches.
  bucket_bytes = 8 * nbuckets;
  if (inner_rel_bytes + bucket_bytes > hash_table_bytes) {
    // We'll need multiple batches
    let sbuckets: number = 0;
    let dbatch: number = 0;
    let minbatch: number = 0;
    let bucket_size: number = 0;
    // If Parallel Hash with combined hash_mem would still need multiple
    // batches, we'll have to fall back to regular hash_mem budget.
    if (try_combined_hash_mem) {
      ExecChooseHashTableSize(ntuples, tupwidth, useskew, false, parallel_workers, space_allowed, numbuckets, numbatches, num_skew_mcvs);
      return;
    }
    // Estimate the number of buckets we'll want to have when hash_mem is
    // entirely full.  Each bucket will contain a bucket pointer plus
    // NTUP_PER_BUCKET tuples, whose projected size already includes
    // overhead for the hash code, pointer to the next tuple, etc.
    bucket_size = tupsize * NTUP_PER_BUCKET + 8;
    if (hash_table_bytes <= bucket_size) {
      sbuckets = 1; // avoid pg_nextpower2_size_t(0)
    } else {
      sbuckets = Number(pg_nextpower2_64(BigInt(Math.trunc(hash_table_bytes / bucket_size))));
    }
    sbuckets = sbuckets < max_pointers ? sbuckets : max_pointers;
    nbuckets = sbuckets | 0;
    nbuckets = pg_nextpower2_32(nbuckets >>> 0) | 0;
    bucket_bytes = nbuckets * 8;
    // Buckets are simple pointers to hashjoin tuples, while tupsize
    // includes the pointer, hash code, and MinimalTupleData.  So buckets
    // should never really exceed 25% of hash_mem (even for
    // NTUP_PER_BUCKET=1); except maybe for hash_mem values that are not
    // 2^N bytes, where we might get more because of doubling. So let's
    // look for 50% here.
    // Calculate required number of batches.
    dbatch = ceil(inner_rel_bytes / (hash_table_bytes - bucket_bytes));
    dbatch = dbatch < max_pointers ? dbatch : max_pointers;
    minbatch = Math.trunc(dbatch);
    nbatch = pg_nextpower2_32((2 > minbatch ? 2 : minbatch) >>> 0) | 0;
  }
  // Optimize the total amount of memory consumed by the hash node.
  //
  // The nbatch calculation above focuses on the in-memory hash table,
  // assuming no per-batch overhead. But each batch may have two files, each
  // with a BLCKSZ buffer. For large nbatch values these buffers may use
  // significantly more memory than the hash table.
  //
  // The total memory usage may be expressed by this formula:
  //
  // (inner_rel_bytes / nbatch) + (2 * nbatch * BLCKSZ)
  //
  // where (inner_rel_bytes / nbatch) is the size of the in-memory hash
  // table and (2 * nbatch * BLCKSZ) is the amount of memory used by file
  // buffers.
  //
  // The nbatch calculation however ignores the second part. And for very
  // large inner_rel_bytes, there may be no nbatch that keeps total memory
  // usage under the budget (work_mem * hash_mem_multiplier). To deal with
  // that, we will adjust nbatch to minimize total memory consumption across
  // both the hashtable and file buffers.
  //
  // As we increase the size of the hashtable, the number of batches
  // decreases, and the total memory usage follows a U-shaped curve. We find
  // the minimum nbatch by "walking back" -- checking if halving nbatch
  // would lower the total memory usage. We stop when it no longer helps.
  //
  // We only reduce the number of batches. Adding batches reduces memory
  // usage only when most of the memory is used by the hash table, with
  // total memory usage within the limit or not far from it. We don't want
  // to start batching when not needed, even if that would reduce memory
  // usage.
  //
  // While growing the hashtable, we also adjust the number of buckets to
  // maintain a load factor of NTUP_PER_BUCKET while squeezing tuples back
  // from batches into the hashtable.
  //
  // Note that we can only change nbuckets during initial hashtable sizing.
  // Once we start building the hash, nbuckets is fixed (we may still grow
  // the hash table).
  //
  // We double several parameters (space_allowed, nbuckets, num_skew_mcvs),
  // which introduces a risk of overflow. We avoid this by exiting the loop.
  // We could do something smarter (e.g. capping nbuckets and continue), but
  // the complexity is not worth it. Such cases are extremely rare, and this
  // is a best-effort attempt to reduce memory usage.
  while (nbatch > 1) {
    // Check that buckets won't overflow MaxAllocSize
    if (nbuckets > 67108863) {
      break;
    }
    // num_skew_mcvs should be less than nbuckets
    // Check that space_allowed won't overflow SIZE_MAX.
    //
    // We don't use hash_table_bytes here, because it does not include the
    // skew buckets. And we want to limit the overall memory limit.
    if (space_allowed[0] > 9223372036854775807) {
      break;
    }
    // Will halving the number of batches and doubling the size of the
    // hashtable reduce overall memory usage?
    //
    // This is the same as (S = space_allowed):
    //
    // (S + 2 * nbatch * BLCKSZ) < (S * 2 + nbatch * BLCKSZ)
    //
    // but avoiding intermediate overflow.
    if (nbatch < Math.trunc(space_allowed[0] / BLCKSZ)) {
      break;
    }
    // MaxAllocSize is sufficiently small that we are not worried about
    // overflowing nbuckets.
    nbuckets = nbuckets * 2;
    num_skew_mcvs[0] = num_skew_mcvs[0] * 2;
    space_allowed[0] = space_allowed[0] * 2;
    nbatch = Math.trunc(nbatch / 2);
  }
  numbuckets[0] = nbuckets;
  numbatches[0] = nbatch;
}

/**
 *   ExecHashTableDestroy
 *
 *   destroy a hash table
 */
export function ExecHashTableDestroy(hashtable: HashJoinTableData): void {
  let i: number = 0;
  // Make sure all the temp files are closed.  We skip batch 0, since it
  // can't have any temp files (and the arrays might not even exist if
  // nbatch is only 1).  Parallel hash joins don't use these files.
  if (hashtable.innerBatchFile !== null) {
    for (i = 1; i < hashtable.nbatch; i++) {
      if (hashtable.innerBatchFile[i]) {
        BufFileClose(hashtable.innerBatchFile[i]);
      }
      if (hashtable.outerBatchFile[i]) {
        BufFileClose(hashtable.outerBatchFile[i]);
      }
    }
  }
  // Release working memory (batchCxt is a child, so it goes away too)
  MemoryContextDelete(hashtable.hashCxt);
  // And drop the control block
  pfree(hashtable);
}

/**
 * Consider adjusting the allowed hash table size, depending on the number
 * of batches, to minimize the overall memory usage (for both the hashtable
 * and batch files).
 *
 * We're adjusting the size of the hash table, not the (optimal) number of
 * buckets. We can't change that once we start building the hash, due to how
 * ExecHashGetBucketAndBatch calculates batchno/bucketno from the hash. This
 * means the load factor may not be optimal, but we're in damage control so
 * we accept slower lookups. It's still much better than batch explosion.
 *
 * Returns true if we chose to increase the batch size (and thus we don't
 * need to add batches), and false if we should increase nbatch.
 */
export function ExecHashIncreaseBatchSize(hashtable: HashJoinTableData): boolean {
  // How much additional memory would doubling nbatch use? Each batch may
  // require two buffered files (inner/outer), with a BLCKSZ buffer.
  const batchSpace: number = hashtable.nbatch * 2 * BLCKSZ;
  // Compare the new space needed for doubling nbatch and for enlarging the
  // in-memory hash table. If doubling the hash table needs less memory,
  // just do that. Otherwise, continue with doubling the nbatch.
  //
  // We're either doubling spaceAllowed or batchSpace, so which of those
  // increases the memory usage the least is the same as comparing the
  // values directly.
  if (hashtable.spaceAllowed <= batchSpace) {
    hashtable.spaceAllowed *= 2;
    return true;
  }
  return false;
}

/**
 * ExecHashIncreaseNumBatches
 *   increase the original number of batches in order to reduce
 *   current memory consumption
 */
export function ExecHashIncreaseNumBatches(hashtable: HashJoinTableData): void {
  const oldnbatch: number = hashtable.nbatch;
  const curbatch: number = hashtable.curbatch;
  let nbatch: number = 0;
  let ninmemory: number = 0;
  let nfreed: number = 0;
  let oldchunks: HashMemoryChunkData = null;
  // do nothing if we've decided to shut off growth
  if (!hashtable.growEnabled) {
    return;
  }
  // safety check to avoid overflow
  if (oldnbatch > 67108863) {
    return;
  }
  // consider increasing size of the in-memory hash table instead
  if (ExecHashIncreaseBatchSize(hashtable)) {
    return;
  }
  nbatch = oldnbatch * 2;
  if (hashtable.innerBatchFile === null) {
    const oldcxt: MemoryContextData = MemoryContextSwitchTo(hashtable.spillCxt);
    // we had no file arrays before
    hashtable.innerBatchFile = newArray(nbatch, null);
    hashtable.outerBatchFile = newArray(nbatch, null);
    MemoryContextSwitchTo(oldcxt);
    // time to establish the temp tablespaces, too
    PrepareTempTablespaces();
  } else {
    // enlarge arrays and zero out added entries
    hashtable.innerBatchFile = reallocArr(hashtable.innerBatchFile, "ptr", mul_size(8, nbatch));
    hashtable.outerBatchFile = reallocArr(hashtable.outerBatchFile, "ptr", mul_size(8, nbatch));
  }
  hashtable.nbatch = nbatch;
  // Scan through the existing hash table entries and dump out any that are
  // no longer of the current batch.
  ninmemory = nfreed = 0;
  // If know we need to resize nbuckets, we can do it while rebatching.
  if (hashtable.nbuckets_optimal !== hashtable.nbuckets) {
    // we never decrease the number of buckets
    hashtable.nbuckets = hashtable.nbuckets_optimal;
    hashtable.log2_nbuckets = hashtable.log2_nbuckets_optimal;
  }
  // We will scan through the chunks directly, so that we can reset the
  // buckets now and not have to keep track which tuples in the buckets have
  // already been processed. We will free the old chunks as we go.
  const chains = hashtable.buckets.unshared;
  chains.empty(hashtable.nbuckets);
  chains.forget();
  oldchunks = hashtable.chunks;
  hashtable.chunks = null;
  // so, let's scan through the old chunks, and all tuples in each chunk
  while (oldchunks !== null) {
    const nextchunk: HashMemoryChunkData = oldchunks.next.unshared;
    // position within the buffer (up to oldchunks->used)
    let idx: number = 0;
    // process all tuples stored in this chunk (and then free it)
    while (idx < oldchunks.used) {
      const hashTuple: HashJoinTupleData = HashJoinTupleData.from(oldchunks, 32 + idx);
      const tuple: MinimalTupleData = MinimalTupleData.from(hashTuple, 16);
      const hashTupleSize: number = HJTUPLE_OVERHEAD + tuple.t_len | 0;
      const bucketno = [0];
      const batchno = [0];
      ninmemory++;
      ExecHashGetBucketAndBatch(hashtable, hashTuple.hashvalue, bucketno, batchno);
      if (batchno[0] === curbatch) {
        // keep tuple in memory - copy it into the new chunk
        let copyTuple: HashJoinTupleData = null;
        copyTuple = HashJoinTupleData.of(dense_alloc(hashtable, hashTupleSize));
        memcpy(copyTuple, hashTuple, hashTupleSize);
        // and add it back to the appropriate bucket
        chains.add(bucketno[0], chains.last);
      } else {
        // dump it out
        ExecHashJoinSaveTuple(MinimalTupleData.from(hashTuple, 16), hashTuple.hashvalue, subArr(hashtable.innerBatchFile, batchno[0]), hashtable);
        hashtable.spaceUsed -= hashTupleSize;
        nfreed++;
      }
      // next tuple in this chunk
      idx += alignDown(hashTupleSize + 7, 8);
      // allow this loop to be cancellable
      CHECK_FOR_INTERRUPTS();
    }
    // we're done with this chunk - free it and proceed to the next one
    pfree(oldchunks);
    oldchunks = nextchunk;
  }
  // If we dumped out either all or none of the tuples in the table, disable
  // further expansion of nbatch.  This situation implies that we have
  // enough tuples of identical hashvalues to overflow spaceAllowed.
  // Increasing nbatch will not fix it since there's no way to subdivide the
  // group any more finely. We have to just gut it out and hope the server
  // has enough RAM.
  if (nfreed === 0 || nfreed === ninmemory) {
    hashtable.growEnabled = false;
  }
}

/**
 * ExecParallelHashIncreaseNumBatches
 *   Every participant attached to grow_batches_barrier must run this
 *   function when it observes growth == PHJ_GROWTH_NEED_MORE_BATCHES.
 */
export function ExecParallelHashIncreaseNumBatches(hashtable: HashJoinTableData): void {
  const pstate: ParallelHashJoinState = hashtable.parallel_state;
  // It's unlikely, but we need to be prepared for new participants to show
  // up while we're in the middle of this operation so we need to switch on
  // barrier phase here.
  switch (BarrierPhase(pstate.grow_batches_barrier) % 5) {
    case PHJ_GROW_BATCHES_ELECT:
      // Elect one participant to prepare to grow the number of batches.
      // This involves reallocating or resetting the buckets of batch 0
      // in preparation for all participants to begin repartitioning the
      // tuples.
      if (BarrierArriveAndWait(pstate.grow_batches_barrier, WAIT_EVENT_HASH_GROW_BATCHES_ELECT)) {
        let buckets: pg_atomic_uint32 = null;
        let old_batch0: ParallelHashJoinBatch = null;
        let new_nbatch: number = 0;
        let i: number = 0;
        // Move the old batch out of the way.
        old_batch0 = hashtable.batches.shared;
        pstate.old_batches = pstate.batches;
        pstate.old_nbatch = hashtable.nbatch;
        pstate.batches = InvalidDsaPointer;
        // Free this backend's old accessors.
        ExecParallelHashCloseBatchAccessors(hashtable);
        // Figure out how many batches to use.
        if (hashtable.nbatch === 1) {
          // We are going from single-batch to multi-batch.  We need
          // to switch from one large combined memory budget to the
          // regular hash_mem budget.
          pstate.space_allowed = get_hash_memory_limit();
          // The combined hash_mem of all participants wasn't
          // enough. Therefore one batch per participant would be
          // approximately equivalent and would probably also be
          // insufficient.  So try two batches per participant,
          // rounded up to a power of two.
          new_nbatch = pg_nextpower2_32(pstate.nparticipants * 2 >>> 0) | 0;
        } else {
          // We were already multi-batched.  Try doubling the number
          // of batches.
          new_nbatch = hashtable.nbatch * 2;
        }
        // Allocate new larger generation of batches.
        ExecParallelHashJoinSetUpBatches(hashtable, new_nbatch);
        // Replace or recycle batch 0's bucket array.
        if (pstate.old_nbatch === 1) {
          let dtuples: number = 0;
          let dbuckets: number = 0;
          let new_nbuckets: number = 0;
          let max_buckets: number = 0;
          // We probably also need a smaller bucket array.  How many
          // tuples do we expect per batch, assuming we have only
          // half of them so far?  Normally we don't need to change
          // the bucket array's size, because the size of each batch
          // stays the same as we add more batches, but in this
          // special case we move from a large batch to many smaller
          // batches and it would be wasteful to keep the large
          // array.
          dtuples = old_batch0.ntuples * 2 / new_nbatch;
          // We need to calculate the maximum number of buckets to
          // stay within the MaxAllocSize boundary.  Round the
          // maximum number to the previous power of 2 given that
          // later we round the number to the next power of 2.
          max_buckets = pg_prevpower2_32(Math.trunc(MaxAllocSize / pg_atomic_uint32.$size));
          dbuckets = ceil(dtuples / NTUP_PER_BUCKET);
          dbuckets = dbuckets < max_buckets ? dbuckets : max_buckets;
          new_nbuckets = Math.trunc(dbuckets);
          new_nbuckets = new_nbuckets > 1024 ? new_nbuckets : 1024;
          new_nbuckets = pg_nextpower2_32(new_nbuckets >>> 0) | 0;
          dsa_free(hashtable.area, old_batch0.buckets);
          hashtable.batches.shared.buckets = dsa_allocate_extended(hashtable.area, pg_atomic_uint32.$size * new_nbuckets, 0);
          buckets = pg_atomic_uint32.of(dsa_get_address(hashtable.area, hashtable.batches.shared.buckets));
          for (i = 0; i < new_nbuckets; ++i) {
            pg_atomic_init_u32(pg_atomic_uint32.at(buckets, i), InvalidDsaPointer);
          }
          pstate.nbuckets = new_nbuckets;
        } else {
          // Recycle the existing bucket array.
          hashtable.batches.shared.buckets = old_batch0.buckets;
          buckets = pg_atomic_uint32.of(dsa_get_address(hashtable.area, old_batch0.buckets));
          for (i = 0; i < hashtable.nbuckets; ++i) {
            pg_atomic_write_u32(pg_atomic_uint32.at(buckets, i), InvalidDsaPointer);
          }
        }
        // Move all chunks to the work queue for parallel processing.
        pstate.chunk_work_queue = old_batch0.chunks;
        // Disable further growth temporarily while we're growing.
        pstate.growth = PHJ_GROWTH_DISABLED;
      } else {
        // All other participants just flush their tuples to disk.
        ExecParallelHashCloseBatchAccessors(hashtable);
      }
    case PHJ_GROW_BATCHES_REALLOCATE:
      // Wait for the above to be finished.
      BarrierArriveAndWait(pstate.grow_batches_barrier, WAIT_EVENT_HASH_GROW_BATCHES_REALLOCATE);
    case PHJ_GROW_BATCHES_REPARTITION:
      // Make sure that we have the current dimensions and buckets.
      ExecParallelHashEnsureBatchAccessors(hashtable);
      ExecParallelHashTableSetCurrentBatch(hashtable, 0);
      // Then partition, flush counters.
      ExecParallelHashRepartitionFirst(hashtable);
      ExecParallelHashRepartitionRest(hashtable);
      ExecParallelHashMergeCounters(hashtable);
      // Wait for the above to be finished.
      BarrierArriveAndWait(pstate.grow_batches_barrier, WAIT_EVENT_HASH_GROW_BATCHES_REPARTITION);
    case PHJ_GROW_BATCHES_DECIDE:
      // Elect one participant to clean up and decide whether further
      // repartitioning is needed, or should be disabled because it's
      // not helping.
      if (BarrierArriveAndWait(pstate.grow_batches_barrier, WAIT_EVENT_HASH_GROW_BATCHES_DECIDE)) {
        let old_batches: ParallelHashJoinBatch = null;
        let space_exhausted: boolean = false;
        let extreme_skew_detected: boolean = false;
        // Make sure that we have the current dimensions and buckets.
        ExecParallelHashEnsureBatchAccessors(hashtable);
        ExecParallelHashTableSetCurrentBatch(hashtable, 0);
        old_batches = ParallelHashJoinBatch.of(dsa_get_address(hashtable.area, pstate.old_batches));
        // Are any of the new generation of batches exhausted?
        for (let i: number = 0; i < hashtable.nbatch; ++i) {
          let batch: ParallelHashJoinBatch = null;
          let old_batch: ParallelHashJoinBatch = null;
          let parent: number = 0;
          batch = ParallelHashJoinBatchAccessor.at(hashtable.batches, i).shared;
          if (batch.space_exhausted || batch.estimated_size > pstate.space_allowed) {
            space_exhausted = true;
          }
          parent = i % pstate.old_nbatch;
          old_batch = ParallelHashJoinBatch.from(old_batches, (88 + alignDown(sts_estimate(hashtable.parallel_state.nparticipants) + 7, 8) * 2) * parent);
          if (old_batch.space_exhausted || batch.estimated_size > pstate.space_allowed) {
            // Did this batch receive ALL of the tuples from its
            // parent batch?  That would indicate that further
            // repartitioning isn't going to help (the hash values
            // are probably all the same).
            if (batch.ntuples === ParallelHashJoinBatchAccessor.at(hashtable.batches, parent).shared.old_ntuples) {
              extreme_skew_detected = true;
            }
          }
        }
        // Don't keep growing if it's not helping or we'd overflow.
        if (extreme_skew_detected || hashtable.nbatch >= Math.trunc(INT_MAX / 2)) {
          pstate.growth = PHJ_GROWTH_DISABLED;
        } else if (space_exhausted) {
          pstate.growth = PHJ_GROWTH_NEED_MORE_BATCHES;
        } else {
          pstate.growth = PHJ_GROWTH_OK;
        }
        // Free the old batches in shared memory.
        dsa_free(hashtable.area, pstate.old_batches);
        pstate.old_batches = InvalidDsaPointer;
      }
    case PHJ_GROW_BATCHES_FINISH:
      // Wait for the above to complete.
      BarrierArriveAndWait(pstate.grow_batches_barrier, WAIT_EVENT_HASH_GROW_BATCHES_FINISH);
  }
}

/**
 * Repartition the tuples currently loaded into memory for inner batch 0
 * because the number of batches has been increased.  Some tuples are retained
 * in memory and some are written out to a later batch.
 */
export function ExecParallelHashRepartitionFirst(hashtable: HashJoinTableData): void {
  const chunk_shared = [0];
  let chunk: HashMemoryChunkData = null;
  while (chunk = ExecParallelHashPopChunkQueue(hashtable, chunk_shared)) {
    let idx: number = 0;
    // Repartition all tuples in this chunk.
    while (idx < chunk.used) {
      const hashTuple: HashJoinTupleData = HashJoinTupleData.from(chunk, 32 + idx);
      const tuple: MinimalTupleData = MinimalTupleData.from(hashTuple, 16);
      let copyTuple: HashJoinTupleData = null;
      const shared = [0];
      const bucketno = [0];
      const batchno = [0];
      ExecHashGetBucketAndBatch(hashtable, hashTuple.hashvalue, bucketno, batchno);
      if (batchno[0] === 0) {
        // It still belongs in batch 0.  Copy to a new chunk.
        copyTuple = ExecParallelHashTupleAlloc(hashtable, HJTUPLE_OVERHEAD + tuple.t_len, shared);
        copyTuple.hashvalue = hashTuple.hashvalue;
        memcpy(MinimalTupleData.from(copyTuple, 16), tuple, tuple.t_len);
        ExecParallelHashPushTuple(pg_atomic_uint32.at(hashtable.buckets.shared, bucketno[0]), copyTuple, shared[0]);
      } else {
        const tuple_size: number = alignDown(16 + tuple.t_len + 7, 8);
        // It belongs in a later batch.
        ParallelHashJoinBatchAccessor.at(hashtable.batches, batchno[0]).estimated_size += tuple_size;
        sts_puttuple(ParallelHashJoinBatchAccessor.at(hashtable.batches, batchno[0]).inner_tuples, refAt(hashTuple, 8, "u32"), tuple);
      }
      // Count this tuple.
      ++hashtable.batches.old_ntuples;
      ++ParallelHashJoinBatchAccessor.at(hashtable.batches, batchno[0]).ntuples;
      idx += alignDown(16 + MinimalTupleData.from(hashTuple, 16).t_len + 7, 8);
    }
    // Free this chunk.
    dsa_free(hashtable.area, chunk_shared[0]);
    CHECK_FOR_INTERRUPTS();
  }
}

/** Help repartition inner batches 1..n. */
export function ExecParallelHashRepartitionRest(hashtable: HashJoinTableData): void {
  const pstate: ParallelHashJoinState = hashtable.parallel_state;
  const old_nbatch: number = pstate.old_nbatch;
  let old_inner_tuples: Arr<SharedTuplestoreAccessor> = null;
  let old_batches: ParallelHashJoinBatch = null;
  let i: number = 0;
  // Get our hands on the previous generation of batches.
  old_batches = ParallelHashJoinBatch.of(dsa_get_address(hashtable.area, pstate.old_batches));
  old_inner_tuples = newArray(old_nbatch, null);
  for (i = 1; i < old_nbatch; ++i) {
    const shared: ParallelHashJoinBatch = ParallelHashJoinBatch.from(old_batches, (88 + alignDown(sts_estimate(hashtable.parallel_state.nparticipants) + 7, 8) * 2) * i);
    old_inner_tuples[i] = sts_attach(SharedTuplestore.from(shared, 88), ParallelWorkerNumber + 1, pstate.fileset);
  }
  // Join in the effort to repartition them.
  for (i = 1; i < old_nbatch; ++i) {
    let tuple: MinimalTupleData = null;
    const hashvalue = scalarBox("u32", 0);
    // Scan one partition from the previous generation.
    sts_begin_parallel_scan(old_inner_tuples[i]);
    while (tuple = sts_parallel_scan_next(old_inner_tuples[i], typed(hashvalue, "u32"))) {
      const tuple_size: number = alignDown(16 + tuple.t_len + 7, 8);
      const bucketno = [0];
      const batchno = [0];
      // Decide which partition it goes to in the new generation.
      ExecHashGetBucketAndBatch(hashtable, hashvalue[0], bucketno, batchno);
      ParallelHashJoinBatchAccessor.at(hashtable.batches, batchno[0]).estimated_size += tuple_size;
      ++ParallelHashJoinBatchAccessor.at(hashtable.batches, batchno[0]).ntuples;
      ++ParallelHashJoinBatchAccessor.at(hashtable.batches, i).old_ntuples;
      // Store the tuple its new batch.
      sts_puttuple(ParallelHashJoinBatchAccessor.at(hashtable.batches, batchno[0]).inner_tuples, typed(hashvalue, "u32"), tuple);
      CHECK_FOR_INTERRUPTS();
    }
    sts_end_parallel_scan(old_inner_tuples[i]);
  }
  pfree(old_inner_tuples);
}

/** Transfer the backend-local per-batch counters to the shared totals. */
export function ExecParallelHashMergeCounters(hashtable: HashJoinTableData): void {
  const pstate: ParallelHashJoinState = hashtable.parallel_state;
  let i: number = 0;
  LWLockAcquire(pstate.lock, LW_EXCLUSIVE);
  pstate.total_tuples = 0;
  for (i = 0; i < hashtable.nbatch; ++i) {
    const batch: ParallelHashJoinBatchAccessor = ParallelHashJoinBatchAccessor.at(hashtable.batches, i);
    batch.shared.size += batch.size;
    batch.shared.estimated_size += batch.estimated_size;
    batch.shared.ntuples += batch.ntuples;
    batch.shared.old_ntuples += batch.old_ntuples;
    batch.size = 0;
    batch.estimated_size = 0;
    batch.ntuples = 0;
    batch.old_ntuples = 0;
    pstate.total_tuples += batch.shared.ntuples;
  }
  LWLockRelease(pstate.lock);
}

/**
 * ExecHashIncreaseNumBuckets
 *   increase the original number of buckets in order to reduce
 *   number of tuples per bucket
 */
export function ExecHashIncreaseNumBuckets(hashtable: HashJoinTableData): void {
  const chains = hashtable.buckets.unshared;
  // do nothing if not an increase (it's called increase for a reason)
  if (hashtable.nbuckets >= hashtable.nbuckets_optimal) {
    return;
  }
  hashtable.nbuckets = hashtable.nbuckets_optimal;
  hashtable.log2_nbuckets = hashtable.log2_nbuckets_optimal;
  chains.empty(hashtable.nbuckets);
  // there is just one batch, so the bucket is all that's needed
  const heads = chains.heads, mask = hashtable.nbuckets - 1;
  for (let chunk = hashtable.chunks; chunk !== null; chunk = chunk.next.unshared) {
    const dv = chunk.$m.dv, start = chunk.$o + HASH_CHUNK_HEADER_SIZE, used = chunk.used, block = TupleChains.numberOf(chunk) << 12;
    for (let at = 0; at < used; ) {
      const o = start + at, bucket = dv.getUint32(o + 8, true) & mask;
      dv.setInt32(o, heads[bucket], true);
      heads[bucket] = block | at >> 3;
      at += (HJTUPLE_OVERHEAD + dv.getUint32(o + HJTUPLE_OVERHEAD, true) + 7) & -8;
    }
    // allow this loop to be cancellable
    CHECK_FOR_INTERRUPTS();
  }
}

export function ExecParallelHashIncreaseNumBuckets(hashtable: HashJoinTableData): void {
  const pstate: ParallelHashJoinState = hashtable.parallel_state;
  let i: number = 0;
  let chunk: HashMemoryChunkData = null;
  const chunk_s = [0];
  // It's unlikely, but we need to be prepared for new participants to show
  // up while we're in the middle of this operation so we need to switch on
  // barrier phase here.
  switch (BarrierPhase(pstate.grow_buckets_barrier) % 3) {
    case PHJ_GROW_BUCKETS_ELECT:
      // Elect one participant to prepare to increase nbuckets.
      if (BarrierArriveAndWait(pstate.grow_buckets_barrier, WAIT_EVENT_HASH_GROW_BUCKETS_ELECT)) {
        let size: number = 0;
        let buckets: pg_atomic_uint32 = null;
        // Double the size of the bucket array.
        pstate.nbuckets = pstate.nbuckets * 2;
        size = pstate.nbuckets * pg_atomic_uint32.$size;
        hashtable.batches.shared.size += Math.trunc(size / 2);
        dsa_free(hashtable.area, hashtable.batches.shared.buckets);
        hashtable.batches.shared.buckets = dsa_allocate_extended(hashtable.area, size, 0);
        buckets = pg_atomic_uint32.of(dsa_get_address(hashtable.area, hashtable.batches.shared.buckets));
        for (i = 0; i < pstate.nbuckets; ++i) {
          pg_atomic_init_u32(pg_atomic_uint32.at(buckets, i), InvalidDsaPointer);
        }
        // Put the chunk list onto the work queue.
        pstate.chunk_work_queue = hashtable.batches.shared.chunks;
        // Clear the flag.
        pstate.growth = PHJ_GROWTH_OK;
      }
    case PHJ_GROW_BUCKETS_REALLOCATE:
      // Wait for the above to complete.
      BarrierArriveAndWait(pstate.grow_buckets_barrier, WAIT_EVENT_HASH_GROW_BUCKETS_REALLOCATE);
    case PHJ_GROW_BUCKETS_REINSERT:
      // Reinsert all tuples into the hash table.
      ExecParallelHashEnsureBatchAccessors(hashtable);
      ExecParallelHashTableSetCurrentBatch(hashtable, 0);
      while (chunk = ExecParallelHashPopChunkQueue(hashtable, chunk_s)) {
        let idx: number = 0;
        while (idx < chunk.used) {
          const hashTuple: HashJoinTupleData = HashJoinTupleData.from(chunk, 32 + idx);
          const shared: dsa_pointer = chunk_s[0] + HASH_CHUNK_HEADER_SIZE + idx >>> 0;
          const bucketno = [0];
          const batchno = [0];
          ExecHashGetBucketAndBatch(hashtable, hashTuple.hashvalue, bucketno, batchno);
          // add the tuple to the proper bucket
          ExecParallelHashPushTuple(pg_atomic_uint32.at(hashtable.buckets.shared, bucketno[0]), hashTuple, shared);
          // advance index past the tuple
          idx += alignDown(16 + MinimalTupleData.from(hashTuple, 16).t_len + 7, 8);
        }
        // allow this loop to be cancellable
        CHECK_FOR_INTERRUPTS();
      }
      BarrierArriveAndWait(pstate.grow_buckets_barrier, WAIT_EVENT_HASH_GROW_BUCKETS_REINSERT);
  }
}

/**
 * ExecHashTableInsert
 *   insert a tuple into the hash table depending on the hash value
 *   it may just go to a temp file for later batches
 *
 * Note: the passed TupleTableSlot may contain a regular, minimal, or virtual
 * tuple; the minimal case in particular is certain to happen while reloading
 * tuples from batch files.  We could save some cycles in the regular-tuple
 * case by not forcing the slot contents into minimal form; not clear if it's
 * worth the messiness required.
 */
export function ExecHashTableInsert(hashtable: HashJoinTableData, slot: TupleTableSlot, hashvalue: number): void {
  const bucketno = [0];
  const batchno = [0];
  ExecHashGetBucketAndBatch(hashtable, hashvalue, bucketno, batchno);
  if (batchno[0] !== hashtable.curbatch) {
    // put the tuple into a temp file for later batches
    const shouldFree = [false], tuple = ExecFetchSlotMinimalTuple(slot, shouldFree);
    ExecHashJoinSaveTuple(tuple, hashvalue, subArr(hashtable.innerBatchFile, batchno[0]), hashtable);
    if (shouldFree[0]) {
      heap_free_minimal_tuple(tuple);
    }
    return;
  }
  let size: number, to: Ptr;
  const desc = slot.tts_tupleDescriptor;
  if (slot.tts_ops === TTSOpsVirtual && desc.natts <= MaxTupleAttributeNumber) {
    // values become a tuple right where it stays
    const start = minimalStart(desc.natts, slot.tts_isnull), len = start + heap_compute_data_size(desc, slot.tts_values, slot.tts_isnull);
    size = HJTUPLE_OVERHEAD + len;
    to = dense_alloc(hashtable, size);
    formMinimal(to.$m, to.$o + HJTUPLE_OVERHEAD, desc, slot.tts_values, slot.tts_isnull, start, len);
  } else {
    const shouldFree = [false], tuple = ExecFetchSlotMinimalTuple(slot, shouldFree);
    size = HJTUPLE_OVERHEAD + tuple.t_len;
    to = dense_alloc(hashtable, size);
    memcpy(new Ptr(to.$m, to.$o + HJTUPLE_OVERHEAD), tuple, tuple.t_len);
    // the match bit may be left over from another join
    const at = to.$o + HJTUPLE_OVERHEAD + 10;
    to.$m.dv.setUint16(at, to.$m.dv.getUint16(at, true) & ~HEAP_TUPLE_HAS_MATCH, true);
    if (shouldFree[0]) {
      heap_free_minimal_tuple(tuple);
    }
  }
  to.$m.dv.setUint32(to.$o + 8, hashvalue, true);
  const chains = hashtable.buckets.unshared;
  chains.add(bucketno[0], chains.last);
  // Increase the (optimal) number of buckets if we just exceeded the
  // NTUP_PER_BUCKET threshold, but only when there's still a single batch.
  if (hashtable.nbatch === 1 && hashtable.totalTuples - hashtable.skewTuples > hashtable.nbuckets_optimal * NTUP_PER_BUCKET) {
    // Guard against integer overflow and alloc size overflow
    if (hashtable.nbuckets_optimal <= Math.trunc(INT_MAX / 2) && hashtable.nbuckets_optimal * 2 <= Math.trunc(MaxAllocSize / 8)) {
      hashtable.nbuckets_optimal *= 2;
      hashtable.log2_nbuckets_optimal += 1;
    }
  }
  // Account for space used, and back off if we've used too much
  hashtable.spaceUsed += size;
  if (hashtable.spaceUsed > hashtable.spacePeak) {
    hashtable.spacePeak = hashtable.spaceUsed;
  }
  if (hashtable.spaceUsed + hashtable.nbuckets_optimal * 8 > hashtable.spaceAllowed) {
    ExecHashIncreaseNumBatches(hashtable);
  }
}

/**
 * ExecParallelHashTableInsert
 *   insert a tuple into a shared hash table or shared batch tuplestore
 */
export function ExecParallelHashTableInsert(hashtable: HashJoinTableData, slot: TupleTableSlot, hashvalue_in: number): void {
  const hashvalue = scalarBox("u32", hashvalue_in);
  let shouldFree = [false];
  let tuple: MinimalTupleData = null;
  let shared = [0];
  let bucketno = [0];
  let batchno = [0];
  tuple = ExecFetchSlotMinimalTuple(slot, shouldFree);
  retry$again: for (;;) {
    ExecHashGetBucketAndBatch(hashtable, hashvalue[0], bucketno, batchno);
    if (batchno[0] === 0) {
      let hashTuple: HashJoinTupleData = null;
      // Try to load it into memory.
      hashTuple = ExecParallelHashTupleAlloc(hashtable, HJTUPLE_OVERHEAD + tuple.t_len, shared);
      if (hashTuple === null) {
        continue retry$again;
      }
      // Store the hash value in the HashJoinTuple header.
      hashTuple.hashvalue = hashvalue[0];
      memcpy(MinimalTupleData.from(hashTuple, 16), tuple, tuple.t_len);
      HeapTupleHeaderClearMatch(MinimalTupleData.from(hashTuple, 16));
      // Push it onto the front of the bucket's list
      ExecParallelHashPushTuple(pg_atomic_uint32.at(hashtable.buckets.shared, bucketno[0]), hashTuple, shared[0]);
    } else {
      const tuple_size: number = alignDown(16 + tuple.t_len + 7, 8);
      // Try to preallocate space in the batch if necessary.
      if (ParallelHashJoinBatchAccessor.at(hashtable.batches, batchno[0]).preallocated < tuple_size) {
        if (!ExecParallelHashTuplePrealloc(hashtable, batchno[0], tuple_size)) {
          continue retry$again;
        }
      }
      ParallelHashJoinBatchAccessor.at(hashtable.batches, batchno[0]).preallocated -= tuple_size;
      sts_puttuple(ParallelHashJoinBatchAccessor.at(hashtable.batches, batchno[0]).inner_tuples, typed(hashvalue, "u32"), tuple);
    }
    ++ParallelHashJoinBatchAccessor.at(hashtable.batches, batchno[0]).ntuples;
    if (shouldFree[0]) {
      heap_free_minimal_tuple(tuple);
    }
    break;
  }
}

/**
 * Insert a tuple into the current hash table.  Unlike
 * ExecParallelHashTableInsert, this version is not prepared to send the tuple
 * to other batches or to run out of memory, and should only be called with
 * tuples that belong in the current batch once growth has been disabled.
 */
export function ExecParallelHashTableInsertCurrentBatch(hashtable: HashJoinTableData, slot: TupleTableSlot, hashvalue: number): void {
  const shouldFree = [false];
  const tuple: MinimalTupleData = ExecFetchSlotMinimalTuple(slot, shouldFree);
  let hashTuple: HashJoinTupleData = null;
  const shared = [0];
  const batchno = [0];
  const bucketno = [0];
  ExecHashGetBucketAndBatch(hashtable, hashvalue, bucketno, batchno);
  hashTuple = ExecParallelHashTupleAlloc(hashtable, HJTUPLE_OVERHEAD + tuple.t_len, shared);
  hashTuple.hashvalue = hashvalue;
  memcpy(MinimalTupleData.from(hashTuple, 16), tuple, tuple.t_len);
  HeapTupleHeaderClearMatch(MinimalTupleData.from(hashTuple, 16));
  ExecParallelHashPushTuple(pg_atomic_uint32.at(hashtable.buckets.shared, bucketno[0]), hashTuple, shared[0]);
  if (shouldFree[0]) {
    heap_free_minimal_tuple(tuple);
  }
}

/**
 * ExecHashGetBucketAndBatch
 *   Determine the bucket number and batch number for a hash value
 *
 * Note: on-the-fly increases of nbatch must not change the bucket number
 * for a given hash code (since we don't move tuples to different hash
 * chains), and must only cause the batch number to remain the same or
 * increase.  Our algorithm is
 *   bucketno = hashvalue MOD nbuckets
 *   batchno = ROR(hashvalue, log2_nbuckets) MOD nbatch
 * where nbuckets and nbatch are both expected to be powers of 2, so we can
 * do the computations by shifting and masking.  (This assumes that all hash
 * functions are good about randomizing all their output bits, else we are
 * likely to have very skewed bucket or batch occupancy.)
 *
 * nbuckets and log2_nbuckets may change while nbatch == 1 because of dynamic
 * bucket count growth.  Once we start batching, the value is fixed and does
 * not change over the course of the join (making it possible to compute batch
 * number the way we do here).
 *
 * nbatch is always a power of 2; we increase it only by doubling it.  This
 * effectively adds one more bit to the top of the batchno.  In very large
 * joins, we might run out of bits to add, so we do this by rotating the hash
 * value.  This causes batchno to steal bits from bucketno when the number of
 * virtual buckets exceeds 2^32.  It's better to have longer bucket chains
 * than to lose the ability to divide batches.
 */
export function ExecHashGetBucketAndBatch(hashtable: HashJoinTableData, hashvalue: number, bucketno: Arr<number>, batchno: Arr<number>): void {
  const nbuckets: number = hashtable.nbuckets >>> 0;
  const nbatch: number = hashtable.nbatch >>> 0;
  if (nbatch > 1) {
    bucketno[0] = (hashvalue & (nbuckets - 1) >>> 0) >>> 0 | 0;
    batchno[0] = (pg_rotate_right32(hashvalue, hashtable.log2_nbuckets) & (nbatch - 1) >>> 0) >>> 0 | 0;
  } else {
    bucketno[0] = (hashvalue & (nbuckets - 1) >>> 0) >>> 0 | 0;
    batchno[0] = 0;
  }
}

/**
 * ExecScanHashBucket
 *   scan a hash bucket for matches to the current outer tuple
 *
 * The current outer tuple must be stored in econtext->ecxt_outertuple.
 *
 * On success, the inner tuple is stored into hjstate->hj_CurTuple and
 * econtext->ecxt_innertuple, using hjstate->hj_HashTupleSlot as the slot
 * for the latter.
 */
export function ExecScanHashBucket(hjstate: HashJoinState, econtext: ExprContext): boolean {
  const hashtable = hjstate.hj_HashTable, hashvalue = hjstate.hj_CurHashValue, clauses = hjstate.hashclauses, slot = hjstate.hj_HashTupleSlot;
  const current = hjstate.hj_CurTuple;
  if (hjstate.hj_CurSkewBucketNo === INVALID_SKEW_BUCKET_NO) {
    const { mems, starts, heads } = hashtable.buckets.unshared;
    let id = current !== null ? current.$m.dv.getInt32(current.$o, true) : heads[hjstate.hj_CurBucketNo];
    while (id !== 0) {
      const m = mems[id >>> 12], o = starts[id >>> 12] + (id & 4095) * 8, dv = m.dv;
      if (dv.getUint32(o + 8, true) === hashvalue) {
        econtext.ecxt_innertuple = ExecStoreMinimalTuple(new MinimalTupleData(m, o + HJTUPLE_OVERHEAD), slot, false);
        if (ExecQualAndReset(clauses, econtext)) {
          hjstate.hj_CurTuple = new HashJoinTupleData(m, o);
          return true;
        }
      }
      id = dv.getInt32(o, true);
    }
    return false;
  }
  for (let tuple = current !== null ? current.next.unshared : hashtable.skewBucket[hjstate.hj_CurSkewBucketNo].tuples; tuple !== null; tuple = tuple.next.unshared) {
    if (tuple.hashvalue === hashvalue) {
      econtext.ecxt_innertuple = ExecStoreMinimalTuple(MinimalTupleData.from(tuple, HJTUPLE_OVERHEAD), slot, false);
      if (ExecQualAndReset(clauses, econtext)) {
        hjstate.hj_CurTuple = tuple;
        return true;
      }
    }
  }
  return false;
}

/**
 * ExecParallelScanHashBucket
 *   scan a hash bucket for matches to the current outer tuple
 *
 * The current outer tuple must be stored in econtext->ecxt_outertuple.
 *
 * On success, the inner tuple is stored into hjstate->hj_CurTuple and
 * econtext->ecxt_innertuple, using hjstate->hj_HashTupleSlot as the slot
 * for the latter.
 */
export function ExecParallelScanHashBucket(hjstate: HashJoinState, econtext: ExprContext): boolean {
  const hjclauses: ExprState = hjstate.hashclauses;
  const hashtable: HashJoinTableData = hjstate.hj_HashTable;
  let hashTuple: HashJoinTupleData = hjstate.hj_CurTuple;
  const hashvalue: number = hjstate.hj_CurHashValue;
  // hj_CurTuple is the address of the tuple last returned from the current
  // bucket, or NULL if it's time to start scanning a new bucket.
  if (hashTuple !== null) {
    hashTuple = ExecParallelHashNextTuple(hashtable, hashTuple);
  } else {
    hashTuple = ExecParallelHashFirstTuple(hashtable, hjstate.hj_CurBucketNo);
  }
  while (hashTuple !== null) {
    if (hashTuple.hashvalue === hashvalue) {
      let inntuple: TupleTableSlot = null;
      // insert hashtable's tuple into exec slot so ExecQual sees it
      inntuple = ExecStoreMinimalTuple(MinimalTupleData.from(hashTuple, 16), hjstate.hj_HashTupleSlot, false); // do not pfree
      econtext.ecxt_innertuple = inntuple;
      if (ExecQualAndReset(hjclauses, econtext)) {
        hjstate.hj_CurTuple = hashTuple;
        return true;
      }
    }
    hashTuple = ExecParallelHashNextTuple(hashtable, hashTuple);
  }
  // no match
  return false;
}

/**
 * ExecPrepHashTableForUnmatched
 *   set up for a series of ExecScanHashTableForUnmatched calls
 */
export function ExecPrepHashTableForUnmatched(hjstate: HashJoinState): void {
  // During this scan we use the HashJoinState fields as follows:
  //
  // hj_CurBucketNo: next regular bucket to scan
  // hj_CurSkewBucketNo: next skew bucket (an index into skewBucketNums)
  // hj_CurTuple: last tuple returned, or NULL to start next bucket
  hjstate.hj_CurBucketNo = 0;
  hjstate.hj_CurSkewBucketNo = 0;
  hjstate.hj_CurTuple = null;
}

/**
 * Decide if this process is allowed to run the unmatched scan.  If so, the
 * batch barrier is advanced to PHJ_BATCH_SCAN and true is returned.
 * Otherwise the batch is detached and false is returned.
 */
export function ExecParallelPrepHashTableForUnmatched(hjstate: HashJoinState): boolean {
  const hashtable: HashJoinTableData = hjstate.hj_HashTable;
  const curbatch: number = hashtable.curbatch;
  const batch: ParallelHashJoinBatch = ParallelHashJoinBatchAccessor.at(hashtable.batches, curbatch).shared;
  // It would not be deadlock-free to wait on the batch barrier, because it
  // is in PHJ_BATCH_PROBE phase, and thus processes attached to it have
  // already emitted tuples.  Therefore, we'll hold a wait-free election:
  // only one process can continue to the next phase, and all others detach
  // from this batch.  They can still go any work on other batches, if there
  // are any.
  if (!BarrierArriveAndDetachExceptLast(batch.batch_barrier)) {
    // This process considers the batch to be done.
    ParallelHashJoinBatchAccessor.at(hashtable.batches, hashtable.curbatch).done = true;
    // Make sure any temporary files are closed.
    sts_end_parallel_scan(ParallelHashJoinBatchAccessor.at(hashtable.batches, curbatch).inner_tuples);
    sts_end_parallel_scan(ParallelHashJoinBatchAccessor.at(hashtable.batches, curbatch).outer_tuples);
    // Track largest batch we've seen, which would normally happen in
    // ExecHashTableDetachBatch().
    hashtable.spacePeak = hashtable.spacePeak > batch.size + pg_atomic_uint32.$size * hashtable.nbuckets ? hashtable.spacePeak : batch.size + pg_atomic_uint32.$size * hashtable.nbuckets;
    hashtable.curbatch = -1;
    return false;
  }
  // Now we are alone with this batch.
  // Has another process decided to give up early and command all processes
  // to skip the unmatched scan?
  if (batch.skip_unmatched) {
    ParallelHashJoinBatchAccessor.at(hashtable.batches, hashtable.curbatch).done = true;
    ExecHashTableDetachBatch(hashtable);
    return false;
  }
  // Now prepare the process local state, just as for non-parallel join.
  ExecPrepHashTableForUnmatched(hjstate);
  return true;
}

/**
 * ExecScanHashTableForUnmatched
 *   scan the hash table for unmatched inner tuples
 *
 * On success, the inner tuple is stored into hjstate->hj_CurTuple and
 * econtext->ecxt_innertuple, using hjstate->hj_HashTupleSlot as the slot
 * for the latter.
 */
export function ExecScanHashTableForUnmatched(hjstate: HashJoinState, econtext: ExprContext): boolean {
  const hashtable = hjstate.hj_HashTable, chains = hashtable.buckets.unshared;
  const found = (tuple: HashJoinTupleData): boolean => {
    econtext.ecxt_innertuple = ExecStoreMinimalTuple(MinimalTupleData.from(tuple, HJTUPLE_OVERHEAD), hjstate.hj_HashTupleSlot, false);
    // Reset temp memory each time; although this function doesn't do any
    // qual eval, the caller will, so let's keep it parallel to ExecScanHashBucket.
    MemoryContextReset(econtext.ecxt_per_tuple_memory);
    hjstate.hj_CurTuple = tuple;
    return true;
  };
  let tuple = hjstate.hj_CurTuple;
  // the ordinary buckets come first
  if (hjstate.hj_CurSkewBucketNo === 0) {
    let id = tuple !== null ? tuple.$m.dv.getInt32(tuple.$o, true) : 0;
    for (;;) {
      while (id !== 0) {
        const m = chains.mems[id >>> 12], o = chains.starts[id >>> 12] + (id & 4095) * 8;
        if ((m.dv.getUint16(o + HJTUPLE_OVERHEAD + 10, true) & HEAP_TUPLE_HAS_MATCH) === 0) {
          return found(new HashJoinTupleData(m, o));
        }
        id = m.dv.getInt32(o, true);
      }
      if (hjstate.hj_CurBucketNo >= hashtable.nbuckets) {
        break;
      }
      id = chains.heads[hjstate.hj_CurBucketNo++];
      // allow this loop to be cancellable
      CHECK_FOR_INTERRUPTS();
    }
    tuple = null;
  } else if (tuple !== null) {
    tuple = tuple.next.unshared;
  }
  for (;;) {
    for (; tuple !== null; tuple = tuple.next.unshared) {
      if (!HeapTupleHeaderHasMatch(MinimalTupleData.from(tuple, HJTUPLE_OVERHEAD))) {
        return found(tuple);
      }
    }
    if (hjstate.hj_CurSkewBucketNo >= hashtable.nSkewBuckets) {
      break;
    }
    tuple = hashtable.skewBucket[hashtable.skewBucketNums[hjstate.hj_CurSkewBucketNo++]].tuples;
    CHECK_FOR_INTERRUPTS();
  }
  // no more unmatched tuples
  return false;
}

/**
 * ExecParallelScanHashTableForUnmatched
 *   scan the hash table for unmatched inner tuples, in parallel join
 *
 * On success, the inner tuple is stored into hjstate->hj_CurTuple and
 * econtext->ecxt_innertuple, using hjstate->hj_HashTupleSlot as the slot
 * for the latter.
 */
export function ExecParallelScanHashTableForUnmatched(hjstate: HashJoinState, econtext: ExprContext): boolean {
  const hashtable: HashJoinTableData = hjstate.hj_HashTable;
  let hashTuple: HashJoinTupleData = hjstate.hj_CurTuple;
  for (;;) {
    // hj_CurTuple is the address of the tuple last returned from the
    // current bucket, or NULL if it's time to start scanning a new
    // bucket.
    if (hashTuple !== null) {
      hashTuple = ExecParallelHashNextTuple(hashtable, hashTuple);
    } else if (hjstate.hj_CurBucketNo < hashtable.nbuckets) {
      hashTuple = ExecParallelHashFirstTuple(hashtable, hjstate.hj_CurBucketNo++);
    } else {
      break;
    }
    // finished all buckets
    while (hashTuple !== null) {
      if (!HeapTupleHeaderHasMatch(MinimalTupleData.from(hashTuple, 16))) {
        let inntuple: TupleTableSlot = null;
        // insert hashtable's tuple into exec slot
        inntuple = ExecStoreMinimalTuple(MinimalTupleData.from(hashTuple, 16), hjstate.hj_HashTupleSlot, false); // do not pfree
        econtext.ecxt_innertuple = inntuple;
        // Reset temp memory each time; although this function doesn't
        // do any qual eval, the caller will, so let's keep it
        // parallel to ExecScanHashBucket.
        MemoryContextReset(econtext.ecxt_per_tuple_memory);
        hjstate.hj_CurTuple = hashTuple;
        return true;
      }
      hashTuple = ExecParallelHashNextTuple(hashtable, hashTuple);
    }
    // allow this loop to be cancellable
    CHECK_FOR_INTERRUPTS();
  }
  // no more unmatched tuples
  return false;
}

/**
 * ExecHashTableReset
 *
 *   reset hash table header for new batch
 */
export function ExecHashTableReset(hashtable: HashJoinTableData): void {
  let oldcxt: MemoryContextData = null;
  const nbuckets: number = hashtable.nbuckets;
  // Release all the hash buckets and tuples acquired in the prior pass, and
  // reinitialize the context for a new pass.
  MemoryContextReset(hashtable.batchCxt);
  oldcxt = MemoryContextSwitchTo(hashtable.batchCxt);
  // Reallocate and reinitialize the hash bucket headers.
  hashtable.buckets.unshared = new TupleChains(nbuckets);
  hashtable.spaceUsed = 0;
  MemoryContextSwitchTo(oldcxt);
  // Forget the chunks (the memory was freed by the context reset above).
  hashtable.chunks = null;
}

/**
 * ExecHashTableResetMatchFlags
 *   Clear all the HeapTupleHeaderHasMatch flags in the table
 */
export function ExecHashTableResetMatchFlags(hashtable: HashJoinTableData): void {
  const { mems, starts, heads } = hashtable.buckets.unshared;
  for (let i = 0; i < hashtable.nbuckets; i++) {
    for (let id = heads[i]; id !== 0; ) {
      const dv = mems[id >>> 12].dv, o = starts[id >>> 12] + (id & 4095) * 8, at = o + HJTUPLE_OVERHEAD + 10;
      dv.setUint16(at, dv.getUint16(at, true) & ~HEAP_TUPLE_HAS_MATCH, true);
      id = dv.getInt32(o, true);
    }
  }
  // ... and the same for the skew buckets, if any
  for (let i = 0; i < hashtable.nSkewBuckets; i++) {
    for (let tuple = hashtable.skewBucket[hashtable.skewBucketNums[i]].tuples; tuple !== null; tuple = tuple.next.unshared) {
      HeapTupleHeaderClearMatch(MinimalTupleData.from(tuple, HJTUPLE_OVERHEAD));
    }
  }
}

export function ExecReScanHash(node: HashState): void {
  const outerPlan: PlanState = node.lefttree;
  // if chgParam of subnode is not null then plan will be re-scanned by
  // first ExecProcNode.
  if (outerPlan.chgParam === null) {
    ExecReScan(outerPlan);
  }
}

/**
 * ExecHashBuildSkewHash
 *
 *   Set up for skew optimization if we can identify the most common values
 *   (MCVs) of the outer relation's join key.  We make a skew hash bucket
 *   for the hash value of each MCV, up to the number of slots allowed
 *   based on available memory.
 */
export function ExecHashBuildSkewHash(hashstate: HashState, hashtable: HashJoinTableData, node: Hash, mcvsToUse: number): void {
  let statsTuple: HeapTupleData = null;
  // Do nothing if planner didn't identify the outer relation's join key
  if (node.skewTable === 0) {
    return;
  }
  // Also, do nothing if we don't have room for at least one skew bucket
  if (mcvsToUse <= 0) {
    return;
  }
  // Try to find the MCV statistics for the outer relation's join key.
  statsTuple = SearchSysCache3(STATRELATTINH, ObjectIdGetDatum(node.skewTable), Int16GetDatum(node.skewColumn), BoolGetDatum(node.skewInherit));
  if (statsTuple === null) {
    return;
  }
  const sslot = new AttStatsSlot();
  if (get_attstatsslot(sslot, statsTuple, STATISTIC_KIND_MCV, InvalidOid, ATTSTATSSLOT_VALUES | ATTSTATSSLOT_NUMBERS)) {
    let frac: number = 0;
    let nbuckets: number = 0;
    let i: number = 0;
    if (mcvsToUse > sslot.nvalues) {
      mcvsToUse = sslot.nvalues;
    }
    // Calculate the expected fraction of outer relation that will
    // participate in the skew optimization.  If this isn't at least
    // SKEW_MIN_OUTER_FRACTION, don't use skew optimization.
    frac = 0;
    for (i = 0; i < mcvsToUse; i++) {
      frac += sslot.numbers[i];
    }
    if (frac < SKEW_MIN_OUTER_FRACTION) {
      free_attstatsslot(sslot);
      ReleaseSysCache(statsTuple);
      return;
    }
    // Okay, set up the skew hashtable.
    //
    // skewBucket[] is an open addressing hashtable with a power of 2 size
    // that is greater than the number of MCV values.  (This ensures there
    // will be at least one null entry, so searches will always
    // terminate.)
    //
    // Note: this code could fail if mcvsToUse exceeds INT_MAX/8 or
    // MaxAllocSize/sizeof(void *)/8, but that is not currently possible
    // since we limit pg_statistic entries to much less than that.
    nbuckets = pg_nextpower2_32(mcvsToUse + 1 >>> 0) | 0;
    // use two more bits just to help avoid collisions
    nbuckets <<= 2;
    hashtable.skewEnabled = true;
    hashtable.skewBucketLen = nbuckets;
    // We allocate the bucket memory in the hashtable's batch context. It
    // is only needed during the first batch, and this ensures it will be
    // automatically removed once the first batch is done.
    hashtable.skewBucket = newArray(nbuckets, null);
    hashtable.skewBucketNums = numbers(Int32Array, mcvsToUse);
    hashtable.spaceUsed += nbuckets * 8 + mcvsToUse * 4;
    hashtable.spaceUsedSkew += nbuckets * 8 + mcvsToUse * 4;
    if (hashtable.spaceUsed > hashtable.spacePeak) {
      hashtable.spacePeak = hashtable.spaceUsed;
    }
    // Create a skew bucket for each MCV hash value.
    //
    // Note: it is very important that we create the buckets in order of
    // decreasing MCV frequency.  If we have to remove some buckets, they
    // must be removed in reverse order of creation (see notes in
    // ExecHashRemoveNextSkewBucket) and we want the least common MCVs to
    // be removed first.
    for (i = 0; i < mcvsToUse; i++) {
      let hashvalue: number = 0;
      let bucket: number = 0;
      hashvalue = DatumGetUInt32(FunctionCall1Coll(hashstate.skew_hashfunction, hashstate.skew_collation, sslot.values[i]));
      // While we have not hit a hole in the hashtable and have not hit
      // the desired bucket, we have collided with some previous hash
      // value, so try the next bucket location.  NB: this code must
      // match ExecHashGetSkewBucket.
      bucket = (hashvalue & nbuckets - 1 >>> 0) >>> 0 | 0;
      while (hashtable.skewBucket[bucket] !== null && hashtable.skewBucket[bucket].hashvalue !== hashvalue) {
        bucket = bucket + 1 & nbuckets - 1;
      }
      // If we found an existing bucket with the same hashvalue, leave
      // it alone.  It's okay for two MCVs to share a hashvalue.
      if (hashtable.skewBucket[bucket] !== null) {
        continue;
      }
      // Okay, create a new skew bucket for this hashvalue.
      hashtable.skewBucket[bucket] = new HashSkewBucket();
      hashtable.skewBucket[bucket].hashvalue = hashvalue;
      hashtable.skewBucket[bucket].tuples = null;
      hashtable.skewBucketNums[hashtable.nSkewBuckets] = bucket;
      hashtable.nSkewBuckets++;
      hashtable.spaceUsed += 16;
      hashtable.spaceUsedSkew += 16;
      if (hashtable.spaceUsed > hashtable.spacePeak) {
        hashtable.spacePeak = hashtable.spaceUsed;
      }
    }
    free_attstatsslot(sslot);
  }
  ReleaseSysCache(statsTuple);
}

/**
 * ExecHashGetSkewBucket
 *
 *   Returns the index of the skew bucket for this hashvalue,
 *   or INVALID_SKEW_BUCKET_NO if the hashvalue is not
 *   associated with any active skew bucket.
 */
export function ExecHashGetSkewBucket(hashtable: HashJoinTableData, hashvalue: number): number {
  let bucket: number = 0;
  // Always return INVALID_SKEW_BUCKET_NO if not doing skew optimization (in
  // particular, this happens after the initial batch is done).
  if (!hashtable.skewEnabled) {
    return INVALID_SKEW_BUCKET_NO;
  }
  // Since skewBucketLen is a power of 2, we can do a modulo by ANDing.
  bucket = (hashvalue & hashtable.skewBucketLen - 1 >>> 0) >>> 0 | 0;
  // While we have not hit a hole in the hashtable and have not hit the
  // desired bucket, we have collided with some other hash value, so try the
  // next bucket location.
  while (hashtable.skewBucket[bucket] !== null && hashtable.skewBucket[bucket].hashvalue !== hashvalue) {
    bucket = bucket + 1 & hashtable.skewBucketLen - 1;
  }
  // Found the desired bucket?
  if (hashtable.skewBucket[bucket] !== null) {
    return bucket;
  }
  // There must not be any hashtable entry for this hash value.
  return INVALID_SKEW_BUCKET_NO;
}

/**
 * ExecHashSkewTableInsert
 *
 *   Insert a tuple into the skew hashtable.
 *
 * This should generally match up with the current-batch case in
 * ExecHashTableInsert.
 */
export function ExecHashSkewTableInsert(hashtable: HashJoinTableData, slot: TupleTableSlot, hashvalue: number, bucketNumber: number): void {
  const shouldFree = [false];
  const tuple: MinimalTupleData = ExecFetchSlotMinimalTuple(slot, shouldFree);
  let hashTuple: HashJoinTupleData = null;
  let hashTupleSize: number = 0;
  // Create the HashJoinTuple
  hashTupleSize = HJTUPLE_OVERHEAD + tuple.t_len | 0;
  hashTuple = HashJoinTupleData.allocIn(hashtable.batchCxt, hashTupleSize);
  hashTuple.hashvalue = hashvalue;
  memcpy(MinimalTupleData.from(hashTuple, 16), tuple, tuple.t_len);
  HeapTupleHeaderClearMatch(MinimalTupleData.from(hashTuple, 16));
  // Push it onto the front of the skew bucket's list
  hashTuple.next.unshared = hashtable.skewBucket[bucketNumber].tuples;
  hashtable.skewBucket[bucketNumber].tuples = hashTuple;
  // Account for space used, and back off if we've used too much
  hashtable.skewTuples += 1;
  hashtable.spaceUsed += hashTupleSize;
  hashtable.spaceUsedSkew += hashTupleSize;
  if (hashtable.spaceUsed > hashtable.spacePeak) {
    hashtable.spacePeak = hashtable.spaceUsed;
  }
  while (hashtable.spaceUsedSkew > hashtable.spaceAllowedSkew) {
    ExecHashRemoveNextSkewBucket(hashtable);
  }
  // Check we are not over the total spaceAllowed, either
  if (hashtable.spaceUsed > hashtable.spaceAllowed) {
    ExecHashIncreaseNumBatches(hashtable);
  }
  if (shouldFree[0]) {
    heap_free_minimal_tuple(tuple);
  }
}

/**
 *   ExecHashRemoveNextSkewBucket
 *
 *   Remove the least valuable skew bucket by pushing its tuples into
 *   the main hash table.
 */
export function ExecHashRemoveNextSkewBucket(hashtable: HashJoinTableData): void {
  let bucketToRemove: number = 0;
  let bucket: HashSkewBucket = null;
  let hashvalue: number = 0;
  const bucketno = [0];
  const batchno = [0];
  let hashTuple: HashJoinTupleData = null;
  // Locate the bucket to remove
  bucketToRemove = hashtable.skewBucketNums[hashtable.nSkewBuckets - 1];
  bucket = hashtable.skewBucket[bucketToRemove];
  // Calculate which bucket and batch the tuples belong to in the main
  // hashtable.  They all have the same hash value, so it's the same for all
  // of them.  Also note that it's not possible for nbatch to increase while
  // we are processing the tuples.
  hashvalue = bucket.hashvalue;
  ExecHashGetBucketAndBatch(hashtable, hashvalue, bucketno, batchno);
  // Process all tuples in the bucket
  hashTuple = bucket.tuples;
  while (hashTuple !== null) {
    const nextHashTuple: HashJoinTupleData = hashTuple.next.unshared;
    let tuple: MinimalTupleData = null;
    let tupleSize: number = 0;
    // This code must agree with ExecHashTableInsert.  We do not use
    // ExecHashTableInsert directly as ExecHashTableInsert expects a
    // TupleTableSlot while we already have HashJoinTuples.
    tuple = MinimalTupleData.from(hashTuple, 16);
    tupleSize = HJTUPLE_OVERHEAD + tuple.t_len;
    // Decide whether to put the tuple in the hash table or a temp file
    if (batchno[0] === hashtable.curbatch) {
      // Move the tuple to the main hash table
      let copyTuple: HashJoinTupleData = null;
      // We must copy the tuple into the dense storage, else it will not
      // be found by, eg, ExecHashIncreaseNumBatches.
      copyTuple = HashJoinTupleData.of(dense_alloc(hashtable, tupleSize));
      memcpy(copyTuple, hashTuple, tupleSize);
      pfree(hashTuple);
      hashtable.buckets.unshared.add(bucketno[0], hashtable.buckets.unshared.last);
      // We have reduced skew space, but overall space doesn't change
      hashtable.spaceUsedSkew -= tupleSize;
    } else {
      // Put the tuple into a temp file for later batches
      ExecHashJoinSaveTuple(tuple, hashvalue, subArr(hashtable.innerBatchFile, batchno[0]), hashtable);
      pfree(hashTuple);
      hashtable.spaceUsed -= tupleSize;
      hashtable.spaceUsedSkew -= tupleSize;
    }
    // We must reduce skewTuples, but totalTuples doesn't change since it
    // counts both main and skew tuples.
    hashtable.skewTuples -= 1;
    hashTuple = nextHashTuple;
    // allow this loop to be cancellable
    CHECK_FOR_INTERRUPTS();
  }
  // Free the bucket struct itself and reset the hashtable entry to NULL.
  //
  // NOTE: this is not nearly as simple as it looks on the surface, because
  // of the possibility of collisions in the hashtable.  Suppose that hash
  // values A and B collide at a particular hashtable entry, and that A was
  // entered first so B gets shifted to a different table entry.  If we were
  // to remove A first then ExecHashGetSkewBucket would mistakenly start
  // reporting that B is not in the hashtable, because it would hit the NULL
  // before finding B.  However, we always remove entries in the reverse
  // order of creation, so this failure cannot happen.
  hashtable.skewBucket[bucketToRemove] = null;
  hashtable.nSkewBuckets--;
  pfree(bucket);
  hashtable.spaceUsed -= 16;
  hashtable.spaceUsedSkew -= 16;
  // If we have removed all skew buckets then give up on skew optimization.
  // Release the arrays since they aren't useful any more.
  if (hashtable.nSkewBuckets === 0) {
    hashtable.skewEnabled = false;
    pfree(hashtable.skewBucket);
    pfree(typed(hashtable.skewBucketNums, "i32"));
    hashtable.skewBucket = null;
    hashtable.skewBucketNums = null;
    hashtable.spaceUsed -= hashtable.spaceUsedSkew;
    hashtable.spaceUsedSkew = 0;
  }
}

/**
 * Build a tuplestore suitable for holding null-keyed input tuples.
 * (This function doesn't care whether it's for outer or inner tuples.)
 *
 * Note that in a parallel hash join, each worker has its own tuplestore(s)
 * for these.  There's no need to interact with other workers to decide
 * what to do with them.  So they're always in private storage.
 */
export function ExecHashBuildNullTupleStore(hashtable: HashJoinTableData): Tuplestorestate {
  let tstore: Tuplestorestate = null;
  let oldcxt: MemoryContextData = null;
  // We keep the tuplestore in the hashCxt to ensure it won't go away too
  // soon.  Size it at work_mem/16 so that it doesn't bloat the node's space
  // consumption too much.
  oldcxt = MemoryContextSwitchTo(hashtable.hashCxt);
  tstore = tuplestore_begin_heap(false, false, Math.trunc(work_mem / 16));
  MemoryContextSwitchTo(oldcxt);
  return tstore;
}

/** Reserve space in the DSM segment for instrumentation data. */
export function ExecHashEstimate(node: HashState, pcxt: ParallelContext): void {
  let size: number = 0;
  // don't need this if not instrumenting or no workers
  if (node.instrument === null || pcxt.nworkers === 0) {
    return;
  }
  size = mul_size(pcxt.nworkers, HashInstrumentation.$size);
  size = add_size(size, 8 /* hinstrument */);
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(size + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
}

/**
 * Set up a space in the DSM for all workers to record instrumentation data
 * about their hash table.
 */
export function ExecHashInitializeDSM(node: HashState, pcxt: ParallelContext): void {
  let size: number = 0;
  // don't need this if not instrumenting or no workers
  if (node.instrument === null || pcxt.nworkers === 0) {
    return;
  }
  size = 8 /* hinstrument */ + pcxt.nworkers * HashInstrumentation.$size;
  node.shared_info = SharedHashInfo.of(shm_toc_allocate(pcxt.toc, size));
  // Each per-worker area must start out as zeroes.
  memset(node.shared_info, 0, size);
  node.shared_info.num_workers = pcxt.nworkers;
  shm_toc_insert(pcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id)), node.shared_info);
}

/**
 * Locate the DSM space for hash table instrumentation data that we'll write
 * to at shutdown time.
 */
export function ExecHashInitializeWorker(node: HashState, pwcxt: ParallelWorkerContext): void {
  let shared_info: SharedHashInfo = null;
  // don't need this if not instrumenting
  if (node.instrument === null) {
    return;
  }
  // Find our entry in the shared area, and set up a pointer to it so that
  // we'll accumulate stats there when shutting down or rebuilding the hash
  // table.
  shared_info = SharedHashInfo.of(shm_toc_lookup(pwcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id)), false));
  node.hinstrument = HashInstrumentation.at(shared_info.hinstrument, ParallelWorkerNumber);
}

/**
 * Collect EXPLAIN stats if needed, saving them into DSM memory if
 * ExecHashInitializeWorker was called, or local storage if not.  In the
 * parallel case, this must be done in ExecShutdownHash() rather than
 * ExecEndHash() because the latter runs after we've detached from the DSM
 * segment.
 */
export function ExecShutdownHash(node: HashState): void {
  // Allocate save space if EXPLAIN'ing and we didn't do so already
  if (node.instrument !== null && node.hinstrument === null) {
    node.hinstrument = HashInstrumentation.palloc();
  }
  // Now accumulate data for the current (final) hash table
  if (node.hinstrument !== null && node.hashtable !== null) {
    ExecHashAccumInstrumentation(node.hinstrument, node.hashtable);
  }
}

/**
 * Retrieve instrumentation data from workers before the DSM segment is
 * detached, so that EXPLAIN can access it.
 */
export function ExecHashRetrieveInstrumentation(node: HashState): void {
  const shared_info: SharedHashInfo = node.shared_info;
  let size: number = 0;
  if (shared_info === null) {
    return;
  }
  // Replace node->shared_info with a copy in backend-local memory.
  size = 8 /* hinstrument */ + shared_info.num_workers * HashInstrumentation.$size;
  node.shared_info = SharedHashInfo.palloc(size);
  memcpy(node.shared_info, shared_info, size);
}

/**
 * Accumulate instrumentation data from 'hashtable' into an
 * initially-zeroed HashInstrumentation struct.
 *
 * This is used to merge information across successive hash table instances
 * within a single plan node.  We take the maximum values of each interesting
 * number.  The largest nbuckets and largest nbatch values might have occurred
 * in different instances, so there's some risk of confusion from reporting
 * unrelated numbers; but there's a bigger risk of misdiagnosing a performance
 * issue if we don't report the largest values.  Similarly, we want to report
 * the largest spacePeak regardless of whether it happened in the same
 * instance as the largest nbuckets or nbatch.  All the instances should have
 * the same nbuckets_original and nbatch_original; but there's little value
 * in depending on that here, so handle them the same way.
 */
export function ExecHashAccumInstrumentation(instrument: HashInstrumentation, hashtable: HashJoinTableData): void {
  instrument.nbuckets = instrument.nbuckets > hashtable.nbuckets ? instrument.nbuckets : hashtable.nbuckets;
  instrument.nbuckets_original = instrument.nbuckets_original > hashtable.nbuckets_original ? instrument.nbuckets_original : hashtable.nbuckets_original;
  instrument.nbatch = instrument.nbatch > hashtable.nbatch ? instrument.nbatch : hashtable.nbatch;
  instrument.nbatch_original = instrument.nbatch_original > hashtable.nbatch_original ? instrument.nbatch_original : hashtable.nbatch_original;
  instrument.space_peak = instrument.space_peak > hashtable.spacePeak ? instrument.space_peak : hashtable.spacePeak;
}

/** Allocate 'size' bytes from the currently active HashMemoryChunk */
export function dense_alloc(hashtable: HashJoinTableData, size: number): any {
  const chains = hashtable.buckets.unshared, top = hashtable.chunks;
  // just in case the size is not already aligned properly
  size = alignDown(size + 7, 8);
  if (size > HASH_CHUNK_THRESHOLD) {
    // a chunk of its own, behind the first, which still has room
    const chunk = HashMemoryChunkData.allocIn(hashtable.batchCxt, HASH_CHUNK_HEADER_SIZE + size);
    chunk.maxlen = size;
    chunk.used = size;
    chunk.ntuples = 1;
    if (top !== null) {
      chunk.next.$set(top.next);
      top.next.unshared = chunk;
    } else {
      chunk.next.unshared = null;
      hashtable.chunks = chunk;
    }
    chains.last = chains.number(chunk) << 12;
    return chunk.$add(HASH_CHUNK_HEADER_SIZE);
  }
  if (top !== null) {
    const dv = top.$m.dv, o = top.$o, used = dv.getUint32(o + 16, true);
    if (dv.getUint32(o + 8, true) - used >= size) {
      dv.setUint32(o + 16, used + size, true);
      dv.setInt32(o + 0, dv.getInt32(o + 0, true) + 1, true);
      chains.last = TupleChains.numberOf(top) << 12 | used >> 3;
      return new Ptr(top.$m, o + HASH_CHUNK_HEADER_SIZE + used);
    }
  }
  const chunk = HashMemoryChunkData.allocIn(hashtable.batchCxt, HASH_CHUNK_HEADER_SIZE + HASH_CHUNK_SIZE);
  // tuples are formed in it, with nothing but zeros between their values
  memset(chunk, 0, HASH_CHUNK_HEADER_SIZE + HASH_CHUNK_SIZE);
  chunk.maxlen = HASH_CHUNK_SIZE;
  chunk.used = size;
  chunk.ntuples = 1;
  chunk.next.unshared = top;
  hashtable.chunks = chunk;
  chains.last = chains.number(chunk) << 12;
  return chunk.$add(HASH_CHUNK_HEADER_SIZE);
}

/**
 * Allocate space for a tuple in shared dense storage.  This is equivalent to
 * dense_alloc but for Parallel Hash using shared memory.
 *
 * While loading a tuple into shared memory, we might run out of memory and
 * decide to repartition, or determine that the load factor is too high and
 * decide to expand the bucket array, or discover that another participant has
 * commanded us to help do that.  Return NULL if number of buckets or batches
 * has changed, indicating that the caller must retry (considering the
 * possibility that the tuple no longer belongs in the same batch).
 */
export function ExecParallelHashTupleAlloc(hashtable: HashJoinTableData, size: number, shared: Arr<dsa_pointer>): HashJoinTupleData {
  const pstate: ParallelHashJoinState = hashtable.parallel_state;
  let chunk_shared: dsa_pointer = 0;
  let chunk: HashMemoryChunkData = null;
  let chunk_size: number = 0;
  let result: HashJoinTupleData = null;
  const curbatch: number = hashtable.curbatch;
  size = alignDown(size + 7, 8);
  // Fast path: if there is enough space in this backend's current chunk,
  // then we can allocate without any locking.
  chunk = hashtable.current_chunk;
  if (chunk !== null && size <= HASH_CHUNK_THRESHOLD && chunk.maxlen - chunk.used >= size) {
    chunk_shared = hashtable.current_chunk_shared;
    shared[0] = chunk_shared + HASH_CHUNK_HEADER_SIZE + chunk.used >>> 0;
    result = HashJoinTupleData.from(chunk, 32 + chunk.used);
    chunk.used += size;
    return result;
  }
  // Slow path: try to allocate a new chunk.
  LWLockAcquire(pstate.lock, LW_EXCLUSIVE);
  // Check if we need to help increase the number of buckets or batches.
  if (pstate.growth === PHJ_GROWTH_NEED_MORE_BATCHES || pstate.growth === PHJ_GROWTH_NEED_MORE_BUCKETS) {
    const growth: ParallelHashGrowth = pstate.growth;
    hashtable.current_chunk = null;
    LWLockRelease(pstate.lock);
    // Another participant has commanded us to help grow.
    if (growth === PHJ_GROWTH_NEED_MORE_BATCHES) {
      ExecParallelHashIncreaseNumBatches(hashtable);
    } else if (growth === PHJ_GROWTH_NEED_MORE_BUCKETS) {
      ExecParallelHashIncreaseNumBuckets(hashtable);
    }
    // The caller must retry.
    return null;
  }
  // Oversized tuples get their own chunk.
  if (size > HASH_CHUNK_THRESHOLD) {
    chunk_size = size + HASH_CHUNK_HEADER_SIZE;
  } else {
    chunk_size = HASH_CHUNK_SIZE;
  }
  // Check if it's time to grow batches or buckets.
  if (pstate.growth !== PHJ_GROWTH_DISABLED) {
    // Check if our space limit would be exceeded.  To avoid choking on
    // very large tuples or very low hash_mem setting, we'll always allow
    // each backend to allocate at least one chunk.
    if (hashtable.batches.at_least_one_chunk && hashtable.batches.shared.size + chunk_size > pstate.space_allowed) {
      pstate.growth = PHJ_GROWTH_NEED_MORE_BATCHES;
      hashtable.batches.shared.space_exhausted = true;
      LWLockRelease(pstate.lock);
      return null;
    }
    // Check if our load factor limit would be exceeded.
    if (hashtable.nbatch === 1) {
      hashtable.batches.shared.ntuples += hashtable.batches.ntuples;
      hashtable.batches.ntuples = 0;
      // Guard against integer overflow and alloc size overflow
      if (hashtable.batches.shared.ntuples + 1 > hashtable.nbuckets * NTUP_PER_BUCKET && hashtable.nbuckets < Math.trunc(INT_MAX / 2) && hashtable.nbuckets * 2 <= Math.trunc(MaxAllocSize / pg_atomic_uint32.$size)) {
        pstate.growth = PHJ_GROWTH_NEED_MORE_BUCKETS;
        LWLockRelease(pstate.lock);
        return null;
      }
    }
  }
  // We are cleared to allocate a new chunk.
  chunk_shared = dsa_allocate_extended(hashtable.area, chunk_size, 0);
  ParallelHashJoinBatchAccessor.at(hashtable.batches, curbatch).shared.size += chunk_size;
  ParallelHashJoinBatchAccessor.at(hashtable.batches, curbatch).at_least_one_chunk = true;
  // Set up the chunk.
  chunk = HashMemoryChunkData.of(dsa_get_address(hashtable.area, chunk_shared));
  shared[0] = chunk_shared + HASH_CHUNK_HEADER_SIZE >>> 0;
  chunk.maxlen = chunk_size - HASH_CHUNK_HEADER_SIZE;
  chunk.used = size;
  // Push it onto the list of chunks, so that it can be found if we need to
  // increase the number of buckets or batches (batch 0 only) and later for
  // freeing the memory (all batches).
  chunk.$m.setU32(chunk.$o + 24 /* next.shared */, ParallelHashJoinBatchAccessor.at(hashtable.batches, curbatch).shared.chunks);
  ParallelHashJoinBatchAccessor.at(hashtable.batches, curbatch).shared.chunks = chunk_shared;
  if (size <= HASH_CHUNK_THRESHOLD) {
    // Make this the current chunk so that we can use the fast path to
    // fill the rest of it up in future calls.
    hashtable.current_chunk = chunk;
    hashtable.current_chunk_shared = chunk_shared;
  }
  LWLockRelease(pstate.lock);
  result = HashJoinTupleData.from(chunk, 32);
  return result;
}

/**
 * One backend needs to set up the shared batch state including tuplestores.
 * Other backends will ensure they have correctly configured accessors by
 * called ExecParallelHashEnsureBatchAccessors().
 */
export function ExecParallelHashJoinSetUpBatches(hashtable: HashJoinTableData, nbatch: number): void {
  const pstate: ParallelHashJoinState = hashtable.parallel_state;
  let batches: ParallelHashJoinBatch = null;
  let oldcxt: MemoryContextData = null;
  let i: number = 0;
  // Allocate space.
  pstate.batches = dsa_allocate_extended(hashtable.area, (88 + alignDown(sts_estimate(hashtable.parallel_state.nparticipants) + 7, 8) * 2) * nbatch, 0x4);
  pstate.nbatch = nbatch;
  batches = ParallelHashJoinBatch.of(dsa_get_address(hashtable.area, pstate.batches));
  // Use hash join spill memory context to allocate accessors, including
  // buffers for the temporary files.
  oldcxt = MemoryContextSwitchTo(hashtable.spillCxt);
  // Allocate this backend's accessor array.
  hashtable.nbatch = nbatch;
  hashtable.batches = allocObjs(ParallelHashJoinBatchAccessor, hashtable.nbatch);
  // Set up the shared state, tuplestores and backend-local accessors.
  for (i = 0; i < hashtable.nbatch; ++i) {
    const accessor: ParallelHashJoinBatchAccessor = ParallelHashJoinBatchAccessor.at(hashtable.batches, i);
    const shared: ParallelHashJoinBatch = ParallelHashJoinBatch.from(batches, (88 + alignDown(sts_estimate(hashtable.parallel_state.nparticipants) + 7, 8) * 2) * i);
    // All members of shared were zero-initialized.  We just need to set
    // up the Barrier.
    BarrierInit(shared.batch_barrier, 0);
    if (i === 0) {
      // Batch 0 doesn't need to be loaded.
      BarrierAttach(shared.batch_barrier);
      while (BarrierPhase(shared.batch_barrier) < PHJ_BATCH_PROBE) {
        BarrierArriveAndWait(shared.batch_barrier, 0);
      }
      BarrierDetach(shared.batch_barrier);
    }
    // Initialize accessor state.  All members were zero-initialized.
    accessor.shared = shared;
    const name = newBytes(1024);
    // Initialize the shared tuplestores.
    pg_snprintf(name, 1024, "i%dof%d", i, hashtable.nbatch);
    accessor.inner_tuples = sts_initialize(SharedTuplestore.from(shared, 88), pstate.nparticipants, ParallelWorkerNumber + 1, 4, SHARED_TUPLESTORE_SINGLE_PASS, pstate.fileset, name);
    pg_snprintf(name, 1024, "o%dof%d", i, hashtable.nbatch);
    accessor.outer_tuples = sts_initialize(SharedTuplestore.from(SharedTuplestore.from(shared, 88), alignDown(sts_estimate(pstate.nparticipants) + 7, 8)), pstate.nparticipants, ParallelWorkerNumber + 1, 4, SHARED_TUPLESTORE_SINGLE_PASS, pstate.fileset, name);
  }
  MemoryContextSwitchTo(oldcxt);
}

/** Free the current set of ParallelHashJoinBatchAccessor objects. */
export function ExecParallelHashCloseBatchAccessors(hashtable: HashJoinTableData): void {
  let i: number = 0;
  for (i = 0; i < hashtable.nbatch; ++i) {
    // Make sure no files are left open.
    sts_end_write(ParallelHashJoinBatchAccessor.at(hashtable.batches, i).inner_tuples);
    sts_end_write(ParallelHashJoinBatchAccessor.at(hashtable.batches, i).outer_tuples);
    sts_end_parallel_scan(ParallelHashJoinBatchAccessor.at(hashtable.batches, i).inner_tuples);
    sts_end_parallel_scan(ParallelHashJoinBatchAccessor.at(hashtable.batches, i).outer_tuples);
  }
  pfree(hashtable.batches);
  hashtable.batches = null;
}

/**
 * Make sure this backend has up-to-date accessors for the current set of
 * batches.
 */
export function ExecParallelHashEnsureBatchAccessors(hashtable: HashJoinTableData): void {
  const pstate: ParallelHashJoinState = hashtable.parallel_state;
  let batches: ParallelHashJoinBatch = null;
  let oldcxt: MemoryContextData = null;
  let i: number = 0;
  if (hashtable.batches !== null) {
    if (hashtable.nbatch === pstate.nbatch) {
      return;
    }
    ExecParallelHashCloseBatchAccessors(hashtable);
  }
  // We should never see a state where the batch-tracking array is freed,
  // because we should have given up sooner if we join when the build
  // barrier has reached the PHJ_BUILD_FREE phase.
  // Use hash join spill memory context to allocate accessors, including
  // buffers for the temporary files.
  oldcxt = MemoryContextSwitchTo(hashtable.spillCxt);
  // Allocate this backend's accessor array.
  hashtable.nbatch = pstate.nbatch;
  hashtable.batches = allocObjs(ParallelHashJoinBatchAccessor, hashtable.nbatch);
  // Find the base of the pseudo-array of ParallelHashJoinBatch objects.
  batches = ParallelHashJoinBatch.of(dsa_get_address(hashtable.area, pstate.batches));
  // Set up the accessor array and attach to the tuplestores.
  for (i = 0; i < hashtable.nbatch; ++i) {
    const accessor: ParallelHashJoinBatchAccessor = ParallelHashJoinBatchAccessor.at(hashtable.batches, i);
    const shared: ParallelHashJoinBatch = ParallelHashJoinBatch.from(batches, (88 + alignDown(sts_estimate(hashtable.parallel_state.nparticipants) + 7, 8) * 2) * i);
    accessor.shared = shared;
    accessor.preallocated = 0;
    accessor.done = false;
    accessor.outer_eof = false;
    accessor.inner_tuples = sts_attach(SharedTuplestore.from(shared, 88), ParallelWorkerNumber + 1, pstate.fileset);
    accessor.outer_tuples = sts_attach(SharedTuplestore.from(SharedTuplestore.from(shared, 88), alignDown(sts_estimate(pstate.nparticipants) + 7, 8)), ParallelWorkerNumber + 1, pstate.fileset);
  }
  MemoryContextSwitchTo(oldcxt);
}

/** Allocate an empty shared memory hash table for a given batch. */
export function ExecParallelHashTableAlloc(hashtable: HashJoinTableData, batchno: number): void {
  const batch: ParallelHashJoinBatch = ParallelHashJoinBatchAccessor.at(hashtable.batches, batchno).shared;
  let buckets: pg_atomic_uint32 = null;
  const nbuckets: number = hashtable.parallel_state.nbuckets;
  let i: number = 0;
  batch.buckets = dsa_allocate_extended(hashtable.area, pg_atomic_uint32.$size * nbuckets, 0);
  buckets = pg_atomic_uint32.of(dsa_get_address(hashtable.area, batch.buckets));
  for (i = 0; i < nbuckets; ++i) {
    pg_atomic_init_u32(pg_atomic_uint32.at(buckets, i), InvalidDsaPointer);
  }
}

/**
 * If we are currently attached to a shared hash join batch, detach.  If we
 * are last to detach, clean up.
 */
export function ExecHashTableDetachBatch(hashtable: HashJoinTableData): void {
  if (hashtable.parallel_state !== null && hashtable.curbatch >= 0) {
    const curbatch: number = hashtable.curbatch;
    const batch: ParallelHashJoinBatch = ParallelHashJoinBatchAccessor.at(hashtable.batches, curbatch).shared;
    let attached: boolean = true;
    // Make sure any temporary files are closed.
    sts_end_parallel_scan(ParallelHashJoinBatchAccessor.at(hashtable.batches, curbatch).inner_tuples);
    sts_end_parallel_scan(ParallelHashJoinBatchAccessor.at(hashtable.batches, curbatch).outer_tuples);
    // After attaching we always get at least to PHJ_BATCH_PROBE.
    // If we're abandoning the PHJ_BATCH_PROBE phase early without having
    // reached the end of it, it means the plan doesn't want any more
    // tuples, and it is happy to abandon any tuples buffered in this
    // process's subplans.  For correctness, we can't allow any process to
    // execute the PHJ_BATCH_SCAN phase, because we will never have the
    // complete set of match bits.  Therefore we skip emitting unmatched
    // tuples in all backends (if this is a full/right join), as if those
    // tuples were all due to be emitted by this process and it has
    // abandoned them too.
    if (BarrierPhase(batch.batch_barrier) === PHJ_BATCH_PROBE && !ParallelHashJoinBatchAccessor.at(hashtable.batches, curbatch).outer_eof) {
      // This flag may be written to by multiple backends during
      // PHJ_BATCH_PROBE phase, but will only be read in PHJ_BATCH_SCAN
      // phase so requires no extra locking.
      batch.skip_unmatched = true;
    }
    // Even if we aren't doing a full/right outer join, we'll step through
    // the PHJ_BATCH_SCAN phase just to maintain the invariant that
    // freeing happens in PHJ_BATCH_FREE, but that'll be wait-free.
    if (BarrierPhase(batch.batch_barrier) === PHJ_BATCH_PROBE) {
      attached = BarrierArriveAndDetachExceptLast(batch.batch_barrier);
    }
    if (attached && BarrierArriveAndDetach(batch.batch_barrier)) {
      // We are not longer attached to the batch barrier, but we're the
      // process that was chosen to free resources and it's safe to
      // assert the current phase.  The ParallelHashJoinBatch can't go
      // away underneath us while we are attached to the build barrier,
      // making this access safe.
      // Free shared chunks and buckets.
      while (batch.chunks !== 0) {
        const chunk: HashMemoryChunkData = HashMemoryChunkData.of(dsa_get_address(hashtable.area, batch.chunks));
        const next: dsa_pointer = chunk.$m.getU32(chunk.$o + 24 /* next.shared */);
        dsa_free(hashtable.area, batch.chunks);
        batch.chunks = next;
      }
      if (batch.buckets !== 0) {
        dsa_free(hashtable.area, batch.buckets);
        batch.buckets = InvalidDsaPointer;
      }
    }
    // Track the largest batch we've been attached to.  Though each
    // backend might see a different subset of batches, explain.c will
    // scan the results from all backends to find the largest value.
    hashtable.spacePeak = hashtable.spacePeak > batch.size + pg_atomic_uint32.$size * hashtable.nbuckets ? hashtable.spacePeak : batch.size + pg_atomic_uint32.$size * hashtable.nbuckets;
    // Remember that we are not attached to a batch.
    hashtable.curbatch = -1;
  }
}

/** Detach from all shared resources.  If we are last to detach, clean up. */
export function ExecHashTableDetach(hashtable: HashJoinTableData): void {
  const pstate: ParallelHashJoinState = hashtable.parallel_state;
  // If we're involved in a parallel query, we must either have gotten all
  // the way to PHJ_BUILD_RUN, or joined too late and be in PHJ_BUILD_FREE.
  if (pstate !== null && BarrierPhase(pstate.build_barrier) === PHJ_BUILD_RUN) {
    let i: number = 0;
    // Make sure any temporary files are closed.
    if (hashtable.batches) {
      for (i = 0; i < hashtable.nbatch; ++i) {
        sts_end_write(ParallelHashJoinBatchAccessor.at(hashtable.batches, i).inner_tuples);
        sts_end_write(ParallelHashJoinBatchAccessor.at(hashtable.batches, i).outer_tuples);
        sts_end_parallel_scan(ParallelHashJoinBatchAccessor.at(hashtable.batches, i).inner_tuples);
        sts_end_parallel_scan(ParallelHashJoinBatchAccessor.at(hashtable.batches, i).outer_tuples);
      }
    }
    // If we're last to detach, clean up shared memory.
    if (BarrierArriveAndDetach(pstate.build_barrier)) {
      // Late joining processes will see this state and give up
      // immediately.
      if (pstate.batches !== 0) {
        dsa_free(hashtable.area, pstate.batches);
        pstate.batches = InvalidDsaPointer;
      }
    }
  }
  hashtable.parallel_state = null;
}

/** Get the first tuple in a given bucket identified by number. */
export function ExecParallelHashFirstTuple(hashtable: HashJoinTableData, bucketno: number): HashJoinTupleData {
  let tuple: HashJoinTupleData = null;
  let p: dsa_pointer = 0;
  p = pg_atomic_read_u32(pg_atomic_uint32.at(hashtable.buckets.shared, bucketno));
  tuple = HashJoinTupleData.of(dsa_get_address(hashtable.area, p));
  return tuple;
}

/** Get the next tuple in the same bucket as 'tuple'. */
export function ExecParallelHashNextTuple(hashtable: HashJoinTableData, tuple: HashJoinTupleData): HashJoinTupleData {
  let next: HashJoinTupleData = null;
  next = HashJoinTupleData.of(dsa_get_address(hashtable.area, tuple.$m.getU32(tuple.$o /* next.shared */)));
  return next;
}

/** Insert a tuple at the front of a chain of tuples in DSA memory atomically. */
export function ExecParallelHashPushTuple(head: pg_atomic_uint32, tuple: HashJoinTupleData, tuple_shared: dsa_pointer): void {
  for (;;) {
    tuple.$m.setU32(tuple.$o /* next.shared */, pg_atomic_read_u32(head));
    if (pg_atomic_compare_exchange_u32(head, refAt(tuple.next, 0, "u32"), tuple_shared)) {
      break;
    }
  }
}

/** Prepare to work on a given batch. */
export function ExecParallelHashTableSetCurrentBatch(hashtable: HashJoinTableData, batchno: number): void {
  hashtable.curbatch = batchno;
  hashtable.buckets.shared = pg_atomic_uint32.of(dsa_get_address(hashtable.area, ParallelHashJoinBatchAccessor.at(hashtable.batches, batchno).shared.buckets));
  hashtable.nbuckets = hashtable.parallel_state.nbuckets;
  hashtable.log2_nbuckets = pg_ceil_log2_32(hashtable.nbuckets >>> 0) | 0;
  hashtable.current_chunk = null;
  hashtable.current_chunk_shared = InvalidDsaPointer;
  ParallelHashJoinBatchAccessor.at(hashtable.batches, batchno).at_least_one_chunk = false;
}

/**
 * Take the next available chunk from the queue of chunks being worked on in
 * parallel.  Return NULL if there are none left.  Otherwise return a pointer
 * to the chunk, and set *shared to the DSA pointer to the chunk.
 */
export function ExecParallelHashPopChunkQueue(hashtable: HashJoinTableData, shared: Arr<dsa_pointer>): HashMemoryChunkData {
  const pstate: ParallelHashJoinState = hashtable.parallel_state;
  let chunk: HashMemoryChunkData = null;
  LWLockAcquire(pstate.lock, LW_EXCLUSIVE);
  if (pstate.chunk_work_queue !== 0) {
    shared[0] = pstate.chunk_work_queue;
    chunk = HashMemoryChunkData.of(dsa_get_address(hashtable.area, shared[0]));
    pstate.chunk_work_queue = chunk.$m.getU32(chunk.$o + 24 /* next.shared */);
  } else {
    chunk = null;
  }
  LWLockRelease(pstate.lock);
  return chunk;
}

/**
 * Increase the space preallocated in this backend for a given inner batch by
 * at least a given amount.  This allows us to track whether a given batch
 * would fit in memory when loaded back in.  Also increase the number of
 * batches or buckets if required.
 *
 * This maintains a running estimation of how much space will be taken when we
 * load the batch back into memory by simulating the way chunks will be handed
 * out to workers.  It's not perfectly accurate because the tuples will be
 * packed into memory chunks differently by ExecParallelHashTupleAlloc(), but
 * it should be pretty close.  It tends to overestimate by a fraction of a
 * chunk per worker since all workers gang up to preallocate during hashing,
 * but workers tend to reload batches alone if there are enough to go around,
 * leaving fewer partially filled chunks.  This effect is bounded by
 * nparticipants.
 *
 * Return false if the number of batches or buckets has changed, and the
 * caller should reconsider which batch a given tuple now belongs in and call
 * again.
 */
export function ExecParallelHashTuplePrealloc(hashtable: HashJoinTableData, batchno: number, size: number): boolean {
  const pstate: ParallelHashJoinState = hashtable.parallel_state;
  const batch: ParallelHashJoinBatchAccessor = ParallelHashJoinBatchAccessor.at(hashtable.batches, batchno);
  const want: number = size > 32736 ? size : 32736;
  LWLockAcquire(pstate.lock, LW_EXCLUSIVE);
  // Has another participant commanded us to help grow?
  if (pstate.growth === PHJ_GROWTH_NEED_MORE_BATCHES || pstate.growth === PHJ_GROWTH_NEED_MORE_BUCKETS) {
    const growth: ParallelHashGrowth = pstate.growth;
    LWLockRelease(pstate.lock);
    if (growth === PHJ_GROWTH_NEED_MORE_BATCHES) {
      ExecParallelHashIncreaseNumBatches(hashtable);
    } else if (growth === PHJ_GROWTH_NEED_MORE_BUCKETS) {
      ExecParallelHashIncreaseNumBuckets(hashtable);
    }
    return false;
  }
  if (pstate.growth !== PHJ_GROWTH_DISABLED && batch.at_least_one_chunk && batch.shared.estimated_size + want + HASH_CHUNK_HEADER_SIZE > pstate.space_allowed) {
    // We have determined that this batch would exceed the space budget if
    // loaded into memory.  Command all participants to help repartition.
    batch.shared.space_exhausted = true;
    pstate.growth = PHJ_GROWTH_NEED_MORE_BATCHES;
    LWLockRelease(pstate.lock);
    return false;
  }
  batch.at_least_one_chunk = true;
  batch.shared.estimated_size += want + HASH_CHUNK_HEADER_SIZE;
  batch.preallocated = want;
  LWLockRelease(pstate.lock);
  return true;
}

/**
 * Calculate the limit on how much memory can be used by Hash and similar
 * plan types.  This is work_mem times hash_mem_multiplier, and is
 * expressed in bytes.
 *
 * Exported for use by the planner, as well as other hash-like executor
 * nodes.  This is a rather random place for this, but there is no better
 * place.
 */
export function get_hash_memory_limit(): number {
  let mem_limit: number = 0;
  // Do initial calculation in double arithmetic
  mem_limit = work_mem * hash_mem_multiplier * 1024;
  // Clamp in case it doesn't fit in size_t
  mem_limit = mem_limit < 18446744073709551615 ? mem_limit : 18446744073709551615;
  return Math.trunc(mem_limit);
}

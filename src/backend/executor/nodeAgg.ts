// nodeAgg.c
//   Routines to handle aggregate nodes.
//
//   ExecAgg normally evaluates each aggregate in the following steps:
//
//    transvalue = initcond
//    foreach input_tuple do
//     transvalue = transfunc(transvalue, input_value(s))
//    result = finalfunc(transvalue, direct_argument(s))
//
//   If a finalfunc is not supplied then the result is just the ending
//   value of transvalue.
//
//   Other behaviors can be selected by the "aggsplit" mode, which exists
//   to support partial aggregation.  It is possible to:
//   * Skip running the finalfunc, so that the output is always the
//   final transvalue state.
//   * Substitute the combinefunc for the transfunc, so that transvalue
//   states (propagated up from a child partial-aggregation step) are merged
//   rather than processing raw input rows.  (The statements below about
//   the transfunc apply equally to the combinefunc, when it's selected.)
//   * Apply the serializefunc to the output values (this only makes sense
//   when skipping the finalfunc, since the serializefunc works on the
//   transvalue data type).
//   * Apply the deserializefunc to the input values (this only makes sense
//   when using the combinefunc, for similar reasons).
//   It is the planner's responsibility to connect up Agg nodes using these
//   alternate behaviors in a way that makes sense, with partial aggregation
//   results being fed to nodes that expect them.
//
//   If a normal aggregate call specifies DISTINCT or ORDER BY, we sort the
//   input tuples and eliminate duplicates (if required) before performing
//   the above-depicted process.  (However, we don't do that for ordered-set
//   aggregates; their "ORDER BY" inputs are ordinary aggregate arguments
//   so far as this module is concerned.)  Note that partial aggregation
//   is not supported in these cases, since we couldn't ensure global
//   ordering or distinctness of the inputs.
//
//   If transfunc is marked "strict" in pg_proc and initcond is NULL,
//   then the first non-NULL input_value is assigned directly to transvalue,
//   and transfunc isn't applied until the second non-NULL input_value.
//   The agg's first input type and transtype must be the same in this case!
//
//   If transfunc is marked "strict" then NULL input_values are skipped,
//   keeping the previous transvalue.  If transfunc is not strict then it
//   is called for every input tuple and must deal with NULL initcond
//   or NULL input_values for itself.
//
//   If finalfunc is marked "strict" then it is not called when the
//   ending transvalue is NULL, instead a NULL result is created
//   automatically (this is just the usual handling of strict functions,
//   of course).  A non-strict finalfunc can make its own choice of
//   what to return for a NULL ending transvalue.
//
//   Ordered-set aggregates are treated specially in one other way: we
//   evaluate any "direct" arguments and pass them to the finalfunc along
//   with the transition value.
//
//   A finalfunc can have additional arguments beyond the transvalue and
//   any "direct" arguments, corresponding to the input arguments of the
//   aggregate.  These are always just passed as NULL.  Such arguments may be
//   needed to allow resolution of a polymorphic aggregate's result type.
//
//   We compute aggregate input expressions and run the transition functions
//   in a temporary econtext (aggstate->tmpcontext).  This is reset at least
//   once per input tuple, so when the transvalue datatype is
//   pass-by-reference, we have to be careful to copy it into a longer-lived
//   memory context, and free the prior value to avoid memory leakage.  We
//   store transvalues in another set of econtexts, aggstate->aggcontexts
//   (one per grouping set, see below), which are also used for the hashtable
//   structures in AGG_HASHED mode.  These econtexts are rescanned, not just
//   reset, at group boundaries so that aggregate transition functions can
//   register shutdown callbacks via AggRegisterCallback.
//
//   The node's regular econtext (aggstate->ss.ps.ps_ExprContext) is used to
//   run finalize functions and compute the output tuple; this context can be
//   reset once per output tuple.
//
//   The executor's AggState node is passed as the fmgr "context" value in
//   all transfunc and finalfunc calls.  It is not recommended that the
//   transition functions look at the AggState node directly, but they can
//   use AggCheckCallContext() to verify that they are being called by
//   nodeAgg.c (and not as ordinary SQL functions).  The main reason a
//   transition function might want to know this is so that it can avoid
//   palloc'ing a fixed-size pass-by-ref transition value on every call:
//   it can instead just scribble on and return its left input.  Ordinarily
//   it is completely forbidden for functions to modify pass-by-ref inputs,
//   but in the aggregate case we know the left input is either the initial
//   transition value or a previous function result, and in either case its
//   value need not be preserved.  See int8inc() for an example.  Notice that
//   the EEOP_AGG_PLAIN_TRANS step is coded to avoid a data copy step when
//   the previous transition value pointer is returned.  It is also possible
//   to avoid repeated data copying when the transition value is an expanded
//   object: to do that, the transition function must take care to return
//   an expanded object that is in a child context of the memory context
//   returned by AggCheckCallContext().  Also, some transition functions want
//   to store working state in addition to the nominal transition value; they
//   can use the memory context returned by AggCheckCallContext() to do that.
//
//   Note: AggCheckCallContext() is available as of PostgreSQL 9.0.  The
//   AggState is available as context in earlier releases (back to 8.1),
//   but direct examination of the node is needed to use it before 9.0.
//
//   As of 9.4, aggregate transition functions can also use AggGetAggref()
//   to get hold of the Aggref expression node for their aggregate call.
//   This is mainly intended for ordered-set aggregates, which are not
//   supported as window functions.  (A regular aggregate function would
//   need some fallback logic to use this, since there's no Aggref node
//   for a window function.)
//
//   Grouping sets:
//
//   A list of grouping sets which is structurally equivalent to a ROLLUP
//   clause (e.g. (a,b,c), (a,b), (a)) can be processed in a single pass over
//   ordered data.  We do this by keeping a separate set of transition values
//   for each grouping set being concurrently processed; for each input tuple
//   we update them all, and on group boundaries we reset those states
//   (starting at the front of the list) whose grouping values have changed
//   (the list of grouping sets is ordered from most specific to least
//   specific).
//
//   Where more complex grouping sets are used, we break them down into
//   "phases", where each phase has a different sort order (except phase 0
//   which is reserved for hashing).  During each phase but the last, the
//   input tuples are additionally stored in a tuplesort which is keyed to the
//   next phase's sort order; during each phase but the first, the input
//   tuples are drawn from the previously sorted data.  (The sorting of the
//   data for the first phase is handled by the planner, as it might be
//   satisfied by underlying nodes.)
//
//   Hashing can be mixed with sorted grouping.  To do this, we have an
//   AGG_MIXED strategy that populates the hashtables during the first sorted
//   phase, and switches to reading them out after completing all sort phases.
//   We can also support AGG_HASHED with multiple hash tables and no sorting
//   at all.
//
//   From the perspective of aggregate transition and final functions, the
//   only issue regarding grouping sets is this: a single call site (flinfo)
//   of an aggregate function may be used for updating several different
//   transition values in turn. So the function must not cache in the flinfo
//   anything which logically belongs as part of the transition value (most
//   importantly, the memory context in which the transition value exists).
//   The support API functions (AggCheckCallContext, AggRegisterCallback) are
//   sensitive to the grouping set for which the aggregate function is
//   currently being called.
//
//   Plan structure:
//
//   What we get from the planner is actually one "real" Agg node which is
//   part of the plan tree proper, but which optionally has an additional list
//   of Agg nodes hung off the side via the "chain" field.  This is because an
//   Agg node happens to be a convenient representation of all the data we
//   need for grouping sets.
//
//   For many purposes, we treat the "real" node as if it were just the first
//   node in the chain.  The chain must be ordered such that hashed entries
//   come before sorted/plain entries; the real node is marked AGG_MIXED if
//   there are both types present (in which case the real node describes one
//   of the hashed groupings, other AGG_HASHED nodes may optionally follow in
//   the chain, followed in turn by AGG_SORTED or (one) AGG_PLAIN node).  If
//   the real node is marked AGG_HASHED or AGG_SORTED, then all the chained
//   nodes must be of the same type; if it is AGG_PLAIN, there can be no
//   chained nodes.
//
//   We collect all hashed nodes into a single "phase", numbered 0, and create
//   a sorted phase (numbered 1..n) for each AGG_SORTED or AGG_PLAIN node.
//   Phase 0 is allocated even if there are no hashes, but remains unused in
//   that case.
//
//   AGG_HASHED nodes actually refer to only a single grouping set each,
//   because for each hashed grouping we need a separate grpColIdx and
//   numGroups estimate.  AGG_SORTED nodes represent a "rollup", a list of
//   grouping sets that share a sort order.  Each AGG_SORTED node other than
//   the first one has an associated Sort node which describes the sort order
//   to be used; the first sorted node takes its input from the outer subtree,
//   which the planner has already arranged to provide ordered data.
//
//   Memory and ExprContext usage:
//
//   Because we're accumulating aggregate values across input rows, we need to
//   use more memory contexts than just simple input/output tuple contexts.
//   In fact, for a rollup, we need a separate context for each grouping set
//   so that we can reset the inner (finer-grained) aggregates on their group
//   boundaries while continuing to accumulate values for outer
//   (coarser-grained) groupings.  On top of this, we might be simultaneously
//   populating hashtables; however, we only need one context for all the
//   hashtables.
//
//   So we create an array, aggcontexts, with an ExprContext for each grouping
//   set in the largest rollup that we're going to process, and use the
//   per-tuple memory context of those ExprContexts to store the aggregate
//   transition values.  hashcontext is the single context created to support
//   all hash tables.
//
//   Spilling To Disk
//
//   When performing hash aggregation, if the hash table memory exceeds the
//   limit (see hash_agg_check_limits()), we enter "spill mode". In spill
//   mode, we advance the transition states only for groups already in the
//   hash table. For tuples that would need to create a new hash table
//   entries (and initialize new transition states), we instead spill them to
//   disk to be processed later. The tuples are spilled in a partitioned
//   manner, so that subsequent batches are smaller and less likely to exceed
//   hash_mem (if a batch does exceed hash_mem, it must be spilled
//   recursively).
//
//   Spilled data is written to logical tapes. These provide better control
//   over memory usage, disk space, and the number of files than if we were
//   to use a BufFile for each spill.  We don't know the number of tapes needed
//   at the start of the algorithm (because it can recurse), so a tape set is
//   allocated at the beginning, and individual tapes are created as needed.
//   As a particular tape is read, logtape.c recycles its disk space. When a
//   tape is read to completion, it is destroyed entirely.
//
//   Tapes' buffers can take up substantial memory when many tapes are open at
//   once. We only need one tape open at a time in read mode (using a buffer
//   that's a multiple of BLCKSZ); but we need one tape open in write mode (each
//   requiring a buffer of size BLCKSZ) for each partition.
//
//   Note that it's possible for transition states to start small but then
//   grow very large; for instance in the case of ARRAY_AGG. In such cases,
//   it's still possible to significantly exceed hash_mem. We try to avoid
//   this situation by estimating what will fit in the available memory, and
//   imposing a limit on the number of groups separately from the amount of
//   memory consumed.
//
//    Transition / Combine function invocation:
//
//    For performance reasons transition functions, including combine
//    functions, aren't invoked one-by-one from nodeAgg.c after computing
//    arguments using the expression evaluation engine. Instead
//    ExecBuildAggTrans() builds one large expression that does both argument
//    evaluation and transition function invocation. That avoids performance
//    issues due to repeated uses of expression evaluation, complications due
//    to filter expressions having to be evaluated early, and allows to JIT
//    the entire expression into one native function.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/executor/nodeAgg.c
import { heap_freetuple } from '../access/common/heaptuple.ts';
import { ParallelWorkerNumber } from '../access/transam/parallel.ts';
import { aclcheck_error, object_aclcheck } from '../catalog/aclchk.ts';
import { RunFunctionExecuteHook, object_access_hook } from '../catalog/objectaccess.ts';
import { ExecReScan } from './execAmi.ts';
import { ExecBuildAggTrans, ExecInitExprList, ExecInitQual } from './execExpr.ts';
import { ExecAggCopyTransValue } from './execExprInterp.ts';
import { BuildTupleHashTable, LookupTupleHashEntry, LookupTupleHashEntryHash, ResetTupleHashTable, execTuplesHashPrepare, execTuplesMatchPrepare, tuplehash_iterate, tuplehash_start_iterate } from './execGrouping.ts';
import { ExecEndNode, ExecInitNode } from './execProcnode.ts';
import { ExecAllocTableSlot, ExecFetchSlotMinimalTuple, ExecForceStoreHeapTuple, ExecInitExtraTupleSlot, ExecInitResultTupleSlotTL, ExecStoreAllNullTuple, ExecStoreMinimalTuple, ExecStoreVirtualTuple, ExecTypeFromTL, TTSOpsMinimalTuple, TTSOpsVirtual } from './execTuples.ts';
import { CreateWorkExprContext, ExecAssignExprContext, ExecAssignProjectionInfo, ExecCreateScanSlotFromOuterPlan, ExecGetResultSlotOps, ExecGetResultType, ReScanExprContext, RegisterExprContextCallback } from './execUtils.ts';
import { get_hash_memory_limit } from './nodeHash.ts';
import { addHyperLogLog, estimateHyperLogLog, freeHyperLogLog, initHyperLogLog } from '../lib/hyperloglog.ts';
import { bms_add_member, bms_add_members, bms_copy, bms_del_member, bms_free, bms_is_member, bms_next_member, bms_num_members, bms_overlap, bms_prev_member, bms_union } from '../nodes/bitmapset.ts';
import { lappend, lcons_int, list_delete_last, list_free, list_free_deep } from '../nodes/list.ts';
import { exprCollation, expression_tree_walker_impl } from '../nodes/nodeFuncs.ts';
import { get_sortgroupclause_tle } from '../optimizer/util/tlist.ts';
import { build_aggregate_deserialfn_expr, build_aggregate_finalfn_expr, build_aggregate_serialfn_expr, build_aggregate_transfn_expr, get_aggregate_argtypes } from '../parser/parse_agg.ts';
import { IsBinaryCoercible } from '../parser/parse_coerce.ts';
import { shm_toc_allocate, shm_toc_insert, shm_toc_lookup } from '../storage/ipc/shm_toc.ts';
import { datumCopy } from '../utils/adt/datum.ts';
import { MakeExpandedObjectReadOnlyInternal } from '../utils/adt/expandeddatum.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { text_to_cstring } from '../utils/adt/varlena.ts';
import { getTypeInputInfo, get_func_name, get_opcode, get_typlenbyval } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SysCacheGetAttr } from '../utils/cache/syscache.ts';
import { errcode, errcode_for_file_access, errmsg, errmsg_internal } from '../utils/error/elog.ts';
import { FunctionCall2Coll, OidInputFunctionCall, fmgr_info } from '../utils/fmgr/fmgr.ts';
import { work_mem } from '../utils/init/globals.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { InjectionPointCached, InjectionPointRun, IsInjectionPointAttached } from '../utils/misc/injection_point.ts';
import { MemoryContextDelete, MemoryContextReset, add_size, mul_size } from '../utils/mmgr/mcxt.ts';
import { LogicalTapeClose, LogicalTapeCreate, LogicalTapeRead, LogicalTapeRewindForRead, LogicalTapeSetBlocks, LogicalTapeSetClose, LogicalTapeSetCreate, LogicalTapeWrite } from '../utils/sort/logtape.ts';
import { tuplesort_end, tuplesort_performsort } from '../utils/sort/tuplesort.ts';
import { tuplesort_begin_datum, tuplesort_begin_heap, tuplesort_getdatum, tuplesort_gettupleslot, tuplesort_puttupleslot } from '../utils/sort/tuplesortvariants.ts';
import { MinimalTupleData } from '../../include/access/htup_details.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { FormData_pg_aggregate } from '../../include/catalog/pg_aggregate.ts';
import { Anum_pg_aggregate_agginitval } from '../../include/catalog/pg_aggregate_d.ts';
import { FormData_pg_proc } from '../../include/catalog/pg_proc.ts';
import { ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { INTERNALOID } from '../../include/catalog/pg_type_d.ts';
import { AGGFNOID, PROCOID } from '../../include/catalog/syscache_ids.ts';
import { EXEC_FLAG_EXPLAIN_ONLY, EXEC_FLAG_REWIND } from '../../include/executor/executor.ts';
import { ExecEvalExpr, ExecEvalExprNoReturnSwitchContext, ExecProcNode, ExecProject, ExecQual, ExecQualAndReset, TupleHashEntryGetAdditional, TupleHashEntryGetTuple, TupleHashEntrySize } from '../../include/executor/executor.inline.ts';
import { AggregateInstrumentation, SharedAggInfo } from '../../include/executor/instrument_node.ts';
import { AggStatePerAggData, AggStatePerGroupData, AggStatePerHashData, AggStatePerPhaseData, AggStatePerTransData } from '../../include/executor/nodeAgg.ts';
import { ExecClearTuple, ExecCopySlotHeapTuple, slot_getallattrs, slot_getsomeattrs } from '../../include/executor/tuptable.inline.ts';
import { AGG_CONTEXT_AGGREGATE, AGG_CONTEXT_WINDOW, FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import { hyperLogLogState } from '../../include/lib/hyperloglog.ts';
import { AggState } from '../../include/nodes/execnodes.ts';
import { AGG_HASHED, AGG_MIXED, AGG_PLAIN, AGG_SORTED, T_AggState, T_Aggref, T_Var, T_WindowAggState } from '../../include/nodes/nodes.ts';
import { ACL_EXECUTE, OBJECT_AGGREGATE, OBJECT_FUNCTION } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_last_cell, list_length, list_nth } from '../../include/nodes/pg_list.inline.ts';
import { BLCKSZ } from '../../include/pg_config.ts';
import { pg_ceil_log2_32, pg_nextpower2_64, pg_prevpower2_64 } from '../../include/port/pg_bitutils.inline.ts';
import { NullableDatum } from '../../include/postgres.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { ACLCHECK_OK } from '../../include/utils/acl.ts';
import { ALLOCSET_DEFAULT_INITSIZE, ALLOCSET_DEFAULT_MAXSIZE, ALLOCSET_DEFAULT_MINSIZE } from '../../include/utils/memutils.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { TUPLESORT_NONE } from '../../include/utils/tuplesort.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, alignDown, allocObjs, allocOf, elemAt, fillAs, makeNode, memcpy, memset, newArray, numbers, samePtr, scalarBox, subArr, toInt16, typed, word } from '../../runtime/c.ts';
import { DatumGetBool, DatumGetPointer, ObjectIdGetDatum, callInfo } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { groupLookup } from '../../runtime/groups.ts';
import { AllocSetContextCreateInternal, BumpContextCreate, MemoryContextMemAllocated, pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import { hash_bytes_uint32 } from '../../runtime/sums.ts';
import { testing } from '../../runtime/testing.ts';
import type { LogicalTape, LogicalTapeSet } from '../utils/sort/logtape.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { ParallelContext, ParallelWorkerContext } from '../../include/access/parallel.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { TupleTableSlot, TupleTableSlotOps } from '../../include/executor/tuptable.ts';
import type { ExprContextCallbackFunction } from '../../include/fmgr.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { EState, ExprContext, ExprState, PlanState, TupleHashEntryData, TupleHashTableData, WindowAggState } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { SortGroupClause } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Agg, Plan, Sort } from '../../include/nodes/plannodes.ts';
import type { Aggref, Expr, TargetEntry, Var } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { AclResult } from '../../include/utils/acl.ts';

export const CHUNKHDRSZ = 8;
export const HASHAGG_READ_BUFFER_SIZE = 8192;
export const HASHAGG_WRITE_BUFFER_SIZE = 8192;
export const HASHAGG_PARTITION_FACTOR = 1.5;
export const HASHAGG_MIN_PARTITIONS = 4;
export const HASHAGG_MAX_PARTITIONS = 1024;
export const HASHAGG_HLL_BIT_WIDTH = 5;

/**
 * Represents partitioned spill data for a single hashtable. Contains the
 * necessary information to route tuples to the correct partition, and to
 * transform the spilled data into new batches.
 *
 * The high bits are used for partition selection (when recursing, we ignore
 * the bits that have already been used for partition selection at an earlier
 * level).
 */
export class HashAggSpill extends Struct {
  /** number of partitions */
  npartitions: number = 0;
  /** spill partition tapes */
  partitions: Arr<LogicalTape> = null;
  /** number of tuples in each partition */
  ntuples: Arr<bigint> = null;
  /** mask to find partition from hash value */
  mask: number = 0;
  /** after masking, shift by this amount */
  shift: number = 0;
  /** cardinality estimate for contents */
  hll_card: hyperLogLogState = null;
  $copy(s: any): void { this.npartitions = s.npartitions; this.partitions = s.partitions; this.ntuples = s.ntuples; this.mask = s.mask; this.shift = s.shift; this.hll_card = s.hll_card; }
  $clear(): void { this.npartitions = 0; this.partitions = null; this.ntuples = null; this.mask = 0; this.shift = 0; this.hll_card = null; }
  static at(p: HashAggSpill, i: number): HashAggSpill { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["npartitions", 0, "i32", 0], ["partitions", 8, "ptr", 0], ["ntuples", 16, "ptr", 0], ["mask", 24, "u32", 0], ["shift", 28, "i32", 0], ["hll_card", 32, "ptr", 0]];
}

/**
 * Represents work to be done for one pass of hash aggregation (with only one
 * grouping set).
 *
 * Also tracks the bits of the hash already used for partition selection by
 * earlier iterations, so that this batch can use new bits. If all bits have
 * already been used, no partitioning will be done (any spilled data will go
 * to a single output tape).
 */
export class HashAggBatch extends Struct {
  /** grouping set */
  setno: number = 0;
  /** number of bits of hash already used */
  used_bits: number = 0;
  /** input partition tape */
  input_tape: LogicalTape = null;
  /** number of tuples in this batch */
  input_tuples: bigint = 0n;
  /** estimated group cardinality */
  input_card: number = 0;
  $copy(s: any): void { this.setno = s.setno; this.used_bits = s.used_bits; this.input_tape = s.input_tape; this.input_tuples = s.input_tuples; this.input_card = s.input_card; }
  $clear(): void { this.setno = 0; this.used_bits = 0; this.input_tape = null; this.input_tuples = 0n; this.input_card = 0; }
  static at(p: HashAggBatch, i: number): HashAggBatch { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["setno", 0, "i32", 0], ["used_bits", 4, "i32", 0], ["input_tape", 8, "ptr", 0], ["input_tuples", 16, "i64", 0], ["input_card", 24, "f64", 0]];
}

/** used to find referenced colnos */
export class FindColsContext extends Struct {
  /** is under an aggref */
  is_aggref: boolean = false;
  /** column references under an aggref */
  aggregated: Bitmapset = null;
  /** other column references */
  unaggregated: Bitmapset = null;
  $copy(s: any): void { this.is_aggref = s.is_aggref; this.aggregated = s.aggregated; this.unaggregated = s.unaggregated; }
  $clear(): void { this.is_aggref = false; this.aggregated = null; this.unaggregated = null; }
  static at(p: FindColsContext, i: number): FindColsContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["is_aggref", 0, "bool", 0], ["aggregated", 8, "ptr", 0], ["unaggregated", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'nodeAgg.c';

// Control how many partitions are created when spilling HashAgg to
// disk.
//
// HASHAGG_PARTITION_FACTOR is multiplied by the estimated number of
// partitions needed such that each partition will fit in memory. The factor
// is set higher than one because there's not a high cost to having a few too
// many partitions, and it makes it less likely that a partition will need to
// be spilled recursively. Another benefit of having more, smaller partitions
// is that small hash tables may perform better than large ones due to memory
// caching effects.
//
// We also specify a min and max number of partitions per spill. Too few might
// mean a lot of wasted I/O from repeated spilling of the same tuples. Too
// many will result in lots of memory wasted buffering the spill files (which
// could instead be spent on a larger hash table).

// For reading from tapes, the buffer size must be a multiple of
// BLCKSZ. Larger values help when reading from multiple tapes concurrently,
// but that doesn't happen in HashAgg, so we simply use BLCKSZ. Writing to a
// tape always uses a buffer of size BLCKSZ.

// HyperLogLog is used for estimating the cardinality of the spilled tuples in
// a given partition. 5 bits corresponds to a size of about 32 bytes and a
// worst-case error of around 18%. That's effective enough to choose a
// reasonable number of partitions when recursing.

// Assume the palloc overhead always uses sizeof(MemoryChunk) bytes.

// Represents partitioned spill data for a single hashtable. Contains the
// necessary information to route tuples to the correct partition, and to
// transform the spilled data into new batches.
//
// The high bits are used for partition selection (when recursing, we ignore
// the bits that have already been used for partition selection at an earlier
// level).

// number of partitions

// spill partition tapes

// number of tuples in each partition

// mask to find partition from hash value

// after masking, shift by this amount

// cardinality estimate for contents

// Represents work to be done for one pass of hash aggregation (with only one
// grouping set).
//
// Also tracks the bits of the hash already used for partition selection by
// earlier iterations, so that this batch can use new bits. If all bits have
// already been used, no partitioning will be done (any spilled data will go
// to a single output tape).

// grouping set

// number of bits of hash already used

// input partition tape

// number of tuples in this batch

// estimated group cardinality

// used to find referenced colnos

// is under an aggref

// column references under an aggref

// other column references

/**
 * Select the current grouping set; affects current_set and
 * curaggcontext.
 */
export function select_current_set(aggstate: AggState, setno: number, is_hash: boolean): void {
  // When changing this, also adapt ExecAggPlainTransByVal() and
  // ExecAggPlainTransByRef().
  if (is_hash) {
    aggstate.curaggcontext = aggstate.hashcontext;
  } else {
    aggstate.curaggcontext = aggstate.aggcontexts[setno];
  }
  aggstate.current_set = setno;
}

/**
 * Switch to phase "newphase", which must either be 0 or 1 (to reset) or
 * current_phase + 1. Juggle the tuplesorts accordingly.
 *
 * Phase 0 is for hashing, which we currently handle last in the AGG_MIXED
 * case, so when entering phase 0, all we need to do is drop open sorts.
 */
export function initialize_phase(aggstate: AggState, newphase: number): void {
  // Whatever the previous state, we're now done with whatever input
  // tuplesort was in use.
  if (aggstate.sort_in) {
    tuplesort_end(aggstate.sort_in);
    aggstate.sort_in = null;
  }
  if (newphase <= 1) {
    // Discard any existing output tuplesort.
    if (aggstate.sort_out) {
      tuplesort_end(aggstate.sort_out);
      aggstate.sort_out = null;
    }
  } else {
    // The old output tuplesort becomes the new input one, and this is the
    // right time to actually sort it.
    aggstate.sort_in = aggstate.sort_out;
    aggstate.sort_out = null;
    tuplesort_performsort(aggstate.sort_in);
  }
  // If this isn't the last phase, we need to sort appropriately for the
  // next phase in sequence.
  if (newphase > 0 && newphase < aggstate.numphases - 1) {
    const sortnode: Sort = AggStatePerPhaseData.at(aggstate.phases, newphase + 1).sortnode;
    const outerNode: PlanState = aggstate.lefttree;
    const tupDesc: TupleDescData = ExecGetResultType(outerNode);
    aggstate.sort_out = tuplesort_begin_heap(tupDesc, sortnode.numCols, sortnode.sortColIdx, sortnode.sortOperators, sortnode.collations, sortnode.nullsFirst, work_mem, null, TUPLESORT_NONE);
  }
  aggstate.current_phase = newphase;
  aggstate.phase = AggStatePerPhaseData.at(aggstate.phases, newphase);
}

/**
 * Fetch a tuple from either the outer plan (for phase 1) or from the sorter
 * populated by the previous phase.  Copy it to the sorter for the next phase
 * if any.
 *
 * Callers cannot rely on memory for tuple in returned slot remaining valid
 * past any subsequently fetched tuple.
 */
export function fetch_input_tuple(aggstate: AggState): TupleTableSlot {
  let slot: TupleTableSlot = null;
  if (aggstate.sort_in) {
    // make sure we check for interrupts in either path through here
    CHECK_FOR_INTERRUPTS();
    if (!tuplesort_gettupleslot(aggstate.sort_in, true, false, aggstate.sort_slot, null)) {
      return null;
    }
    slot = aggstate.sort_slot;
  } else {
    slot = ExecProcNode(aggstate.lefttree);
  }
  if (!(slot === null || (slot.tts_flags & 2) !== 0) && aggstate.sort_out !== null) {
    tuplesort_puttupleslot(aggstate.sort_out, slot);
  }
  return slot;
}

/**
 * (Re)Initialize an individual aggregate.
 *
 * This function handles only one grouping set, already set in
 * aggstate->current_set.
 *
 * When called, CurrentMemoryContext should be the per-query context.
 */
export function initialize_aggregate(aggstate: AggState, pertrans: AggStatePerTransData, pergroupstate: AggStatePerGroupData): void {
  // Start a fresh sort operation for each DISTINCT/ORDER BY aggregate.
  if (pertrans.aggsortrequired) {
    // In case of rescan, maybe there could be an uncompleted sort
    // operation?  Clean it up if so.
    if (pertrans.sortstates[aggstate.current_set]) {
      tuplesort_end(pertrans.sortstates[aggstate.current_set]);
    }
    // We use a plain Datum sorter when there's a single input column and
    // a single sort key; otherwise sort the full tuple.  (See comments
    // for process_ordered_aggregate_single.)
    if (pertrans.numInputs === 1 && pertrans.numSortCols === 1) {
      const attr: FormData_pg_attribute = TupleDescAttr(pertrans.sortdesc, 0);
      pertrans.sortstates[aggstate.current_set] = tuplesort_begin_datum(attr.atttypid, pertrans.sortOperators[0], pertrans.sortCollations[0], pertrans.sortNullsFirst[0], work_mem, null, TUPLESORT_NONE);
    } else {
      pertrans.sortstates[aggstate.current_set] = tuplesort_begin_heap(pertrans.sortdesc, pertrans.numSortCols, pertrans.sortColIdx, pertrans.sortOperators, pertrans.sortCollations, pertrans.sortNullsFirst, work_mem, null, TUPLESORT_NONE);
    }
  }
  // (Re)set transValue to the initial value.
  //
  // Note that when the initial value is pass-by-ref, we must copy it (into
  // the aggcontext) since we will pfree the transValue later.
  if (pertrans.initValueIsNull) {
    pergroupstate.transValue = pertrans.initValue;
  } else {
    let oldContext: MemoryContextData = null;
    oldContext = MemoryContextSwitchTo(aggstate.curaggcontext.ecxt_per_tuple_memory);
    pergroupstate.transValue = datumCopy(pertrans.initValue, pertrans.transtypeByVal, pertrans.transtypeLen);
    MemoryContextSwitchTo(oldContext);
  }
  pergroupstate.transValueIsNull = pertrans.initValueIsNull;
  // If the initial value for the transition state doesn't exist in the
  // pg_aggregate table then we will let the first non-NULL value returned
  // from the outer procNode become the initial value. (This is useful for
  // aggregates like max() and min().) The noTransValue flag signals that we
  // still need to do this.
  pergroupstate.noTransValue = pertrans.initValueIsNull;
}

/**
 * Initialize all aggregate transition states for a new group of input values.
 *
 * If there are multiple grouping sets, we initialize only the first numReset
 * of them (the grouping sets are ordered so that the most specific one, which
 * is reset most often, is first). As a convenience, if numReset is 0, we
 * reinitialize all sets.
 *
 * NB: This cannot be used for hash aggregates, as for those the grouping set
 * number has to be specified from further up.
 *
 * When called, CurrentMemoryContext should be the per-query context.
 */
export function initialize_aggregates(aggstate: AggState, pergroups: Arr<AggStatePerGroupData>, numReset: number): void {
  let transno: number = 0;
  const numGroupingSets: number = aggstate.phase.numsets > 1 ? aggstate.phase.numsets : 1;
  let setno: number = 0;
  const numTrans: number = aggstate.numtrans;
  const transstates: AggStatePerTransData = aggstate.pertrans;
  if (numReset === 0) {
    numReset = numGroupingSets;
  }
  for (setno = 0; setno < numReset; setno++) {
    const pergroup: AggStatePerGroupData = pergroups[setno];
    select_current_set(aggstate, setno, false);
    for (transno = 0; transno < numTrans; transno++) {
      const pertrans: AggStatePerTransData = AggStatePerTransData.at(transstates, transno);
      const pergroupstate: AggStatePerGroupData = AggStatePerGroupData.at(pergroup, transno);
      initialize_aggregate(aggstate, pertrans, pergroupstate);
    }
  }
}

/**
 * Given new input value(s), advance the transition function of one aggregate
 * state within one grouping set only (already set in aggstate->current_set)
 *
 * The new values (and null flags) have been preloaded into argument positions
 * 1 and up in pertrans->transfn_fcinfo, so that we needn't copy them again to
 * pass to the transition function.  We also expect that the static fields of
 * the fcinfo are already initialized; that was done by ExecInitAgg().
 *
 * It doesn't matter which memory context this is called in.
 */
export function advance_transition_function(aggstate: AggState, pertrans: AggStatePerTransData, pergroupstate: AggStatePerGroupData): void {
  const fcinfo: FunctionCallInfoBaseData = pertrans.transfn_fcinfo;
  let oldContext: MemoryContextData = null;
  let newVal: Datum = 0;
  if (pertrans.transfn.fn_strict) {
    // For a strict transfn, nothing happens when there's a NULL input; we
    // just keep the prior transValue.
    const numTransInputs: number = pertrans.numTransInputs;
    let i: number = 0;
    for (i = 1; i <= numTransInputs; i++) {
      if (fcinfo.args[i].isnull) {
        return;
      }
    }
    if (pergroupstate.noTransValue) {
      // transValue has not been initialized. This is the first non-NULL
      // input value. We use it as the initial value for transValue. (We
      // already checked that the agg's input type is binary-compatible
      // with its transtype, so straight copy here is OK.)
      //
      // We must copy the datum into aggcontext if it is pass-by-ref. We
      // do not need to pfree the old transValue, since it's NULL.
      oldContext = MemoryContextSwitchTo(aggstate.curaggcontext.ecxt_per_tuple_memory);
      pergroupstate.transValue = datumCopy(fcinfo.args[1].value, pertrans.transtypeByVal, pertrans.transtypeLen);
      pergroupstate.transValueIsNull = false;
      pergroupstate.noTransValue = false;
      MemoryContextSwitchTo(oldContext);
      return;
    }
    if (pergroupstate.transValueIsNull) {
      // Don't call a strict function with NULL inputs.  Note it is
      // possible to get here despite the above tests, if the transfn is
      // strict *and* returned a NULL on a prior cycle. If that happens
      // we will propagate the NULL all the way to the end.
      return;
    }
  }
  // We run the transition functions in per-input-tuple memory context
  oldContext = MemoryContextSwitchTo(aggstate.tmpcontext.ecxt_per_tuple_memory);
  // set up aggstate->curpertrans for AggGetAggref()
  aggstate.curpertrans = pertrans;
  // OK to call the transition function
  fcinfo.args[0].value = pergroupstate.transValue;
  fcinfo.args[0].isnull = pergroupstate.transValueIsNull;
  fcinfo.isnull = false; // just in case transfn doesn't set it
  newVal = fcinfo.flinfo.fn_addr(fcinfo);
  aggstate.curpertrans = null;
  // If pass-by-ref datatype, must copy the new value into aggcontext and
  // free the prior transValue.  But if transfn returned a pointer to its
  // first input, we don't need to do anything.
  //
  // It's safe to compare newVal with pergroup->transValue without regard
  // for either being NULL, because ExecAggCopyTransValue takes care to set
  // transValue to 0 when NULL. Otherwise we could end up accidentally not
  // reparenting, when the transValue has the same numerical value as
  // newValue, despite being NULL.  This is a somewhat hot path, making it
  // undesirable to instead solve this with another branch for the common
  // case of the transition function returning its (modified) input
  // argument.
  if (!pertrans.transtypeByVal && !samePtr(DatumGetPointer(newVal), DatumGetPointer(pergroupstate.transValue))) {
    newVal = ExecAggCopyTransValue(aggstate, pertrans, newVal, fcinfo.isnull, pergroupstate.transValue, pergroupstate.transValueIsNull);
  }
  pergroupstate.transValue = newVal;
  pergroupstate.transValueIsNull = fcinfo.isnull;
  MemoryContextSwitchTo(oldContext);
}

/**
 * Advance each aggregate transition state for one input tuple.  The input
 * tuple has been stored in tmpcontext->ecxt_outertuple, so that it is
 * accessible to ExecEvalExpr.
 *
 * We have two sets of transition states to handle: one for sorted aggregation
 * and one for hashed; we do them both here, to avoid multiple evaluation of
 * the inputs.
 *
 * When called, CurrentMemoryContext should be the per-query context.
 */
export function advance_aggregates(aggstate: AggState): void {
  ExecEvalExprNoReturnSwitchContext(aggstate.phase.evaltrans, aggstate.tmpcontext);
}

/**
 * Run the transition function for a DISTINCT or ORDER BY aggregate
 * with only one input.  This is called after we have completed
 * entering all the input values into the sort object.  We complete the
 * sort, read out the values in sorted order, and run the transition
 * function on each value (applying DISTINCT if appropriate).
 *
 * Note that the strictness of the transition function was checked when
 * entering the values into the sort, so we don't check it again here;
 * we just apply standard SQL DISTINCT logic.
 *
 * The one-input case is handled separately from the multi-input case
 * for performance reasons: for single by-value inputs, such as the
 * common case of count(distinct id), the tuplesort_getdatum code path
 * is around 300% faster.  (The speedup for by-reference types is less
 * but still noticeable.)
 *
 * This function handles only one grouping set (already set in
 * aggstate->current_set).
 *
 * When called, CurrentMemoryContext should be the per-query context.
 */
export function process_ordered_aggregate_single(aggstate: AggState, pertrans: AggStatePerTransData, pergroupstate: AggStatePerGroupData): void {
  let oldVal: Datum = 0;
  let oldIsNull: boolean = true;
  let haveOldVal: boolean = false;
  const workcontext: MemoryContextData = aggstate.tmpcontext.ecxt_per_tuple_memory;
  let oldContext: MemoryContextData = null;
  const isDistinct: boolean = pertrans.numDistinctCols > 0;
  const newAbbrevVal: Datum[] = [0];
  let oldAbbrevVal: Datum = 0;
  const fcinfo: FunctionCallInfoBaseData = pertrans.transfn_fcinfo;
  let newVal: Arr<Datum> = null;
  let isNull: Arr<boolean> = null;
  tuplesort_performsort(pertrans.sortstates[aggstate.current_set]);
  // Load the column into argument 1 (arg 0 will be transition value)
  newVal = fcinfo.args[1].value$;
  isNull = fcinfo.args[1].isnull$;
  // Note: if input type is pass-by-ref, the datums returned by the sort are
  // freshly palloc'd in the per-query context, so we must be careful to
  // pfree them when they are no longer needed.
  while (tuplesort_getdatum(pertrans.sortstates[aggstate.current_set], true, false, newVal, isNull, newAbbrevVal)) {
    // Clear and select the working context for evaluation of the equality
    // function and transition function.
    MemoryContextReset(workcontext);
    oldContext = MemoryContextSwitchTo(workcontext);
    // If DISTINCT mode, and not distinct from prior, skip it.
    if (isDistinct && haveOldVal && (oldIsNull && isNull[0] || !oldIsNull && !isNull[0] && oldAbbrevVal === newAbbrevVal[0] && DatumGetBool(FunctionCall2Coll(pertrans.equalfnOne, pertrans.aggCollation, oldVal, newVal[0])))) {
      MemoryContextSwitchTo(oldContext);
      continue;
    } else {
      advance_transition_function(aggstate, pertrans, pergroupstate);
      MemoryContextSwitchTo(oldContext);
      // Forget the old value, if any, and remember the new one for
      // subsequent equality checks.
      if (!pertrans.inputtypeByVal) {
        if (!oldIsNull) {
          pfree(DatumGetPointer(oldVal));
        }
        if (!isNull[0]) {
          oldVal = datumCopy(newVal[0], pertrans.inputtypeByVal, pertrans.inputtypeLen);
        }
      } else {
        oldVal = newVal[0];
      }
      oldAbbrevVal = newAbbrevVal[0];
      oldIsNull = isNull[0];
      haveOldVal = true;
    }
  }
  if (!oldIsNull && !pertrans.inputtypeByVal) {
    pfree(DatumGetPointer(oldVal));
  }
  tuplesort_end(pertrans.sortstates[aggstate.current_set]);
  pertrans.sortstates[aggstate.current_set] = null;
}

/**
 * Run the transition function for a DISTINCT or ORDER BY aggregate
 * with multiple inputs or sort keys.  This is called after we have completed
 * entering all the input values into the sort object.  We complete the
 * sort, read out the values in sorted order, and run the transition
 * function on each value (applying DISTINCT if appropriate).
 *
 * This function handles only one grouping set (already set in
 * aggstate->current_set).
 *
 * When called, CurrentMemoryContext should be the per-query context.
 */
export function process_ordered_aggregate_multi(aggstate: AggState, pertrans: AggStatePerTransData, pergroupstate: AggStatePerGroupData): void {
  const tmpcontext: ExprContext = aggstate.tmpcontext;
  const fcinfo: FunctionCallInfoBaseData = pertrans.transfn_fcinfo;
  let slot1: TupleTableSlot = pertrans.sortslot;
  let slot2: TupleTableSlot = pertrans.uniqslot;
  const numTransInputs: number = pertrans.numTransInputs;
  const numDistinctCols: number = pertrans.numDistinctCols;
  const newAbbrevVal: Datum[] = [0];
  let oldAbbrevVal: Datum = 0;
  let haveOldValue: boolean = false;
  const save: TupleTableSlot = aggstate.tmpcontext.ecxt_outertuple;
  let i: number = 0;
  tuplesort_performsort(pertrans.sortstates[aggstate.current_set]);
  ExecClearTuple(slot1);
  if (slot2) {
    ExecClearTuple(slot2);
  }
  while (tuplesort_gettupleslot(pertrans.sortstates[aggstate.current_set], true, true, slot1, newAbbrevVal)) {
    CHECK_FOR_INTERRUPTS();
    tmpcontext.ecxt_outertuple = slot1;
    tmpcontext.ecxt_innertuple = slot2;
    if (numDistinctCols === 0 || !haveOldValue || newAbbrevVal[0] !== oldAbbrevVal || !ExecQual(pertrans.equalfnMulti, tmpcontext)) {
      // Extract the first numTransInputs columns as datums to pass to
      // the transfn.
      slot_getsomeattrs(slot1, numTransInputs);
      // Load values into fcinfo
      // Start from 1, since the 0th arg will be the transition value
      for (i = 0; i < numTransInputs; i++) {
        fcinfo.args[i + 1].value = slot1.tts_values[i];
        fcinfo.args[i + 1].isnull = slot1.tts_isnull[i];
      }
      advance_transition_function(aggstate, pertrans, pergroupstate);
      if (numDistinctCols > 0) {
        // swap the slot pointers to retain the current tuple
        const tmpslot: TupleTableSlot = slot2;
        slot2 = slot1;
        slot1 = tmpslot;
        // avoid ExecQual() calls by reusing abbreviated keys
        oldAbbrevVal = newAbbrevVal[0];
        haveOldValue = true;
      }
    }
    // Reset context each time
    MemoryContextReset(tmpcontext.ecxt_per_tuple_memory);
    ExecClearTuple(slot1);
  }
  if (slot2) {
    ExecClearTuple(slot2);
  }
  tuplesort_end(pertrans.sortstates[aggstate.current_set]);
  pertrans.sortstates[aggstate.current_set] = null;
  // restore previous slot, potentially in use for grouping sets
  tmpcontext.ecxt_outertuple = save;
}

/**
 * Compute the final value of one aggregate.
 *
 * This function handles only one grouping set (already set in
 * aggstate->current_set).
 *
 * The finalfn will be run, and the result delivered, in the
 * output-tuple context; caller's CurrentMemoryContext does not matter.
 * (But note that in some cases, such as when there is no finalfn, the
 * result might be a pointer to or into the agg's transition value.)
 *
 * The finalfn uses the state as set in the transno.  This also might be
 * being used by another aggregate function, so it's important that we do
 * nothing destructive here.  Moreover, the aggregate's final value might
 * get used in multiple places, so we mustn't return a R/W expanded datum.
 */
export function finalize_aggregate(aggstate: AggState, peragg: AggStatePerAggData, pergroupstate: AggStatePerGroupData, resultVal: Arr<Datum>, resultIsNull: Arr<boolean>): void {
  const fcinfo: FunctionCallInfoBaseData = callInfo(Math.max(peragg.numFinalArgs, 1));
  let anynull: boolean = false;
  let oldContext: MemoryContextData = null;
  let i: number = 0;
  let lc: ListCell = null;
  const pertrans: AggStatePerTransData = AggStatePerTransData.at(aggstate.pertrans, peragg.transno);
  oldContext = MemoryContextSwitchTo(aggstate.ps_ExprContext.ecxt_per_tuple_memory);
  // Evaluate any direct arguments.  We do this even if there's no finalfn
  // (which is unlikely anyway), so that side-effects happen as expected.
  // The direct arguments go into arg positions 1 and up, leaving position 0
  // for the transition state value.
  i = 1;
  for (let lc__state = { l: peragg.aggdirectargs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const expr: ExprState = lc.ptr_value;
    fcinfo.args[i].value = ExecEvalExpr(expr, aggstate.ps_ExprContext, fcinfo.args[i].isnull$);
    anynull = (+anynull | +fcinfo.args[i].isnull) !== 0;
    i++;
  }
  // Apply the agg's finalfn if one is provided, else return transValue.
  if (peragg.finalfn_oid !== 0) {
    const numFinalArgs: number = peragg.numFinalArgs;
    // set up aggstate->curperagg for AggGetAggref()
    aggstate.curperagg = peragg;
    fcinfo.flinfo = peragg.finalfn;
    fcinfo.context = aggstate as any as Node;
    fcinfo.resultinfo = null;
    fcinfo.fncollation = pertrans.aggCollation;
    fcinfo.isnull = false;
    fcinfo.nargs = toInt16(numFinalArgs);
    // Fill in the transition state value
    fcinfo.args[0].value = pergroupstate.transValueIsNull || pertrans.transtypeLen !== -1 ? pergroupstate.transValue : MakeExpandedObjectReadOnlyInternal(pergroupstate.transValue);
    fcinfo.args[0].isnull = pergroupstate.transValueIsNull;
    anynull = (+anynull | +pergroupstate.transValueIsNull) !== 0;
    // Fill any remaining argument positions with nulls
    for (; i < numFinalArgs; i++) {
      fcinfo.args[i].value = 0;
      fcinfo.args[i].isnull = true;
      anynull = true;
    }
    if (fcinfo.flinfo.fn_strict && anynull) {
      // don't call a strict function with NULL inputs
      resultVal[0] = 0;
      resultIsNull[0] = true;
    } else {
      let result: Datum = 0;
      result = fcinfo.flinfo.fn_addr(fcinfo);
      resultIsNull[0] = fcinfo.isnull;
      resultVal[0] = fcinfo.isnull || peragg.resulttypeLen !== -1 ? result : MakeExpandedObjectReadOnlyInternal(result);
    }
    aggstate.curperagg = null;
  } else {
    resultVal[0] = pergroupstate.transValueIsNull || pertrans.transtypeLen !== -1 ? pergroupstate.transValue : MakeExpandedObjectReadOnlyInternal(pergroupstate.transValue);
    resultIsNull[0] = pergroupstate.transValueIsNull;
  }
  MemoryContextSwitchTo(oldContext);
}

/**
 * Compute the output value of one partial aggregate.
 *
 * The serialization function will be run, and the result delivered, in the
 * output-tuple context; caller's CurrentMemoryContext does not matter.
 */
export function finalize_partialaggregate(aggstate: AggState, peragg: AggStatePerAggData, pergroupstate: AggStatePerGroupData, resultVal: Arr<Datum>, resultIsNull: Arr<boolean>): void {
  const pertrans: AggStatePerTransData = AggStatePerTransData.at(aggstate.pertrans, peragg.transno);
  let oldContext: MemoryContextData = null;
  oldContext = MemoryContextSwitchTo(aggstate.ps_ExprContext.ecxt_per_tuple_memory);
  // serialfn_oid will be set if we must serialize the transvalue before
  // returning it
  if (pertrans.serialfn_oid !== 0) {
    // Don't call a strict serialization function with NULL input.
    if (pertrans.serialfn.fn_strict && pergroupstate.transValueIsNull) {
      resultVal[0] = 0;
      resultIsNull[0] = true;
    } else {
      const fcinfo: FunctionCallInfoBaseData = pertrans.serialfn_fcinfo;
      let result: Datum = 0;
      fcinfo.args[0].value = pergroupstate.transValueIsNull || pertrans.transtypeLen !== -1 ? pergroupstate.transValue : MakeExpandedObjectReadOnlyInternal(pergroupstate.transValue);
      fcinfo.args[0].isnull = pergroupstate.transValueIsNull;
      fcinfo.isnull = false;
      result = fcinfo.flinfo.fn_addr(fcinfo);
      resultIsNull[0] = fcinfo.isnull;
      resultVal[0] = fcinfo.isnull || peragg.resulttypeLen !== -1 ? result : MakeExpandedObjectReadOnlyInternal(result);
    }
  } else {
    resultVal[0] = pergroupstate.transValueIsNull || pertrans.transtypeLen !== -1 ? pergroupstate.transValue : MakeExpandedObjectReadOnlyInternal(pergroupstate.transValue);
    resultIsNull[0] = pergroupstate.transValueIsNull;
  }
  MemoryContextSwitchTo(oldContext);
}

/**
 * Extract the attributes that make up the grouping key into the
 * hashslot. This is necessary to compute the hash or perform a lookup.
 */
export function prepare_hash_slot(perhash: AggStatePerHashData, inputslot: TupleTableSlot, hashslot: TupleTableSlot): void {
  let i: number = 0;
  // transfer just the needed columns into hashslot
  slot_getsomeattrs(inputslot, perhash.largestGrpColIdx);
  ExecClearTuple(hashslot);
  for (i = 0; i < perhash.numhashGrpCols; i++) {
    const varNumber: number = perhash.hashGrpColIdxInput[i] - 1;
    hashslot.tts_values[i] = inputslot.tts_values[varNumber];
    hashslot.tts_isnull[i] = inputslot.tts_isnull[varNumber];
  }
  ExecStoreVirtualTuple(hashslot);
}

/**
 * Prepare to finalize and project based on the specified representative tuple
 * slot and grouping set.
 *
 * In the specified tuple slot, force to null all attributes that should be
 * read as null in the context of the current grouping set.  Also stash the
 * current group bitmap where GroupingExpr can get at it.
 *
 * This relies on four conditions:
 *
 * 1) Nothing is ever going to try and extract the whole tuple from this slot,
 * only reference it in evaluations, which will only access individual
 * attributes.
 *
 * 2) No system columns are going to need to be nulled. (If a system column is
 * referenced in a group clause, it is actually projected in the outer plan
 * tlist.)
 *
 * 3) Within a given phase, we never need to recover the value of an attribute
 * once it has been set to null.
 *
 * 4) We must extract all remaining required attributes from the tuple before
 * manually adjusting the tts_isnull elements.  This is required to prevent
 * further deforming that might be required for the HAVING clause or
 * projection step from re-extracting the NULL bitmap into the tts_isnull
 * array and overwriting our manual adjustments.
 *
 * Poking into the slot this way is a bit ugly, but the consensus is that the
 * alternative was worse.
 */
export function prepare_projection_slot(aggstate: AggState, slot: TupleTableSlot, currentSet: number): void {
  if (aggstate.phase.grouped_cols) {
    const grouped_cols: Bitmapset = aggstate.phase.grouped_cols[currentSet];
    aggstate.grouped_cols = grouped_cols;
    if ((slot.tts_flags & 2) !== 0) {
      // Force all values to be NULL if working on an empty input tuple
      // (i.e. an empty grouping set for which no input rows were
      // supplied).
      ExecStoreAllNullTuple(slot);
    } else if (aggstate.all_grouped_cols) {
      let lc: ListCell = null;
      // Sanity check on max_colno_needed value.  all_grouped_cols is
      // arranged in desc order.
      // deform all remaining columns, per condition #4 above
      slot_getsomeattrs(slot, aggstate.max_colno_needed);
      for (let lc__state = { l: aggstate.all_grouped_cols, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const attnum: number = lc.int_value;
        if (!bms_is_member(attnum, grouped_cols)) {
          slot.tts_isnull[attnum - 1] = true;
        }
      }
    }
  }
}

/**
 * Compute the final value of all aggregates for one group.
 *
 * This function handles only one grouping set at a time, which the caller must
 * have selected.  It's also the caller's responsibility to adjust the supplied
 * pergroup parameter to point to the current set's transvalues.
 *
 * Results are stored in the output econtext aggvalues/aggnulls.
 */
export function finalize_aggregates(aggstate: AggState, peraggs: AggStatePerAggData, pergroup: AggStatePerGroupData): void {
  const econtext: ExprContext = aggstate.ps_ExprContext;
  const aggvalues: Arr<Datum> = econtext.ecxt_aggvalues;
  const aggnulls: Arr<boolean> = econtext.ecxt_aggnulls;
  let aggno: number = 0;
  // If there were any DISTINCT and/or ORDER BY aggregates, sort their
  // inputs and run the transition functions.
  for (let transno: number = 0; transno < aggstate.numtrans; transno++) {
    const pertrans: AggStatePerTransData = AggStatePerTransData.at(aggstate.pertrans, transno);
    let pergroupstate: AggStatePerGroupData = null;
    pergroupstate = AggStatePerGroupData.at(pergroup, transno);
    if (pertrans.aggsortrequired) {
      if (pertrans.numInputs === 1 && pertrans.numSortCols === 1) {
        process_ordered_aggregate_single(aggstate, pertrans, pergroupstate);
      } else {
        process_ordered_aggregate_multi(aggstate, pertrans, pergroupstate);
      }
    } else if (pertrans.numDistinctCols > 0 && pertrans.haslast) {
      pertrans.haslast = false;
      if (pertrans.numDistinctCols === 1) {
        if (!pertrans.inputtypeByVal && !pertrans.lastisnull) {
          pfree(DatumGetPointer(pertrans.lastdatum));
        }
        pertrans.lastisnull = false;
        pertrans.lastdatum = 0;
      } else {
        ExecClearTuple(pertrans.uniqslot);
      }
    }
  }
  // Run the final functions.
  for (aggno = 0; aggno < aggstate.numaggs; aggno++) {
    const peragg: AggStatePerAggData = AggStatePerAggData.at(peraggs, aggno);
    const transno: number = peragg.transno;
    let pergroupstate: AggStatePerGroupData = null;
    pergroupstate = AggStatePerGroupData.at(pergroup, transno);
    if ((aggstate.aggsplit & 0x2) !== 0) {
      finalize_partialaggregate(aggstate, peragg, pergroupstate, subArr(aggvalues, aggno), subArr(aggnulls, aggno));
    } else {
      finalize_aggregate(aggstate, peragg, pergroupstate, subArr(aggvalues, aggno), subArr(aggnulls, aggno));
    }
  }
}

/**
 * Project the result of a group (whose aggs have already been calculated by
 * finalize_aggregates). Returns the result slot, or NULL if no row is
 * projected (suppressed by qual).
 */
export function project_aggregates(aggstate: AggState): TupleTableSlot {
  const econtext: ExprContext = aggstate.ps_ExprContext;
  // Check the qual (HAVING clause); if the group does not match, ignore it.
  if (ExecQual(aggstate.qual, econtext)) {
    // Form and return projection tuple using the aggregate results and
    // the representative input tuple.
    return ExecProject(aggstate.ps_ProjInfo);
  } else {
    if (aggstate.instrument) {
      aggstate.instrument.nfiltered1 += 1;
    }
  }
  return null;
}

/**
 * Find input-tuple columns that are needed, dividing them into
 * aggregated and unaggregated sets.
 */
export function find_cols(aggstate: AggState, aggregated: Arr<Bitmapset>, unaggregated: Arr<Bitmapset>): void {
  const agg: Agg = aggstate.plan as any as Agg;
  const context = new FindColsContext();
  context.is_aggref = false;
  context.aggregated = null;
  context.unaggregated = null;
  // Examine tlist and quals
  find_cols_walker(agg.targetlist as any as Node, context);
  find_cols_walker(agg.qual as any as Node, context);
  // In some cases, grouping columns will not appear in the tlist
  for (let i: number = 0; i < agg.numCols; i++) {
    context.unaggregated = bms_add_member(context.unaggregated, agg.grpColIdx[i]);
  }
  aggregated[0] = context.aggregated;
  unaggregated[0] = context.unaggregated;
}

export function find_cols_walker(node: Node, context: FindColsContext): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    // setrefs.c should have set the varno to OUTER_VAR
    if (context.is_aggref) {
      context.aggregated = bms_add_member(context.aggregated, var_.varattno);
    } else {
      context.unaggregated = bms_add_member(context.unaggregated, var_.varattno);
    }
    return false;
  }
  if (node.type === T_Aggref) {
    context.is_aggref = true;
    expression_tree_walker_impl(node, find_cols_walker as any, context);
    context.is_aggref = false;
    return false;
  }
  return expression_tree_walker_impl(node, find_cols_walker as any, context);
}

/**
 * (Re-)initialize the hash table(s) to empty.
 *
 * To implement hashed aggregation, we need a hashtable that stores a
 * representative tuple and an array of AggStatePerGroup structs for each
 * distinct set of GROUP BY column values.  We compute the hash key from the
 * GROUP BY columns.  The per-group data is allocated in initialize_hash_entry(),
 * for each entry.
 *
 * We have a separate hashtable and associated perhash data structure for each
 * grouping set for which we're doing hashing.
 *
 * The contents of the hash tables live in the aggstate's hash_tuplescxt
 * memory context (there is only one of these for all tables together, since
 * they are all reset at the same time).
 */
export function build_hash_tables(aggstate: AggState): void {
  let setno: number = 0;
  for (setno = 0; setno < aggstate.num_hashes; ++setno) {
    const perhash: AggStatePerHashData = AggStatePerHashData.at(aggstate.perhash, setno);
    let nbuckets: number = 0;
    let memory: number = 0;
    if (perhash.hashtable !== null) {
      ResetTupleHashTable(perhash.hashtable);
      continue;
    }
    memory = Math.trunc(aggstate.hash_mem_limit / aggstate.num_hashes);
    // choose reasonable number of buckets per hashtable
    nbuckets = hash_choose_num_buckets(aggstate.hashentrysize, perhash.aggnode.numGroups, memory);
    if (testing && IsInjectionPointAttached($("hash-aggregate-oversize-table"))) {
      nbuckets = Math.trunc(memory / TupleHashEntrySize());
      if (testing) {
        InjectionPointCached($("hash-aggregate-oversize-table"), null);
      }
    }
    build_hash_table(aggstate, setno, nbuckets);
  }
  aggstate.hash_ngroups_current = 0n;
}

/** Build a single hashtable for this grouping set. */
export function build_hash_table(aggstate: AggState, setno: number, nbuckets: number): void {
  const perhash: AggStatePerHashData = AggStatePerHashData.at(aggstate.perhash, setno);
  const metacxt: MemoryContextData = aggstate.hash_metacxt;
  const tuplescxt: MemoryContextData = aggstate.hash_tuplescxt;
  const tmpcxt: MemoryContextData = aggstate.tmpcontext.ecxt_per_tuple_memory;
  let additionalsize: number = 0;
  // Used to make sure initial hash table allocation does not exceed
  // hash_mem. Note that the estimate does not include space for
  // pass-by-reference transition data values, nor for the representative
  // tuple of each group.
  additionalsize = aggstate.numtrans * AggStatePerGroupData.$size;
  perhash.hashtable = BuildTupleHashTable(aggstate, perhash.hashslot.tts_tupleDescriptor, perhash.hashslot.tts_ops, perhash.numCols, perhash.hashGrpColIdxHash, perhash.eqfuncoids, perhash.hashfunctions, perhash.aggnode.grpCollations, nbuckets, additionalsize, metacxt, tuplescxt, tmpcxt, (aggstate.aggsplit & 0x2) !== 0);
}

/**
 * Compute columns that actually need to be stored in hashtable entries.  The
 * incoming tuples from the child plan node will contain grouping columns,
 * other columns referenced in our targetlist and qual, columns used to
 * compute the aggregate functions, and perhaps just junk columns we don't use
 * at all.  Only columns of the first two types need to be stored in the
 * hashtable, and getting rid of the others can make the table entries
 * significantly smaller.  The hashtable only contains the relevant columns,
 * and is packed/unpacked in lookup_hash_entries() / agg_retrieve_hash_table()
 * into the format of the normal input descriptor.
 *
 * Additional columns, in addition to the columns grouped by, come from two
 * sources: Firstly functionally dependent columns that we don't need to group
 * by themselves, and secondly ctids for row-marks.
 *
 * To eliminate duplicates, we build a bitmapset of the needed columns, and
 * then build an array of the columns included in the hashtable. We might
 * still have duplicates if the passed-in grpColIdx has them, which can happen
 * in edge cases from semijoins/distinct; these can't always be removed,
 * because it's not certain that the duplicate cols will be using the same
 * hash function.
 *
 * Note that the array is preserved over ExecReScanAgg, so we allocate it in
 * the per-query context (unlike the hash table itself).
 */
export function find_hash_columns(aggstate: AggState): void {
  const base_colnos = [null] as Arr<Bitmapset>;
  const aggregated_colnos = [null] as Arr<Bitmapset>;
  const scanDesc: TupleDescData = aggstate.ss_ScanTupleSlot.tts_tupleDescriptor;
  const outerTlist: List = aggstate.lefttree.plan.targetlist;
  const numHashes: number = aggstate.num_hashes;
  const estate: EState = aggstate.state;
  let j: number = 0;
  // Find Vars that will be needed in tlist and qual
  find_cols(aggstate, aggregated_colnos, base_colnos);
  aggstate.colnos_needed = bms_union(base_colnos[0], aggregated_colnos[0]);
  aggstate.max_colno_needed = 0;
  aggstate.all_cols_needed = true;
  for (let i: number = 0; i < scanDesc.natts; i++) {
    const colno: number = i + 1;
    if (bms_is_member(colno, aggstate.colnos_needed)) {
      aggstate.max_colno_needed = colno;
    } else {
      aggstate.all_cols_needed = false;
    }
  }
  for (j = 0; j < numHashes; ++j) {
    const perhash: AggStatePerHashData = AggStatePerHashData.at(aggstate.perhash, j);
    let colnos: Bitmapset = bms_copy(base_colnos[0]);
    const grpColIdx: Arr<AttrNumber> = perhash.aggnode.grpColIdx;
    let hashTlist: List = null;
    let hashDesc: TupleDescData = null;
    let maxCols: number = 0;
    let i: number = 0;
    perhash.largestGrpColIdx = 0;
    // If we're doing grouping sets, then some Vars might be referenced in
    // tlist/qual for the benefit of other grouping sets, but not needed
    // when hashing; i.e. prepare_projection_slot will null them out, so
    // there'd be no point storing them.  Use prepare_projection_slot's
    // logic to determine which.
    if (aggstate.phases.grouped_cols) {
      const grouped_cols: Bitmapset = aggstate.phases.grouped_cols[j];
      let lc: ListCell = null;
      for (let lc__state = { l: aggstate.all_grouped_cols, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const attnum: number = lc.int_value;
        if (!bms_is_member(attnum, grouped_cols)) {
          colnos = bms_del_member(colnos, attnum);
        }
      }
    }
    // Compute maximum number of input columns accounting for possible
    // duplications in the grpColIdx array, which can happen in some edge
    // cases where HashAggregate was generated as part of a semijoin or a
    // DISTINCT.
    maxCols = bms_num_members(colnos) + perhash.numCols;
    perhash.hashGrpColIdxInput = numbers(Int16Array, maxCols);
    perhash.hashGrpColIdxHash = numbers(Int16Array, perhash.numCols);
    // Add all the grouping columns to colnos
    for (i = 0; i < perhash.numCols; i++) {
      colnos = bms_add_member(colnos, grpColIdx[i]);
    }
    // First build mapping for columns directly hashed. These are the
    // first, because they'll be accessed when computing hash values and
    // comparing tuples for exact matches. We also build simple mapping
    // for execGrouping, so it knows where to find the to-be-hashed /
    // compared columns in the input.
    for (i = 0; i < perhash.numCols; i++) {
      perhash.hashGrpColIdxInput[i] = grpColIdx[i];
      perhash.hashGrpColIdxHash[i] = toInt16(i + 1);
      perhash.numhashGrpCols++;
      // delete already mapped columns
      colnos = bms_del_member(colnos, grpColIdx[i]);
    }
    // and add the remaining columns
    i = -1;
    while ((i = bms_next_member(colnos, i)) >= 0) {
      perhash.hashGrpColIdxInput[perhash.numhashGrpCols] = toInt16(i);
      perhash.numhashGrpCols++;
    }
    // and build a tuple descriptor for the hashtable
    for (i = 0; i < perhash.numhashGrpCols; i++) {
      const varNumber: number = perhash.hashGrpColIdxInput[i] - 1;
      hashTlist = lappend(hashTlist, list_nth(outerTlist, varNumber));
      perhash.largestGrpColIdx = varNumber + 1 > perhash.largestGrpColIdx ? varNumber + 1 : perhash.largestGrpColIdx;
    }
    hashDesc = ExecTypeFromTL(hashTlist);
    execTuplesHashPrepare(perhash.numCols, perhash.aggnode.grpOperators, perhash.eqfuncoids$, perhash.hashfunctions$);
    perhash.hashslot = ExecAllocTableSlot(estate.es_tupleTable$, hashDesc, TTSOpsMinimalTuple, 0);
    list_free(hashTlist);
    bms_free(colnos);
  }
  bms_free(base_colnos[0]);
}

/** Estimate per-hash-table-entry overhead. */
export function hash_agg_entry_size(numTrans: number, tupleWidth: number, transitionSpace: number): number {
  let tupleChunkSize: number = 0;
  let pergroupChunkSize: number = 0;
  let transitionChunkSize: number = 0;
  const tupleSize: number = 16 + tupleWidth;
  const pergroupSize: number = numTrans * AggStatePerGroupData.$size;
  // Entries use the Bump allocator, so the chunk sizes are the same as the
  // requested sizes.
  tupleChunkSize = alignDown(tupleSize + 7, 8);
  pergroupChunkSize = pergroupSize;
  // Transition values use AllocSet, which has a chunk header and also uses
  // power-of-two allocations.
  if (transitionSpace > 0) {
    transitionChunkSize = Number(BigInt.asUintN(64, 8n + pg_nextpower2_64(BigInt(transitionSpace))));
  } else {
    transitionChunkSize = 0;
  }
  return TupleHashEntrySize() + tupleChunkSize + pergroupChunkSize + transitionChunkSize;
}

/**
 * hashagg_recompile_expressions()
 *
 * Identifies the right phase, compiles the right expression given the
 * arguments, and then sets phase->evalfunc to that expression.
 *
 * Different versions of the compiled expression are needed depending on
 * whether hash aggregation has spilled or not, and whether it's reading from
 * the outer plan or a tape. Before spilling to disk, the expression reads
 * from the outer plan and does not need to perform a NULL check. After
 * HashAgg begins to spill, new groups will not be created in the hash table,
 * and the AggStatePerGroup array may be NULL; therefore we need to add a null
 * pointer check to the expression. Then, when reading spilled data from a
 * tape, we change the outer slot type to be a fixed minimal tuple slot.
 *
 * It would be wasteful to recompile every time, so cache the compiled
 * expressions in the AggStatePerPhase, and reuse when appropriate.
 */
export function hashagg_recompile_expressions(aggstate: AggState, minslot: boolean, nullcheck: boolean): void {
  let phase: AggStatePerPhaseData = null;
  const i: number = minslot ? 1 : 0;
  const j: number = nullcheck ? 1 : 0;
  if (aggstate.aggstrategy === AGG_HASHED) {
    phase = aggstate.phases;
  } else {
    // AGG_MIXED
    phase = AggStatePerPhaseData.at(aggstate.phases, 1);
  }
  if (phase.evaltrans_cache[i][j] === null) {
    const outerops: TupleTableSlotOps = aggstate.outerops;
    const outerfixed: boolean = aggstate.outeropsfixed;
    const dohash: boolean = true;
    let dosort: boolean = false;
    // If minslot is true, that means we are processing a spilled batch
    // (inside agg_refill_hash_table()), and we must not advance the
    // sorted grouping sets.
    if (aggstate.aggstrategy === AGG_MIXED && !minslot) {
      dosort = true;
    }
    // temporarily change the outerops while compiling the expression
    if (minslot) {
      aggstate.outerops = TTSOpsMinimalTuple;
      aggstate.outeropsfixed = true;
    }
    phase.evaltrans_cache[i][j] = ExecBuildAggTrans(aggstate, phase, dosort, dohash, nullcheck);
    // change back
    aggstate.outerops = outerops;
    aggstate.outeropsfixed = outerfixed;
  }
  phase.evaltrans = phase.evaltrans_cache[i][j];
}

/**
 * Set limits that trigger spilling to avoid exceeding hash_mem. Consider the
 * number of partitions we expect to create (if we do spill).
 *
 * There are two limits: a memory limit, and also an ngroups limit. The
 * ngroups limit becomes important when we expect transition values to grow
 * substantially larger than the initial value.
 */
export function hash_agg_set_limits(hashentrysize: number, input_groups: number, used_bits: number, mem_limit: Arr<number>, ngroups_limit: Arr<bigint>, num_partitions: Arr<number>): void {
  let npartitions: number = 0;
  let partition_mem: number = 0;
  const hash_mem_limit: number = get_hash_memory_limit();
  // if not expected to spill, use all of hash_mem
  if (input_groups * hashentrysize <= hash_mem_limit) {
    if (num_partitions !== null) {
      num_partitions[0] = 0;
    }
    mem_limit[0] = hash_mem_limit;
    ngroups_limit[0] = BigInt(Math.trunc(hash_mem_limit / hashentrysize));
    return;
  }
  // Calculate expected memory requirements for spilling, which is the size
  // of the buffers needed for all the tapes that need to be open at once.
  // Then, subtract that from the memory available for holding hash tables.
  npartitions = hash_choose_num_partitions(input_groups, hashentrysize, used_bits, null);
  if (num_partitions !== null) {
    num_partitions[0] = npartitions;
  }
  partition_mem = HASHAGG_READ_BUFFER_SIZE + HASHAGG_WRITE_BUFFER_SIZE * npartitions;
  // Don't set the limit below 3/4 of hash_mem. In that case, we are at the
  // minimum number of partitions, so we aren't going to dramatically exceed
  // work mem anyway.
  if (hash_mem_limit > 4 * partition_mem) {
    mem_limit[0] = hash_mem_limit - partition_mem;
  } else {
    mem_limit[0] = Math.trunc(hash_mem_limit * 0.75);
  }
  if (mem_limit[0] > hashentrysize) {
    ngroups_limit[0] = BigInt(Math.trunc(mem_limit[0] / hashentrysize));
  } else {
    ngroups_limit[0] = 1n;
  }
}

/**
 * hash_agg_check_limits
 *
 * After adding a new group to the hash table, check whether we need to enter
 * spill mode. Allocations may happen without adding new groups (for instance,
 * if the transition state size grows), so this check is imperfect.
 */
export function hash_agg_check_limits(aggstate: AggState): void {
  const ngroups: bigint = aggstate.hash_ngroups_current;
  const meta_mem: number = MemoryContextMemAllocated(aggstate.hash_metacxt, true);
  const entry_mem: number = MemoryContextMemAllocated(aggstate.hash_tuplescxt, true);
  const tval_mem: number = MemoryContextMemAllocated(aggstate.hashcontext.ecxt_per_tuple_memory, true);
  const total_mem: number = meta_mem + entry_mem + tval_mem;
  let do_spill: boolean = false;
  if (ngroups >= 1000n) {
    if (testing && IsInjectionPointAttached($("hash-aggregate-spill-1000"))) {
      do_spill = true;
      if (testing) {
        InjectionPointCached($("hash-aggregate-spill-1000"), null);
      }
    }
  }
  // Don't spill unless there's at least one group in the hash table so we
  // can be sure to make progress even in edge cases.
  if (aggstate.hash_ngroups_current > 0n && (total_mem > aggstate.hash_mem_limit || ngroups > aggstate.hash_ngroups_limit)) {
    do_spill = true;
  }
  if (do_spill) {
    hash_agg_enter_spill_mode(aggstate);
  }
}

/**
 * Enter "spill mode", meaning that no new groups are added to any of the hash
 * tables. Tuples that would create a new group are instead spilled, and
 * processed later.
 */
export function hash_agg_enter_spill_mode(aggstate: AggState): void {
  if (testing) {
    InjectionPointRun($("hash-aggregate-enter-spill-mode"), null);
  }
  aggstate.hash_spill_mode = true;
  hashagg_recompile_expressions(aggstate, aggstate.table_filled, true);
  if (!aggstate.hash_ever_spilled) {
    aggstate.hash_ever_spilled = true;
    aggstate.hash_tapeset = LogicalTapeSetCreate(true, null, -1);
    aggstate.hash_spills = allocObjs(HashAggSpill, aggstate.num_hashes);
    for (let setno: number = 0; setno < aggstate.num_hashes; setno++) {
      const perhash: AggStatePerHashData = AggStatePerHashData.at(aggstate.perhash, setno);
      const spill: HashAggSpill = HashAggSpill.at(aggstate.hash_spills, setno);
      hashagg_spill_init(spill, aggstate.hash_tapeset, 0, perhash.aggnode.numGroups, aggstate.hashentrysize);
    }
  }
}

/**
 * Update metrics after filling the hash table.
 *
 * If reading from the outer plan, from_tape should be false; if reading from
 * another tape, from_tape should be true.
 */
export function hash_agg_update_metrics(aggstate: AggState, from_tape: boolean, npartitions: number): void {
  let meta_mem: number = 0;
  let entry_mem: number = 0;
  let hashkey_mem: number = 0;
  let buffer_mem: number = 0;
  let total_mem: number = 0;
  if (aggstate.aggstrategy !== AGG_MIXED && aggstate.aggstrategy !== AGG_HASHED) {
    return;
  }
  // memory for the hash table itself
  meta_mem = MemoryContextMemAllocated(aggstate.hash_metacxt, true);
  // memory for hash entries
  entry_mem = MemoryContextMemAllocated(aggstate.hash_tuplescxt, true);
  // memory for byref transition states
  hashkey_mem = MemoryContextMemAllocated(aggstate.hashcontext.ecxt_per_tuple_memory, true);
  // memory for read/write tape buffers, if spilled
  buffer_mem = npartitions * HASHAGG_WRITE_BUFFER_SIZE;
  if (from_tape) {
    buffer_mem += 8192;
  }
  // update peak mem
  total_mem = meta_mem + entry_mem + hashkey_mem + buffer_mem;
  if (total_mem > aggstate.hash_mem_peak) {
    aggstate.hash_mem_peak = total_mem;
  }
  // update disk usage
  if (aggstate.hash_tapeset !== null) {
    const disk_used: bigint = BigInt.asUintN(64, BigInt.asIntN(64, LogicalTapeSetBlocks(aggstate.hash_tapeset) * 8n));
    if (aggstate.hash_disk_used < disk_used) {
      aggstate.hash_disk_used = disk_used;
    }
  }
  // update hashentrysize estimate based on contents
  if (aggstate.hash_ngroups_current > 0n) {
    aggstate.hashentrysize = TupleHashEntrySize() + hashkey_mem / Number(aggstate.hash_ngroups_current);
  }
}

/** Create memory contexts used for hash aggregation. */
export function hash_create_memory(aggstate: AggState): void {
  let maxBlockSize: number = ALLOCSET_DEFAULT_MAXSIZE;
  // The hashcontext's per-tuple memory will be used for byref transition
  // values and returned by AggCheckCallContext().
  aggstate.hashcontext = CreateWorkExprContext(aggstate.state);
  // The meta context will be used for the bucket array of
  // TupleHashEntryData (or arrays, in the case of grouping sets). As the
  // hash table grows, the bucket array will double in size and the old one
  // will be freed, so an AllocSet is appropriate. For large bucket arrays,
  // the large allocation path will be used, so it's not worth worrying
  // about wasting space due to power-of-two allocations.
  aggstate.hash_metacxt = AllocSetContextCreateInternal(aggstate.state.es_query_cxt, $("HashAgg meta context"), 0, 8192, 8388608);
  // The hash entries themselves, which include the grouping key
  // (firstTuple) and pergroup data, are stored in the table context. The
  // bump allocator can be used because the entries are not freed until the
  // entire hash table is reset. The bump allocator is faster for
  // allocations and avoids wasting space on the chunk header or
  // power-of-two allocations.
  //
  // Like CreateWorkExprContext(), use smaller sizings for smaller work_mem,
  // to avoid large jumps in memory usage.
  // Like CreateWorkExprContext(), use smaller sizings for smaller work_mem,
  // to avoid large jumps in memory usage.
  maxBlockSize = Number(pg_prevpower2_64(BigInt(Math.trunc(work_mem * 1024 / 16))));
  // But no bigger than ALLOCSET_DEFAULT_MAXSIZE
  maxBlockSize = maxBlockSize < 8388608 ? maxBlockSize : 8388608;
  // and no smaller than ALLOCSET_DEFAULT_INITSIZE
  maxBlockSize = maxBlockSize > 8192 ? maxBlockSize : 8192;
  aggstate.hash_tuplescxt = BumpContextCreate(aggstate.state.es_query_cxt, $("HashAgg hashed tuples"), ALLOCSET_DEFAULT_MINSIZE, ALLOCSET_DEFAULT_INITSIZE, maxBlockSize);
}

/** Choose a reasonable number of buckets for the initial hash table size. */
export function hash_choose_num_buckets(hashentrysize: number, ngroups: number, memory: number): number {
  let max_nbuckets: number = 0;
  let nbuckets: number = ngroups;
  max_nbuckets = memory / hashentrysize;
  // Underestimating is better than overestimating. Too many buckets crowd
  // out space for group keys and transition state values.
  max_nbuckets /= 2;
  if (nbuckets > max_nbuckets) {
    nbuckets = max_nbuckets;
  }
  // BuildTupleHashTable will clamp any obviously-insane result, so we don't
  // need to be too careful here.
  return nbuckets;
}

/**
 * Determine the number of partitions to create when spilling, which will
 * always be a power of two. If log2_npartitions is non-NULL, set
 * *log2_npartitions to the log2() of the number of partitions.
 */
export function hash_choose_num_partitions(input_groups: number, hashentrysize: number, used_bits: number, log2_npartitions: Arr<number>): number {
  const hash_mem_limit: number = get_hash_memory_limit();
  let partition_limit: number = 0;
  let mem_wanted: number = 0;
  let dpartitions: number = 0;
  let npartitions: number = 0;
  let partition_bits: number = 0;
  // Avoid creating so many partitions that the memory requirements of the
  // open partition files are greater than 1/4 of hash_mem.
  partition_limit = (hash_mem_limit * 0.25 - HASHAGG_READ_BUFFER_SIZE) / HASHAGG_WRITE_BUFFER_SIZE;
  mem_wanted = HASHAGG_PARTITION_FACTOR * input_groups * hashentrysize;
  // make enough partitions so that each one is likely to fit in memory
  dpartitions = 1 + mem_wanted / hash_mem_limit;
  if (dpartitions > partition_limit) {
    dpartitions = partition_limit;
  }
  if (dpartitions < HASHAGG_MIN_PARTITIONS) {
    dpartitions = HASHAGG_MIN_PARTITIONS;
  }
  if (dpartitions > HASHAGG_MAX_PARTITIONS) {
    dpartitions = HASHAGG_MAX_PARTITIONS;
  }
  // HASHAGG_MAX_PARTITIONS limit makes this safe
  npartitions = Math.trunc(dpartitions);
  // ceil(log2(npartitions))
  partition_bits = pg_ceil_log2_32(npartitions >>> 0) | 0;
  // make sure that we don't exhaust the hash bits
  if (partition_bits + used_bits >= 32) {
    partition_bits = 32 - used_bits;
  }
  if (log2_npartitions !== null) {
    log2_npartitions[0] = partition_bits;
  }
  // number of partitions will be a power of two
  npartitions = 1 << partition_bits;
  return npartitions;
}

/** Initialize a freshly-created TupleHashEntry. */
export function initialize_hash_entry(aggstate: AggState, hashtable: TupleHashTableData, entry: TupleHashEntryData): void {
  let pergroup: AggStatePerGroupData = null;
  let transno: number = 0;
  aggstate.hash_ngroups_current++;
  hash_agg_check_limits(aggstate);
  // no need to allocate or initialize per-group state
  if (aggstate.numtrans === 0) {
    return;
  }
  pergroup = allocObjs(AggStatePerGroupData, aggstate.numtrans);
  entry.additional = pergroup;
  // Initialize aggregates for new tuple group, lookup_hash_entries()
  // already has selected the relevant grouping set.
  for (transno = 0; transno < aggstate.numtrans; transno++) {
    const pertrans: AggStatePerTransData = AggStatePerTransData.at(aggstate.pertrans, transno);
    const pergroupstate: AggStatePerGroupData = AggStatePerGroupData.at(pergroup, transno);
    initialize_aggregate(aggstate, pertrans, pergroupstate);
  }
}

/**
 * Look up hash entries for the current tuple in all hashed grouping sets.
 *
 * Some entries may be left NULL if we are in "spill mode". The same tuple
 * will belong to different groups for each grouping set, so may match a group
 * already in memory for one set and match a group not in memory for another
 * set. When in "spill mode", the tuple will be spilled for each grouping set
 * where it doesn't match a group in memory.
 *
 * NB: It's possible to spill the same tuple for several different grouping
 * sets. This may seem wasteful, but it's actually a trade-off: if we spill
 * the tuple multiple times for multiple grouping sets, it can be partitioned
 * for each grouping set, making the refilling of the hash table very
 * efficient.
 */
export function lookup_hash_entries(aggstate: AggState): void {
  const pergroup: Arr<AggStatePerGroupData> = aggstate.hash_pergroup;
  const outerslot: TupleTableSlot = aggstate.tmpcontext.ecxt_outertuple;
  let setno: number = 0;
  for (setno = 0; setno < aggstate.num_hashes; setno++) {
    const perhash: AggStatePerHashData = AggStatePerHashData.at(aggstate.perhash, setno);
    const hashtable: TupleHashTableData = perhash.hashtable;
    const hashslot: TupleTableSlot = perhash.hashslot;
    let entry: TupleHashEntryData = null;
    const hash = [0];
    const isnew = [false];
    let p_isnew: Arr<boolean> = null;
    // if hash table already spilled, don't create new entries
    p_isnew = aggstate.hash_spill_mode ? null : isnew;
    select_current_set(aggstate, setno, true);
    prepare_hash_slot(perhash, outerslot, hashslot);
    entry = LookupTupleHashEntry(hashtable, hashslot, p_isnew, hash);
    if (entry !== null) {
      if (isnew[0]) {
        initialize_hash_entry(aggstate, hashtable, entry);
      }
      pergroup[setno] = TupleHashEntryGetAdditional(hashtable, entry);
    } else {
      const spill: HashAggSpill = HashAggSpill.at(aggstate.hash_spills, setno);
      const slot: TupleTableSlot = aggstate.tmpcontext.ecxt_outertuple;
      if (spill.partitions === null) {
        hashagg_spill_init(spill, aggstate.hash_tapeset, 0, perhash.aggnode.numGroups, aggstate.hashentrysize);
      }
      hashagg_spill_tuple(aggstate, spill, slot, hash[0]);
      pergroup[setno] = null;
    }
  }
}

/**
 * ExecAgg -
 *
 *   ExecAgg receives tuples from its outer subplan and aggregates over
 *   the appropriate attribute for each aggregate function use (Aggref
 *   node) appearing in the targetlist or qual of the node.  The number
 *   of tuples to aggregate over depends on whether grouped or plain
 *   aggregation is selected.  In grouped aggregation, we produce a result
 *   row for each group; in plain aggregation there's a single result row
 *   for the whole query.  In either case, the value of each aggregate is
 *   stored in the expression context to be used when ExecProject evaluates
 *   the result tuple.
 */
export function ExecAgg(pstate: PlanState): TupleTableSlot {
  const node: AggState = pstate as any as AggState;
  let result: TupleTableSlot = null;
  CHECK_FOR_INTERRUPTS();
  if (!node.agg_done) {
    // Dispatch based on strategy
    switch (node.phase.aggstrategy) {
      case AGG_HASHED:
        if (!node.table_filled) {
          agg_fill_hash_table(node);
        }
      case AGG_MIXED:
        result = agg_retrieve_hash_table(node);
        break;
      case AGG_PLAIN:
      case AGG_SORTED:
        result = agg_retrieve_direct(node);
        break;
    }
    if (!(result === null || (result.tts_flags & 2) !== 0)) {
      return result;
    }
  }
  return null;
}

/** ExecAgg for non-hashed case */
export function agg_retrieve_direct(aggstate: AggState): TupleTableSlot {
  let node: Agg = aggstate.phase.aggnode;
  let econtext: ExprContext = null;
  let tmpcontext: ExprContext = null;
  let peragg: AggStatePerAggData = null;
  let pergroups: Arr<AggStatePerGroupData> = null;
  let outerslot: TupleTableSlot = null;
  let firstSlot: TupleTableSlot = null;
  let result: TupleTableSlot = null;
  const hasGroupingSets: boolean = aggstate.phase.numsets > 0;
  let numGroupingSets: number = aggstate.phase.numsets > 1 ? aggstate.phase.numsets : 1;
  let currentSet: number = 0;
  let nextSetSize: number = 0;
  let numReset: number = 0;
  let i: number = 0;
  // get state info from node
  //
  // econtext is the per-output-tuple expression context
  //
  // tmpcontext is the per-input-tuple expression context
  econtext = aggstate.ps_ExprContext;
  tmpcontext = aggstate.tmpcontext;
  peragg = aggstate.peragg;
  pergroups = aggstate.pergroups;
  firstSlot = aggstate.ss_ScanTupleSlot;
  // We loop retrieving groups until we find one matching
  // aggstate->ss.ps.qual
  //
  // For grouping sets, we have the invariant that aggstate->projected_set
  // is either -1 (initial call) or the index (starting from 0) in
  // gset_lengths for the group we just completed (either by projecting a
  // row or by discarding it in the qual).
  while (!aggstate.agg_done) {
    // Clear the per-output-tuple context for each group, as well as
    // aggcontext (which contains any pass-by-ref transvalues of the old
    // group).  Some aggregate functions store working state in child
    // contexts; those now get reset automatically without us needing to
    // do anything special.
    //
    // We use ReScanExprContext not just ResetExprContext because we want
    // any registered shutdown callbacks to be called.  That allows
    // aggregate functions to ensure they've cleaned up any non-memory
    // resources.
    ReScanExprContext(econtext);
    // Determine how many grouping sets need to be reset at this boundary.
    if (aggstate.projected_set >= 0 && aggstate.projected_set < numGroupingSets) {
      numReset = aggstate.projected_set + 1;
    } else {
      numReset = numGroupingSets;
    }
    // numReset can change on a phase boundary, but that's OK; we want to
    // reset the contexts used in _this_ phase, and later, after possibly
    // changing phase, initialize the right number of aggregates for the
    // _new_ phase.
    for (i = 0; i < numReset; i++) {
      ReScanExprContext(aggstate.aggcontexts[i]);
    }
    // Check if input is complete and there are no more groups to project
    // in this phase; move to next phase or mark as done.
    if (aggstate.input_done === true && aggstate.projected_set >= numGroupingSets - 1) {
      if (aggstate.current_phase < aggstate.numphases - 1) {
        initialize_phase(aggstate, aggstate.current_phase + 1);
        aggstate.input_done = false;
        aggstate.projected_set = -1;
        numGroupingSets = aggstate.phase.numsets > 1 ? aggstate.phase.numsets : 1;
        node = aggstate.phase.aggnode;
        numReset = numGroupingSets;
      } else if (aggstate.aggstrategy === AGG_MIXED) {
        // Mixed mode; we've output all the grouped stuff and have
        // full hashtables, so switch to outputting those.
        initialize_phase(aggstate, 0);
        aggstate.table_filled = true;
        tuplehash_start_iterate(aggstate.perhash.hashtable.hashtab, aggstate.perhash.hashiter);
        select_current_set(aggstate, 0, true);
        return agg_retrieve_hash_table(aggstate);
      } else {
        aggstate.agg_done = true;
        break;
      }
    }
    // Get the number of columns in the next grouping set after the last
    // projected one (if any). This is the number of columns to compare to
    // see if we reached the boundary of that set too.
    if (aggstate.projected_set >= 0 && aggstate.projected_set < numGroupingSets - 1) {
      nextSetSize = aggstate.phase.gset_lengths[aggstate.projected_set + 1];
    } else {
      nextSetSize = 0;
    }
    // If a subgroup for the current grouping set is present, project it.
    //
    // We have a new group if:
    // - we're out of input but haven't projected all grouping sets
    //   (checked above)
    // OR
    //   - we already projected a row that wasn't from the last grouping
    //   set
    //   AND
    //   - the next grouping set has at least one grouping column (since
    //   empty grouping sets project only once input is exhausted)
    //   AND
    //   - the previous and pending rows differ on the grouping columns
    //   of the next grouping set
    tmpcontext.ecxt_innertuple = econtext.ecxt_outertuple;
    if (aggstate.input_done || node.aggstrategy !== AGG_PLAIN && aggstate.projected_set !== -1 && aggstate.projected_set < numGroupingSets - 1 && nextSetSize > 0 && !ExecQualAndReset(aggstate.phase.eqfunctions[nextSetSize - 1], tmpcontext)) {
      aggstate.projected_set += 1;
    } else {
      // We no longer care what group we just projected, the next
      // projection will always be the first (or only) grouping set
      // (unless the input proves to be empty).
      aggstate.projected_set = 0;
      // If we don't already have the first tuple of the new group,
      // fetch it from the outer plan.
      if (aggstate.grp_firstTuple === null) {
        outerslot = fetch_input_tuple(aggstate);
        if (!(outerslot === null || (outerslot.tts_flags & 2) !== 0)) {
          // Make a copy of the first input tuple; we will use this
          // for comparisons (in group mode) and for projection.
          aggstate.grp_firstTuple = ExecCopySlotHeapTuple(outerslot);
        } else {
          // outer plan produced no tuples at all
          if (hasGroupingSets) {
            // If there was no input at all, we need to project
            // rows only if there are grouping sets of size 0.
            // Note that this implies that there can't be any
            // references to ungrouped Vars, which would otherwise
            // cause issues with the empty output slot.
            //
            // XXX: This is no longer true, we currently deal with
            // this in finalize_aggregates().
            aggstate.input_done = true;
            while (aggstate.phase.gset_lengths[aggstate.projected_set] > 0) {
              aggstate.projected_set += 1;
              if (aggstate.projected_set >= numGroupingSets) {
                // We can't set agg_done here because we might
                // have more phases to do, even though the
                // input is empty. So we need to restart the
                // whole outer loop.
                break;
              }
            }
            if (aggstate.projected_set >= numGroupingSets) {
              continue;
            }
          } else {
            aggstate.agg_done = true;
            // If we are grouping, we should produce no tuples too
            if (node.aggstrategy !== AGG_PLAIN) {
              return null;
            }
          }
        }
      }
      // Initialize working state for a new input tuple group.
      initialize_aggregates(aggstate, pergroups, numReset);
      if (aggstate.grp_firstTuple !== null) {
        // Store the copied first input tuple in the tuple table slot
        // reserved for it.  The tuple will be deleted when it is
        // cleared from the slot.
        ExecForceStoreHeapTuple(aggstate.grp_firstTuple, firstSlot, true);
        aggstate.grp_firstTuple = null; // don't keep two pointers
        // set up for first advance_aggregates call
        tmpcontext.ecxt_outertuple = firstSlot;
        // Process each outer-plan tuple, and then fetch the next one,
        // until we exhaust the outer plan or cross a group boundary.
        for (;;) {
          // During phase 1 only of a mixed agg, we need to update
          // hashtables as well in advance_aggregates.
          if (aggstate.aggstrategy === AGG_MIXED && aggstate.current_phase === 1) {
            lookup_hash_entries(aggstate);
          }
          // Advance the aggregates (or combine functions)
          advance_aggregates(aggstate);
          // Reset per-input-tuple context after each tuple
          MemoryContextReset(tmpcontext.ecxt_per_tuple_memory);
          outerslot = fetch_input_tuple(aggstate);
          if (outerslot === null || (outerslot.tts_flags & 2) !== 0) {
            // no more outer-plan tuples available
            // if we built hash tables, finalize any spills
            if (aggstate.aggstrategy === AGG_MIXED && aggstate.current_phase === 1) {
              hashagg_finish_initial_spills(aggstate);
            }
            if (hasGroupingSets) {
              aggstate.input_done = true;
              break;
            } else {
              aggstate.agg_done = true;
              break;
            }
          }
          // set up for next advance_aggregates call
          tmpcontext.ecxt_outertuple = outerslot;
          // If we are grouping, check whether we've crossed a group
          // boundary.
          if (node.aggstrategy !== AGG_PLAIN && node.numCols > 0) {
            tmpcontext.ecxt_innertuple = firstSlot;
            if (!ExecQual(aggstate.phase.eqfunctions[node.numCols - 1], tmpcontext)) {
              aggstate.grp_firstTuple = ExecCopySlotHeapTuple(outerslot);
              break;
            }
          }
        }
      }
      // Use the representative input tuple for any references to
      // non-aggregated input columns in aggregate direct args, the node
      // qual, and the tlist.  (If we are not grouping, and there are no
      // input rows at all, we will come here with an empty firstSlot
      // ... but if not grouping, there can't be any references to
      // non-aggregated input columns, so no problem.)
      econtext.ecxt_outertuple = firstSlot;
    }
    currentSet = aggstate.projected_set;
    prepare_projection_slot(aggstate, econtext.ecxt_outertuple, currentSet);
    select_current_set(aggstate, currentSet, false);
    finalize_aggregates(aggstate, peragg, pergroups[currentSet]);
    // If there's no row to project right now, we must continue rather
    // than returning a null since there might be more groups.
    result = project_aggregates(aggstate);
    if (result) {
      return result;
    }
  }
  // No more groups
  return null;
}

/** ExecAgg for hashed case: read input and build hash table */
export function agg_fill_hash_table(aggstate: AggState): void {
  const lookup = groupLookup(aggstate);
  let outerslot: TupleTableSlot = null;
  const tmpcontext: ExprContext = aggstate.tmpcontext;
  // Process each outer-plan tuple, and then fetch the next one, until we
  // exhaust the outer plan.
  for (;;) {
    outerslot = fetch_input_tuple(aggstate);
    if (outerslot === null || (outerslot.tts_flags & 2) !== 0) {
      break;
    }
    // set up for lookup_hash_entries and advance_aggregates
    tmpcontext.ecxt_outertuple = outerslot;
    // Find or build hashtable entries
    lookup();
    // Advance the aggregates (or combine functions)
    advance_aggregates(aggstate);
    // Reset per-input-tuple context after each tuple, but note that the
    // hash lookups do this too
    MemoryContextReset(aggstate.tmpcontext.ecxt_per_tuple_memory);
  }
  // finalize spills, if any
  hashagg_finish_initial_spills(aggstate);
  aggstate.table_filled = true;
  // Initialize to walk the first hash table
  select_current_set(aggstate, 0, true);
  tuplehash_start_iterate(aggstate.perhash.hashtable.hashtab, aggstate.perhash.hashiter);
}

/**
 * If any data was spilled during hash aggregation, reset the hash table and
 * reprocess one batch of spilled data. After reprocessing a batch, the hash
 * table will again contain data, ready to be consumed by
 * agg_retrieve_hash_table_in_memory().
 *
 * Should only be called after all in memory hash table entries have been
 * finalized and emitted.
 *
 * Return false when input is exhausted and there's no more work to be done;
 * otherwise return true.
 */
export function agg_refill_hash_table(aggstate: AggState): boolean {
  let batch: HashAggBatch = null;
  let perhash: AggStatePerHashData = null;
  const tapeset: LogicalTapeSet = aggstate.hash_tapeset;
  let spill_initialized: boolean = false;
  if (aggstate.hash_batches === null) {
    return false;
  }
  // hash_batches is a stack, with the top item at the end of the list
  batch = list_last_cell(aggstate.hash_batches).ptr_value;
  aggstate.hash_batches = list_delete_last(aggstate.hash_batches);
  hash_agg_set_limits(aggstate.hashentrysize, batch.input_card, batch.used_bits, aggstate.hash_mem_limit$, aggstate.hash_ngroups_limit$, null);
  // Each batch only processes one grouping set; set the rest to NULL so
  // that advance_aggregates() knows to ignore them. We don't touch
  // pergroups for sorted grouping sets here, because they will be needed if
  // we rescan later. The expressions for sorted grouping sets will not be
  // evaluated after we recompile anyway.
  fillAs(aggstate.hash_pergroup, "ptr", 0, 8 * aggstate.num_hashes);
  // free memory and reset hash tables
  ReScanExprContext(aggstate.hashcontext);
  for (let setno: number = 0; setno < aggstate.num_hashes; setno++) {
    ResetTupleHashTable(AggStatePerHashData.at(aggstate.perhash, setno).hashtable);
  }
  aggstate.hash_ngroups_current = 0n;
  // In AGG_MIXED mode, hash aggregation happens in phase 1 and the output
  // happens in phase 0. So, we switch to phase 1 when processing a batch,
  // and back to phase 0 after the batch is done.
  if (aggstate.phase.aggstrategy === AGG_MIXED) {
    aggstate.current_phase = 1;
    aggstate.phase = AggStatePerPhaseData.at(aggstate.phases, aggstate.current_phase);
  }
  select_current_set(aggstate, batch.setno, true);
  perhash = AggStatePerHashData.at(aggstate.perhash, aggstate.current_set);
  // Spilled tuples are always read back as MinimalTuples, which may be
  // different from the outer plan, so recompile the aggregate expressions.
  //
  // We still need the NULL check, because we are only processing one
  // grouping set at a time and the rest will be NULL.
  hashagg_recompile_expressions(aggstate, true, true);
  if (testing) {
    InjectionPointRun($("hash-aggregate-process-batch"), null);
  }
  const spill = new HashAggSpill();
  for (;;) {
    const spillslot: TupleTableSlot = aggstate.hash_spill_rslot;
    const hashslot: TupleTableSlot = perhash.hashslot;
    const hashtable: TupleHashTableData = perhash.hashtable;
    let entry: TupleHashEntryData = null;
    let tuple: MinimalTupleData = null;
    const hash = [0];
    const isnew = [false];
    const p_isnew: Arr<boolean> = aggstate.hash_spill_mode ? null : isnew;
    CHECK_FOR_INTERRUPTS();
    tuple = hashagg_batch_read(batch, hash);
    if (tuple === null) {
      break;
    }
    ExecStoreMinimalTuple(tuple, spillslot, true);
    aggstate.tmpcontext.ecxt_outertuple = spillslot;
    prepare_hash_slot(perhash, aggstate.tmpcontext.ecxt_outertuple, hashslot);
    entry = LookupTupleHashEntryHash(hashtable, hashslot, p_isnew, hash[0]);
    if (entry !== null) {
      if (isnew[0]) {
        initialize_hash_entry(aggstate, hashtable, entry);
      }
      aggstate.hash_pergroup[batch.setno] = TupleHashEntryGetAdditional(hashtable, entry);
      advance_aggregates(aggstate);
    } else {
      if (!spill_initialized) {
        // Avoid initializing the spill until we actually need it so
        // that we don't assign tapes that will never be used.
        spill_initialized = true;
        hashagg_spill_init(spill, tapeset, batch.used_bits, batch.input_card, aggstate.hashentrysize);
      }
      // no memory for a new group, spill
      hashagg_spill_tuple(aggstate, spill, spillslot, hash[0]);
      aggstate.hash_pergroup[batch.setno] = null;
    }
    // Reset per-input-tuple context after each tuple, but note that the
    // hash lookups do this too
    MemoryContextReset(aggstate.tmpcontext.ecxt_per_tuple_memory);
  }
  LogicalTapeClose(batch.input_tape);
  // change back to phase 0
  aggstate.current_phase = 0;
  aggstate.phase = AggStatePerPhaseData.at(aggstate.phases, aggstate.current_phase);
  if (spill_initialized) {
    hashagg_spill_finish(aggstate, spill, batch.setno);
    hash_agg_update_metrics(aggstate, true, spill.npartitions);
  } else {
    hash_agg_update_metrics(aggstate, true, 0);
  }
  aggstate.hash_spill_mode = false;
  // prepare to walk the first hash table
  select_current_set(aggstate, batch.setno, true);
  tuplehash_start_iterate(AggStatePerHashData.at(aggstate.perhash, batch.setno).hashtable.hashtab, AggStatePerHashData.at(aggstate.perhash, batch.setno).hashiter);
  pfree(batch);
  return true;
}

/**
 * ExecAgg for hashed case: retrieving groups from hash table
 *
 * After exhausting in-memory tuples, also try refilling the hash table using
 * previously-spilled tuples. Only returns NULL after all in-memory and
 * spilled tuples are exhausted.
 */
export function agg_retrieve_hash_table(aggstate: AggState): TupleTableSlot {
  let result: TupleTableSlot = null;
  while (result === null) {
    result = agg_retrieve_hash_table_in_memory(aggstate);
    if (result === null) {
      if (!agg_refill_hash_table(aggstate)) {
        aggstate.agg_done = true;
        break;
      }
    }
  }
  return result;
}

/**
 * Retrieve the groups from the in-memory hash tables without considering any
 * spilled tuples.
 */
export function agg_retrieve_hash_table_in_memory(aggstate: AggState): TupleTableSlot {
  let econtext: ExprContext = null;
  let peragg: AggStatePerAggData = null;
  let pergroup: AggStatePerGroupData = null;
  let entry: TupleHashEntryData = null;
  let firstSlot: TupleTableSlot = null;
  let result: TupleTableSlot = null;
  let perhash: AggStatePerHashData = null;
  // get state info from node.
  //
  // econtext is the per-output-tuple expression context.
  econtext = aggstate.ps_ExprContext;
  peragg = aggstate.peragg;
  firstSlot = aggstate.ss_ScanTupleSlot;
  // Note that perhash (and therefore anything accessed through it) can
  // change inside the loop, as we change between grouping sets.
  perhash = AggStatePerHashData.at(aggstate.perhash, aggstate.current_set);
  // We loop retrieving groups until we find one satisfying
  // aggstate->ss.ps.qual
  for (;;) {
    const hashslot: TupleTableSlot = perhash.hashslot;
    const hashtable: TupleHashTableData = perhash.hashtable;
    let i: number = 0;
    CHECK_FOR_INTERRUPTS();
    // Find the next entry in the hash table
    entry = tuplehash_iterate(hashtable.hashtab, perhash.hashiter);
    if (entry === null) {
      const nextset: number = aggstate.current_set + 1;
      if (nextset < aggstate.num_hashes) {
        // Switch to next grouping set, reinitialize, and restart the
        // loop.
        select_current_set(aggstate, nextset, true);
        perhash = AggStatePerHashData.at(aggstate.perhash, aggstate.current_set);
        tuplehash_start_iterate(perhash.hashtable.hashtab, perhash.hashiter);
        continue;
      } else {
        return null;
      }
    }
    // Clear the per-output-tuple context for each group
    //
    // We intentionally don't use ReScanExprContext here; if any aggs have
    // registered shutdown callbacks, they mustn't be called yet, since we
    // might not be done with that agg.
    MemoryContextReset(econtext.ecxt_per_tuple_memory);
    // Transform representative tuple back into one with the right
    // columns.
    ExecStoreMinimalTuple(TupleHashEntryGetTuple(entry), hashslot, false);
    slot_getallattrs(hashslot);
    ExecClearTuple(firstSlot);
    fillAs(firstSlot.tts_isnull, "bool", 1, firstSlot.tts_tupleDescriptor.natts * 1);
    for (i = 0; i < perhash.numhashGrpCols; i++) {
      const varNumber: number = perhash.hashGrpColIdxInput[i] - 1;
      firstSlot.tts_values[varNumber] = hashslot.tts_values[i];
      firstSlot.tts_isnull[varNumber] = hashslot.tts_isnull[i];
    }
    ExecStoreVirtualTuple(firstSlot);
    pergroup = TupleHashEntryGetAdditional(hashtable, entry);
    // Use the representative input tuple for any references to
    // non-aggregated input columns in the qual and tlist.
    econtext.ecxt_outertuple = firstSlot;
    prepare_projection_slot(aggstate, econtext.ecxt_outertuple, aggstate.current_set);
    finalize_aggregates(aggstate, peragg, pergroup);
    result = project_aggregates(aggstate);
    if (result) {
      return result;
    }
  }
  // No more groups
  return null;
}

/**
 * hashagg_spill_init
 *
 * Called after we determined that spilling is necessary. Chooses the number
 * of partitions to create, and initializes them.
 */
export function hashagg_spill_init(spill: HashAggSpill, tapeset: LogicalTapeSet, used_bits: number, input_groups: number, hashentrysize: number): void {
  let npartitions: number = 0;
  const partition_bits = [0];
  npartitions = hash_choose_num_partitions(input_groups, hashentrysize, used_bits, partition_bits);
  if (testing && IsInjectionPointAttached($("hash-aggregate-single-partition"))) {
    npartitions = 1;
    partition_bits[0] = 0;
    if (testing) {
      InjectionPointCached($("hash-aggregate-single-partition"), null);
    }
  }
  spill.partitions = newArray(npartitions, null);
  spill.ntuples = numbers(BigInt64Array, npartitions);
  spill.hll_card = allocObjs(hyperLogLogState, npartitions);
  for (let i: number = 0; i < npartitions; i++) {
    spill.partitions[i] = LogicalTapeCreate(tapeset);
  }
  spill.shift = 32 - used_bits - partition_bits[0];
  if (spill.shift < 32) {
    spill.mask = npartitions - 1 << spill.shift >>> 0;
  } else {
    spill.mask = 0;
  }
  spill.npartitions = npartitions;
  for (let i: number = 0; i < npartitions; i++) {
    initHyperLogLog(hyperLogLogState.at(spill.hll_card, i), HASHAGG_HLL_BIT_WIDTH);
  }
}

/**
 * hashagg_spill_tuple
 *
 * No room for new groups in the hash table. Save for later in the appropriate
 * partition.
 */
export function hashagg_spill_tuple(aggstate: AggState, spill: HashAggSpill, inputslot: TupleTableSlot, hash_in: number): number {
  const hash = word(hash_in);
  let spillslot: TupleTableSlot = null;
  let partition: number = 0;
  let tuple: MinimalTupleData = null;
  let tape: LogicalTape = null;
  let total_written: number = 0;
  const shouldFree = [false];
  // spill only attributes that we actually need
  if (!aggstate.all_cols_needed) {
    spillslot = aggstate.hash_spill_wslot;
    slot_getsomeattrs(inputslot, aggstate.max_colno_needed);
    ExecClearTuple(spillslot);
    for (let i: number = 0; i < spillslot.tts_tupleDescriptor.natts; i++) {
      if (bms_is_member(i + 1, aggstate.colnos_needed)) {
        spillslot.tts_values[i] = inputslot.tts_values[i];
        spillslot.tts_isnull[i] = inputslot.tts_isnull[i];
      } else {
        spillslot.tts_isnull[i] = true;
      }
    }
    ExecStoreVirtualTuple(spillslot);
  } else {
    spillslot = inputslot;
  }
  tuple = ExecFetchSlotMinimalTuple(spillslot, shouldFree);
  if (spill.shift < 32) {
    partition = (hash[0] & spill.mask) >>> 0 >>> spill.shift | 0;
  } else {
    partition = 0;
  }
  spill.ntuples[partition]++;
  // All hash values destined for a given partition have some bits in
  // common, which causes bad HLL cardinality estimates. Hash the hash to
  // get a more uniform distribution.
  addHyperLogLog(hyperLogLogState.at(spill.hll_card, partition), hash_bytes_uint32(hash[0]));
  tape = spill.partitions[partition];
  LogicalTapeWrite(tape, hash, 4);
  total_written = total_written + 4 | 0;
  LogicalTapeWrite(tape, tuple, tuple.t_len);
  total_written = ((total_written >>> 0) + tuple.t_len) >>> 0 | 0;
  if (shouldFree[0]) {
    pfree(tuple);
  }
  return total_written;
}

/**
 * hashagg_batch_new
 *
 * Construct a HashAggBatch item, which represents one iteration of HashAgg to
 * be done.
 */
export function hashagg_batch_new(input_tape: LogicalTape, setno: number, input_tuples: bigint, input_card: number, used_bits: number): HashAggBatch {
  const batch: HashAggBatch = new HashAggBatch();
  batch.setno = setno;
  batch.used_bits = used_bits;
  batch.input_tape = input_tape;
  batch.input_tuples = input_tuples;
  batch.input_card = input_card;
  return batch;
}

/**
 * hashagg_batch_read
 *     read the next tuple from a batch's tape.  Return NULL if no more.
 */
export function hashagg_batch_read(batch: HashAggBatch, hashp: Arr<number>): MinimalTupleData {
  const tape: LogicalTape = batch.input_tape;
  let tuple: MinimalTupleData = null;
  const t_len = word(0);
  let nread: number = 0;
  const hash = word(0);
  nread = LogicalTapeRead(tape, hash, 4);
  if (nread === 0) {
    return null;
  }
  if (nread !== 4) {
    throw ereport(21, $c, 3143, 'hashagg_batch_read')(errcode_for_file_access(), errmsg_internal("unexpected EOF for tape %p: requested %zu bytes, read %zu bytes", tape, 4, nread));
  }
  if (hashp !== null) {
    hashp[0] = hash[0];
  }
  nread = LogicalTapeRead(tape, t_len, 4);
  if (nread !== 4) {
    throw ereport(21, $c, 3152, 'hashagg_batch_read')(errcode_for_file_access(), errmsg_internal("unexpected EOF for tape %p: requested %zu bytes, read %zu bytes", tape, 4, nread));
  }
  tuple = MinimalTupleData.palloc(t_len[0]);
  tuple.t_len = t_len[0];
  nread = LogicalTapeRead(tape, tuple.$add(4), t_len[0] - 4);
  if (nread !== t_len[0] - 4) {
    throw ereport(21, $c, 3164, 'hashagg_batch_read')(errcode_for_file_access(), errmsg_internal("unexpected EOF for tape %p: requested %zu bytes, read %zu bytes", tape, t_len[0] - 4, nread));
  }
  return tuple;
}

/**
 * hashagg_finish_initial_spills
 *
 * After a HashAggBatch has been processed, it may have spilled tuples to
 * disk. If so, turn the spilled partitions into new batches that must later
 * be executed.
 */
export function hashagg_finish_initial_spills(aggstate: AggState): void {
  let setno: number = 0;
  let total_npartitions: number = 0;
  if (aggstate.hash_spills !== null) {
    for (setno = 0; setno < aggstate.num_hashes; setno++) {
      const spill: HashAggSpill = HashAggSpill.at(aggstate.hash_spills, setno);
      total_npartitions += spill.npartitions;
      hashagg_spill_finish(aggstate, spill, setno);
    }
    // We're not processing tuples from outer plan any more; only
    // processing batches of spilled tuples. The initial spill structures
    // are no longer needed.
    pfree(aggstate.hash_spills);
    aggstate.hash_spills = null;
  }
  hash_agg_update_metrics(aggstate, false, total_npartitions);
  aggstate.hash_spill_mode = false;
}

/**
 * hashagg_spill_finish
 *
 * Transform spill partitions into new batches.
 */
export function hashagg_spill_finish(aggstate: AggState, spill: HashAggSpill, setno: number): void {
  let i: number = 0;
  const used_bits: number = 32 - spill.shift;
  if (spill.npartitions === 0) {
    return; // didn't spill
  }
  for (i = 0; i < spill.npartitions; i++) {
    const tape: LogicalTape = spill.partitions[i];
    let new_batch: HashAggBatch = null;
    let cardinality: number = 0;
    // if the partition is empty, don't create a new batch of work
    if (spill.ntuples[i] === 0n) {
      continue;
    }
    cardinality = estimateHyperLogLog(hyperLogLogState.at(spill.hll_card, i));
    freeHyperLogLog(hyperLogLogState.at(spill.hll_card, i));
    // rewinding frees the buffer while not in use
    LogicalTapeRewindForRead(tape, HASHAGG_READ_BUFFER_SIZE);
    new_batch = hashagg_batch_new(tape, setno, spill.ntuples[i], cardinality, used_bits);
    aggstate.hash_batches = lappend(aggstate.hash_batches, new_batch);
    aggstate.hash_batches_used++;
  }
  pfree(typed(spill.ntuples, "i64"));
  pfree(spill.hll_card);
  pfree(spill.partitions);
}

/** Free resources related to a spilled HashAgg. */
export function hashagg_reset_spill_state(aggstate: AggState): void {
  // free spills from initial pass
  if (aggstate.hash_spills !== null) {
    let setno: number = 0;
    for (setno = 0; setno < aggstate.num_hashes; setno++) {
      const spill: HashAggSpill = HashAggSpill.at(aggstate.hash_spills, setno);
      pfree(typed(spill.ntuples, "i64"));
      pfree(spill.partitions);
    }
    pfree(aggstate.hash_spills);
    aggstate.hash_spills = null;
  }
  // free batches
  list_free_deep(aggstate.hash_batches);
  aggstate.hash_batches = null;
  // close tape set
  if (aggstate.hash_tapeset !== null) {
    LogicalTapeSetClose(aggstate.hash_tapeset);
    aggstate.hash_tapeset = null;
  }
}

/**
 * ExecInitAgg
 *
 * Creates the run-time information for the agg node produced by the
 * planner and initializes its outer subtree.
 */
export function ExecInitAgg(node: Agg, estate: EState, eflags: number): AggState {
  let aggstate: AggState = null;
  let peraggs: AggStatePerAggData = null;
  let pertransstates: AggStatePerTransData = null;
  let pergroups$: Arr<AggStatePerGroupData> = null, pergroups = 0;
  let outerPlan: Plan = null;
  let econtext: ExprContext = null;
  let scanDesc: TupleDescData = null;
  let max_aggno: number = 0;
  let max_transno: number = 0;
  let numaggrefs: number = 0;
  let numaggs: number = 0;
  let numtrans: number = 0;
  let phase: number = 0;
  let phaseidx: number = 0;
  let l: ListCell = null;
  let all_grouped_cols: Bitmapset = null;
  let numGroupingSets: number = 1;
  let numPhases: number = 0;
  let numHashes: number = 0;
  let i: number = 0;
  let j: number = 0;
  const use_hashing: boolean = node.aggstrategy === AGG_HASHED || node.aggstrategy === AGG_MIXED;
  // check for unsupported flags
  // create state structure
  aggstate = makeNode(AggState, T_AggState);
  aggstate.plan = node;
  aggstate.state = estate;
  aggstate.ExecProcNode = ExecAgg;
  aggstate.aggs = null;
  aggstate.numaggs = 0;
  aggstate.numtrans = 0;
  aggstate.aggstrategy = node.aggstrategy;
  aggstate.aggsplit = node.aggsplit;
  aggstate.maxsets = 0;
  aggstate.projected_set = -1;
  aggstate.current_set = 0;
  aggstate.peragg = null;
  aggstate.pertrans = null;
  aggstate.curperagg = null;
  aggstate.curpertrans = null;
  aggstate.input_done = false;
  aggstate.agg_done = false;
  aggstate.pergroups = null;
  aggstate.grp_firstTuple = null;
  aggstate.sort_in = null;
  aggstate.sort_out = null;
  // phases[0] always exists, but is dummy in sorted/plain mode
  numPhases = use_hashing ? 1 : 2;
  numHashes = use_hashing ? 1 : 0;
  // Calculate the maximum number of grouping sets in any phase; this
  // determines the size of some allocations.  Also calculate the number of
  // phases, since all hashed/mixed nodes contribute to only a single phase.
  if (node.groupingSets) {
    numGroupingSets = list_length(node.groupingSets);
    for (let l__state = { l: node.chain, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const agg: Agg = l.ptr_value;
      numGroupingSets = numGroupingSets > list_length(agg.groupingSets) ? numGroupingSets : list_length(agg.groupingSets);
      // additional AGG_HASHED aggs become part of phase 0, but all
      // others add an extra phase.
      if (agg.aggstrategy !== AGG_HASHED) {
        ++numPhases;
      } else {
        ++numHashes;
      }
    }
  }
  aggstate.maxsets = numGroupingSets;
  aggstate.numphases = numPhases;
  aggstate.aggcontexts = newArray(numGroupingSets, null);
  // Create expression contexts.  We need three or more, one for
  // per-input-tuple processing, one for per-output-tuple processing, one
  // for all the hashtables, and one for each grouping set.  The per-tuple
  // memory context of the per-grouping-set ExprContexts (aggcontexts)
  // replaces the standalone memory context formerly used to hold transition
  // values.  We cheat a little by using ExecAssignExprContext() to build
  // all of them.
  //
  // NOTE: the details of what is stored in aggcontexts and what is stored
  // in the regular per-query memory context are driven by a simple
  // decision: we want to reset the aggcontext at group boundaries (if not
  // hashing) and in ExecReScanAgg to recover no-longer-wanted space.
  ExecAssignExprContext(estate, aggstate);
  aggstate.tmpcontext = aggstate.ps_ExprContext;
  for (i = 0; i < numGroupingSets; ++i) {
    ExecAssignExprContext(estate, aggstate);
    aggstate.aggcontexts[i] = aggstate.ps_ExprContext;
  }
  if (use_hashing) {
    hash_create_memory(aggstate);
  }
  ExecAssignExprContext(estate, aggstate);
  // Initialize child nodes.
  //
  // If we are doing a hashed aggregation then the child plan does not need
  // to handle REWIND efficiently; see ExecReScanAgg.
  if (node.aggstrategy === AGG_HASHED) {
    eflags &= ~EXEC_FLAG_REWIND;
  }
  outerPlan = node.lefttree;
  aggstate.lefttree = ExecInitNode(outerPlan, estate, eflags);
  // initialize source tuple type.
  aggstate.outerops = ExecGetResultSlotOps(aggstate.lefttree, aggstate.outeropsfixed$);
  aggstate.outeropsset = true;
  ExecCreateScanSlotFromOuterPlan(estate, aggstate, aggstate.outerops);
  scanDesc = aggstate.ss_ScanTupleSlot.tts_tupleDescriptor;
  // If there are more than two phases (including a potential dummy phase
  // 0), input will be resorted using tuplesort. Need a slot for that.
  if (numPhases > 2) {
    aggstate.sort_slot = ExecInitExtraTupleSlot(estate, scanDesc, TTSOpsMinimalTuple);
    // The output of the tuplesort, and the output from the outer child
    // might not use the same type of slot. In most cases the child will
    // be a Sort, and thus return a TTSOpsMinimalTuple type slot - but the
    // input can also be presorted due an index, in which case it could be
    // a different type of slot.
    //
    // XXX: For efficiency it would be good to instead/additionally
    // generate expressions with corresponding settings of outerops* for
    // the individual phases - deforming is often a bottleneck for
    // aggregations with lots of rows per group. If there's multiple
    // sorts, we know that all but the first use TTSOpsMinimalTuple (via
    // the nodeAgg.c internal tuplesort).
    if (aggstate.outeropsfixed && aggstate.outerops !== TTSOpsMinimalTuple) {
      aggstate.outeropsfixed = false;
    }
  }
  // Initialize result type, slot and projection.
  ExecInitResultTupleSlotTL(aggstate, TTSOpsVirtual);
  ExecAssignProjectionInfo(aggstate, null);
  // initialize child expressions
  //
  // We expect the parser to have checked that no aggs contain other agg
  // calls in their arguments (and just to be sure, we verify it again while
  // initializing the plan node).  This would make no sense under SQL
  // semantics, and it's forbidden by the spec.  Because it is true, we
  // don't need to worry about evaluating the aggs in any particular order.
  //
  // Note: execExpr.c finds Aggrefs for us, and adds them to aggstate->aggs.
  // Aggrefs in the qual are found here; Aggrefs in the targetlist are found
  // during ExecAssignProjectionInfo, above.
  aggstate.qual = ExecInitQual(node.qual, aggstate);
  // We should now have found all Aggrefs in the targetlist and quals.
  numaggrefs = list_length(aggstate.aggs);
  max_aggno = -1;
  max_transno = -1;
  for (let l__state = { l: aggstate.aggs, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const aggref: Aggref = l.ptr_value;
    max_aggno = max_aggno > aggref.aggno ? max_aggno : aggref.aggno;
    max_transno = max_transno > aggref.aggtransno ? max_transno : aggref.aggtransno;
  }
  aggstate.numaggs = numaggs = max_aggno + 1;
  aggstate.numtrans = numtrans = max_transno + 1;
  // For each phase, prepare grouping set data and fmgr lookup data for
  // compare functions.  Accumulate all_grouped_cols in passing.
  aggstate.phases = allocObjs(AggStatePerPhaseData, numPhases);
  aggstate.num_hashes = numHashes;
  if (numHashes) {
    aggstate.perhash = allocObjs(AggStatePerHashData, numHashes);
    aggstate.phases.numsets = 0;
    aggstate.phases.gset_lengths = numbers(Int32Array, numHashes);
    aggstate.phases.grouped_cols = newArray(numHashes, null);
  }
  phase = 0;
  for (phaseidx = 0; phaseidx <= list_length(node.chain); ++phaseidx) {
    let aggnode: Agg = null;
    let sortnode: Sort = null;
    if (phaseidx > 0) {
      aggnode = list_nth(node.chain, phaseidx - 1);
      sortnode = aggnode.lefttree as any as Sort;
    } else {
      aggnode = node;
      sortnode = null;
    }
    if (aggnode.aggstrategy === AGG_HASHED || aggnode.aggstrategy === AGG_MIXED) {
      const phasedata: AggStatePerPhaseData = aggstate.phases;
      let perhash: AggStatePerHashData = null;
      let cols: Bitmapset = null;
      i = phasedata.numsets++;
      perhash = AggStatePerHashData.at(aggstate.perhash, i);
      // phase 0 always points to the "real" Agg in the hash case
      phasedata.aggnode = node;
      phasedata.aggstrategy = node.aggstrategy;
      // but the actual Agg node representing this hash is saved here
      perhash.aggnode = aggnode;
      phasedata.gset_lengths[i] = perhash.numCols = aggnode.numCols;
      for (j = 0; j < aggnode.numCols; ++j) {
        cols = bms_add_member(cols, aggnode.grpColIdx[j]);
      }
      phasedata.grouped_cols[i] = cols;
      all_grouped_cols = bms_add_members(all_grouped_cols, cols);
      continue;
    } else {
      const phasedata: AggStatePerPhaseData = AggStatePerPhaseData.at(aggstate.phases, ++phase);
      let num_sets: number = 0;
      phasedata.numsets = num_sets = list_length(aggnode.groupingSets);
      if (num_sets) {
        phasedata.gset_lengths = numbers(Int32Array, num_sets);
        phasedata.grouped_cols = newArray(num_sets, null);
        i = 0;
        for (let l__state = { l: aggnode.groupingSets, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          const current_length: number = list_length(l.ptr_value);
          let cols: Bitmapset = null;
          // planner forces this to be correct
          for (j = 0; j < current_length; ++j) {
            cols = bms_add_member(cols, aggnode.grpColIdx[j]);
          }
          phasedata.grouped_cols[i] = cols;
          phasedata.gset_lengths[i] = current_length;
          ++i;
        }
        all_grouped_cols = bms_add_members(all_grouped_cols, phasedata.grouped_cols[0]);
      } else {
        phasedata.gset_lengths = null;
        phasedata.grouped_cols = null;
      }
      // If we are grouping, precompute fmgr lookup data for inner loop.
      if (aggnode.aggstrategy === AGG_SORTED) {
        // Build a separate function for each subset of columns that
        // need to be compared.
        phasedata.eqfunctions = newArray(aggnode.numCols, null);
        // for each grouping set
        for (let k: number = 0; k < phasedata.numsets; k++) {
          const length: number = phasedata.gset_lengths[k];
          // nothing to do for empty grouping set
          if (length === 0) {
            continue;
          }
          // if we already had one of this length, it'll do
          if (phasedata.eqfunctions[length - 1] !== null) {
            continue;
          }
          phasedata.eqfunctions[length - 1] = execTuplesMatchPrepare(scanDesc, length, aggnode.grpColIdx, aggnode.grpOperators, aggnode.grpCollations, aggstate);
        }
        // and for all grouped columns, unless already computed
        if (aggnode.numCols > 0 && phasedata.eqfunctions[aggnode.numCols - 1] === null) {
          phasedata.eqfunctions[aggnode.numCols - 1] = execTuplesMatchPrepare(scanDesc, aggnode.numCols, aggnode.grpColIdx, aggnode.grpOperators, aggnode.grpCollations, aggstate);
        }
      }
      phasedata.aggnode = aggnode;
      phasedata.aggstrategy = aggnode.aggstrategy;
      phasedata.sortnode = sortnode;
    }
  }
  // Convert all_grouped_cols to a descending-order list.
  i = -1;
  while ((i = bms_next_member(all_grouped_cols, i)) >= 0) {
    aggstate.all_grouped_cols = lcons_int(i, aggstate.all_grouped_cols);
  }
  // Set up aggregate-result storage in the output expr context, and also
  // allocate my private per-agg working storage
  econtext = aggstate.ps_ExprContext;
  econtext.ecxt_aggvalues = newArray<Datum>(numaggs, 0);
  econtext.ecxt_aggnulls = newArray(numaggs, false);
  peraggs = allocObjs(AggStatePerAggData, numaggs);
  pertransstates = allocObjs(AggStatePerTransData, numtrans);
  aggstate.peragg = peraggs;
  aggstate.pertrans = pertransstates;
  aggstate.all_pergroups = newArray(numGroupingSets + numHashes, null);
  pergroups$ = aggstate.all_pergroups, pergroups = 0;
  if (node.aggstrategy !== AGG_HASHED) {
    for (i = 0; i < numGroupingSets; i++) {
      pergroups$[pergroups + i] = allocObjs(AggStatePerGroupData, numaggs);
    }
    aggstate.pergroups = subArr(pergroups$, pergroups);
    pergroups += numGroupingSets;
  }
  // Hashing can only appear in the initial phase.
  if (use_hashing) {
    const outerplan: Plan = node.lefttree;
    let totalGroups: number = 0;
    aggstate.hash_spill_rslot = ExecInitExtraTupleSlot(estate, scanDesc, TTSOpsMinimalTuple);
    aggstate.hash_spill_wslot = ExecInitExtraTupleSlot(estate, scanDesc, TTSOpsVirtual);
    // this is an array of pointers, not structures
    aggstate.hash_pergroup = subArr(pergroups$, pergroups);
    aggstate.hashentrysize = hash_agg_entry_size(aggstate.numtrans, outerplan.plan_width, Number(node.transitionSpace));
    // Consider all of the grouping sets together when setting the limits
    // and estimating the number of partitions. This can be inaccurate
    // when there is more than one grouping set, but should still be
    // reasonable.
    for (let k: number = 0; k < aggstate.num_hashes; k++) {
      totalGroups += AggStatePerHashData.at(aggstate.perhash, k).aggnode.numGroups;
    }
    hash_agg_set_limits(aggstate.hashentrysize, totalGroups, 0, aggstate.hash_mem_limit$, aggstate.hash_ngroups_limit$, aggstate.hash_planned_partitions$);
    find_hash_columns(aggstate);
    // Skip massive memory allocation if we are just doing EXPLAIN
    if ((eflags & EXEC_FLAG_EXPLAIN_ONLY) === 0) {
      build_hash_tables(aggstate);
    }
    aggstate.table_filled = false;
    // Initialize this to 1, meaning nothing spilled, yet
    aggstate.hash_batches_used = 1;
  } else if (aggstate.all_grouped_cols !== null) {
    const varattnos = [null] as Arr<Bitmapset>;
    const aggvarattnos = [null] as Arr<Bitmapset>;
    let max_varattno: number = 0;
    // Figure out the highest outer-side varattno required.
    find_cols(aggstate, aggvarattnos, varattnos);
    max_varattno = bms_prev_member(varattnos[0], -1);
    max_varattno = max_varattno > bms_prev_member(aggvarattnos[0], -1) ? max_varattno : bms_prev_member(aggvarattnos[0], -1);
    aggstate.max_colno_needed = max_varattno;
  }
  // Initialize current phase-dependent values to initial phase. The initial
  // phase is 1 (first sort pass) for all strategies that use sorting (if
  // hashing is being done too, then phase 0 is processed last); but if only
  // hashing is being done, then phase 0 is all there is.
  if (node.aggstrategy === AGG_HASHED) {
    aggstate.current_phase = 0;
    initialize_phase(aggstate, 0);
    select_current_set(aggstate, 0, true);
  } else {
    aggstate.current_phase = 1;
    initialize_phase(aggstate, 1);
    select_current_set(aggstate, 0, false);
  }
  // Perform lookups of aggregate function info, and initialize the
  // unchanging fields of the per-agg and per-trans data.
  for (let l__state = { l: aggstate.aggs, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const aggref: Aggref = l.ptr_value;
    let peragg: AggStatePerAggData = null;
    let pertrans: AggStatePerTransData = null;
    let numAggTransFnArgs: number = 0;
    let numDirectArgs: number = 0;
    let aggTuple: HeapTupleData = null;
    let aggform: FormData_pg_aggregate = null;
    let aclresult: AclResult = 0;
    let finalfn_oid: Oid = 0;
    let serialfn_oid: Oid = 0;
    let deserialfn_oid: Oid = 0;
    let aggOwner: Oid = 0;
    const finalfnexpr = [null] as Arr<Expr>;
    let aggtranstype: Oid = 0;
    // Planner should have assigned aggregate to correct level
    // ... and the split mode should match
    peragg = AggStatePerAggData.at(peraggs, aggref.aggno);
    // Check if we initialized the state for this aggregate already.
    if (peragg.aggref !== null) {
      continue;
    }
    peragg.aggref = aggref;
    peragg.transno = aggref.aggtransno;
    // Fetch the pg_aggregate row
    aggTuple = SearchSysCache1(AGGFNOID, ObjectIdGetDatum(aggref.aggfnoid));
    if (aggTuple === null) {
      throw elog(21, $c, 3812, 'ExecInitAgg')("cache lookup failed for aggregate %u", aggref.aggfnoid);
    }
    aggform = FormData_pg_aggregate.of(GETSTRUCT(aggTuple));
    // Check permission to call aggregate function
    aclresult = object_aclcheck(ProcedureRelationId, aggref.aggfnoid, GetUserId(), 128n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_AGGREGATE, get_func_name(aggref.aggfnoid));
    }
    if (object_access_hook) {
      RunFunctionExecuteHook(aggref.aggfnoid);
    }
    // planner recorded transition state type in the Aggref itself
    aggtranstype = aggref.aggtranstype;
    // Final function only required if we're finalizing the aggregates
    if ((aggstate.aggsplit & 0x2) !== 0) {
      peragg.finalfn_oid = finalfn_oid = InvalidOid;
    } else {
      peragg.finalfn_oid = finalfn_oid = aggform.aggfinalfn;
    }
    serialfn_oid = InvalidOid;
    deserialfn_oid = InvalidOid;
    // Check if serialization/deserialization is required.  We only do it
    // for aggregates that have transtype INTERNAL.
    if (aggtranstype === INTERNALOID) {
      // The planner should only have generated a serialize agg node if
      // every aggregate with an INTERNAL state has a serialization
      // function.  Verify that.
      if ((aggstate.aggsplit & 0x4) !== 0) {
        // serialization only valid when not running finalfn
        if (aggform.aggserialfn === 0) {
          throw elog(21, $c, 3854, 'ExecInitAgg')("serialfunc not provided for serialization aggregation");
        }
        serialfn_oid = aggform.aggserialfn;
      }
      // Likewise for deserialization functions
      if ((aggstate.aggsplit & 0x8) !== 0) {
        // deserialization only valid when combining states
        if (aggform.aggdeserialfn === 0) {
          throw elog(21, $c, 3865, 'ExecInitAgg')("deserialfunc not provided for deserialization aggregation");
        }
        deserialfn_oid = aggform.aggdeserialfn;
      }
    }
    {
      // Check that aggregate owner has permission to call component fns
      let procTuple: HeapTupleData = null;
      procTuple = SearchSysCache1(PROCOID, ObjectIdGetDatum(aggref.aggfnoid));
      if (procTuple === null) {
        throw elog(21, $c, 3877, 'ExecInitAgg')("cache lookup failed for function %u", aggref.aggfnoid);
      }
      aggOwner = FormData_pg_proc.of(GETSTRUCT(procTuple)).proowner;
      ReleaseSysCache(procTuple);
      if (finalfn_oid !== 0) {
        aclresult = object_aclcheck(ProcedureRelationId, finalfn_oid, aggOwner, 128n);
        if (aclresult !== ACLCHECK_OK) {
          aclcheck_error(aclresult, OBJECT_FUNCTION, get_func_name(finalfn_oid));
        }
        if (object_access_hook) {
          RunFunctionExecuteHook(finalfn_oid);
        }
      }
      if (serialfn_oid !== 0) {
        aclresult = object_aclcheck(ProcedureRelationId, serialfn_oid, aggOwner, 128n);
        if (aclresult !== ACLCHECK_OK) {
          aclcheck_error(aclresult, OBJECT_FUNCTION, get_func_name(serialfn_oid));
        }
        if (object_access_hook) {
          RunFunctionExecuteHook(serialfn_oid);
        }
      }
      if (deserialfn_oid !== 0) {
        aclresult = object_aclcheck(ProcedureRelationId, deserialfn_oid, aggOwner, 128n);
        if (aclresult !== ACLCHECK_OK) {
          aclcheck_error(aclresult, OBJECT_FUNCTION, get_func_name(deserialfn_oid));
        }
        if (object_access_hook) {
          RunFunctionExecuteHook(deserialfn_oid);
        }
      }
    }
    const aggTransFnInputTypes = numbers(Uint32Array, 100);
    // Get actual datatypes of the (nominal) aggregate inputs.  These
    // could be different from the agg's declared input types, when the
    // agg accepts ANY or a polymorphic type.
    numAggTransFnArgs = get_aggregate_argtypes(aggref, aggTransFnInputTypes);
    // Count the "direct" arguments, if any
    numDirectArgs = list_length(aggref.aggdirectargs);
    // Detect how many arguments to pass to the finalfn
    if (aggform.aggfinalextra) {
      peragg.numFinalArgs = numAggTransFnArgs + 1;
    } else {
      peragg.numFinalArgs = numDirectArgs + 1;
    }
    // Initialize any direct-argument expressions
    peragg.aggdirectargs = ExecInitExprList(aggref.aggdirectargs, aggstate);
    // build expression trees using actual argument & result types for the
    // finalfn, if it exists and is required.
    if (finalfn_oid !== 0) {
      build_aggregate_finalfn_expr(aggTransFnInputTypes, peragg.numFinalArgs, aggtranstype, aggref.aggtype, aggref.inputcollid, finalfn_oid, finalfnexpr);
      fmgr_info(finalfn_oid, peragg.finalfn);
      peragg.finalfn.fn_expr = finalfnexpr[0] as any as Node;
    }
    // get info about the output value's datatype
    get_typlenbyval(aggref.aggtype, peragg.resulttypeLen$, peragg.resulttypeByVal$);
    // Build working state for invoking the transition function, if we
    // haven't done it already.
    pertrans = AggStatePerTransData.at(pertransstates, aggref.aggtransno);
    if (pertrans.aggref === null) {
      let textInitVal: Datum = 0;
      let initValue: Datum = 0;
      const initValueIsNull = [false];
      let transfn_oid: Oid = 0;
      // If this aggregation is performing state combines, then instead
      // of using the transition function, we'll use the combine
      // function.
      if ((aggstate.aggsplit & 0x1) !== 0) {
        transfn_oid = aggform.aggcombinefn;
        // If not set then the planner messed up
        if (transfn_oid === 0) {
          throw elog(21, $c, 3977, 'ExecInitAgg')("combinefn not set for aggregate function");
        }
      } else {
        transfn_oid = aggform.aggtransfn;
      }
      aclresult = object_aclcheck(ProcedureRelationId, transfn_oid, aggOwner, 128n);
      if (aclresult !== ACLCHECK_OK) {
        aclcheck_error(aclresult, OBJECT_FUNCTION, get_func_name(transfn_oid));
      }
      if (object_access_hook) {
        RunFunctionExecuteHook(transfn_oid);
      }
      // initval is potentially null, so don't try to access it as a
      // struct field. Must do it the hard way with SysCacheGetAttr.
      textInitVal = SysCacheGetAttr(AGGFNOID, aggTuple, Anum_pg_aggregate_agginitval, initValueIsNull);
      if (initValueIsNull[0]) {
        initValue = 0;
      } else {
        initValue = GetAggInitVal(textInitVal, aggtranstype);
      }
      if ((aggstate.aggsplit & 0x1) !== 0) {
        const combineFnInputTypes = new Uint32Array([aggtranstype, aggtranstype]);
        // When combining there's only one input, the to-be-combined
        // transition value.  The transition value is not counted
        // here.
        pertrans.numTransInputs = 1;
        // aggcombinefn always has two arguments of aggtranstype
        build_pertrans_for_aggref(pertrans, aggstate, estate, aggref, transfn_oid, aggtranstype, serialfn_oid, deserialfn_oid, initValue, initValueIsNull[0], combineFnInputTypes, 2);
        // Ensure that a combine function to combine INTERNAL states
        // is not strict. This should have been checked during CREATE
        // AGGREGATE, but the strict property could have been changed
        // since then.
        if (pertrans.transfn.fn_strict && aggtranstype === INTERNALOID) {
          throw ereport(21, $c, 4026, 'ExecInitAgg')(errcode(50724996), errmsg("combine function with transition type %s must not be declared STRICT", format_type_be(aggtranstype)));
        }
      } else {
        // Detect how many arguments to pass to the transfn
        if (aggref.aggkind !== 110 /* 'n' */) {
          pertrans.numTransInputs = list_length(aggref.args);
        } else {
          pertrans.numTransInputs = numAggTransFnArgs;
        }
        build_pertrans_for_aggref(pertrans, aggstate, estate, aggref, transfn_oid, aggtranstype, serialfn_oid, deserialfn_oid, initValue, initValueIsNull[0], aggTransFnInputTypes, numAggTransFnArgs);
        // If the transfn is strict and the initval is NULL, make sure
        // input type and transtype are the same (or at least
        // binary-compatible), so that it's OK to use the first
        // aggregated input value as the initial transValue.  This
        // should have been checked at agg definition time, but we
        // must check again in case the transfn's strictness property
        // has been changed.
        if (pertrans.transfn.fn_strict && pertrans.initValueIsNull) {
          if (numAggTransFnArgs <= numDirectArgs || !IsBinaryCoercible(aggTransFnInputTypes[numDirectArgs], aggtranstype)) {
            throw ereport(21, $c, 4060, 'ExecInitAgg')(errcode(50724996), errmsg("aggregate %u needs to have compatible input type and transition type", aggref.aggfnoid));
          }
        }
      }
    } else {
      pertrans.aggshared = true;
    }
    ReleaseSysCache(aggTuple);
  }
  // Last, check whether any more aggregates got added onto the node while
  // we processed the expressions for the aggregate arguments (including not
  // only the regular arguments and FILTER expressions handled immediately
  // above, but any direct arguments we might've handled earlier).  If so,
  // we have nested aggregate functions, which is semantically nonsensical,
  // so complain.  (This should have been caught by the parser, so we don't
  // need to work hard on a helpful error message; but we defend against it
  // here anyway, just to be sure.)
  if (numaggrefs !== list_length(aggstate.aggs)) {
    throw ereport(21, $c, 4083, 'ExecInitAgg')(errcode(50364548), errmsg("aggregate function calls cannot be nested"));
  }
  // Build expressions doing all the transition work at once. We build a
  // different one for each phase, as the number of transition function
  // invocation can differ between phases. Note this'll work both for
  // transition and combination functions (although there'll only be one
  // phase in the latter case).
  for (phaseidx = 0; phaseidx < aggstate.numphases; phaseidx++) {
    const phase: AggStatePerPhaseData = AggStatePerPhaseData.at(aggstate.phases, phaseidx);
    let dohash: boolean = false;
    let dosort: boolean = false;
    // phase 0 doesn't necessarily exist
    if (phase.aggnode === null) {
      continue;
    }
    if (aggstate.aggstrategy === AGG_MIXED && phaseidx === 1) {
      // Phase one, and only phase one, in a mixed agg performs both
      // sorting and aggregation.
      dohash = true;
      dosort = true;
    } else if (aggstate.aggstrategy === AGG_MIXED && phaseidx === 0) {
      // No need to compute a transition function for an AGG_MIXED phase
      // 0 - the contents of the hashtables will have been computed
      // during phase 1.
      continue;
    } else if (phase.aggstrategy === AGG_PLAIN || phase.aggstrategy === AGG_SORTED) {
      dohash = false;
      dosort = true;
    } else if (phase.aggstrategy === AGG_HASHED) {
      dohash = true;
      dosort = false;
    } else {
    }
    phase.evaltrans = ExecBuildAggTrans(aggstate, phase, dosort, dohash, false);
    // cache compiled expression for outer slot without NULL check
    phase.evaltrans_cache[0][0] = phase.evaltrans;
  }
  return aggstate;
}

/**
 * Build the state needed to calculate a state value for an aggregate.
 *
 * This initializes all the fields in 'pertrans'. 'aggref' is the aggregate
 * to initialize the state for. 'transfn_oid', 'aggtranstype', and the rest
 * of the arguments could be calculated from 'aggref', but the caller has
 * calculated them already, so might as well pass them.
 *
 * 'transfn_oid' may be either the Oid of the aggtransfn or the aggcombinefn.
 */
export function build_pertrans_for_aggref(pertrans: AggStatePerTransData, aggstate: AggState, estate: EState, aggref: Aggref, transfn_oid: Oid, aggtranstype: Oid, aggserialfn: Oid, aggdeserialfn: Oid, initValue: Datum, initValueIsNull: boolean, inputTypes: Arr<Oid>, numArguments: number): void {
  const numGroupingSets: number = aggstate.maxsets > 1 ? aggstate.maxsets : 1;
  const transfnexpr = [null] as Arr<Expr>;
  let numTransArgs: number = 0;
  const serialfnexpr = [null] as Arr<Expr>;
  const deserialfnexpr = [null] as Arr<Expr>;
  let lc: ListCell = null;
  let numInputs: number = 0;
  let numDirectArgs: number = 0;
  let sortlist: List = null;
  let numSortCols: number = 0;
  let numDistinctCols: number = 0;
  let i: number = 0;
  // Begin filling in the pertrans data
  pertrans.aggref = aggref;
  pertrans.aggshared = false;
  pertrans.aggCollation = aggref.inputcollid;
  pertrans.transfn_oid = transfn_oid;
  pertrans.serialfn_oid = aggserialfn;
  pertrans.deserialfn_oid = aggdeserialfn;
  pertrans.initValue = initValue;
  pertrans.initValueIsNull = initValueIsNull;
  // Count the "direct" arguments, if any
  numDirectArgs = list_length(aggref.aggdirectargs);
  // Count the number of aggregated input columns
  pertrans.numInputs = numInputs = list_length(aggref.args);
  pertrans.aggtranstype = aggtranstype;
  // account for the current transition state
  numTransArgs = pertrans.numTransInputs + 1;
  // Set up infrastructure for calling the transfn.  Note that invtransfn is
  // not needed here.
  build_aggregate_transfn_expr(inputTypes, numArguments, numDirectArgs, aggref.aggvariadic, aggtranstype, aggref.inputcollid, transfn_oid, InvalidOid, transfnexpr, null);
  fmgr_info(transfn_oid, pertrans.transfn);
  pertrans.transfn.fn_expr = transfnexpr[0] as any as Node;
  pertrans.transfn_fcinfo = allocOf(FunctionCallInfoBaseData, 32 /* args */ + NullableDatum.$size * numTransArgs);
  pertrans.transfn_fcinfo.flinfo = pertrans.transfn;
  pertrans.transfn_fcinfo.context = aggstate as any as Node;
  pertrans.transfn_fcinfo.resultinfo = null;
  pertrans.transfn_fcinfo.fncollation = pertrans.aggCollation;
  pertrans.transfn_fcinfo.isnull = false;
  pertrans.transfn_fcinfo.nargs = toInt16(numTransArgs);
  // get info about the state value's datatype
  get_typlenbyval(aggtranstype, pertrans.transtypeLen$, pertrans.transtypeByVal$);
  if (aggserialfn !== 0) {
    build_aggregate_serialfn_expr(aggserialfn, serialfnexpr);
    fmgr_info(aggserialfn, pertrans.serialfn);
    pertrans.serialfn.fn_expr = serialfnexpr[0] as any as Node;
    pertrans.serialfn_fcinfo = callInfo(1);
    pertrans.serialfn_fcinfo.flinfo = pertrans.serialfn;
    pertrans.serialfn_fcinfo.context = aggstate as any as Node;
    pertrans.serialfn_fcinfo.resultinfo = null;
    pertrans.serialfn_fcinfo.fncollation = 0;
    pertrans.serialfn_fcinfo.isnull = false;
    pertrans.serialfn_fcinfo.nargs = 1;
  }
  if (aggdeserialfn !== 0) {
    build_aggregate_deserialfn_expr(aggdeserialfn, deserialfnexpr);
    fmgr_info(aggdeserialfn, pertrans.deserialfn);
    pertrans.deserialfn.fn_expr = deserialfnexpr[0] as any as Node;
    pertrans.deserialfn_fcinfo = callInfo(2);
    pertrans.deserialfn_fcinfo.flinfo = pertrans.deserialfn;
    pertrans.deserialfn_fcinfo.context = aggstate as any as Node;
    pertrans.deserialfn_fcinfo.resultinfo = null;
    pertrans.deserialfn_fcinfo.fncollation = 0;
    pertrans.deserialfn_fcinfo.isnull = false;
    pertrans.deserialfn_fcinfo.nargs = 2;
  }
  // If we're doing either DISTINCT or ORDER BY for a plain agg, then we
  // have a list of SortGroupClause nodes; fish out the data in them and
  // stick them into arrays.  We ignore ORDER BY for an ordered-set agg,
  // however; the agg's transfn and finalfn are responsible for that.
  //
  // When the planner has set the aggpresorted flag, the input to the
  // aggregate is already correctly sorted.  For ORDER BY aggregates we can
  // simply treat these as normal aggregates.  For presorted DISTINCT
  // aggregates an extra step must be added to remove duplicate consecutive
  // inputs.
  //
  // Note that by construction, if there is a DISTINCT clause then the ORDER
  // BY clause is a prefix of it (see transformDistinctClause).
  if (aggref.aggkind !== 110 /* 'n' */) {
    sortlist = null;
    numSortCols = numDistinctCols = 0;
    pertrans.aggsortrequired = false;
  } else if (aggref.aggpresorted && aggref.aggdistinct === null) {
    sortlist = null;
    numSortCols = numDistinctCols = 0;
    pertrans.aggsortrequired = false;
  } else if (aggref.aggdistinct) {
    sortlist = aggref.aggdistinct;
    numSortCols = numDistinctCols = list_length(sortlist);
    pertrans.aggsortrequired = !aggref.aggpresorted;
  } else {
    sortlist = aggref.aggorder;
    numSortCols = list_length(sortlist);
    numDistinctCols = 0;
    pertrans.aggsortrequired = numSortCols > 0;
  }
  pertrans.numSortCols = numSortCols;
  pertrans.numDistinctCols = numDistinctCols;
  // If we have either sorting or filtering to do, create a tupledesc and
  // slot corresponding to the aggregated inputs (including sort
  // expressions) of the agg.
  if (numSortCols > 0 || aggref.aggfilter !== null) {
    pertrans.sortdesc = ExecTypeFromTL(aggref.args);
    pertrans.sortslot = ExecInitExtraTupleSlot(estate, pertrans.sortdesc, TTSOpsMinimalTuple);
  }
  if (numSortCols > 0) {
    // We don't implement DISTINCT or ORDER BY aggs in the HASHED case
    // (yet)
    // ORDER BY aggregates are not supported with partial aggregation
    // If we have only one input, we need its len/byval info.
    if (numInputs === 1) {
      get_typlenbyval(inputTypes[numDirectArgs], pertrans.inputtypeLen$, pertrans.inputtypeByVal$);
    }
    if (numDistinctCols > 1) {
      // With more than one DISTINCT column we'll need an extra slot to
      // store the prior values.  Note that this can happen even with a
      // single input, since the aggregate's ORDER BY may list the same
      // argument more than once with different sort operators.
      pertrans.uniqslot = ExecInitExtraTupleSlot(estate, pertrans.sortdesc, TTSOpsMinimalTuple);
    }
    // Extract the sort information for use later
    pertrans.sortColIdx = numbers(Int16Array, numSortCols);
    pertrans.sortOperators = numbers(Uint32Array, numSortCols);
    pertrans.sortCollations = numbers(Uint32Array, numSortCols);
    pertrans.sortNullsFirst = newArray(numSortCols, false);
    i = 0;
    for (let lc__state = { l: sortlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const sortcl: SortGroupClause = lc.ptr_value;
      const tle: TargetEntry = get_sortgroupclause_tle(sortcl, aggref.args);
      // the parser should have made sure of this
      pertrans.sortColIdx[i] = tle.resno;
      pertrans.sortOperators[i] = sortcl.sortop;
      pertrans.sortCollations[i] = exprCollation(tle.expr as any as Node);
      pertrans.sortNullsFirst[i] = sortcl.nulls_first;
      i++;
    }
  }
  if (aggref.aggdistinct) {
    let ops: Arr<Oid> = null;
    ops = numbers(Uint32Array, numDistinctCols);
    i = 0;
    for (let lc__state = { l: aggref.aggdistinct, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      ops[i++] = lc.ptr_value.eqop;
    }
    // lookup / build the necessary comparators
    if (numDistinctCols === 1) {
      fmgr_info(get_opcode(ops[0]), pertrans.equalfnOne);
    } else {
      pertrans.equalfnMulti = execTuplesMatchPrepare(pertrans.sortdesc, numDistinctCols, pertrans.sortColIdx, ops, pertrans.sortCollations, aggstate);
    }
    pfree(typed(ops, "u32"));
  }
  pertrans.sortstates = newArray(numGroupingSets, null);
}

export function GetAggInitVal(textInitVal: Datum, transtype: Oid): Datum {
  const typinput = [0];
  const typioparam = [0];
  let strInitVal: Ptr = null;
  let initVal: Datum = 0;
  getTypeInputInfo(transtype, typinput, typioparam);
  strInitVal = text_to_cstring(DatumGetPointer(textInitVal));
  initVal = OidInputFunctionCall(typinput[0], strInitVal, typioparam[0], -1);
  pfree(strInitVal);
  return initVal;
}

export function ExecEndAgg(node: AggState): void {
  let outerPlan: PlanState = null;
  let transno: number = 0;
  const numGroupingSets: number = node.maxsets > 1 ? node.maxsets : 1;
  let setno: number = 0;
  // When ending a parallel worker, copy the statistics gathered by the
  // worker back into shared memory so that it can be picked up by the main
  // process to report in EXPLAIN ANALYZE.
  if (node.shared_info !== null && ParallelWorkerNumber >= 0) {
    let si: AggregateInstrumentation = null;
    si = AggregateInstrumentation.at(node.shared_info.sinstrument, ParallelWorkerNumber);
    si.hash_batches_used = node.hash_batches_used;
    si.hash_disk_used = node.hash_disk_used;
    si.hash_mem_peak = node.hash_mem_peak;
  }
  // Make sure we have closed any open tuplesorts
  if (node.sort_in) {
    tuplesort_end(node.sort_in);
  }
  if (node.sort_out) {
    tuplesort_end(node.sort_out);
  }
  hashagg_reset_spill_state(node);
  // Release hash tables too
  if (node.hash_metacxt !== null) {
    MemoryContextDelete(node.hash_metacxt);
    node.hash_metacxt = null;
  }
  if (node.hash_tuplescxt !== null) {
    MemoryContextDelete(node.hash_tuplescxt);
    node.hash_tuplescxt = null;
  }
  for (transno = 0; transno < node.numtrans; transno++) {
    const pertrans: AggStatePerTransData = AggStatePerTransData.at(node.pertrans, transno);
    for (setno = 0; setno < numGroupingSets; setno++) {
      if (pertrans.sortstates[setno]) {
        tuplesort_end(pertrans.sortstates[setno]);
      }
    }
  }
  // And ensure any agg shutdown callbacks have been called
  for (setno = 0; setno < numGroupingSets; setno++) {
    ReScanExprContext(node.aggcontexts[setno]);
  }
  if (node.hashcontext) {
    ReScanExprContext(node.hashcontext);
  }
  outerPlan = node.lefttree;
  ExecEndNode(outerPlan);
}

export function ExecReScanAgg(node: AggState): void {
  const econtext: ExprContext = node.ps_ExprContext;
  const outerPlan: PlanState = node.lefttree;
  const aggnode: Agg = node.plan as any as Agg;
  let transno: number = 0;
  const numGroupingSets: number = node.maxsets > 1 ? node.maxsets : 1;
  let setno: number = 0;
  node.agg_done = false;
  if (node.aggstrategy === AGG_HASHED) {
    // In the hashed case, if we haven't yet built the hash table then we
    // can just return; nothing done yet, so nothing to undo. If subnode's
    // chgParam is not NULL then it will be re-scanned by ExecProcNode,
    // else no reason to re-scan it at all.
    if (!node.table_filled) {
      return;
    }
    // If we do have the hash table, and it never spilled, and the subplan
    // does not have any parameter changes, and none of our own parameter
    // changes affect input expressions of the aggregated functions, then
    // we can just rescan the existing hash table; no need to build it
    // again.
    if (outerPlan.chgParam === null && !node.hash_ever_spilled && !bms_overlap(node.chgParam, aggnode.aggParams)) {
      tuplehash_start_iterate(node.perhash.hashtable.hashtab, node.perhash.hashiter);
      select_current_set(node, 0, true);
      return;
    }
  }
  // Make sure we have closed any open tuplesorts
  for (transno = 0; transno < node.numtrans; transno++) {
    for (setno = 0; setno < numGroupingSets; setno++) {
      const pertrans: AggStatePerTransData = AggStatePerTransData.at(node.pertrans, transno);
      if (pertrans.sortstates[setno]) {
        tuplesort_end(pertrans.sortstates[setno]);
        pertrans.sortstates[setno] = null;
      }
    }
  }
  // We don't need to ReScanExprContext the output tuple context here;
  // ExecReScan already did it. But we do need to reset our per-grouping-set
  // contexts, which may have transvalues stored in them. (We use rescan
  // rather than just reset because transfns may have registered callbacks
  // that need to be run now.) For the AGG_HASHED case, see below.
  for (setno = 0; setno < numGroupingSets; setno++) {
    ReScanExprContext(node.aggcontexts[setno]);
  }
  // Release first tuple of group, if we have made a copy
  if (node.grp_firstTuple !== null) {
    heap_freetuple(node.grp_firstTuple);
    node.grp_firstTuple = null;
  }
  ExecClearTuple(node.ss_ScanTupleSlot);
  // Forget current agg values
  fillAs(econtext.ecxt_aggvalues, "datum", 0, 8 * node.numaggs);
  fillAs(econtext.ecxt_aggnulls, "bool", 0, 1 * node.numaggs);
  // With AGG_HASHED/MIXED, the hash table is allocated in a sub-context of
  // the hashcontext. This used to be an issue, but now, resetting a context
  // automatically deletes sub-contexts too.
  if (node.aggstrategy === AGG_HASHED || node.aggstrategy === AGG_MIXED) {
    hashagg_reset_spill_state(node);
    node.hash_ever_spilled = false;
    node.hash_spill_mode = false;
    node.hash_ngroups_current = 0n;
    ReScanExprContext(node.hashcontext);
    // Rebuild empty hash table(s)
    build_hash_tables(node);
    node.table_filled = false;
    // iterator will be reset when the table is filled
    hashagg_recompile_expressions(node, false, false);
  }
  if (node.aggstrategy !== AGG_HASHED) {
    // Reset the per-group state (in particular, mark transvalues null)
    for (setno = 0; setno < numGroupingSets; setno++) {
      fillAs(node.pergroups[setno], "obj", 0, AggStatePerGroupData.$size * node.numaggs);
    }
    // reset to phase 1
    initialize_phase(node, 1);
    node.input_done = false;
    node.projected_set = -1;
  }
  if (outerPlan.chgParam === null) {
    ExecReScan(outerPlan);
  }
}

// API exposed to aggregate functions

/**
 * AggCheckCallContext - test if a SQL function is being called as an aggregate
 *
 * The transition and/or final functions of an aggregate may want to verify
 * that they are being called as aggregates, rather than as plain SQL
 * functions.  They should use this function to do so.  The return value
 * is nonzero if being called as an aggregate, or zero if not.  (Specific
 * nonzero values are AGG_CONTEXT_AGGREGATE or AGG_CONTEXT_WINDOW, but more
 * values could conceivably appear in future.)
 *
 * If aggcontext isn't NULL, the function also stores at *aggcontext the
 * identity of the memory context that aggregate transition values are being
 * stored in.  Note that the same aggregate call site (flinfo) may be called
 * interleaved on different transition values in different contexts, so it's
 * not kosher to cache aggcontext under fn_extra.  It is, however, kosher to
 * cache it in the transvalue itself (for internal-type transvalues).
 */
export function AggCheckCallContext(fcinfo: FunctionCallInfoBaseData, aggcontext: Arr<MemoryContextData>): number {
  if (fcinfo.context !== null && fcinfo.context.type === T_AggState) {
    if (aggcontext) {
      const aggstate: AggState = fcinfo.context as any as AggState;
      const cxt: ExprContext = aggstate.curaggcontext;
      aggcontext[0] = cxt.ecxt_per_tuple_memory;
    }
    return AGG_CONTEXT_AGGREGATE;
  }
  if (fcinfo.context !== null && fcinfo.context.type === T_WindowAggState) {
    if (aggcontext) {
      aggcontext[0] = (fcinfo.context as any as WindowAggState).curaggcontext;
    }
    return AGG_CONTEXT_WINDOW;
  }
  // this is just to prevent "uninitialized variable" warnings
  if (aggcontext) {
    aggcontext[0] = null;
  }
  return 0;
}

/**
 * AggGetAggref - allow an aggregate support function to get its Aggref
 *
 * If the function is being called as an aggregate support function,
 * return the Aggref node for the aggregate call.  Otherwise, return NULL.
 *
 * Aggregates sharing the same inputs and transition functions can get
 * merged into a single transition calculation.  If the transition function
 * calls AggGetAggref, it will get some one of the Aggrefs for which it is
 * executing.  It must therefore not pay attention to the Aggref fields that
 * relate to the final function, as those are indeterminate.  But if a final
 * function calls AggGetAggref, it will get a precise result.
 *
 * Note that if an aggregate is being used as a window function, this will
 * return NULL.  We could provide a similar function to return the relevant
 * WindowFunc node in such cases, but it's not needed yet.
 */
export function AggGetAggref(fcinfo: FunctionCallInfoBaseData): Aggref {
  if (fcinfo.context !== null && fcinfo.context.type === T_AggState) {
    const aggstate: AggState = fcinfo.context as any as AggState;
    let curperagg: AggStatePerAggData = null;
    let curpertrans: AggStatePerTransData = null;
    // check curperagg (valid when in a final function)
    curperagg = aggstate.curperagg;
    if (curperagg) {
      return curperagg.aggref;
    }
    // check curpertrans (valid when in a transition function)
    curpertrans = aggstate.curpertrans;
    if (curpertrans) {
      return curpertrans.aggref;
    }
  }
  return null;
}

/**
 * AggGetTempMemoryContext - fetch short-term memory context for aggregates
 *
 * This is useful in agg final functions; the context returned is one that
 * the final function can safely reset as desired.  This isn't useful for
 * transition functions, since the context returned MAY (we don't promise)
 * be the same as the context those are called in.
 *
 * As above, this is currently not useful for aggs called as window functions.
 */
export function AggGetTempMemoryContext(fcinfo: FunctionCallInfoBaseData): MemoryContextData {
  if (fcinfo.context !== null && fcinfo.context.type === T_AggState) {
    const aggstate: AggState = fcinfo.context as any as AggState;
    return aggstate.tmpcontext.ecxt_per_tuple_memory;
  }
  return null;
}

/**
 * AggStateIsShared - find out whether transition state is shared
 *
 * If the function is being called as an aggregate support function,
 * return true if the aggregate's transition state is shared across
 * multiple aggregates, false if it is not.
 *
 * Returns true if not called as an aggregate support function.
 * This is intended as a conservative answer, ie "no you'd better not
 * scribble on your input".  In particular, will return true if the
 * aggregate is being used as a window function, which is a scenario
 * in which changing the transition state is a bad idea.  We might
 * want to refine the behavior for the window case in future.
 */
export function AggStateIsShared(fcinfo: FunctionCallInfoBaseData): boolean {
  if (fcinfo.context !== null && fcinfo.context.type === T_AggState) {
    const aggstate: AggState = fcinfo.context as any as AggState;
    let curperagg: AggStatePerAggData = null;
    let curpertrans: AggStatePerTransData = null;
    // check curperagg (valid when in a final function)
    curperagg = aggstate.curperagg;
    if (curperagg) {
      return AggStatePerTransData.at(aggstate.pertrans, curperagg.transno).aggshared;
    }
    // check curpertrans (valid when in a transition function)
    curpertrans = aggstate.curpertrans;
    if (curpertrans) {
      return curpertrans.aggshared;
    }
  }
  return true;
}

/**
 * AggRegisterCallback - register a cleanup callback for an aggregate
 *
 * This is useful for aggs to register shutdown callbacks, which will ensure
 * that non-memory resources are freed.  The callback will occur just before
 * the associated aggcontext (as returned by AggCheckCallContext) is reset,
 * either between groups or as a result of rescanning the query.  The callback
 * will NOT be called on error paths.  The typical use-case is for freeing of
 * tuplestores or tuplesorts maintained in aggcontext, or pins held by slots
 * created by the agg functions.  (The callback will not be called until after
 * the result of the finalfn is no longer needed, so it's safe for the finalfn
 * to return data that will be freed by the callback.)
 *
 * As above, this is currently not useful for aggs called as window functions.
 */
export function AggRegisterCallback(fcinfo: FunctionCallInfoBaseData, func: ExprContextCallbackFunction, arg: Datum): void {
  if (fcinfo.context !== null && fcinfo.context.type === T_AggState) {
    const aggstate: AggState = fcinfo.context as any as AggState;
    const cxt: ExprContext = aggstate.curaggcontext;
    RegisterExprContextCallback(cxt, func, arg);
    return;
  }
  throw elog(21, $c, 4797, 'AggRegisterCallback')("aggregate function cannot register a callback in this context");
}

// Parallel Query Support

/**
 *   ExecAggEstimate
 *
 *   Estimate space required to propagate aggregate statistics.
 */
export function ExecAggEstimate(node: AggState, pcxt: ParallelContext): void {
  let size: number = 0;
  // don't need this if not instrumenting or no workers
  if (node.instrument === null || pcxt.nworkers === 0) {
    return;
  }
  size = mul_size(pcxt.nworkers, AggregateInstrumentation.$size);
  size = add_size(size, 8 /* sinstrument */);
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(size + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
}

/**
 *   ExecAggInitializeDSM
 *
 *   Initialize DSM space for aggregate statistics.
 */
export function ExecAggInitializeDSM(node: AggState, pcxt: ParallelContext): void {
  let size: number = 0;
  // don't need this if not instrumenting or no workers
  if (node.instrument === null || pcxt.nworkers === 0) {
    return;
  }
  size = 8 /* sinstrument */ + pcxt.nworkers * AggregateInstrumentation.$size;
  node.shared_info = SharedAggInfo.of(shm_toc_allocate(pcxt.toc, size));
  // ensure any unfilled slots will contain zeroes
  memset(node.shared_info, 0, size);
  node.shared_info.num_workers = pcxt.nworkers;
  shm_toc_insert(pcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id)), node.shared_info);
}

/**
 *   ExecAggInitializeWorker
 *
 *   Attach worker to DSM space for aggregate statistics.
 */
export function ExecAggInitializeWorker(node: AggState, pwcxt: ParallelWorkerContext): void {
  node.shared_info = SharedAggInfo.of(shm_toc_lookup(pwcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id)), true));
}

/**
 *   ExecAggRetrieveInstrumentation
 *
 *   Transfer aggregate statistics from DSM to private memory.
 */
export function ExecAggRetrieveInstrumentation(node: AggState): void {
  let size: number = 0;
  let si: SharedAggInfo = null;
  if (node.shared_info === null) {
    return;
  }
  size = 8 /* sinstrument */ + node.shared_info.num_workers * AggregateInstrumentation.$size;
  si = SharedAggInfo.palloc(size);
  memcpy(si, node.shared_info, size);
  node.shared_info = si;
}

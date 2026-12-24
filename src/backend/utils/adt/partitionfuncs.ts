// partitionfuncs.c
//   Functions for accessing partition-related metadata
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/partitionfuncs.c
import { heap_form_tuple } from '../../access/common/heaptuple.ts';
import { get_partition_ancestors } from '../../catalog/partition.ts';
import { find_all_inheritors } from '../../catalog/pg_inherits.ts';
import { lcons_oid, list_free } from '../../nodes/list.ts';
import { get_rel_relispartition, get_rel_relkind } from '../cache/lsyscache.ts';
import { SearchSysCacheExists } from '../cache/syscache.ts';
import { end_MultiFuncCall, get_call_result_type, init_MultiFuncCall, per_MultiFuncCall } from '../fmgr/funcapi.ts';
import { RELOID } from '../../../include/catalog/syscache_ids.ts';
import { TYPEFUNC_COMPOSITE } from '../../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../../include/funcapi.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../../include/nodes/execnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_last_cell, list_length, list_nth_cell, list_nth_oid } from '../../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { AccessShareLock } from '../../../include/storage/lockdefs.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { Arr, Datum, newArray, padArray } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetObjectId, Int32GetDatum, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { FuncCallContext } from '../../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'partitionfuncs.c';

/**
 * Checks if a given relation can be part of a partition tree.  Returns
 * false if the relation cannot be processed, in which case it is up to
 * the caller to decide what to do, by either raising an error or doing
 * something else.
 */
export function check_rel_can_be_partition(relid: Oid): boolean {
  let relkind: number = 0;
  let relispartition: boolean = false;
  // Check if relation exists
  if (!SearchSysCacheExists(RELOID, ObjectIdGetDatum(relid), 0, 0, 0)) {
    return false;
  }
  relkind = get_rel_relkind(relid);
  relispartition = get_rel_relispartition(relid);
  // Only allow relation types that can appear in partition trees.
  if (!relispartition && !(relkind === 112 /* 'p' */ || relkind === 73 /* 'I' */)) {
    return false;
  }
  return true;
}

/**
 * pg_partition_tree
 *
 * Produce a view with one row per member of a partition tree, beginning
 * from the top-most parent given by the caller.  This gives information
 * about each partition, its immediate partitioned parent, if it is
 * a leaf partition and its level in the hierarchy.
 */
export function pg_partition_tree(fcinfo: FunctionCallInfoBaseData): Datum {
  const rootrelid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let funcctx: FuncCallContext = null;
  let partitions: List = null;
  // stuff done only on the first call of the function
  if (fcinfo.flinfo.fn_extra === null) {
    let oldcxt: MemoryContextData = null;
    const tupdesc = [null] as Arr<TupleDescData>;
    // create a function context for cross-call persistence
    funcctx = init_MultiFuncCall(fcinfo);
    if (!check_rel_can_be_partition(rootrelid)) {
      {
        let rsi: ReturnSetInfo = null;
        end_MultiFuncCall(fcinfo, funcctx);
        rsi = fcinfo.resultinfo as any as ReturnSetInfo;
        rsi.isDone = ExprEndResult;
        fcinfo.isnull = true;
        return 0;
      }
    }
    // switch to memory context appropriate for multiple function calls
    oldcxt = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    // Find all members of inheritance set.  We only need AccessShareLock
    // on the children for the partition information lookup.
    partitions = find_all_inheritors(rootrelid, AccessShareLock, null);
    if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
      throw elog(21, $c, 91, 'pg_partition_tree')("return type must be a row type");
    }
    funcctx.tuple_desc = tupdesc[0];
    // The only state we need is the partition list
    funcctx.user_fctx = partitions;
    MemoryContextSwitchTo(oldcxt);
  }
  // stuff done on every call of the function
  funcctx = per_MultiFuncCall(fcinfo);
  partitions = funcctx.user_fctx;
  if (funcctx.call_cntr < BigInt.asUintN(64, BigInt(list_length(partitions)))) {
    let result: Datum = 0;
    let tuple: HeapTupleData = null;
    let parentid: Oid = InvalidOid;
    const relid: Oid = list_nth_oid(partitions, Number(BigInt.asIntN(32, funcctx.call_cntr)));
    const relkind: number = get_rel_relkind(relid);
    let level: number = 0;
    const ancestors: List = get_partition_ancestors(relid);
    let lc: ListCell = null;
    const values = padArray(newArray<Datum>(4, 0), [0]);
    // Form tuple with appropriate data.
    // relid
    values[0] = ObjectIdGetDatum(relid);
    // parentid
    if (ancestors !== null) {
      parentid = list_nth_cell(ancestors, 0).oid_value;
    }
    const nulls = padArray(newArray(4, false), [false]);
    if (parentid !== 0) {
      values[1] = ObjectIdGetDatum(parentid);
    } else {
      nulls[1] = true;
    }
    // isleaf
    values[2] = BoolGetDatum(!(relkind === 112 /* 'p' */ || relkind === 73 /* 'I' */));
    // level
    if (relid !== rootrelid) {
      for (let lc__state = { l: ancestors, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        level++;
        if (lc.oid_value === rootrelid) {
          break;
        }
      }
    }
    values[3] = Int32GetDatum(level);
    tuple = heap_form_tuple(funcctx.tuple_desc, values, nulls);
    result = HeapTupleGetDatum(tuple);
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return result;
    }
  }
  // done when there are no more elements left
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funcctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

/**
 * pg_partition_root
 *
 * Returns the top-most parent of the partition tree to which a given
 * relation belongs, or NULL if it's not (or cannot be) part of any
 * partition tree.
 */
export function pg_partition_root(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let rootrelid: Oid = 0;
  let ancestors: List = null;
  if (!check_rel_can_be_partition(relid)) {
    fcinfo.isnull = true;
    return 0;
  }
  // fetch the list of ancestors
  ancestors = get_partition_ancestors(relid);
  // If the input relation is already the top-most parent, just return
  // itself.
  if (ancestors === null) {
    return ObjectIdGetDatum(relid);
  }
  rootrelid = list_last_cell(ancestors).oid_value;
  list_free(ancestors);
  // "rootrelid" must contain a valid OID, given that the input relation is
  // a valid partition tree member as checked above.
  return ObjectIdGetDatum(rootrelid);
}

/**
 * pg_partition_ancestors
 *
 * Produces a view with one row per ancestor of the given partition,
 * including the input relation itself.
 */
export function pg_partition_ancestors(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let funcctx: FuncCallContext = null;
  let ancestors: List = null;
  if (fcinfo.flinfo.fn_extra === null) {
    let oldcxt: MemoryContextData = null;
    funcctx = init_MultiFuncCall(fcinfo);
    if (!check_rel_can_be_partition(relid)) {
      {
        let rsi: ReturnSetInfo = null;
        end_MultiFuncCall(fcinfo, funcctx);
        rsi = fcinfo.resultinfo as any as ReturnSetInfo;
        rsi.isDone = ExprEndResult;
        fcinfo.isnull = true;
        return 0;
      }
    }
    oldcxt = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    ancestors = get_partition_ancestors(relid);
    ancestors = lcons_oid(relid, ancestors);
    // The only state we need is the ancestors list
    funcctx.user_fctx = ancestors;
    MemoryContextSwitchTo(oldcxt);
  }
  funcctx = per_MultiFuncCall(fcinfo);
  ancestors = funcctx.user_fctx;
  if (funcctx.call_cntr < BigInt.asUintN(64, BigInt(list_length(ancestors)))) {
    const resultrel: Oid = list_nth_oid(ancestors, Number(BigInt.asIntN(32, funcctx.call_cntr)));
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return ObjectIdGetDatum(resultrel);
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funcctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

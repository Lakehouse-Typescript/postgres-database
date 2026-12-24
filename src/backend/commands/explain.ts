// explain.c
//   Explain query execution plans
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994-5, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/commands/explain.c
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitEntry } from '../access/common/tupdesc.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { CreateIntoRelDestReceiver, CreateTableAsRelExists, GetIntoRelEFlags } from './createas.ts';
import { defGetString } from './define.ts';
import { CreateExplainSerializeDestReceiver, GetSerializationMetrics } from './explain_dr.ts';
import { ExplainBeginOutput, ExplainCloseGroup, ExplainDummyGroup, ExplainEndOutput, ExplainIndentText, ExplainOpenGroup, ExplainOpenSetAsideGroup, ExplainPropertyBool, ExplainPropertyFloat, ExplainPropertyInteger, ExplainPropertyList, ExplainPropertyListNested, ExplainPropertyText, ExplainPropertyUInteger, ExplainRestoreGroup, ExplainSaveGroup, ExplainSeparatePlans } from './explain_format.ts';
import { NewExplainState, ParseExplainOptionList } from './explain_state.ts';
import { ExplainExecuteQuery } from './prepare.ts';
import { ExecutorEnd, ExecutorFinish, ExecutorRun, ExecutorStart } from '../executor/execMain.ts';
import { TTSOpsVirtual, begin_tup_output_tupdesc, do_text_output_multiline, do_tup_output, end_tup_output } from '../executor/execTuples.ts';
import { BufferUsageAccumDiff, InstrEndLoop, pgBufferUsage } from '../executor/instrument.ts';
import { bms_add_member, bms_add_members, bms_is_member, bms_next_member } from '../nodes/bitmapset.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { lappend, lcons, list_delete_first, list_make1_impl } from '../nodes/list.ts';
import { make_andclause, make_ands_explicit, make_orclause } from '../nodes/makefuncs.ts';
import { exprType, planstate_tree_walker_impl } from '../nodes/nodeFuncs.ts';
import { BuildParamLogString } from '../nodes/params.ts';
import { JumbleQuery, compute_query_id } from '../nodes/queryjumblefuncs.ts';
import { post_parse_analyze_hook } from '../parser/analyze.ts';
import { get_tle_by_resno } from '../parser/parse_relation.ts';
import { QueryRewrite } from '../rewrite/rewriteHandler.ts';
import { track_io_timing } from '../storage/buffer/bufmgr.ts';
import { None_Receiver } from '../tcop/dest.ts';
import { pg_plan_query } from '../tcop/postgres.ts';
import { CreateQueryDesc, FreeQueryDesc } from '../tcop/pquery.ts';
import { deparse_context_for_plan_tree, deparse_expression, get_window_frame_options_for_explain, quote_identifier, select_rtable_names_for_explain, set_deparse_context_plan } from '../utils/adt/ruleutils.ts';
import { cstring_to_text } from '../utils/adt/varlena.ts';
import { get_collation_name, get_constraint_name, get_equality_op_for_ordering_op, get_func_name, get_func_namespace, get_namespace_name_or_temp, get_opname, get_rel_name, get_rel_namespace, get_typcollation } from '../utils/cache/lsyscache.ts';
import { lookup_type_cache } from '../utils/cache/typcache.ts';
import { GetConfigOptionByName, get_explain_guc_options } from '../utils/misc/guc.ts';
import { CurrentMemoryContext, MemoryContextMemConsumed, pstrdup } from '../utils/mmgr/mcxt.ts';
import { tuplesort_get_stats, tuplesort_method_name, tuplesort_space_type_name } from '../utils/sort/tuplesort.ts';
import { tuplestore_get_stats } from '../utils/sort/tuplestore.ts';
import { GetActiveSnapshot, PopActiveSnapshot, PushCopiedSnapshot, UpdateActiveSnapshotCommandId } from '../utils/time/snapmgr.ts';
import { psprintf } from '../../common/psprintf.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoSpaces, appendStringInfoString, initStringInfo, resetStringInfo } from '../../common/stringinfo.ts';
import { BackwardScanDirection, ForwardScanDirection, NoMovementScanDirection } from '../../include/access/sdir.ts';
import { JSONOID, TEXTOID, XMLOID } from '../../include/catalog/pg_type_d.ts';
import { SerializeMetrics } from '../../include/commands/explain_dr.ts';
import { EXPLAIN_FORMAT_TEXT, EXPLAIN_SERIALIZE_NONE, EXPLAIN_SERIALIZE_TEXT, ExplainWorkersState } from '../../include/commands/explain_state.ts';
import { EXEC_FLAG_EXPLAIN_GENERIC, EXEC_FLAG_EXPLAIN_ONLY } from '../../include/executor/executor.ts';
import { BufferUsage, INSTRUMENT_BUFFERS, INSTRUMENT_IO, INSTRUMENT_ROWS, INSTRUMENT_TIMER, INSTRUMENT_WAL, NodeInstrumentation, TriggerInstrumentation } from '../../include/executor/instrument.ts';
import { AggregateInstrumentation, BitmapHeapScanInstrumentation, HashInstrumentation, IOStats, IncrementalSortInfo, IndexScanInstrumentation, MemoizeInstrumentation, NUM_TUPLESORTMETHODS, SORT_SPACE_TYPE_DISK, SORT_SPACE_TYPE_MEMORY, SORT_TYPE_STILL_IN_PROGRESS, SeqScanInstrumentation, TidRangeScanInstrumentation, TuplesortInstrumentation } from '../../include/executor/instrument_node.ts';
import { AccumulateIOStats } from '../../include/executor/instrument_node.inline.ts';
import { JitInstrumentation, PGJIT_DEFORM, PGJIT_EXPR, PGJIT_INLINE, PGJIT_OPT3, PGJIT_PERFORM } from '../../include/jit/jit.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { ResultRelInfo } from '../../include/nodes/execnodes.ts';
import { LCS_FORKEYSHARE, LCS_FORNOKEYUPDATE, LCS_FORSHARE, LCS_FORUPDATE, LCS_NONE } from '../../include/nodes/lockoptions.ts';
import { MemoryContextCounters } from '../../include/nodes/memnodes.ts';
import { AGG_HASHED, AGG_MIXED, AGG_PLAIN, AGG_SORTED, CMD_DELETE, CMD_INSERT, CMD_MERGE, CMD_SELECT, CMD_UPDATE, CMD_UTILITY, JOIN_ANTI, JOIN_FULL, JOIN_INNER, JOIN_LEFT, JOIN_RIGHT, JOIN_RIGHT_ANTI, JOIN_RIGHT_SEMI, JOIN_SEMI, ONCONFLICT_NONE, ONCONFLICT_NOTHING, ONCONFLICT_UPDATE, SETOPCMD_EXCEPT, SETOPCMD_EXCEPT_ALL, SETOPCMD_INTERSECT, SETOPCMD_INTERSECT_ALL, SETOP_HASHED, SETOP_SORTED, T_Agg, T_Append, T_BitmapAnd, T_BitmapHeapScan, T_BitmapIndexScan, T_BitmapOr, T_CreateTableAsStmt, T_CteScan, T_CustomScan, T_CustomScanState, T_DeclareCursorStmt, T_ExecuteStmt, T_ForeignScan, T_FuncExpr, T_FunctionScan, T_Gather, T_GatherMerge, T_GatherState, T_Group, T_Hash, T_HashJoin, T_IncrementalSort, T_IndexOnlyScan, T_IndexScan, T_Limit, T_List, T_LockRows, T_Material, T_Memoize, T_MergeAppend, T_MergeJoin, T_ModifyTable, T_NamedTuplestoreScan, T_NestLoop, T_NotifyStmt, T_ProjectSet, T_RecursiveUnion, T_Result, T_SampleScan, T_SeqScan, T_SetOp, T_Sort, T_SubqueryScan, T_TableFuncScan, T_TidRangeScan, T_TidScan, T_Unique, T_ValuesScan, T_WindowAgg, T_WorkTableScan } from '../../include/nodes/nodes.ts';
import { CURSOR_OPT_PARALLEL_OK, FRAMEOPTION_NONDEFAULT, OBJECT_MATVIEW, OBJECT_TABLE, RTE_GROUP, RTE_JOIN, RTE_RESULT } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell, list_nth, list_nth_cell, lnext } from '../../include/nodes/pg_list.inline.ts';
import { RESULT_TYPE_GATING, RESULT_TYPE_JOIN, RESULT_TYPE_MINMAX, RESULT_TYPE_SCAN, RESULT_TYPE_UPPER } from '../../include/nodes/plannodes.ts';
import { CTE_SUBLINK, TFT_JSON_TABLE, TFT_XMLTABLE } from '../../include/nodes/primnodes.ts';
import { COMPUTE_QUERY_ID_REGRESS } from '../../include/nodes/queryjumble.ts';
import { IsQueryIdEnabled } from '../../include/nodes/queryjumble.inline.ts';
import { instr_time } from '../../include/portability/instr_time.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { Trigger } from '../../include/utils/reltrigger.ts';
import { TYPECACHE_GT_OPR, TYPECACHE_LT_OPR } from '../../include/utils/typcache.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocObjs, elemAt, memcpy, memset, newArray, numbers, setPlain, subArr, typed } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../runtime/memory.ts';
import { InstrJitAgg, pg_get_ticks, pg_ticks_to_ns } from '../../runtime/sys.ts';
import type { QueryEnvironment } from '../utils/misc/queryenvironment.ts';
import type { Tuplesortstate } from '../utils/sort/tuplesort.ts';
import type { Tuplestorestate } from '../utils/sort/tuplestore.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { ScanDirection } from '../../include/access/sdir.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { Index } from '../../include/c.ts';
import type { ExplainOneQuery_hook_type, explain_get_index_name_hook_type, explain_per_node_hook_type, explain_per_plan_hook_type } from '../../include/commands/explain.ts';
import type { ExplainState } from '../../include/commands/explain_state.ts';
import type { QueryDesc } from '../../include/executor/execdesc.ts';
import type { TupOutputState } from '../../include/executor/executor.ts';
import type { WalUsage, WorkerNodeInstrumentation } from '../../include/executor/instrument.ts';
import type { IncrementalSortGroupInfo, SharedBitmapHeapInstrumentation, SharedHashInfo, SharedIndexScanInstrumentation, SharedSeqScanInstrumentation, SharedTidRangeScanInstrumentation, TuplesortMethod } from '../../include/executor/instrument_node.ts';
import type { FdwRoutine } from '../../include/foreign/fdwapi.ts';
import type { SharedJitInstrumentation } from '../../include/jit/jit.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { AggState, AppendState, BitmapAndState, BitmapHeapScanState, BitmapIndexScanState, BitmapOrState, CteScanState, CustomScanState, ForeignScanState, GatherMergeState, GatherState, GroupState, HashState, IncrementalSortState, IndexOnlyScanState, IndexScanState, MaterialState, MemoizeState, MergeAppendState, ModifyTableState, PlanState, RecursiveUnionState, ScanState, SeqScanState, SortState, SubPlanState, SubqueryScanState, TableFuncScanState, TidRangeScanState, WindowAggState } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ParamListInfoData } from '../../include/nodes/params.ts';
import type { CreateTableAsStmt, DeclareCursorStmt, DefElem, ExecuteStmt, ExplainStmt, Query, RangeTblEntry, RangeTblFunction, TableSampleClause } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Agg, Append, BitmapHeapScan, BitmapIndexScan, CustomScan, ForeignScan, FunctionScan, Gather, GatherMerge, Group, HashJoin, IncrementalSort, IndexOnlyScan, IndexScan, Join, Memoize, MergeAppend, MergeJoin, ModifyTable, NestLoop, Plan, PlannedStmt, Result, SampleScan, Scan, SetOp, Sort, SubqueryScan, TableFuncScan, TidRangeScan, TidScan, WindowAgg } from '../../include/nodes/plannodes.ts';
import type { FuncExpr, IntoClause, SubPlan, TableFunc, TargetEntry } from '../../include/nodes/primnodes.ts';
import type { JumbleState } from '../../include/nodes/queryjumble.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { DestReceiver } from '../../include/tcop/dest.ts';
import type { config_handle } from '../../include/utils/guc_tables.ts';
import type { TypeCacheEntry } from '../../include/utils/typcache.ts';

/** For error reports. */
const $c = 'explain.c';

// Hook for plugins to get control in ExplainOneQuery()
export let ExplainOneQuery_hook: ExplainOneQuery_hook_type = null;
export function set_ExplainOneQuery_hook(v: ExplainOneQuery_hook_type): ExplainOneQuery_hook_type { return (ExplainOneQuery_hook = v); }

// Hook for plugins to get control in explain_get_index_name()
export let explain_get_index_name_hook: explain_get_index_name_hook_type = null;
export function set_explain_get_index_name_hook(v: explain_get_index_name_hook_type): explain_get_index_name_hook_type { return (explain_get_index_name_hook = v); }

// per-plan and per-node hooks for plugins to print additional info
export let explain_per_plan_hook: explain_per_plan_hook_type = null;
export function set_explain_per_plan_hook(v: explain_per_plan_hook_type): explain_per_plan_hook_type { return (explain_per_plan_hook = v); }

export let explain_per_node_hook: explain_per_node_hook_type = null;
export function set_explain_per_node_hook(v: explain_per_node_hook_type): explain_per_node_hook_type { return (explain_per_node_hook = v); }

// Various places within need to convert bytes to kilobytes.  Round these up
// to the next whole kilobyte.

/**
 * ExplainQuery -
 *   execute an EXPLAIN command
 */
export function ExplainQuery(pstate: ParseState, stmt: ExplainStmt, params: ParamListInfoData, dest: DestReceiver): void {
  const es: ExplainState = NewExplainState();
  let tstate: TupOutputState = null;
  let jstate: JumbleState = null;
  let query: Query = null;
  let rewritten: List = null;
  // Configure the ExplainState based on the provided options
  ParseExplainOptionList(es, stmt.options, pstate);
  // Extract the query and, if enabled, jumble it
  query = stmt.query as any as Query;
  if (IsQueryIdEnabled()) {
    jstate = JumbleQuery(query);
  }
  if (post_parse_analyze_hook) {
    post_parse_analyze_hook(pstate, query, jstate);
  }
  // Parse analysis was done already, but we still have to run the rule
  // rewriter.  We do not do AcquireRewriteLocks: we assume the query either
  // came straight from the parser, or suitable locks were acquired by
  // plancache.c.
  rewritten = QueryRewrite(stmt.query as any as Query);
  // emit opening boilerplate
  ExplainBeginOutput(es);
  if (rewritten === null) {
    // In the case of an INSTEAD NOTHING, tell at least that.  But in
    // non-text format, the output is delimited, so this isn't necessary.
    if (es.format === EXPLAIN_FORMAT_TEXT) {
      appendStringInfoString(es.str, $("Query rewrites to nothing\n"));
    }
  } else {
    let l: ListCell = null;
    // Explain every plan
    for (let l__state = { l: rewritten, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      ExplainOneQuery(l.ptr_value, CURSOR_OPT_PARALLEL_OK, null, es, pstate, params);
      // Separate plans with an appropriate separator
      if (lnext(rewritten, l) !== null) {
        ExplainSeparatePlans(es);
      }
    }
  }
  // emit closing boilerplate
  ExplainEndOutput(es);
  // output tuples
  tstate = begin_tup_output_tupdesc(dest, ExplainResultDesc(stmt), TTSOpsVirtual);
  if (es.format === EXPLAIN_FORMAT_TEXT) {
    do_text_output_multiline(tstate, es.str.data);
  } else {
    {
      const values_ = newArray<Datum>(1, 0);
      values_[0] = cstring_to_text(es.str.data) ?? 0;
      const isnull_ = newArray(1, false);
      isnull_[0] = false;
      do_tup_output(tstate, values_, isnull_);
      pfree(DatumGetPointer(values_[0]));
    }
  }
  end_tup_output(tstate);
  pfree(es.str.data);
}

/**
 * ExplainResultDesc -
 *   construct the result tupledesc for an EXPLAIN
 */
export function ExplainResultDesc(stmt: ExplainStmt): TupleDescData {
  let tupdesc: TupleDescData = null;
  let lc: ListCell = null;
  let result_type: Oid = TEXTOID;
  // Check for XML format option
  for (let lc__state = { l: stmt.options, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const opt: DefElem = lc.ptr_value;
    if (strcmp(opt.defname, $("format")) === 0) {
      const p: Ptr = defGetString(opt);
      if (strcmp(p, $("xml")) === 0) {
        result_type = XMLOID;
      } else if (strcmp(p, $("json")) === 0) {
        result_type = JSONOID;
      } else {
        result_type = TEXTOID;
      }
      // don't "break", as ExplainQuery will use the last value
    }
  }
  // Need a tuple descriptor representing a single TEXT or XML column
  tupdesc = CreateTemplateTupleDesc(1);
  TupleDescInitEntry(tupdesc, 1, $("QUERY PLAN"), result_type, -1, 0);
  TupleDescFinalize(tupdesc);
  return tupdesc;
}

/**
 * ExplainOneQuery -
 *   print out the execution plan for one Query
 *
 * "into" is NULL unless we are explaining the contents of a CreateTableAsStmt.
 */
export function ExplainOneQuery(query: Query, cursorOptions: number, into: IntoClause, es: ExplainState, pstate: ParseState, params: ParamListInfoData): void {
  // planner will not cope with utility statements
  if (query.commandType === CMD_UTILITY) {
    ExplainOneUtility(query.utilityStmt, into, es, pstate, params);
    return;
  }
  // if an advisor plugin is present, let it manage things
  if (ExplainOneQuery_hook) {
    ExplainOneQuery_hook(query, cursorOptions, into, es, pstate.p_sourcetext, params, pstate.p_queryEnv);
  } else {
    standard_ExplainOneQuery(query, cursorOptions, into, es, pstate.p_sourcetext, params, pstate.p_queryEnv);
  }
}

/**
 * standard_ExplainOneQuery -
 *   print out the execution plan for one Query, without calling a hook.
 */
export function standard_ExplainOneQuery(query: Query, cursorOptions: number, into: IntoClause, es: ExplainState, queryString: Ptr, params: ParamListInfoData, queryEnv: QueryEnvironment): void {
  let plan: PlannedStmt = null;
  let planner_ctx: MemoryContextData = null;
  let saved_ctx: MemoryContextData = null;
  if (es.memory) {
    // Create a new memory context to measure planner's memory consumption
    // accurately.  Note that if the planner were to be modified to use a
    // different memory context type, here we would be changing that to
    // AllocSet, which might be undesirable.  However, we don't have a way
    // to create a context of the same type as another, so we pray and
    // hope that this is OK.
    planner_ctx = AllocSetContextCreateInternal(CurrentMemoryContext, $("explain analyze planner context"), 0, 8192, 8388608);
    saved_ctx = MemoryContextSwitchTo(planner_ctx);
  }
  let bufusage_start = BufferUsage.alloc();
  if (es.buffers) {
    bufusage_start.$set(pgBufferUsage);
  }
  let planstart = new instr_time();
  planstart.$set(pg_get_ticks());
  // plan the query
  plan = pg_plan_query(query, queryString, cursorOptions, params, es);
  let planduration = new instr_time();
  planduration.$set(pg_get_ticks());
  planduration.ticks = BigInt.asIntN(64, planduration.ticks - planstart.ticks);
  const mem_counters = new MemoryContextCounters();
  if (es.memory) {
    MemoryContextSwitchTo(saved_ctx);
    MemoryContextMemConsumed(planner_ctx, mem_counters);
  }
  const bufusage = BufferUsage.alloc();
  // calc differences of buffer counters.
  if (es.buffers) {
    memset(bufusage, 0, BufferUsage.$size);
    BufferUsageAccumDiff(bufusage, pgBufferUsage, bufusage_start);
  }
  // run it (if needed) and produce output
  ExplainOnePlan(plan, into, es, queryString, params, queryEnv, planduration, es.buffers ? bufusage : null, es.memory ? mem_counters : null);
}

/**
 * ExplainOneUtility -
 *   print out the execution plan for one utility statement
 *   (In general, utility statements don't have plans, but there are some
 *   we treat as special cases)
 *
 * "into" is NULL unless we are explaining the contents of a CreateTableAsStmt.
 *
 * This is exported because it's called back from prepare.c in the
 * EXPLAIN EXECUTE case.  In that case, we'll be dealing with a statement
 * that's in the plan cache, so we have to ensure we don't modify it.
 */
export function ExplainOneUtility(utilityStmt: Node, into: IntoClause, es: ExplainState, pstate: ParseState, params: ParamListInfoData): void {
  if (utilityStmt === null) {
    return;
  }
  if (utilityStmt.type === T_CreateTableAsStmt) {
    // We have to rewrite the contained SELECT and then pass it back to
    // ExplainOneQuery.  Copy to be safe in the EXPLAIN EXECUTE case.
    const ctas: CreateTableAsStmt = utilityStmt as any as CreateTableAsStmt;
    let ctas_query: Query = null;
    let rewritten: List = null;
    let jstate: JumbleState = null;
    // Check if the relation exists or not.  This is done at this stage to
    // avoid query planning or execution.
    if (CreateTableAsRelExists(ctas)) {
      if (ctas.objtype === OBJECT_TABLE) {
        ExplainDummyGroup($("CREATE TABLE AS"), null, es);
      } else if (ctas.objtype === OBJECT_MATVIEW) {
        ExplainDummyGroup($("CREATE MATERIALIZED VIEW"), null, es);
      } else {
        throw elog(21, $c, 424, 'ExplainOneUtility')("unexpected object type: %d", ctas.objtype | 0);
      }
      return;
    }
    ctas_query = copyObjectImpl(ctas.query);
    if (IsQueryIdEnabled()) {
      jstate = JumbleQuery(ctas_query);
    }
    if (post_parse_analyze_hook) {
      post_parse_analyze_hook(pstate, ctas_query, jstate);
    }
    rewritten = QueryRewrite(ctas_query);
    ExplainOneQuery(list_nth_cell(rewritten, 0).ptr_value, CURSOR_OPT_PARALLEL_OK, ctas.into, es, pstate, params);
  } else if (utilityStmt.type === T_DeclareCursorStmt) {
    // Likewise for DECLARE CURSOR.
    //
    // Notice that if you say EXPLAIN ANALYZE DECLARE CURSOR then we'll
    // actually run the query.  This is different from pre-8.3 behavior
    // but seems more useful than not running the query.  No cursor will
    // be created, however.
    const dcs: DeclareCursorStmt = utilityStmt as any as DeclareCursorStmt;
    let dcs_query: Query = null;
    let rewritten: List = null;
    let jstate: JumbleState = null;
    dcs_query = copyObjectImpl(dcs.query);
    if (IsQueryIdEnabled()) {
      jstate = JumbleQuery(dcs_query);
    }
    if (post_parse_analyze_hook) {
      post_parse_analyze_hook(pstate, dcs_query, jstate);
    }
    rewritten = QueryRewrite(dcs_query);
    ExplainOneQuery(list_nth_cell(rewritten, 0).ptr_value, dcs.options, null, es, pstate, params);
  } else if (utilityStmt.type === T_ExecuteStmt) {
    ExplainExecuteQuery(utilityStmt as any as ExecuteStmt, into, es, pstate, params);
  } else if (utilityStmt.type === T_NotifyStmt) {
    if (es.format === EXPLAIN_FORMAT_TEXT) {
      appendStringInfoString(es.str, $("NOTIFY\n"));
    } else {
      ExplainDummyGroup($("Notify"), null, es);
    }
  } else {
    if (es.format === EXPLAIN_FORMAT_TEXT) {
      appendStringInfoString(es.str, $("Utility statements have no plan structure\n"));
    } else {
      ExplainDummyGroup($("Utility Statement"), null, es);
    }
  }
}

/**
 * ExplainOnePlan -
 *   given a planned query, execute it if needed, and then print
 *   EXPLAIN output
 *
 * "into" is NULL unless we are explaining the contents of a CreateTableAsStmt,
 * in which case executing the query should result in creating that table.
 *
 * This is exported because it's called back from prepare.c in the
 * EXPLAIN EXECUTE case, and because an index advisor plugin would need
 * to call it.
 */
export function ExplainOnePlan(plannedstmt: PlannedStmt, into: IntoClause, es: ExplainState, queryString: Ptr, params: ParamListInfoData, queryEnv: QueryEnvironment, planduration: instr_time, bufusage: BufferUsage, mem_counters: MemoryContextCounters): void {
  let dest: DestReceiver = null;
  let queryDesc: QueryDesc = null;
  let totaltime: number = 0;
  let eflags: number = 0;
  let instrument_option: number = 0;
  if (es.analyze && es.timing) {
    instrument_option = instrument_option | INSTRUMENT_TIMER;
  } else if (es.analyze) {
    instrument_option = instrument_option | INSTRUMENT_ROWS;
  }
  if (es.buffers) {
    instrument_option = instrument_option | INSTRUMENT_BUFFERS;
  }
  if (es.wal) {
    instrument_option = instrument_option | INSTRUMENT_WAL;
  }
  if (es.io) {
    instrument_option = instrument_option | INSTRUMENT_IO;
  }
  let starttime = new instr_time();
  // We always collect timing for the entire statement, even when node-level
  // timing is off, so we don't look at es->timing here.  (We could skip
  // this if !es->summary, but it's hardly worth the complication.)
  starttime.$set(pg_get_ticks());
  // Use a snapshot with an updated command ID to ensure this query sees
  // results of any previously executed queries.
  PushCopiedSnapshot(GetActiveSnapshot());
  UpdateActiveSnapshotCommandId();
  // We discard the output if we have no use for it.  If we're explaining
  // CREATE TABLE AS, we'd better use the appropriate tuple receiver, while
  // the SERIALIZE option requires its own tuple receiver.  (If you specify
  // SERIALIZE while explaining CREATE TABLE AS, you'll see zeroes for the
  // results, which is appropriate since no data would have gone to the
  // client.)
  if (into) {
    dest = CreateIntoRelDestReceiver(into);
  } else if (es.serialize !== EXPLAIN_SERIALIZE_NONE) {
    dest = CreateExplainSerializeDestReceiver(es);
  } else {
    dest = None_Receiver;
  }
  // Create a QueryDesc for the query
  queryDesc = CreateQueryDesc(plannedstmt, queryString, GetActiveSnapshot(), null, dest, params, queryEnv, instrument_option);
  // Select execution options
  if (es.analyze) {
    eflags = 0; // default run-to-completion flags
  } else {
    eflags = EXEC_FLAG_EXPLAIN_ONLY;
  }
  if (es.generic) {
    eflags |= EXEC_FLAG_EXPLAIN_GENERIC;
  }
  if (into) {
    eflags |= GetIntoRelEFlags(into);
  }
  // call ExecutorStart to prepare the plan for execution
  ExecutorStart(queryDesc, eflags);
  // Execute the plan for statistics if asked for
  if (es.analyze) {
    let dir: ScanDirection = 0;
    // EXPLAIN ANALYZE CREATE TABLE AS WITH NO DATA is weird
    if (into !== null && into.skipData) {
      dir = NoMovementScanDirection;
    } else {
      dir = ForwardScanDirection;
    }
    // run the plan
    ExecutorRun(queryDesc, dir, 0n);
    // run cleanup too
    ExecutorFinish(queryDesc);
    // We can't run ExecutorEnd 'till we're done printing the stats...
    totaltime += elapsed_time(starttime);
  }
  let serializeMetrics = new SerializeMetrics();
  // grab serialization metrics before we destroy the DestReceiver
  if (es.serialize !== EXPLAIN_SERIALIZE_NONE) {
    serializeMetrics.$set(GetSerializationMetrics(dest));
  }
  // call the DestReceiver's destroy method even during explain
  dest.rDestroy(dest);
  ExplainOpenGroup($("Query"), null, true, es);
  // Create textual dump of plan tree
  ExplainPrintPlan(es, queryDesc);
  // Show buffer and/or memory usage in planning
  if (peek_buffer_usage(es, bufusage) || mem_counters !== null) {
    ExplainOpenGroup($("Planning"), $("Planning"), true, es);
    if (es.format === EXPLAIN_FORMAT_TEXT) {
      ExplainIndentText(es);
      appendStringInfoString(es.str, $("Planning:\n"));
      es.indent++;
    }
    if (bufusage) {
      show_buffer_usage(es, bufusage);
    }
    if (mem_counters) {
      show_memory_counters(es, mem_counters);
    }
    if (es.format === EXPLAIN_FORMAT_TEXT) {
      es.indent--;
    }
    ExplainCloseGroup($("Planning"), $("Planning"), true, es);
  }
  if (es.summary && planduration !== null) {
    const plantime: number = Number(pg_ticks_to_ns(planduration.ticks)) / 1000000000;
    ExplainPropertyFloat($("Planning Time"), $("ms"), 1000 * plantime, 3, es);
  }
  // Print info about runtime of triggers
  if (es.analyze) {
    ExplainPrintTriggers(es, queryDesc);
  }
  // Print info about JITing. Tied to es->costs because we don't want to
  // display this in regression tests, as it'd cause output differences
  // depending on build options.  Might want to separate that out from COSTS
  // at a later stage.
  if (es.costs) {
    ExplainPrintJITSummary(es, queryDesc);
  }
  // Print info about serialization of output
  if (es.serialize !== EXPLAIN_SERIALIZE_NONE) {
    ExplainPrintSerialize(es, serializeMetrics);
  }
  // Allow plugins to print additional information
  if (explain_per_plan_hook) {
    explain_per_plan_hook(plannedstmt, into, es, queryString, params, queryEnv);
  }
  // Close down the query and free resources.  Include time for this in the
  // total execution time (although it should be pretty minimal).
  starttime.$set(pg_get_ticks());
  ExecutorEnd(queryDesc);
  FreeQueryDesc(queryDesc);
  PopActiveSnapshot();
  // We need a CCI just in case query expanded to multiple plans
  if (es.analyze) {
    CommandCounterIncrement();
  }
  totaltime += elapsed_time(starttime);
  // We only report execution time if we actually ran the query (that is,
  // the user specified ANALYZE), and if summary reporting is enabled (the
  // user can set SUMMARY OFF to not have the timing information included in
  // the output).  By default, ANALYZE sets SUMMARY to true.
  if (es.summary && es.analyze) {
    ExplainPropertyFloat($("Execution Time"), $("ms"), 1000 * totaltime, 3, es);
  }
  ExplainCloseGroup($("Query"), null, true, es);
}

/**
 * ExplainPrintSettings -
 *    Print summary of modified settings affecting query planning.
 */
export function ExplainPrintSettings(es: ExplainState): void {
  const num = [0];
  let gucs: Arr<config_handle> = null;
  // bail out if information about settings not requested
  if (!es.settings) {
    return;
  }
  // request an array of relevant settings
  gucs = get_explain_guc_options(num);
  if (es.format !== EXPLAIN_FORMAT_TEXT) {
    ExplainOpenGroup($("Settings"), $("Settings"), true, es);
    for (let i: number = 0; i < num[0]; i++) {
      let setting: Ptr = null;
      const conf: config_handle = gucs[i];
      setting = GetConfigOptionByName(conf.name, null, true);
      ExplainPropertyText(conf.name, setting, es);
    }
    ExplainCloseGroup($("Settings"), $("Settings"), true, es);
  } else {
    // In TEXT mode, print nothing if there are no options
    if (num[0] <= 0) {
      return;
    }
    const str = new StringInfoData();
    initStringInfo(str);
    for (let i: number = 0; i < num[0]; i++) {
      let setting: Ptr = null;
      const conf: config_handle = gucs[i];
      if (i > 0) {
        appendStringInfoString(str, $(", "));
      }
      setting = GetConfigOptionByName(conf.name, null, true);
      if (setting) {
        appendStringInfo(str, "%s = '%s'", conf.name, setting);
      } else {
        appendStringInfo(str, "%s = NULL", conf.name);
      }
    }
    ExplainPropertyText($("Settings"), str.data, es);
  }
}

/**
 * ExplainPrintPlan -
 *   convert a QueryDesc's plan tree to text and append it to es->str
 *
 * The caller should have set up the options fields of *es, as well as
 * initializing the output buffer es->str.  Also, output formatting state
 * such as the indent level is assumed valid.  Plan-tree-specific fields
 * in *es are initialized here.
 *
 * NB: will not work on utility statements
 */
export function ExplainPrintPlan(es: ExplainState, queryDesc: QueryDesc): void {
  const rels_used = [null] as Arr<Bitmapset>;
  let ps: PlanState = null;
  let lc: ListCell = null;
  // Set up ExplainState fields associated with this plan tree
  es.pstmt = queryDesc.plannedstmt;
  es.rtable = queryDesc.plannedstmt.rtable;
  ExplainPreScanNode(queryDesc.planstate, rels_used);
  es.rtable_names = select_rtable_names_for_explain(es.rtable, rels_used[0]);
  es.deparse_cxt = deparse_context_for_plan_tree(queryDesc.plannedstmt, es.rtable_names);
  es.printed_subplans = null;
  es.rtable_size = list_length(es.rtable);
  for (let lc__state = { l: es.rtable, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rte: RangeTblEntry = lc.ptr_value;
    if (rte.rtekind === RTE_GROUP) {
      es.rtable_size--;
      break;
    }
  }
  // Sometimes we mark a Gather node as "invisible", which means that it's
  // not to be displayed in EXPLAIN output.  The purpose of this is to allow
  // running regression tests with debug_parallel_query=regress to get the
  // same results as running the same tests with debug_parallel_query=off.
  // Such marking is currently only supported on a Gather at the top of the
  // plan.  We skip that node, and we must also hide per-worker detail data
  // further down in the plan tree.
  ps = queryDesc.planstate;
  if ((ps as any as Node).type === T_GatherState && (ps.plan as any as Gather).invisible) {
    ps = ps.lefttree;
    es.hide_workers = true;
  }
  ExplainNode(ps, null, null, null, es);
  // If requested, include information about GUC parameters with values that
  // don't match the built-in defaults.
  ExplainPrintSettings(es);
  // COMPUTE_QUERY_ID_REGRESS means COMPUTE_QUERY_ID_AUTO, but we don't show
  // the queryid in any of the EXPLAIN plans to keep stable the results
  // generated by regression test suites.
  if (es.verbose && queryDesc.plannedstmt.queryId !== 0n && compute_query_id !== COMPUTE_QUERY_ID_REGRESS) {
    ExplainPropertyInteger($("Query Identifier"), null, queryDesc.plannedstmt.queryId, es);
  }
}

/**
 * ExplainPrintTriggers -
 *   convert a QueryDesc's trigger statistics to text and append it to
 *   es->str
 *
 * The caller should have set up the options fields of *es, as well as
 * initializing the output buffer es->str.  Other fields in *es are
 * initialized here.
 */
export function ExplainPrintTriggers(es: ExplainState, queryDesc: QueryDesc): void {
  let rInfo: ResultRelInfo = null;
  let show_relname: boolean = false;
  let resultrels: List = null;
  let routerels: List = null;
  let targrels: List = null;
  let l: ListCell = null;
  resultrels = queryDesc.estate.es_opened_result_relations;
  routerels = queryDesc.estate.es_tuple_routing_result_relations;
  targrels = queryDesc.estate.es_trig_target_relations;
  ExplainOpenGroup($("Triggers"), $("Triggers"), false, es);
  show_relname = list_length(resultrels) > 1 || routerels !== null || targrels !== null;
  for (let l__state = { l: resultrels, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    rInfo = l.ptr_value;
    report_triggers(rInfo, show_relname, es);
  }
  for (let l__state = { l: routerels, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    rInfo = l.ptr_value;
    report_triggers(rInfo, show_relname, es);
  }
  for (let l__state = { l: targrels, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    rInfo = l.ptr_value;
    report_triggers(rInfo, show_relname, es);
  }
  ExplainCloseGroup($("Triggers"), $("Triggers"), false, es);
}

/**
 * ExplainPrintJITSummary -
 *    Print summarized JIT instrumentation from leader and workers
 */
export function ExplainPrintJITSummary(es: ExplainState, queryDesc: QueryDesc): void {
  if ((queryDesc.estate.es_jit_flags & PGJIT_PERFORM) === 0) {
    return;
  }
  const ji = JitInstrumentation.alloc();
  // Work with a copy instead of modifying the leader state, since this
  // function may be called twice
  if (queryDesc.estate.es_jit) {
    InstrJitAgg(ji, queryDesc.estate.es_jit.instr);
  }
  // If this process has done JIT in parallel workers, merge stats
  if (queryDesc.estate.es_jit_worker_instr) {
    InstrJitAgg(ji, queryDesc.estate.es_jit_worker_instr);
  }
  ExplainPrintJIT(es, queryDesc.estate.es_jit_flags, ji);
}

/**
 * ExplainPrintJIT -
 *   Append information about JITing to es->str.
 */
export function ExplainPrintJIT(es: ExplainState, jit_flags: number, ji: JitInstrumentation): void {
  // don't print information if no JITing happened
  if (ji === null || ji.created_functions === 0) {
    return;
  }
  const total_time = new instr_time();
  // calculate total time
  total_time.ticks = 0n;
  // don't add deform_counter, it's included in generation_counter
  total_time.ticks = BigInt.asIntN(64, total_time.ticks + ji.generation_counter.ticks);
  total_time.ticks = BigInt.asIntN(64, total_time.ticks + ji.inlining_counter.ticks);
  total_time.ticks = BigInt.asIntN(64, total_time.ticks + ji.optimization_counter.ticks);
  total_time.ticks = BigInt.asIntN(64, total_time.ticks + ji.emission_counter.ticks);
  ExplainOpenGroup($("JIT"), $("JIT"), true, es);
  // for higher density, open code the text output format
  if (es.format === EXPLAIN_FORMAT_TEXT) {
    ExplainIndentText(es);
    appendStringInfoString(es.str, $("JIT:\n"));
    es.indent++;
    ExplainPropertyInteger($("Functions"), null, BigInt(ji.created_functions), es);
    ExplainIndentText(es);
    appendStringInfo(es.str, "Options: %s %s, %s %s, %s %s, %s %s\n", "Inlining", jit_flags & PGJIT_INLINE ? $("true") : $("false"), "Optimization", jit_flags & PGJIT_OPT3 ? $("true") : $("false"), "Expressions", jit_flags & PGJIT_EXPR ? $("true") : $("false"), "Deforming", jit_flags & PGJIT_DEFORM ? $("true") : $("false"));
    if (es.analyze && es.timing) {
      ExplainIndentText(es);
      appendStringInfo(es.str, "Timing: %s %.3f ms (%s %.3f ms), %s %.3f ms, %s %.3f ms, %s %.3f ms, %s %.3f ms\n", "Generation", 1000 * (Number(pg_ticks_to_ns(ji.generation_counter.ticks)) / 1000000000), "Deform", 1000 * (Number(pg_ticks_to_ns(ji.deform_counter.ticks)) / 1000000000), "Inlining", 1000 * (Number(pg_ticks_to_ns(ji.inlining_counter.ticks)) / 1000000000), "Optimization", 1000 * (Number(pg_ticks_to_ns(ji.optimization_counter.ticks)) / 1000000000), "Emission", 1000 * (Number(pg_ticks_to_ns(ji.emission_counter.ticks)) / 1000000000), "Total", 1000 * (Number(pg_ticks_to_ns(total_time.ticks)) / 1000000000));
    }
    es.indent--;
  } else {
    ExplainPropertyInteger($("Functions"), null, BigInt(ji.created_functions), es);
    ExplainOpenGroup($("Options"), $("Options"), true, es);
    ExplainPropertyBool($("Inlining"), (jit_flags & PGJIT_INLINE) !== 0, es);
    ExplainPropertyBool($("Optimization"), (jit_flags & PGJIT_OPT3) !== 0, es);
    ExplainPropertyBool($("Expressions"), (jit_flags & PGJIT_EXPR) !== 0, es);
    ExplainPropertyBool($("Deforming"), (jit_flags & PGJIT_DEFORM) !== 0, es);
    ExplainCloseGroup($("Options"), $("Options"), true, es);
    if (es.analyze && es.timing) {
      ExplainOpenGroup($("Timing"), $("Timing"), true, es);
      ExplainOpenGroup($("Generation"), $("Generation"), true, es);
      ExplainPropertyFloat($("Deform"), $("ms"), 1000 * (Number(pg_ticks_to_ns(ji.deform_counter.ticks)) / 1000000000), 3, es);
      ExplainPropertyFloat($("Total"), $("ms"), 1000 * (Number(pg_ticks_to_ns(ji.generation_counter.ticks)) / 1000000000), 3, es);
      ExplainCloseGroup($("Generation"), $("Generation"), true, es);
      ExplainPropertyFloat($("Inlining"), $("ms"), 1000 * (Number(pg_ticks_to_ns(ji.inlining_counter.ticks)) / 1000000000), 3, es);
      ExplainPropertyFloat($("Optimization"), $("ms"), 1000 * (Number(pg_ticks_to_ns(ji.optimization_counter.ticks)) / 1000000000), 3, es);
      ExplainPropertyFloat($("Emission"), $("ms"), 1000 * (Number(pg_ticks_to_ns(ji.emission_counter.ticks)) / 1000000000), 3, es);
      ExplainPropertyFloat($("Total"), $("ms"), 1000 * (Number(pg_ticks_to_ns(total_time.ticks)) / 1000000000), 3, es);
      ExplainCloseGroup($("Timing"), $("Timing"), true, es);
    }
  }
  ExplainCloseGroup($("JIT"), $("JIT"), true, es);
}

/**
 * ExplainPrintSerialize -
 *   Append information about query output volume to es->str.
 */
export function ExplainPrintSerialize(es: ExplainState, metrics: SerializeMetrics): void {
  let format: Ptr = null;
  // We shouldn't get called for EXPLAIN_SERIALIZE_NONE
  if (es.serialize === EXPLAIN_SERIALIZE_TEXT) {
    format = $("text");
  } else {
    format = $("binary");
  }
  ExplainOpenGroup($("Serialization"), $("Serialization"), true, es);
  if (es.format === EXPLAIN_FORMAT_TEXT) {
    ExplainIndentText(es);
    if (es.timing) {
      appendStringInfo(es.str, "Serialization: time=%.3f ms  output=%lukB  format=%s\n", 1000 * (Number(pg_ticks_to_ns(metrics.timeSpent.ticks)) / 1000000000), BigInt.asUintN(64, metrics.bytesSent + 1023n) / 1024n, format);
    } else {
      appendStringInfo(es.str, "Serialization: output=%lukB  format=%s\n", BigInt.asUintN(64, metrics.bytesSent + 1023n) / 1024n, format);
    }
    if (es.buffers && peek_buffer_usage(es, metrics.bufferUsage)) {
      es.indent++;
      show_buffer_usage(es, metrics.bufferUsage);
      es.indent--;
    }
  } else {
    if (es.timing) {
      ExplainPropertyFloat($("Time"), $("ms"), 1000 * (Number(pg_ticks_to_ns(metrics.timeSpent.ticks)) / 1000000000), 3, es);
    }
    ExplainPropertyUInteger($("Output Volume"), $("kB"), BigInt.asUintN(64, metrics.bytesSent + 1023n) / 1024n, es);
    ExplainPropertyText($("Format"), format, es);
    if (es.buffers) {
      show_buffer_usage(es, metrics.bufferUsage);
    }
  }
  ExplainCloseGroup($("Serialization"), $("Serialization"), true, es);
}

/**
 * ExplainQueryText -
 *   add a "Query Text" node that contains the actual text of the query
 *
 * The caller should have set up the options fields of *es, as well as
 * initializing the output buffer es->str.
 */
export function ExplainQueryText(es: ExplainState, queryDesc: QueryDesc): void {
  if (queryDesc.sourceText) {
    ExplainPropertyText($("Query Text"), queryDesc.sourceText, es);
  }
}

/**
 * ExplainQueryParameters -
 *   add a "Query Parameters" node that describes the parameters of the query
 *
 * The caller should have set up the options fields of *es, as well as
 * initializing the output buffer es->str.
 */
export function ExplainQueryParameters(es: ExplainState, params: ParamListInfoData, maxlen: number): void {
  let str: Ptr = null;
  // This check is consistent with errdetail_params()
  if (params === null || params.numParams <= 0 || maxlen === 0) {
    return;
  }
  str = BuildParamLogString(params, null, maxlen);
  if (str !== null && str.$m.i8[str.$o] !== 0 /* \x0 */) {
    ExplainPropertyText($("Query Parameters"), str, es);
  }
}

/**
 * report_triggers -
 *   report execution stats for a single relation's triggers
 */
export function report_triggers(rInfo: ResultRelInfo, show_relname: boolean, es: ExplainState): void {
  let nt: number = 0;
  if (rInfo.ri_TrigDesc === null || rInfo.ri_TrigInstrument === null) {
    return;
  }
  for (nt = 0; nt < rInfo.ri_TrigDesc.numtriggers; nt++) {
    const trig: Trigger = Trigger.at(rInfo.ri_TrigDesc.triggers, nt);
    const tginstr: TriggerInstrumentation = TriggerInstrumentation.at(rInfo.ri_TrigInstrument, nt);
    let relname: Ptr = null;
    let conname: Ptr = null;
    // We ignore triggers that were never invoked; they likely aren't
    // relevant to the current query type.
    if (tginstr.firings === 0n) {
      continue;
    }
    ExplainOpenGroup($("Trigger"), null, true, es);
    relname = rInfo.ri_RelationDesc.rd_rel.relname.data;
    if (trig.tgconstraint !== 0) {
      conname = get_constraint_name(trig.tgconstraint);
    }
    // In text format, we avoid printing both the trigger name and the
    // constraint name unless VERBOSE is specified.  In non-text formats
    // we just print everything.
    if (es.format === EXPLAIN_FORMAT_TEXT) {
      if (es.verbose || conname === null) {
        appendStringInfo(es.str, "Trigger %s", trig.tgname);
      } else {
        appendStringInfoString(es.str, $("Trigger"));
      }
      if (conname) {
        appendStringInfo(es.str, " for constraint %s", conname);
      }
      if (show_relname) {
        appendStringInfo(es.str, " on %s", relname);
      }
      if (es.timing) {
        appendStringInfo(es.str, ": time=%.3f calls=%ld\n", Number(pg_ticks_to_ns(tginstr.instr.total.ticks)) / 1000000, tginstr.firings);
      } else {
        appendStringInfo(es.str, ": calls=%ld\n", tginstr.firings);
      }
    } else {
      ExplainPropertyText($("Trigger Name"), trig.tgname, es);
      if (conname) {
        ExplainPropertyText($("Constraint Name"), conname, es);
      }
      ExplainPropertyText($("Relation"), relname, es);
      if (es.timing) {
        ExplainPropertyFloat($("Time"), $("ms"), Number(pg_ticks_to_ns(tginstr.instr.total.ticks)) / 1000000, 3, es);
      }
      ExplainPropertyInteger($("Calls"), null, tginstr.firings, es);
    }
    if (conname) {
      pfree(conname);
    }
    ExplainCloseGroup($("Trigger"), null, true, es);
  }
}

/** Compute elapsed time in seconds since given timestamp */
export function elapsed_time(starttime: instr_time): number {
  let endtime = new instr_time();
  endtime.$set(pg_get_ticks());
  endtime.ticks = BigInt.asIntN(64, endtime.ticks - starttime.ticks);
  return Number(pg_ticks_to_ns(endtime.ticks)) / 1000000000;
}

/**
 * ExplainPreScanNode -
 *   Prescan the planstate tree to identify which RTEs are referenced
 *
 * Adds the relid of each referenced RTE to *rels_used.  The result controls
 * which RTEs are assigned aliases by select_rtable_names_for_explain.
 * This ensures that we don't confusingly assign un-suffixed aliases to RTEs
 * that never appear in the EXPLAIN output (such as inheritance parents).
 */
export function ExplainPreScanNode(planstate: PlanState, rels_used: Arr<Bitmapset>): boolean {
  const plan: Plan = planstate.plan;
  switch ((plan as any as Node).type) {
    case T_SeqScan:
    case T_SampleScan:
    case T_IndexScan:
    case T_IndexOnlyScan:
    case T_BitmapHeapScan:
    case T_TidScan:
    case T_TidRangeScan:
    case T_SubqueryScan:
    case T_FunctionScan:
    case T_TableFuncScan:
    case T_ValuesScan:
    case T_CteScan:
    case T_NamedTuplestoreScan:
    case T_WorkTableScan:
      rels_used[0] = bms_add_member(rels_used[0], (plan as any as Scan).scanrelid | 0);
      break;
    case T_ForeignScan:
      rels_used[0] = bms_add_members(rels_used[0], (plan as any as ForeignScan).fs_base_relids);
      break;
    case T_CustomScan:
      rels_used[0] = bms_add_members(rels_used[0], (plan as any as CustomScan).custom_relids);
      break;
    case T_ModifyTable:
      rels_used[0] = bms_add_member(rels_used[0], (plan as any as ModifyTable).nominalRelation | 0);
      if ((plan as any as ModifyTable).exclRelRTI) {
        rels_used[0] = bms_add_member(rels_used[0], (plan as any as ModifyTable).exclRelRTI | 0);
      }
      // Ensure Vars used in RETURNING will have refnames
      if (plan.targetlist) {
        rels_used[0] = bms_add_member(rels_used[0], list_nth_cell((plan as any as ModifyTable).resultRelations, 0).int_value);
      }
      break;
    case T_Append:
      rels_used[0] = bms_add_members(rels_used[0], (plan as any as Append).apprelids);
      break;
    case T_MergeAppend:
      rels_used[0] = bms_add_members(rels_used[0], (plan as any as MergeAppend).apprelids);
      break;
    case T_Result:
      rels_used[0] = bms_add_members(rels_used[0], (plan as any as Result).relids);
      break;
    default:
      break;
  }
  return planstate_tree_walker_impl(planstate, ExplainPreScanNode as any, rels_used);
}

/**
 * plan_is_disabled
 *   Checks if the given plan node type was disabled during query planning.
 *   This is evident by the disabled_nodes field being higher than the sum of
 *   the disabled_nodes field from the plan's children.
 */
export function plan_is_disabled(plan: Plan): boolean {
  let child_disabled_nodes: number = 0;
  // The node is certainly not disabled if this is zero
  if (plan.disabled_nodes === 0) {
    return false;
  }
  child_disabled_nodes = 0;
  // Handle special nodes first.  Children of BitmapOrs and BitmapAnds can't
  // be disabled, so no need to handle those specifically.
  if ((plan as any as Node).type === T_Append) {
    let lc: ListCell = null;
    const aplan: Append = plan as any as Append;
    // Sum the Append childrens' disabled_nodes.  This purposefully
    // includes any run-time pruned children.  Ignoring those could give
    // us the incorrect number of disabled nodes.
    for (let lc__state = { l: aplan.appendplans, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const subplan: Plan = lc.ptr_value;
      child_disabled_nodes += subplan.disabled_nodes;
    }
  } else if ((plan as any as Node).type === T_MergeAppend) {
    let lc: ListCell = null;
    const maplan: MergeAppend = plan as any as MergeAppend;
    // Sum the MergeAppend childrens' disabled_nodes.  This purposefully
    // includes any run-time pruned children.  Ignoring those could give
    // us the incorrect number of disabled nodes.
    for (let lc__state = { l: maplan.mergeplans, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const subplan: Plan = lc.ptr_value;
      child_disabled_nodes += subplan.disabled_nodes;
    }
  } else if ((plan as any as Node).type === T_SubqueryScan) {
    child_disabled_nodes += (plan as any as SubqueryScan).subplan.disabled_nodes;
  } else if ((plan as any as Node).type === T_CustomScan) {
    let lc: ListCell = null;
    const cplan: CustomScan = plan as any as CustomScan;
    for (let lc__state = { l: cplan.custom_plans, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const subplan: Plan = lc.ptr_value;
      child_disabled_nodes += subplan.disabled_nodes;
    }
  } else {
    // Else, sum up disabled_nodes from the plan's inner and outer side.
    if (plan.lefttree) {
      child_disabled_nodes += plan.lefttree.disabled_nodes;
    }
    if (plan.righttree) {
      child_disabled_nodes += plan.righttree.disabled_nodes;
    }
  }
  // It's disabled if the plan's disabled_nodes is higher than the sum of
  // its child's plan disabled_nodes.
  if (plan.disabled_nodes > child_disabled_nodes) {
    return true;
  }
  return false;
}

/**
 * ExplainNode -
 *   Appends a description of a plan tree to es->str
 *
 * planstate points to the executor state node for the current plan node.
 * We need to work from a PlanState node, not just a Plan node, in order to
 * get at the instrumentation data (if any) as well as the list of subplans.
 *
 * ancestors is a list of parent Plan and SubPlan nodes, most-closely-nested
 * first.  These are needed in order to interpret PARAM_EXEC Params.
 *
 * relationship describes the relationship of this plan node to its parent
 * (eg, "Outer", "Inner"); it can be null at top level.  plan_name is an
 * optional name to be attached to the node.
 *
 * In text format, es->indent is controlled in this function since we only
 * want it to change at plan-node boundaries (but a few subroutines will
 * transiently increment it).  In non-text formats, es->indent corresponds
 * to the nesting depth of logical output groups, and therefore is controlled
 * by ExplainOpenGroup/ExplainCloseGroup.
 */
export function ExplainNode(planstate: PlanState, ancestors: List, relationship: Ptr, plan_name: Ptr, es: ExplainState): void {
  const plan: Plan = planstate.plan;
  let pname: Ptr = null; // node type name for text output
  let sname: Ptr = null; // node type name for non-text output
  let strategy: Ptr = null;
  let partialmode: Ptr = null;
  let operation: Ptr = null;
  let custom_name: Ptr = null;
  const save_workers_state: ExplainWorkersState = es.workers_state;
  const save_indent: number = es.indent;
  let haschildren: boolean = false;
  let isdisabled: boolean = false;
  // Prepare per-worker output buffers, if needed.  We'll append the data in
  // these to the main output string further down.
  if (planstate.worker_instrument !== null && es.analyze && !es.hide_workers) {
    es.workers_state = ExplainCreateWorkersState(planstate.worker_instrument.num_workers);
  } else {
    es.workers_state = null;
  }
  // Identify plan node type, and print generic details
  switch ((plan as any as Node).type) {
    case T_Result:
      pname = sname = $("Result");
      break;
    case T_ProjectSet:
      pname = sname = $("ProjectSet");
      break;
    case T_ModifyTable:
      sname = $("ModifyTable");
      switch ((plan as any as ModifyTable).operation) {
        case CMD_INSERT:
          pname = operation = $("Insert");
          break;
        case CMD_UPDATE:
          pname = operation = $("Update");
          break;
        case CMD_DELETE:
          pname = operation = $("Delete");
          break;
        case CMD_MERGE:
          pname = operation = $("Merge");
          break;
        default:
          pname = $("???");
          break;
      }
      break;
    case T_Append:
      pname = sname = $("Append");
      break;
    case T_MergeAppend:
      pname = sname = $("Merge Append");
      break;
    case T_RecursiveUnion:
      pname = sname = $("Recursive Union");
      break;
    case T_BitmapAnd:
      pname = sname = $("BitmapAnd");
      break;
    case T_BitmapOr:
      pname = sname = $("BitmapOr");
      break;
    case T_NestLoop:
      pname = sname = $("Nested Loop");
      break;
    case T_MergeJoin:
      pname = $("Merge"); // "Join" gets added by jointype switch
      sname = $("Merge Join");
      break;
    case T_HashJoin:
      pname = $("Hash"); // "Join" gets added by jointype switch
      sname = $("Hash Join");
      break;
    case T_SeqScan:
      pname = sname = $("Seq Scan");
      break;
    case T_SampleScan:
      pname = sname = $("Sample Scan");
      break;
    case T_Gather:
      pname = sname = $("Gather");
      break;
    case T_GatherMerge:
      pname = sname = $("Gather Merge");
      break;
    case T_IndexScan:
      pname = sname = $("Index Scan");
      break;
    case T_IndexOnlyScan:
      pname = sname = $("Index Only Scan");
      break;
    case T_BitmapIndexScan:
      pname = sname = $("Bitmap Index Scan");
      break;
    case T_BitmapHeapScan:
      pname = sname = $("Bitmap Heap Scan");
      break;
    case T_TidScan:
      pname = sname = $("Tid Scan");
      break;
    case T_TidRangeScan:
      pname = sname = $("Tid Range Scan");
      break;
    case T_SubqueryScan:
      pname = sname = $("Subquery Scan");
      break;
    case T_FunctionScan:
      pname = sname = $("Function Scan");
      break;
    case T_TableFuncScan:
      pname = sname = $("Table Function Scan");
      break;
    case T_ValuesScan:
      pname = sname = $("Values Scan");
      break;
    case T_CteScan:
      pname = sname = $("CTE Scan");
      break;
    case T_NamedTuplestoreScan:
      pname = sname = $("Named Tuplestore Scan");
      break;
    case T_WorkTableScan:
      pname = sname = $("WorkTable Scan");
      break;
    case T_ForeignScan:
      sname = $("Foreign Scan");
      switch ((plan as any as ForeignScan).operation) {
        case CMD_SELECT:
          pname = $("Foreign Scan");
          operation = $("Select");
          break;
        case CMD_INSERT:
          pname = $("Foreign Insert");
          operation = $("Insert");
          break;
        case CMD_UPDATE:
          pname = $("Foreign Update");
          operation = $("Update");
          break;
        case CMD_DELETE:
          pname = $("Foreign Delete");
          operation = $("Delete");
          break;
        default:
          pname = $("???");
          break;
      }
      break;
    case T_CustomScan:
      sname = $("Custom Scan");
      custom_name = (plan as any as CustomScan).methods.CustomName;
      if (custom_name) {
        pname = psprintf("Custom Scan (%s)", custom_name);
      } else {
        pname = sname;
      }
      break;
    case T_Material:
      pname = sname = $("Materialize");
      break;
    case T_Memoize:
      pname = sname = $("Memoize");
      break;
    case T_Sort:
      pname = sname = $("Sort");
      break;
    case T_IncrementalSort:
      pname = sname = $("Incremental Sort");
      break;
    case T_Group:
      pname = sname = $("Group");
      break;
    case T_Agg:
      {
        const agg: Agg = plan as any as Agg;
        sname = $("Aggregate");
        switch (agg.aggstrategy) {
          case AGG_PLAIN:
            pname = $("Aggregate");
            strategy = $("Plain");
            break;
          case AGG_SORTED:
            pname = $("GroupAggregate");
            strategy = $("Sorted");
            break;
          case AGG_HASHED:
            pname = $("HashAggregate");
            strategy = $("Hashed");
            break;
          case AGG_MIXED:
            pname = $("MixedAggregate");
            strategy = $("Mixed");
            break;
          default:
            pname = $("Aggregate ???");
            strategy = $("???");
            break;
        }
        if ((agg.aggsplit & 0x2) !== 0) {
          partialmode = $("Partial");
          pname = psprintf("%s %s", partialmode, pname);
        } else if ((agg.aggsplit & 0x1) !== 0) {
          partialmode = $("Finalize");
          pname = psprintf("%s %s", partialmode, pname);
        } else {
          partialmode = $("Simple");
        }
      }
      break;
    case T_WindowAgg:
      pname = sname = $("WindowAgg");
      break;
    case T_Unique:
      pname = sname = $("Unique");
      break;
    case T_SetOp:
      sname = $("SetOp");
      switch ((plan as any as SetOp).strategy) {
        case SETOP_SORTED:
          pname = $("SetOp");
          strategy = $("Sorted");
          break;
        case SETOP_HASHED:
          pname = $("HashSetOp");
          strategy = $("Hashed");
          break;
        default:
          pname = $("SetOp ???");
          strategy = $("???");
          break;
      }
      break;
    case T_LockRows:
      pname = sname = $("LockRows");
      break;
    case T_Limit:
      pname = sname = $("Limit");
      break;
    case T_Hash:
      pname = sname = $("Hash");
      break;
    default:
      pname = sname = $("???");
      break;
  }
  ExplainOpenGroup($("Plan"), relationship ? null : $("Plan"), true, es);
  if (es.format === EXPLAIN_FORMAT_TEXT) {
    if (plan_name) {
      ExplainIndentText(es);
      appendStringInfo(es.str, "%s\n", plan_name);
      es.indent++;
    }
    if (es.indent) {
      ExplainIndentText(es);
      appendStringInfoString(es.str, $("->  "));
      es.indent += 2;
    }
    if (plan.parallel_aware) {
      appendStringInfoString(es.str, $("Parallel "));
    }
    if (plan.async_capable) {
      appendStringInfoString(es.str, $("Async "));
    }
    appendStringInfoString(es.str, pname);
    es.indent++;
  } else {
    ExplainPropertyText($("Node Type"), sname, es);
    if (strategy) {
      ExplainPropertyText($("Strategy"), strategy, es);
    }
    if (partialmode) {
      ExplainPropertyText($("Partial Mode"), partialmode, es);
    }
    if (operation) {
      ExplainPropertyText($("Operation"), operation, es);
    }
    if (relationship) {
      ExplainPropertyText($("Parent Relationship"), relationship, es);
    }
    if (plan_name) {
      ExplainPropertyText($("Subplan Name"), plan_name, es);
    }
    if (custom_name) {
      ExplainPropertyText($("Custom Plan Provider"), custom_name, es);
    }
    ExplainPropertyBool($("Parallel Aware"), plan.parallel_aware, es);
    ExplainPropertyBool($("Async Capable"), plan.async_capable, es);
  }
  switch ((plan as any as Node).type) {
    case T_SeqScan:
    case T_SampleScan:
    case T_BitmapHeapScan:
    case T_TidScan:
    case T_TidRangeScan:
    case T_SubqueryScan:
    case T_FunctionScan:
    case T_TableFuncScan:
    case T_ValuesScan:
    case T_CteScan:
    case T_WorkTableScan:
      ExplainScanTarget(plan as any as Scan, es);
      break;
    case T_ForeignScan:
    case T_CustomScan:
      if ((plan as any as Scan).scanrelid > 0) {
        ExplainScanTarget(plan as any as Scan, es);
      }
      break;
    case T_IndexScan:
      {
        const indexscan: IndexScan = plan as any as IndexScan;
        ExplainIndexScanDetails(indexscan.indexid, indexscan.indexorderdir, es);
        ExplainScanTarget(indexscan, es);
      }
      break;
    case T_IndexOnlyScan:
      {
        const indexonlyscan: IndexOnlyScan = plan as any as IndexOnlyScan;
        ExplainIndexScanDetails(indexonlyscan.indexid, indexonlyscan.indexorderdir, es);
        ExplainScanTarget(indexonlyscan, es);
      }
      break;
    case T_BitmapIndexScan:
      {
        const bitmapindexscan: BitmapIndexScan = plan as any as BitmapIndexScan;
        const indexname: Ptr = explain_get_index_name(bitmapindexscan.indexid);
        if (es.format === EXPLAIN_FORMAT_TEXT) {
          appendStringInfo(es.str, " on %s", quote_identifier(indexname));
        } else {
          ExplainPropertyText($("Index Name"), indexname, es);
        }
      }
      break;
    case T_ModifyTable:
      ExplainModifyTarget(plan as any as ModifyTable, es);
      break;
    case T_NestLoop:
    case T_MergeJoin:
    case T_HashJoin:
      {
        let jointype: Ptr = null;
        switch ((plan as any as Join).jointype) {
          case JOIN_INNER:
            jointype = $("Inner");
            break;
          case JOIN_LEFT:
            jointype = $("Left");
            break;
          case JOIN_FULL:
            jointype = $("Full");
            break;
          case JOIN_RIGHT:
            jointype = $("Right");
            break;
          case JOIN_SEMI:
            jointype = $("Semi");
            break;
          case JOIN_ANTI:
            jointype = $("Anti");
            break;
          case JOIN_RIGHT_SEMI:
            jointype = $("Right Semi");
            break;
          case JOIN_RIGHT_ANTI:
            jointype = $("Right Anti");
            break;
          default:
            jointype = $("???");
            break;
        }
        if (es.format === EXPLAIN_FORMAT_TEXT) {
          // For historical reasons, the join type is interpolated
          // into the node type name...
          if ((plan as any as Join).jointype !== JOIN_INNER) {
            appendStringInfo(es.str, " %s Join", jointype);
          } else if ((plan as any as Node).type !== T_NestLoop) {
            appendStringInfoString(es.str, $(" Join"));
          }
        } else {
          ExplainPropertyText($("Join Type"), jointype, es);
        }
      }
      break;
    case T_SetOp:
      {
        let setopcmd: Ptr = null;
        switch ((plan as any as SetOp).cmd) {
          case SETOPCMD_INTERSECT:
            setopcmd = $("Intersect");
            break;
          case SETOPCMD_INTERSECT_ALL:
            setopcmd = $("Intersect All");
            break;
          case SETOPCMD_EXCEPT:
            setopcmd = $("Except");
            break;
          case SETOPCMD_EXCEPT_ALL:
            setopcmd = $("Except All");
            break;
          default:
            setopcmd = $("???");
            break;
        }
        if (es.format === EXPLAIN_FORMAT_TEXT) {
          appendStringInfo(es.str, " %s", setopcmd);
        } else {
          ExplainPropertyText($("Command"), setopcmd, es);
        }
      }
      break;
    default:
      break;
  }
  if (es.costs) {
    if (es.format === EXPLAIN_FORMAT_TEXT) {
      appendStringInfo(es.str, "  (cost=%.2f..%.2f rows=%.0f width=%d)", plan.startup_cost, plan.total_cost, plan.plan_rows, plan.plan_width);
    } else {
      ExplainPropertyFloat($("Startup Cost"), null, plan.startup_cost, 2, es);
      ExplainPropertyFloat($("Total Cost"), null, plan.total_cost, 2, es);
      ExplainPropertyFloat($("Plan Rows"), null, plan.plan_rows, 0, es);
      ExplainPropertyInteger($("Plan Width"), null, BigInt(plan.plan_width), es);
    }
  }
  // We have to forcibly clean up the instrumentation state because we
  // haven't done ExecutorEnd yet.  This is pretty grotty ...
  //
  // Note: contrib/auto_explain could cause instrumentation to be set up
  // even though we didn't ask for it here.  Be careful not to print any
  // instrumentation results the user didn't ask for.  But we do the
  // InstrEndLoop call anyway, if possible, to reduce the number of cases
  // auto_explain has to contend with.
  if (planstate.instrument) {
    InstrEndLoop(planstate.instrument);
  }
  if (es.analyze && planstate.instrument !== null && planstate.instrument.nloops > 0) {
    const instr: NodeInstrumentation = planstate.instrument;
    const nloops: number = instr.nloops;
    const startup_ms: number = Number(pg_ticks_to_ns(instr.startup.ticks)) / 1000000 / nloops;
    const total_ms: number = Number(pg_ticks_to_ns(instr.total.ticks)) / 1000000 / nloops;
    const rows: number = instr.ntuples / nloops;
    if (es.format === EXPLAIN_FORMAT_TEXT) {
      appendStringInfoString(es.str, $(" (actual "));
      if (es.timing) {
        appendStringInfo(es.str, "time=%.3f..%.3f ", startup_ms, total_ms);
      }
      appendStringInfo(es.str, "rows=%.2f loops=%.0f)", rows, nloops);
    } else {
      if (es.timing) {
        ExplainPropertyFloat($("Actual Startup Time"), $("ms"), startup_ms, 3, es);
        ExplainPropertyFloat($("Actual Total Time"), $("ms"), total_ms, 3, es);
      }
      ExplainPropertyFloat($("Actual Rows"), null, rows, 2, es);
      ExplainPropertyFloat($("Actual Loops"), null, nloops, 0, es);
    }
  } else if (es.analyze) {
    if (es.format === EXPLAIN_FORMAT_TEXT) {
      appendStringInfoString(es.str, $(" (never executed)"));
    } else {
      if (es.timing) {
        ExplainPropertyFloat($("Actual Startup Time"), $("ms"), 0, 3, es);
        ExplainPropertyFloat($("Actual Total Time"), $("ms"), 0, 3, es);
      }
      ExplainPropertyFloat($("Actual Rows"), null, 0, 0, es);
      ExplainPropertyFloat($("Actual Loops"), null, 0, 0, es);
    }
  }
  // in text format, first line ends here
  if (es.format === EXPLAIN_FORMAT_TEXT) {
    appendStringInfoChar(es.str, 10 /* \xa */);
  }
  isdisabled = plan_is_disabled(plan);
  if (es.format !== EXPLAIN_FORMAT_TEXT || isdisabled) {
    ExplainPropertyBool($("Disabled"), isdisabled, es);
  }
  // prepare per-worker general execution details
  if (es.workers_state !== null && es.verbose) {
    const w: WorkerNodeInstrumentation = planstate.worker_instrument;
    for (let n: number = 0; n < w.num_workers; n++) {
      const instrument: NodeInstrumentation = NodeInstrumentation.at(w.instrument, n);
      const nloops: number = instrument.nloops;
      let startup_ms: number = 0;
      let total_ms: number = 0;
      let rows: number = 0;
      if (nloops <= 0) {
        continue;
      }
      startup_ms = Number(pg_ticks_to_ns(instrument.startup.ticks)) / 1000000 / nloops;
      total_ms = Number(pg_ticks_to_ns(instrument.total.ticks)) / 1000000 / nloops;
      rows = instrument.ntuples / nloops;
      ExplainOpenWorker(n, es);
      if (es.format === EXPLAIN_FORMAT_TEXT) {
        ExplainIndentText(es);
        appendStringInfoString(es.str, $("actual "));
        if (es.timing) {
          appendStringInfo(es.str, "time=%.3f..%.3f ", startup_ms, total_ms);
        }
        appendStringInfo(es.str, "rows=%.2f loops=%.0f\n", rows, nloops);
      } else {
        if (es.timing) {
          ExplainPropertyFloat($("Actual Startup Time"), $("ms"), startup_ms, 3, es);
          ExplainPropertyFloat($("Actual Total Time"), $("ms"), total_ms, 3, es);
        }
        ExplainPropertyFloat($("Actual Rows"), null, rows, 2, es);
        ExplainPropertyFloat($("Actual Loops"), null, nloops, 0, es);
      }
      ExplainCloseWorker(n, es);
    }
  }
  // target list
  if (es.verbose) {
    show_plan_tlist(planstate, ancestors, es);
  }
  // unique join
  switch ((plan as any as Node).type) {
    case T_NestLoop:
    case T_MergeJoin:
    case T_HashJoin:
      // try not to be too chatty about this in text mode
      if (es.format !== EXPLAIN_FORMAT_TEXT || es.verbose && (plan as any as Join).inner_unique) {
        ExplainPropertyBool($("Inner Unique"), (plan as any as Join).inner_unique, es);
      }
      break;
    default:
      break;
  }
  // quals, sort keys, etc
  switch ((plan as any as Node).type) {
    case T_IndexScan:
      show_scan_qual((plan as any as IndexScan).indexqualorig, $("Index Cond"), planstate, ancestors, es);
      if ((plan as any as IndexScan).indexqualorig) {
        show_instrumentation_count($("Rows Removed by Index Recheck"), 2, planstate, es);
      }
      show_scan_qual((plan as any as IndexScan).indexorderbyorig, $("Order By"), planstate, ancestors, es);
      show_scan_qual(plan.qual, $("Filter"), planstate, ancestors, es);
      if (plan.qual) {
        show_instrumentation_count($("Rows Removed by Filter"), 1, planstate, es);
      }
      show_indexsearches_info(planstate, es);
      break;
    case T_IndexOnlyScan:
      show_scan_qual((plan as any as IndexOnlyScan).indexqual, $("Index Cond"), planstate, ancestors, es);
      if ((plan as any as IndexOnlyScan).recheckqual) {
        show_instrumentation_count($("Rows Removed by Index Recheck"), 2, planstate, es);
      }
      show_scan_qual((plan as any as IndexOnlyScan).indexorderby, $("Order By"), planstate, ancestors, es);
      show_scan_qual(plan.qual, $("Filter"), planstate, ancestors, es);
      if (plan.qual) {
        show_instrumentation_count($("Rows Removed by Filter"), 1, planstate, es);
      }
      if (es.analyze) {
        ExplainPropertyFloat($("Heap Fetches"), null, planstate.instrument.ntuples2, 0, es);
      }
      show_indexsearches_info(planstate, es);
      break;
    case T_BitmapIndexScan:
      show_scan_qual((plan as any as BitmapIndexScan).indexqualorig, $("Index Cond"), planstate, ancestors, es);
      show_indexsearches_info(planstate, es);
      break;
    case T_BitmapHeapScan:
      show_scan_qual((plan as any as BitmapHeapScan).bitmapqualorig, $("Recheck Cond"), planstate, ancestors, es);
      if ((plan as any as BitmapHeapScan).bitmapqualorig) {
        show_instrumentation_count($("Rows Removed by Index Recheck"), 2, planstate, es);
      }
      show_scan_qual(plan.qual, $("Filter"), planstate, ancestors, es);
      if (plan.qual) {
        show_instrumentation_count($("Rows Removed by Filter"), 1, planstate, es);
      }
      show_tidbitmap_info(planstate as any as BitmapHeapScanState, es);
      show_scan_io_usage(planstate as any as ScanState, es);
      break;
    case T_SampleScan:
      show_tablesample((plan as any as SampleScan).tablesample, planstate, ancestors, es);
      // fall through to print additional fields the same as SeqScan
    case T_SeqScan:
    case T_ValuesScan:
    case T_CteScan:
    case T_NamedTuplestoreScan:
    case T_WorkTableScan:
    case T_SubqueryScan:
      show_scan_qual(plan.qual, $("Filter"), planstate, ancestors, es);
      if (plan.qual) {
        show_instrumentation_count($("Rows Removed by Filter"), 1, planstate, es);
      }
      if ((plan as any as Node).type === T_CteScan) {
        show_ctescan_info(planstate as any as CteScanState, es);
      }
      show_scan_io_usage(planstate as any as ScanState, es);
      break;
    case T_Gather:
      {
        const gather: Gather = plan as any as Gather;
        show_scan_qual(plan.qual, $("Filter"), planstate, ancestors, es);
        if (plan.qual) {
          show_instrumentation_count($("Rows Removed by Filter"), 1, planstate, es);
        }
        ExplainPropertyInteger($("Workers Planned"), null, BigInt(gather.num_workers), es);
        if (es.analyze) {
          let nworkers: number = 0;
          nworkers = (planstate as any as GatherState).nworkers_launched;
          ExplainPropertyInteger($("Workers Launched"), null, BigInt(nworkers), es);
        }
        if (gather.single_copy || es.format !== EXPLAIN_FORMAT_TEXT) {
          ExplainPropertyBool($("Single Copy"), gather.single_copy, es);
        }
      }
      break;
    case T_GatherMerge:
      {
        const gm: GatherMerge = plan as any as GatherMerge;
        show_scan_qual(plan.qual, $("Filter"), planstate, ancestors, es);
        if (plan.qual) {
          show_instrumentation_count($("Rows Removed by Filter"), 1, planstate, es);
        }
        ExplainPropertyInteger($("Workers Planned"), null, BigInt(gm.num_workers), es);
        if (es.analyze) {
          let nworkers: number = 0;
          nworkers = (planstate as any as GatherMergeState).nworkers_launched;
          ExplainPropertyInteger($("Workers Launched"), null, BigInt(nworkers), es);
        }
      }
      break;
    case T_FunctionScan:
      if (es.verbose) {
        let fexprs: List = null;
        let lc: ListCell = null;
        for (let lc__state = { l: (plan as any as FunctionScan).functions, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const rtfunc: RangeTblFunction = lc.ptr_value;
          fexprs = lappend(fexprs, rtfunc.funcexpr);
        }
        // We rely on show_expression to insert commas as needed
        show_expression(fexprs as any as Node, $("Function Call"), planstate, ancestors, es.verbose, es);
      }
      show_scan_qual(plan.qual, $("Filter"), planstate, ancestors, es);
      if (plan.qual) {
        show_instrumentation_count($("Rows Removed by Filter"), 1, planstate, es);
      }
      break;
    case T_TableFuncScan:
      if (es.verbose) {
        const tablefunc: TableFunc = (plan as any as TableFuncScan).tablefunc;
        show_expression(tablefunc as any as Node, $("Table Function Call"), planstate, ancestors, es.verbose, es);
      }
      show_scan_qual(plan.qual, $("Filter"), planstate, ancestors, es);
      if (plan.qual) {
        show_instrumentation_count($("Rows Removed by Filter"), 1, planstate, es);
      }
      show_table_func_scan_info(planstate as any as TableFuncScanState, es);
      break;
    case T_TidScan:
      {
        // The tidquals list has OR semantics, so be sure to show it
        // as an OR condition.
        let tidquals: List = (plan as any as TidScan).tidquals;
        if (list_length(tidquals) > 1) {
          tidquals = list_make1_impl(T_List, list_make_ptr_cell(make_orclause(tidquals)));
        }
        show_scan_qual(tidquals, $("TID Cond"), planstate, ancestors, es);
        show_scan_qual(plan.qual, $("Filter"), planstate, ancestors, es);
        if (plan.qual) {
          show_instrumentation_count($("Rows Removed by Filter"), 1, planstate, es);
        }
      }
      break;
    case T_TidRangeScan:
      {
        // The tidrangequals list has AND semantics, so be sure to
        // show it as an AND condition.
        let tidquals: List = (plan as any as TidRangeScan).tidrangequals;
        if (list_length(tidquals) > 1) {
          tidquals = list_make1_impl(T_List, list_make_ptr_cell(make_andclause(tidquals)));
        }
        show_scan_qual(tidquals, $("TID Cond"), planstate, ancestors, es);
        show_scan_qual(plan.qual, $("Filter"), planstate, ancestors, es);
        if (plan.qual) {
          show_instrumentation_count($("Rows Removed by Filter"), 1, planstate, es);
        }
        show_scan_io_usage(planstate as any as ScanState, es);
      }
      break;
    case T_ForeignScan:
      show_scan_qual(plan.qual, $("Filter"), planstate, ancestors, es);
      if (plan.qual) {
        show_instrumentation_count($("Rows Removed by Filter"), 1, planstate, es);
      }
      show_foreignscan_info(planstate as any as ForeignScanState, es);
      break;
    case T_CustomScan:
      {
        const css: CustomScanState = planstate as any as CustomScanState;
        show_scan_qual(plan.qual, $("Filter"), planstate, ancestors, es);
        if (plan.qual) {
          show_instrumentation_count($("Rows Removed by Filter"), 1, planstate, es);
        }
        if (css.methods.ExplainCustomScan) {
          css.methods.ExplainCustomScan(css, ancestors, es);
        }
      }
      break;
    case T_NestLoop:
      show_upper_qual((plan as any as NestLoop).joinqual, $("Join Filter"), planstate, ancestors, es);
      if ((plan as any as NestLoop).joinqual) {
        show_instrumentation_count($("Rows Removed by Join Filter"), 1, planstate, es);
      }
      show_upper_qual(plan.qual, $("Filter"), planstate, ancestors, es);
      if (plan.qual) {
        show_instrumentation_count($("Rows Removed by Filter"), 2, planstate, es);
      }
      break;
    case T_MergeJoin:
      show_upper_qual((plan as any as MergeJoin).mergeclauses, $("Merge Cond"), planstate, ancestors, es);
      show_upper_qual((plan as any as MergeJoin).joinqual, $("Join Filter"), planstate, ancestors, es);
      if ((plan as any as MergeJoin).joinqual) {
        show_instrumentation_count($("Rows Removed by Join Filter"), 1, planstate, es);
      }
      show_upper_qual(plan.qual, $("Filter"), planstate, ancestors, es);
      if (plan.qual) {
        show_instrumentation_count($("Rows Removed by Filter"), 2, planstate, es);
      }
      break;
    case T_HashJoin:
      show_upper_qual((plan as any as HashJoin).hashclauses, $("Hash Cond"), planstate, ancestors, es);
      show_upper_qual((plan as any as HashJoin).joinqual, $("Join Filter"), planstate, ancestors, es);
      if ((plan as any as HashJoin).joinqual) {
        show_instrumentation_count($("Rows Removed by Join Filter"), 1, planstate, es);
      }
      show_upper_qual(plan.qual, $("Filter"), planstate, ancestors, es);
      if (plan.qual) {
        show_instrumentation_count($("Rows Removed by Filter"), 2, planstate, es);
      }
      break;
    case T_Agg:
      show_agg_keys(planstate as any as AggState, ancestors, es);
      show_upper_qual(plan.qual, $("Filter"), planstate, ancestors, es);
      show_hashagg_info(planstate as any as AggState, es);
      if (plan.qual) {
        show_instrumentation_count($("Rows Removed by Filter"), 1, planstate, es);
      }
      break;
    case T_WindowAgg:
      show_window_def(planstate as any as WindowAggState, ancestors, es);
      show_upper_qual((plan as any as WindowAgg).runConditionOrig, $("Run Condition"), planstate, ancestors, es);
      show_upper_qual(plan.qual, $("Filter"), planstate, ancestors, es);
      if (plan.qual) {
        show_instrumentation_count($("Rows Removed by Filter"), 1, planstate, es);
      }
      show_windowagg_info(planstate as any as WindowAggState, es);
      break;
    case T_Group:
      show_group_keys(planstate as any as GroupState, ancestors, es);
      show_upper_qual(plan.qual, $("Filter"), planstate, ancestors, es);
      if (plan.qual) {
        show_instrumentation_count($("Rows Removed by Filter"), 1, planstate, es);
      }
      break;
    case T_Sort:
      show_sort_keys(planstate as any as SortState, ancestors, es);
      show_sort_info(planstate as any as SortState, es);
      break;
    case T_IncrementalSort:
      show_incremental_sort_keys(planstate as any as IncrementalSortState, ancestors, es);
      show_incremental_sort_info(planstate as any as IncrementalSortState, es);
      break;
    case T_MergeAppend:
      show_merge_append_keys(planstate as any as MergeAppendState, ancestors, es);
      break;
    case T_Result:
      show_result_replacement_info(plan as any as Result, es);
      show_upper_qual((plan as any as Result).resconstantqual as any as List, $("One-Time Filter"), planstate, ancestors, es);
      show_upper_qual(plan.qual, $("Filter"), planstate, ancestors, es);
      if (plan.qual) {
        show_instrumentation_count($("Rows Removed by Filter"), 1, planstate, es);
      }
      break;
    case T_ModifyTable:
      show_modifytable_info(planstate as any as ModifyTableState, ancestors, es);
      break;
    case T_Hash:
      show_hash_info(planstate as any as HashState, es);
      break;
    case T_Material:
      show_material_info(planstate as any as MaterialState, es);
      break;
    case T_Memoize:
      show_memoize_info(planstate as any as MemoizeState, ancestors, es);
      break;
    case T_RecursiveUnion:
      show_recursive_union_info(planstate as any as RecursiveUnionState, es);
      break;
    default:
      break;
  }
  // Prepare per-worker JIT instrumentation.  As with the overall JIT
  // summary, this is printed only if printing costs is enabled.
  if (es.workers_state !== null && es.costs && es.verbose) {
    const w: SharedJitInstrumentation = planstate.worker_jit_instrument;
    if (w) {
      for (let n: number = 0; n < w.num_workers; n++) {
        ExplainOpenWorker(n, es);
        ExplainPrintJIT(es, planstate.state.es_jit_flags, JitInstrumentation.at(w.jit_instr, n));
        ExplainCloseWorker(n, es);
      }
    }
  }
  // Show buffer/WAL usage
  if (es.buffers && planstate.instrument !== null) {
    show_buffer_usage(es, planstate.instrument.bufusage);
  }
  if (es.wal && planstate.instrument !== null) {
    show_wal_usage(es, planstate.instrument.walusage);
  }
  // Prepare per-worker buffer/WAL usage
  if (es.workers_state !== null && (es.buffers || es.wal) && es.verbose) {
    const w: WorkerNodeInstrumentation = planstate.worker_instrument;
    for (let n: number = 0; n < w.num_workers; n++) {
      const instrument: NodeInstrumentation = NodeInstrumentation.at(w.instrument, n);
      const nloops: number = instrument.nloops;
      if (nloops <= 0) {
        continue;
      }
      ExplainOpenWorker(n, es);
      if (es.buffers) {
        show_buffer_usage(es, instrument.bufusage);
      }
      if (es.wal) {
        show_wal_usage(es, instrument.walusage);
      }
      ExplainCloseWorker(n, es);
    }
  }
  // Show per-worker details for this plan node, then pop that stack
  if (es.workers_state) {
    ExplainFlushWorkersState(es);
  }
  es.workers_state = save_workers_state;
  // Allow plugins to print additional information
  if (explain_per_node_hook) {
    explain_per_node_hook(planstate, ancestors, relationship, plan_name, es);
  }
  // If partition pruning was done during executor initialization, the
  // number of child plans we'll display below will be less than the number
  // of subplans that was specified in the plan.  To make this a bit less
  // mysterious, emit an indication that this happened.  Note that this
  // field is emitted now because we want it to be a property of the parent
  // node; it *cannot* be emitted within the Plans sub-node we'll open next.
  switch ((plan as any as Node).type) {
    case T_Append:
      ExplainMissingMembers((planstate as any as AppendState).as_nplans, list_length((plan as any as Append).appendplans), es);
      break;
    case T_MergeAppend:
      ExplainMissingMembers((planstate as any as MergeAppendState).ms_nplans, list_length((plan as any as MergeAppend).mergeplans), es);
      break;
    default:
      break;
  }
  // Get ready to display the child plans
  haschildren = planstate.initPlan !== null || planstate.lefttree !== null || planstate.righttree !== null || (plan as any as Node).type === T_Append || (plan as any as Node).type === T_MergeAppend || (plan as any as Node).type === T_BitmapAnd || (plan as any as Node).type === T_BitmapOr || (plan as any as Node).type === T_SubqueryScan || (planstate as any as Node).type === T_CustomScanState && (planstate as any as CustomScanState).custom_ps !== null || planstate.subPlan !== null;
  if (haschildren) {
    ExplainOpenGroup($("Plans"), $("Plans"), false, es);
    // Pass current Plan as head of ancestors list for children
    ancestors = lcons(plan, ancestors);
  }
  // initPlan-s
  if (planstate.initPlan) {
    ExplainSubPlans(planstate.initPlan, ancestors, $("InitPlan"), es);
  }
  // lefttree
  if (planstate.lefttree) {
    ExplainNode(planstate.lefttree, ancestors, $("Outer"), null, es);
  }
  // righttree
  if (planstate.righttree) {
    ExplainNode(planstate.righttree, ancestors, $("Inner"), null, es);
  }
  // special child plans
  switch ((plan as any as Node).type) {
    case T_Append:
      ExplainMemberNodes((planstate as any as AppendState).appendplans, (planstate as any as AppendState).as_nplans, ancestors, es);
      break;
    case T_MergeAppend:
      ExplainMemberNodes((planstate as any as MergeAppendState).mergeplans, (planstate as any as MergeAppendState).ms_nplans, ancestors, es);
      break;
    case T_BitmapAnd:
      ExplainMemberNodes((planstate as any as BitmapAndState).bitmapplans, (planstate as any as BitmapAndState).nplans, ancestors, es);
      break;
    case T_BitmapOr:
      ExplainMemberNodes((planstate as any as BitmapOrState).bitmapplans, (planstate as any as BitmapOrState).nplans, ancestors, es);
      break;
    case T_SubqueryScan:
      ExplainNode((planstate as any as SubqueryScanState).subplan, ancestors, $("Subquery"), null, es);
      break;
    case T_CustomScan:
      ExplainCustomChildren(planstate as any as CustomScanState, ancestors, es);
      break;
    default:
      break;
  }
  // subPlan-s
  if (planstate.subPlan) {
    ExplainSubPlans(planstate.subPlan, ancestors, $("SubPlan"), es);
  }
  // end of child plans
  if (haschildren) {
    ancestors = list_delete_first(ancestors);
    ExplainCloseGroup($("Plans"), $("Plans"), false, es);
  }
  // in text format, undo whatever indentation we added
  if (es.format === EXPLAIN_FORMAT_TEXT) {
    es.indent = save_indent;
  }
  ExplainCloseGroup($("Plan"), relationship ? null : $("Plan"), true, es);
}

/** Show the targetlist of a plan node */
export function show_plan_tlist(planstate: PlanState, ancestors: List, es: ExplainState): void {
  const plan: Plan = planstate.plan;
  let context: List = null;
  let result: List = null;
  let useprefix: boolean = false;
  let lc: ListCell = null;
  // No work if empty tlist (this occurs eg in bitmap indexscans)
  if (plan.targetlist === null) {
    return;
  }
  // The tlist of an Append isn't real helpful, so suppress it
  if ((plan as any as Node).type === T_Append) {
    return;
  }
  // Likewise for MergeAppend and RecursiveUnion
  if ((plan as any as Node).type === T_MergeAppend) {
    return;
  }
  if ((plan as any as Node).type === T_RecursiveUnion) {
    return;
  }
  // Likewise for ForeignScan that executes a direct INSERT/UPDATE/DELETE
  //
  // Note: the tlist for a ForeignScan that executes a direct INSERT/UPDATE
  // might contain subplan output expressions that are confusing in this
  // context.  The tlist for a ForeignScan that executes a direct UPDATE/
  // DELETE always contains "junk" target columns to identify the exact row
  // to update or delete, which would be confusing in this context.  So, we
  // suppress it in all the cases.
  if ((plan as any as Node).type === T_ForeignScan && (plan as any as ForeignScan).operation !== CMD_SELECT) {
    return;
  }
  // Set up deparsing context
  context = set_deparse_context_plan(es.deparse_cxt, plan, ancestors);
  useprefix = es.rtable_size > 1;
  // Deparse each result column (we now include resjunk ones)
  for (let lc__state = { l: plan.targetlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const tle: TargetEntry = lc.ptr_value;
    result = lappend(result, deparse_expression(tle.expr as any as Node, context, useprefix, false));
  }
  // Print results
  ExplainPropertyList($("Output"), result, es);
}

/** Show a generic expression */
export function show_expression(node: Node, qlabel: Ptr, planstate: PlanState, ancestors: List, useprefix: boolean, es: ExplainState): void {
  let context: List = null;
  let exprstr: Ptr = null;
  // Set up deparsing context
  context = set_deparse_context_plan(es.deparse_cxt, planstate.plan, ancestors);
  // Deparse the expression
  exprstr = deparse_expression(node, context, useprefix, false);
  // And add to es->str
  ExplainPropertyText(qlabel, exprstr, es);
}

/** Show a qualifier expression (which is a List with implicit AND semantics) */
export function show_qual(qual: List, qlabel: Ptr, planstate: PlanState, ancestors: List, useprefix: boolean, es: ExplainState): void {
  let node: Node = null;
  // No work if empty qual
  if (qual === null) {
    return;
  }
  // Convert AND list to explicit AND
  node = make_ands_explicit(qual) as any as Node;
  // And show it
  show_expression(node, qlabel, planstate, ancestors, useprefix, es);
}

/** Show a qualifier expression for a scan plan node */
export function show_scan_qual(qual: List, qlabel: Ptr, planstate: PlanState, ancestors: List, es: ExplainState): void {
  let useprefix: boolean = false;
  useprefix = (planstate.plan as any as Node).type === T_SubqueryScan || es.verbose;
  show_qual(qual, qlabel, planstate, ancestors, useprefix, es);
}

/** Show a qualifier expression for an upper-level plan node */
export function show_upper_qual(qual: List, qlabel: Ptr, planstate: PlanState, ancestors: List, es: ExplainState): void {
  let useprefix: boolean = false;
  useprefix = es.rtable_size > 1 || es.verbose;
  show_qual(qual, qlabel, planstate, ancestors, useprefix, es);
}

/** Show the sort keys for a Sort node. */
export function show_sort_keys(sortstate: SortState, ancestors: List, es: ExplainState): void {
  const plan: Sort = sortstate.plan as any as Sort;
  show_sort_group_keys(sortstate, $("Sort Key"), plan.numCols, 0, plan.sortColIdx, plan.sortOperators, plan.collations, plan.nullsFirst, ancestors, es);
}

/** Show the sort keys for an IncrementalSort node. */
export function show_incremental_sort_keys(incrsortstate: IncrementalSortState, ancestors: List, es: ExplainState): void {
  const plan: IncrementalSort = incrsortstate.plan as any as IncrementalSort;
  show_sort_group_keys(incrsortstate, $("Sort Key"), plan.numCols, plan.nPresortedCols, plan.sortColIdx, plan.sortOperators, plan.collations, plan.nullsFirst, ancestors, es);
}

/** Likewise, for a MergeAppend node. */
export function show_merge_append_keys(mstate: MergeAppendState, ancestors: List, es: ExplainState): void {
  const plan: MergeAppend = mstate.plan as any as MergeAppend;
  show_sort_group_keys(mstate, $("Sort Key"), plan.numCols, 0, plan.sortColIdx, plan.sortOperators, plan.collations, plan.nullsFirst, ancestors, es);
}

/** Show the grouping keys for an Agg node. */
export function show_agg_keys(astate: AggState, ancestors: List, es: ExplainState): void {
  const plan: Agg = astate.plan as any as Agg;
  if (plan.numCols > 0 || plan.groupingSets !== null) {
    // The key columns refer to the tlist of the child plan
    ancestors = lcons(plan, ancestors);
    if (plan.groupingSets) {
      show_grouping_sets(astate.lefttree, plan, ancestors, es);
    } else {
      show_sort_group_keys(astate.lefttree, $("Group Key"), plan.numCols, 0, plan.grpColIdx, null, null, null, ancestors, es);
    }
    ancestors = list_delete_first(ancestors);
  }
}

export function show_grouping_sets(planstate: PlanState, agg: Agg, ancestors: List, es: ExplainState): void {
  let context: List = null;
  let useprefix: boolean = false;
  let lc: ListCell = null;
  // Set up deparsing context
  context = set_deparse_context_plan(es.deparse_cxt, planstate.plan, ancestors);
  useprefix = es.rtable_size > 1 || es.verbose;
  ExplainOpenGroup($("Grouping Sets"), $("Grouping Sets"), false, es);
  show_grouping_set_keys(planstate, agg, null, context, useprefix, ancestors, es);
  for (let lc__state = { l: agg.chain, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const aggnode: Agg = lc.ptr_value;
    const sortnode: Sort = aggnode.lefttree as any as Sort;
    show_grouping_set_keys(planstate, aggnode, sortnode, context, useprefix, ancestors, es);
  }
  ExplainCloseGroup($("Grouping Sets"), $("Grouping Sets"), false, es);
}

export function show_grouping_set_keys(planstate: PlanState, aggnode: Agg, sortnode: Sort, context: List, useprefix: boolean, ancestors: List, es: ExplainState): void {
  const plan: Plan = planstate.plan;
  let exprstr: Ptr = null;
  let lc: ListCell = null;
  const gsets: List = aggnode.groupingSets;
  const keycols: Arr<AttrNumber> = aggnode.grpColIdx;
  let keyname: Ptr = null;
  let keysetname: Ptr = null;
  if (aggnode.aggstrategy === AGG_HASHED || aggnode.aggstrategy === AGG_MIXED) {
    keyname = $("Hash Key");
    keysetname = $("Hash Keys");
  } else {
    keyname = $("Group Key");
    keysetname = $("Group Keys");
  }
  ExplainOpenGroup($("Grouping Set"), null, true, es);
  if (sortnode) {
    show_sort_group_keys(planstate, $("Sort Key"), sortnode.numCols, 0, sortnode.sortColIdx, sortnode.sortOperators, sortnode.collations, sortnode.nullsFirst, ancestors, es);
    if (es.format === EXPLAIN_FORMAT_TEXT) {
      es.indent++;
    }
  }
  ExplainOpenGroup(keysetname, keysetname, false, es);
  for (let lc__state = { l: gsets, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let result: List = null;
    let lc2: ListCell = null;
    for (let lc2__state = { l: lc.ptr_value, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const i: Index = lc2.int_value >>> 0;
      const keyresno: AttrNumber = keycols[i];
      const target: TargetEntry = get_tle_by_resno(plan.targetlist, keyresno);
      if (target === null) {
        throw elog(21, $c, 2739, 'show_grouping_set_keys')("no tlist entry for key %d", keyresno);
      }
      // Deparse the expression, showing any top-level cast
      exprstr = deparse_expression(target.expr as any as Node, context, useprefix, true);
      result = lappend(result, exprstr);
    }
    if (result === null && es.format === EXPLAIN_FORMAT_TEXT) {
      ExplainPropertyText(keyname, $("()"), es);
    } else {
      ExplainPropertyListNested(keyname, result, es);
    }
  }
  ExplainCloseGroup(keysetname, keysetname, false, es);
  if (sortnode !== null && es.format === EXPLAIN_FORMAT_TEXT) {
    es.indent--;
  }
  ExplainCloseGroup($("Grouping Set"), null, true, es);
}

/** Show the grouping keys for a Group node. */
export function show_group_keys(gstate: GroupState, ancestors: List, es: ExplainState): void {
  const plan: Group = gstate.plan as any as Group;
  // The key columns refer to the tlist of the child plan
  ancestors = lcons(plan, ancestors);
  show_sort_group_keys(gstate.lefttree, $("Group Key"), plan.numCols, 0, plan.grpColIdx, null, null, null, ancestors, es);
  ancestors = list_delete_first(ancestors);
}

/**
 * Common code to show sort/group keys, which are represented in plan nodes
 * as arrays of targetlist indexes.  If it's a sort key rather than a group
 * key, also pass sort operators/collations/nullsFirst arrays.
 */
export function show_sort_group_keys(planstate: PlanState, qlabel: Ptr, nkeys: number, nPresortedKeys: number, keycols: Arr<AttrNumber>, sortOperators: Arr<Oid>, collations: Arr<Oid>, nullsFirst: Arr<boolean>, ancestors: List, es: ExplainState): void {
  const plan: Plan = planstate.plan;
  let context: List = null;
  let result: List = null;
  let resultPresorted: List = null;
  let useprefix: boolean = false;
  let keyno: number = 0;
  if (nkeys <= 0) {
    return;
  }
  const sortkeybuf = new StringInfoData();
  initStringInfo(sortkeybuf);
  // Set up deparsing context
  context = set_deparse_context_plan(es.deparse_cxt, plan, ancestors);
  useprefix = es.rtable_size > 1 || es.verbose;
  for (keyno = 0; keyno < nkeys; keyno++) {
    // find key expression in tlist
    const keyresno: AttrNumber = keycols[keyno];
    const target: TargetEntry = get_tle_by_resno(plan.targetlist, keyresno);
    let exprstr: Ptr = null;
    if (target === null) {
      throw elog(21, $c, 2818, 'show_sort_group_keys')("no tlist entry for key %d", keyresno);
    }
    // Deparse the expression, showing any top-level cast
    exprstr = deparse_expression(target.expr as any as Node, context, useprefix, true);
    resetStringInfo(sortkeybuf);
    appendStringInfoString(sortkeybuf, exprstr);
    // Append sort order information, if relevant
    if (sortOperators !== null) {
      show_sortorder_options(sortkeybuf, target.expr as any as Node, sortOperators[keyno], collations[keyno], nullsFirst[keyno]);
    }
    // Emit one property-list item per sort key
    result = lappend(result, pstrdup(sortkeybuf.data));
    if (keyno < nPresortedKeys) {
      resultPresorted = lappend(resultPresorted, exprstr);
    }
  }
  ExplainPropertyList(qlabel, result, es);
  if (nPresortedKeys > 0) {
    ExplainPropertyList($("Presorted Key"), resultPresorted, es);
  }
}

/**
 * Append nondefault characteristics of the sort ordering of a column to buf
 * (collation, direction, NULLS FIRST/LAST)
 */
export function show_sortorder_options(buf: StringInfoData, sortexpr: Node, sortOperator: Oid, collation: Oid, nullsFirst: boolean): void {
  const sortcoltype: Oid = exprType(sortexpr);
  const reverse = [false];
  let typentry: TypeCacheEntry = null;
  typentry = lookup_type_cache(sortcoltype, TYPECACHE_LT_OPR | TYPECACHE_GT_OPR);
  // Print COLLATE if it's not default for the column's type.  There are
  // some cases where this is redundant, eg if expression is a column whose
  // declared collation is that collation, but it's hard to distinguish that
  // here (and arguably, printing COLLATE explicitly is a good idea anyway
  // in such cases).
  if (collation !== 0 && collation !== get_typcollation(sortcoltype)) {
    const collname: Ptr = get_collation_name(collation);
    if (collname === null) {
      throw elog(21, $c, 2869, 'show_sortorder_options')("cache lookup failed for collation %u", collation);
    }
    appendStringInfo(buf, " COLLATE %s", quote_identifier(collname));
  }
  // Print direction if not ASC, or USING if non-default sort operator
  if (sortOperator === typentry.gt_opr) {
    appendStringInfoString(buf, $(" DESC"));
    reverse[0] = true;
  } else if (sortOperator !== typentry.lt_opr) {
    const opname: Ptr = get_opname(sortOperator);
    if (opname === null) {
      throw elog(21, $c, 2884, 'show_sortorder_options')("cache lookup failed for operator %u", sortOperator);
    }
    appendStringInfo(buf, " USING %s", opname);
    // Determine whether operator would be considered ASC or DESC
    get_equality_op_for_ordering_op(sortOperator, reverse);
  }
  // Add NULLS FIRST/LAST only if it wouldn't be default
  if (nullsFirst && !reverse[0]) {
    appendStringInfoString(buf, $(" NULLS FIRST"));
  } else if (!nullsFirst && reverse[0]) {
    appendStringInfoString(buf, $(" NULLS LAST"));
  }
}

/** Show the window definition for a WindowAgg node. */
export function show_window_def(planstate: WindowAggState, ancestors: List, es: ExplainState): void {
  const wagg: WindowAgg = planstate.plan as any as WindowAgg;
  let needspace: boolean = false;
  const wbuf = new StringInfoData();
  initStringInfo(wbuf);
  appendStringInfo(wbuf, "%s AS (", quote_identifier(wagg.winname));
  // The key columns refer to the tlist of the child plan
  ancestors = lcons(wagg, ancestors);
  if (wagg.partNumCols > 0) {
    appendStringInfoString(wbuf, $("PARTITION BY "));
    show_window_keys(wbuf, planstate.lefttree, wagg.partNumCols, wagg.partColIdx, ancestors, es);
    needspace = true;
  }
  if (wagg.ordNumCols > 0) {
    if (needspace) {
      appendStringInfoChar(wbuf, 32 /* ' ' */);
    }
    appendStringInfoString(wbuf, $("ORDER BY "));
    show_window_keys(wbuf, planstate.lefttree, wagg.ordNumCols, wagg.ordColIdx, ancestors, es);
    needspace = true;
  }
  ancestors = list_delete_first(ancestors);
  if (wagg.frameOptions & FRAMEOPTION_NONDEFAULT) {
    let context: List = null;
    let useprefix: boolean = false;
    let framestr: Ptr = null;
    // Set up deparsing context for possible frame expressions
    context = set_deparse_context_plan(es.deparse_cxt, wagg, ancestors);
    useprefix = es.rtable_size > 1 || es.verbose;
    framestr = get_window_frame_options_for_explain(wagg.frameOptions, wagg.startOffset, wagg.endOffset, context, useprefix);
    if (needspace) {
      appendStringInfoChar(wbuf, 32 /* ' ' */);
    }
    appendStringInfoString(wbuf, framestr);
    pfree(framestr);
  }
  appendStringInfoChar(wbuf, 41 /* ')' */);
  ExplainPropertyText($("Window"), wbuf.data, es);
  pfree(wbuf.data);
}

/**
 * Append the keys of a window's PARTITION BY or ORDER BY clause to buf.
 * We can't use show_sort_group_keys for this because that's too opinionated
 * about how the result will be displayed.
 * Note that the "planstate" node should be the WindowAgg's child.
 */
export function show_window_keys(buf: StringInfoData, planstate: PlanState, nkeys: number, keycols: Arr<AttrNumber>, ancestors: List, es: ExplainState): void {
  const plan: Plan = planstate.plan;
  let context: List = null;
  let useprefix: boolean = false;
  // Set up deparsing context
  context = set_deparse_context_plan(es.deparse_cxt, plan, ancestors);
  useprefix = es.rtable_size > 1 || es.verbose;
  for (let keyno: number = 0; keyno < nkeys; keyno++) {
    // find key expression in tlist
    const keyresno: AttrNumber = keycols[keyno];
    const target: TargetEntry = get_tle_by_resno(plan.targetlist, keyresno);
    let exprstr: Ptr = null;
    if (target === null) {
      throw elog(21, $c, 2991, 'show_window_keys')("no tlist entry for key %d", keyresno);
    }
    // Deparse the expression, showing any top-level cast
    exprstr = deparse_expression(target.expr as any as Node, context, useprefix, true);
    if (keyno > 0) {
      appendStringInfoString(buf, $(", "));
    }
    appendStringInfoString(buf, exprstr);
    pfree(exprstr);
    // We don't attempt to provide sort order information because
    // WindowAgg carries equality operators not comparison operators;
    // compare show_agg_keys.
  }
}

/** Show information on storage method and maximum memory/disk space used. */
export function show_storage_info(maxStorageType: Ptr, maxSpaceUsed: bigint, es: ExplainState): void {
  const maxSpaceUsedKB: bigint = BigInt.asIntN(64, maxSpaceUsed + 1023n) / 1024n;
  if (es.format !== EXPLAIN_FORMAT_TEXT) {
    ExplainPropertyText($("Storage"), maxStorageType, es);
    ExplainPropertyInteger($("Maximum Storage"), $("kB"), maxSpaceUsedKB, es);
  } else {
    ExplainIndentText(es);
    appendStringInfo(es.str, "Storage: %s  Maximum Storage: %ldkB\n", maxStorageType, maxSpaceUsedKB);
  }
}

/** Show TABLESAMPLE properties */
export function show_tablesample(tsc: TableSampleClause, planstate: PlanState, ancestors: List, es: ExplainState): void {
  let context: List = null;
  let useprefix: boolean = false;
  let method_name: Ptr = null;
  let params: List = null;
  let repeatable: Ptr = null;
  let lc: ListCell = null;
  // Set up deparsing context
  context = set_deparse_context_plan(es.deparse_cxt, planstate.plan, ancestors);
  useprefix = es.rtable_size > 1;
  // Get the tablesample method name
  method_name = get_func_name(tsc.tsmhandler);
  // Deparse parameter expressions
  for (let lc__state = { l: tsc.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const arg: Node = lc.ptr_value;
    params = lappend(params, deparse_expression(arg, context, useprefix, false));
  }
  if (tsc.repeatable) {
    repeatable = deparse_expression(tsc.repeatable as any as Node, context, useprefix, false);
  } else {
    repeatable = null;
  }
  // Print results
  if (es.format === EXPLAIN_FORMAT_TEXT) {
    let first: boolean = true;
    ExplainIndentText(es);
    appendStringInfo(es.str, "Sampling: %s (", method_name);
    for (let lc__state = { l: params, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      if (!first) {
        appendStringInfoString(es.str, $(", "));
      }
      appendStringInfoString(es.str, lc.ptr_value);
      first = false;
    }
    appendStringInfoChar(es.str, 41 /* ')' */);
    if (repeatable) {
      appendStringInfo(es.str, " REPEATABLE (%s)", repeatable);
    }
    appendStringInfoChar(es.str, 10 /* \xa */);
  } else {
    ExplainPropertyText($("Sampling Method"), method_name, es);
    ExplainPropertyList($("Sampling Parameters"), params, es);
    if (repeatable) {
      ExplainPropertyText($("Repeatable Seed"), repeatable, es);
    }
  }
}

/** If it's EXPLAIN ANALYZE, show tuplesort stats for a sort node */
export function show_sort_info(sortstate: SortState, es: ExplainState): void {
  if (!es.analyze) {
    return;
  }
  if (sortstate.sort_Done && sortstate.tuplesortstate !== null) {
    const state_: Tuplesortstate = sortstate.tuplesortstate;
    let sortMethod: Ptr = null;
    let spaceType: Ptr = null;
    let spaceUsed: bigint = 0n;
    const stats = TuplesortInstrumentation.alloc();
    tuplesort_get_stats(state_, stats);
    sortMethod = tuplesort_method_name(stats.sortMethod);
    spaceType = tuplesort_space_type_name(stats.spaceType);
    spaceUsed = stats.spaceUsed;
    if (es.format === EXPLAIN_FORMAT_TEXT) {
      ExplainIndentText(es);
      appendStringInfo(es.str, "Sort Method: %s  %s: %ldkB\n", sortMethod, spaceType, spaceUsed);
    } else {
      ExplainPropertyText($("Sort Method"), sortMethod, es);
      ExplainPropertyInteger($("Sort Space Used"), $("kB"), spaceUsed, es);
      ExplainPropertyText($("Sort Space Type"), spaceType, es);
    }
  }
  // You might think we should just skip this stanza entirely when
  // es->hide_workers is true, but then we'd get no sort-method output at
  // all.  We have to make it look like worker 0's data is top-level data.
  // This is easily done by just skipping the OpenWorker/CloseWorker calls.
  // Currently, we don't worry about the possibility that there are multiple
  // workers in such a case; if there are, duplicate output fields will be
  // emitted.
  if (sortstate.shared_info !== null) {
    let n: number = 0;
    for (n = 0; n < sortstate.shared_info.num_workers; n++) {
      let sinstrument: TuplesortInstrumentation = null;
      let sortMethod: Ptr = null;
      let spaceType: Ptr = null;
      let spaceUsed: bigint = 0n;
      sinstrument = TuplesortInstrumentation.at(sortstate.shared_info.sinstrument, n);
      if (sinstrument.sortMethod === SORT_TYPE_STILL_IN_PROGRESS) {
        continue;
      }
      // ignore any unfilled slots
      sortMethod = tuplesort_method_name(sinstrument.sortMethod);
      spaceType = tuplesort_space_type_name(sinstrument.spaceType);
      spaceUsed = sinstrument.spaceUsed;
      if (es.workers_state) {
        ExplainOpenWorker(n, es);
      }
      if (es.format === EXPLAIN_FORMAT_TEXT) {
        ExplainIndentText(es);
        appendStringInfo(es.str, "Sort Method: %s  %s: %ldkB\n", sortMethod, spaceType, spaceUsed);
      } else {
        ExplainPropertyText($("Sort Method"), sortMethod, es);
        ExplainPropertyInteger($("Sort Space Used"), $("kB"), spaceUsed, es);
        ExplainPropertyText($("Sort Space Type"), spaceType, es);
      }
      if (es.workers_state) {
        ExplainCloseWorker(n, es);
      }
    }
  }
}

/**
 * Incremental sort nodes sort in (a potentially very large number of) batches,
 * so EXPLAIN ANALYZE needs to roll up the tuplesort stats from each batch into
 * an intelligible summary.
 *
 * This function is used for both a non-parallel node and each worker in a
 * parallel incremental sort node.
 */
export function show_incremental_sort_group_info(groupInfo: IncrementalSortGroupInfo, groupLabel: Ptr, indent: boolean, es: ExplainState): void {
  let methodCell: ListCell = null;
  let methodNames: List = null;
  // Generate a list of sort methods used across all groups.
  for (let bit: number = 0; bit < NUM_TUPLESORTMETHODS; bit++) {
    const sortMethod: TuplesortMethod = 1 << bit >>> 0;
    if ((groupInfo.sortMethods & sortMethod) >>> 0) {
      const methodName: Ptr = tuplesort_method_name(sortMethod);
      methodNames = lappend(methodNames, methodName);
    }
  }
  if (es.format === EXPLAIN_FORMAT_TEXT) {
    if (indent) {
      appendStringInfoSpaces(es.str, es.indent * 2);
    }
    appendStringInfo(es.str, "%s Groups: %ld  Sort Method", groupLabel, groupInfo.groupCount);
    // plural/singular based on methodNames size
    if (list_length(methodNames) > 1) {
      appendStringInfoString(es.str, $("s: "));
    } else {
      appendStringInfoString(es.str, $(": "));
    }
    for (let methodCell__state = { l: methodNames, i: 0 } as ForEachState; methodCell__state.l !== null && methodCell__state.i < methodCell__state.l.length ? (methodCell = ListCell.at(methodCell__state.l.elements, methodCell__state.i), 1) : (methodCell = null, 0); methodCell__state.i++) {
      appendStringInfoString(es.str, methodCell.ptr_value);
      if (methodCell__state.i < list_length(methodNames) - 1) {
        appendStringInfoString(es.str, $(", "));
      }
    }
    if (groupInfo.maxMemorySpaceUsed > 0n) {
      const avgSpace: bigint = groupInfo.totalMemorySpaceUsed / groupInfo.groupCount;
      let spaceTypeName: Ptr = null;
      spaceTypeName = tuplesort_space_type_name(SORT_SPACE_TYPE_MEMORY);
      appendStringInfo(es.str, "  Average %s: %ldkB  Peak %s: %ldkB", spaceTypeName, avgSpace, spaceTypeName, groupInfo.maxMemorySpaceUsed);
    }
    if (groupInfo.maxDiskSpaceUsed > 0n) {
      const avgSpace: bigint = groupInfo.totalDiskSpaceUsed / groupInfo.groupCount;
      let spaceTypeName: Ptr = null;
      spaceTypeName = tuplesort_space_type_name(SORT_SPACE_TYPE_DISK);
      appendStringInfo(es.str, "  Average %s: %ldkB  Peak %s: %ldkB", spaceTypeName, avgSpace, spaceTypeName, groupInfo.maxDiskSpaceUsed);
    }
  } else {
    const groupName = new StringInfoData();
    initStringInfo(groupName);
    appendStringInfo(groupName, "%s Groups", groupLabel);
    ExplainOpenGroup($("Incremental Sort Groups"), groupName.data, true, es);
    ExplainPropertyInteger($("Group Count"), null, groupInfo.groupCount, es);
    ExplainPropertyList($("Sort Methods Used"), methodNames, es);
    if (groupInfo.maxMemorySpaceUsed > 0n) {
      const avgSpace: bigint = groupInfo.totalMemorySpaceUsed / groupInfo.groupCount;
      let spaceTypeName: Ptr = null;
      spaceTypeName = tuplesort_space_type_name(SORT_SPACE_TYPE_MEMORY);
      const memoryName = new StringInfoData();
      initStringInfo(memoryName);
      appendStringInfo(memoryName, "Sort Space %s", spaceTypeName);
      ExplainOpenGroup($("Sort Space"), memoryName.data, true, es);
      ExplainPropertyInteger($("Average Sort Space Used"), $("kB"), avgSpace, es);
      ExplainPropertyInteger($("Peak Sort Space Used"), $("kB"), groupInfo.maxMemorySpaceUsed, es);
      ExplainCloseGroup($("Sort Space"), memoryName.data, true, es);
    }
    if (groupInfo.maxDiskSpaceUsed > 0n) {
      const avgSpace: bigint = groupInfo.totalDiskSpaceUsed / groupInfo.groupCount;
      let spaceTypeName: Ptr = null;
      spaceTypeName = tuplesort_space_type_name(SORT_SPACE_TYPE_DISK);
      const diskName = new StringInfoData();
      initStringInfo(diskName);
      appendStringInfo(diskName, "Sort Space %s", spaceTypeName);
      ExplainOpenGroup($("Sort Space"), diskName.data, true, es);
      ExplainPropertyInteger($("Average Sort Space Used"), $("kB"), avgSpace, es);
      ExplainPropertyInteger($("Peak Sort Space Used"), $("kB"), groupInfo.maxDiskSpaceUsed, es);
      ExplainCloseGroup($("Sort Space"), diskName.data, true, es);
    }
    ExplainCloseGroup($("Incremental Sort Groups"), groupName.data, true, es);
  }
}

/** If it's EXPLAIN ANALYZE, show tuplesort stats for an incremental sort node */
export function show_incremental_sort_info(incrsortstate: IncrementalSortState, es: ExplainState): void {
  let fullsortGroupInfo: IncrementalSortGroupInfo = null;
  let prefixsortGroupInfo: IncrementalSortGroupInfo = null;
  fullsortGroupInfo = incrsortstate.incsort_info;
  if (!es.analyze) {
    return;
  }
  // Since we never have any prefix groups unless we've first sorted a full
  // groups and transitioned modes (copying the tuples into a prefix group),
  // we don't need to do anything if there were 0 full groups.
  //
  // We still have to continue after this block if there are no full groups,
  // though, since it's possible that we have workers that did real work
  // even if the leader didn't participate.
  if (fullsortGroupInfo.groupCount > 0n) {
    show_incremental_sort_group_info(fullsortGroupInfo, $("Full-sort"), true, es);
    prefixsortGroupInfo = incrsortstate.incsort_info.prefixsortGroupInfo;
    if (prefixsortGroupInfo.groupCount > 0n) {
      if (es.format === EXPLAIN_FORMAT_TEXT) {
        appendStringInfoChar(es.str, 10 /* \xa */);
      }
      show_incremental_sort_group_info(prefixsortGroupInfo, $("Pre-sorted"), true, es);
    }
    if (es.format === EXPLAIN_FORMAT_TEXT) {
      appendStringInfoChar(es.str, 10 /* \xa */);
    }
  }
  if (incrsortstate.shared_info !== null) {
    let n: number = 0;
    let indent_first_line: boolean = false;
    for (n = 0; n < incrsortstate.shared_info.num_workers; n++) {
      const incsort_info: IncrementalSortInfo = IncrementalSortInfo.at(incrsortstate.shared_info.sinfo, n);
      // If a worker hasn't processed any sort groups at all, then
      // exclude it from output since it either didn't launch or didn't
      // contribute anything meaningful.
      fullsortGroupInfo = incsort_info;
      // Since we never have any prefix groups unless we've first sorted
      // a full groups and transitioned modes (copying the tuples into a
      // prefix group), we don't need to do anything if there were 0
      // full groups.
      if (fullsortGroupInfo.groupCount === 0n) {
        continue;
      }
      if (es.workers_state) {
        ExplainOpenWorker(n, es);
      }
      indent_first_line = es.workers_state === null || es.verbose;
      show_incremental_sort_group_info(fullsortGroupInfo, $("Full-sort"), indent_first_line, es);
      prefixsortGroupInfo = incsort_info.prefixsortGroupInfo;
      if (prefixsortGroupInfo.groupCount > 0n) {
        if (es.format === EXPLAIN_FORMAT_TEXT) {
          appendStringInfoChar(es.str, 10 /* \xa */);
        }
        show_incremental_sort_group_info(prefixsortGroupInfo, $("Pre-sorted"), true, es);
      }
      if (es.format === EXPLAIN_FORMAT_TEXT) {
        appendStringInfoChar(es.str, 10 /* \xa */);
      }
      if (es.workers_state) {
        ExplainCloseWorker(n, es);
      }
    }
  }
}

/** Show information on hash buckets/batches. */
export function show_hash_info(hashstate: HashState, es: ExplainState): void {
  const hinstrument = HashInstrumentation.alloc();
  // Collect stats from the local process, even when it's a parallel query.
  // In a parallel query, the leader process may or may not have run the
  // hash join, and even if it did it may not have built a hash table due to
  // timing (if it started late it might have seen no tuples in the outer
  // relation and skipped building the hash table).  Therefore we have to be
  // prepared to get instrumentation data from all participants.
  if (hashstate.hinstrument) {
    memcpy(hinstrument, hashstate.hinstrument, HashInstrumentation.$size);
  }
  // Merge results from workers.  In the parallel-oblivious case, the
  // results from all participants should be identical, except where
  // participants didn't run the join at all so have no data.  In the
  // parallel-aware case, we need to consider all the results.  Each worker
  // may have seen a different subset of batches and we want to report the
  // highest memory usage across all batches.  We take the maxima of other
  // values too, for the same reasons as in ExecHashAccumInstrumentation.
  if (hashstate.shared_info) {
    const shared_info: SharedHashInfo = hashstate.shared_info;
    let i: number = 0;
    for (i = 0; i < shared_info.num_workers; ++i) {
      const worker_hi: HashInstrumentation = HashInstrumentation.at(shared_info.hinstrument, i);
      hinstrument.nbuckets = hinstrument.nbuckets > worker_hi.nbuckets ? hinstrument.nbuckets : worker_hi.nbuckets;
      hinstrument.nbuckets_original = hinstrument.nbuckets_original > worker_hi.nbuckets_original ? hinstrument.nbuckets_original : worker_hi.nbuckets_original;
      hinstrument.nbatch = hinstrument.nbatch > worker_hi.nbatch ? hinstrument.nbatch : worker_hi.nbatch;
      hinstrument.nbatch_original = hinstrument.nbatch_original > worker_hi.nbatch_original ? hinstrument.nbatch_original : worker_hi.nbatch_original;
      hinstrument.space_peak = hinstrument.space_peak > worker_hi.space_peak ? hinstrument.space_peak : worker_hi.space_peak;
    }
  }
  if (hinstrument.nbatch > 0) {
    const spacePeakKb: bigint = BigInt(Math.trunc((hinstrument.space_peak + 1023) / 1024));
    if (es.format !== EXPLAIN_FORMAT_TEXT) {
      ExplainPropertyInteger($("Hash Buckets"), null, BigInt(hinstrument.nbuckets), es);
      ExplainPropertyInteger($("Original Hash Buckets"), null, BigInt(hinstrument.nbuckets_original), es);
      ExplainPropertyInteger($("Hash Batches"), null, BigInt(hinstrument.nbatch), es);
      ExplainPropertyInteger($("Original Hash Batches"), null, BigInt(hinstrument.nbatch_original), es);
      ExplainPropertyUInteger($("Peak Memory Usage"), $("kB"), spacePeakKb, es);
    } else if (hinstrument.nbatch_original !== hinstrument.nbatch || hinstrument.nbuckets_original !== hinstrument.nbuckets) {
      ExplainIndentText(es);
      appendStringInfo(es.str, "Buckets: %d (originally %d)  Batches: %d (originally %d)  Memory Usage: %lukB\n", hinstrument.nbuckets, hinstrument.nbuckets_original, hinstrument.nbatch, hinstrument.nbatch_original, spacePeakKb);
    } else {
      ExplainIndentText(es);
      appendStringInfo(es.str, "Buckets: %d  Batches: %d  Memory Usage: %lukB\n", hinstrument.nbuckets, hinstrument.nbatch, spacePeakKb);
    }
  }
}

/**
 * Show information on material node, storage method and maximum memory/disk
 * space used.
 */
export function show_material_info(mstate: MaterialState, es: ExplainState): void {
  const maxStorageType = [null] as Arr<Ptr>;
  const maxSpaceUsed = [0n];
  const tupstore: Tuplestorestate = mstate.tuplestorestate;
  // Nothing to show if ANALYZE option wasn't used or if execution didn't
  // get as far as creating the tuplestore.
  if (!es.analyze || tupstore === null) {
    return;
  }
  tuplestore_get_stats(tupstore, maxStorageType, maxSpaceUsed);
  show_storage_info(maxStorageType[0], maxSpaceUsed[0], es);
}

/**
 * Show information on WindowAgg node, storage method and maximum memory/disk
 * space used.
 */
export function show_windowagg_info(winstate: WindowAggState, es: ExplainState): void {
  const maxStorageType = [null] as Arr<Ptr>;
  const maxSpaceUsed = [0n];
  const tupstore: Tuplestorestate = winstate.buffer;
  // Nothing to show if ANALYZE option wasn't used or if execution didn't
  // get as far as creating the tuplestore.
  if (!es.analyze || tupstore === null) {
    return;
  }
  tuplestore_get_stats(tupstore, maxStorageType, maxSpaceUsed);
  show_storage_info(maxStorageType[0], maxSpaceUsed[0], es);
}

/**
 * Show information on CTE Scan node, storage method and maximum memory/disk
 * space used.
 */
export function show_ctescan_info(ctescanstate: CteScanState, es: ExplainState): void {
  const maxStorageType = [null] as Arr<Ptr>;
  const maxSpaceUsed = [0n];
  const tupstore: Tuplestorestate = ctescanstate.leader.cte_table;
  if (!es.analyze || tupstore === null) {
    return;
  }
  tuplestore_get_stats(tupstore, maxStorageType, maxSpaceUsed);
  show_storage_info(maxStorageType[0], maxSpaceUsed[0], es);
}

/**
 * Show information on Table Function Scan node, storage method and maximum
 * memory/disk space used.
 */
export function show_table_func_scan_info(tscanstate: TableFuncScanState, es: ExplainState): void {
  const maxStorageType = [null] as Arr<Ptr>;
  const maxSpaceUsed = [0n];
  const tupstore: Tuplestorestate = tscanstate.tupstore;
  if (!es.analyze || tupstore === null) {
    return;
  }
  tuplestore_get_stats(tupstore, maxStorageType, maxSpaceUsed);
  show_storage_info(maxStorageType[0], maxSpaceUsed[0], es);
}

/**
 * Show information on Recursive Union node, storage method and maximum
 * memory/disk space used.
 */
export function show_recursive_union_info(rstate: RecursiveUnionState, es: ExplainState): void {
  const maxStorageType = [null] as Arr<Ptr>;
  const tempStorageType = [null] as Arr<Ptr>;
  const maxSpaceUsed = [0n];
  const tempSpaceUsed = [0n];
  if (!es.analyze) {
    return;
  }
  // Recursive union node uses two tuplestores.  We employ the storage type
  // from one of them which consumed more memory/disk than the other.  The
  // storage size is sum of the two.
  tuplestore_get_stats(rstate.working_table, tempStorageType, tempSpaceUsed);
  tuplestore_get_stats(rstate.intermediate_table, maxStorageType, maxSpaceUsed);
  if (tempSpaceUsed[0] > maxSpaceUsed[0]) {
    maxStorageType[0] = tempStorageType[0];
  }
  maxSpaceUsed[0] = BigInt.asIntN(64, maxSpaceUsed[0] + tempSpaceUsed[0]);
  show_storage_info(maxStorageType[0], maxSpaceUsed[0], es);
}

/** Show information on memoize hits/misses/evictions and memory usage. */
export function show_memoize_info(mstate: MemoizeState, ancestors: List, es: ExplainState): void {
  const plan: Plan = mstate.plan;
  const mplan: Memoize = plan as any as Memoize;
  let lc: ListCell = null;
  let context: List = null;
  let separator: Ptr = $("");
  let useprefix: boolean = false;
  let memPeakKb: bigint = 0n;
  const keystr = new StringInfoData();
  initStringInfo(keystr);
  // It's hard to imagine having a memoize node with fewer than 2 RTEs, but
  // let's just keep the same useprefix logic as elsewhere in this file.
  useprefix = es.rtable_size > 1 || es.verbose;
  // Set up deparsing context
  context = set_deparse_context_plan(es.deparse_cxt, plan, ancestors);
  for (let lc__state = { l: mplan.param_exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const expr: Node = lc.ptr_value;
    appendStringInfoString(keystr, separator);
    appendStringInfoString(keystr, deparse_expression(expr, context, useprefix, false));
    separator = $(", ");
  }
  ExplainPropertyText($("Cache Key"), keystr.data, es);
  ExplainPropertyText($("Cache Mode"), mstate.binary_mode ? $("binary") : $("logical"), es);
  pfree(keystr.data);
  if (es.costs) {
    if (es.format === EXPLAIN_FORMAT_TEXT) {
      ExplainIndentText(es);
      appendStringInfo(es.str, "Estimates: capacity=%u distinct keys=%.0f lookups=%.0f hit percent=%.2f%%\n", mplan.est_entries, mplan.est_unique_keys, mplan.est_calls, mplan.est_hit_ratio * 100);
    } else {
      ExplainPropertyUInteger($("Estimated Capacity"), null, BigInt(mplan.est_entries), es);
      ExplainPropertyFloat($("Estimated Distinct Lookup Keys"), null, mplan.est_unique_keys, 0, es);
      ExplainPropertyFloat($("Estimated Lookups"), null, mplan.est_calls, 0, es);
      ExplainPropertyFloat($("Estimated Hit Percent"), null, mplan.est_hit_ratio * 100, 2, es);
    }
  }
  if (!es.analyze) {
    return;
  }
  if (mstate.stats.cache_misses > 0n) {
    // mem_peak is only set when we freed memory, so we must use mem_used
    // when mem_peak is 0.
    if (mstate.stats.mem_peak > 0n) {
      memPeakKb = BigInt.asIntN(64, BigInt.asUintN(64, mstate.stats.mem_peak + 1023n) / 1024n);
    } else {
      memPeakKb = BigInt.asIntN(64, BigInt.asUintN(64, mstate.mem_used + 1023n) / 1024n);
    }
    if (es.format !== EXPLAIN_FORMAT_TEXT) {
      ExplainPropertyInteger($("Cache Hits"), null, BigInt.asIntN(64, mstate.stats.cache_hits), es);
      ExplainPropertyInteger($("Cache Misses"), null, BigInt.asIntN(64, mstate.stats.cache_misses), es);
      ExplainPropertyInteger($("Cache Evictions"), null, BigInt.asIntN(64, mstate.stats.cache_evictions), es);
      ExplainPropertyInteger($("Cache Overflows"), null, BigInt.asIntN(64, mstate.stats.cache_overflows), es);
      ExplainPropertyInteger($("Peak Memory Usage"), $("kB"), memPeakKb, es);
    } else {
      ExplainIndentText(es);
      appendStringInfo(es.str, "Hits: %lu  Misses: %lu  Evictions: %lu  Overflows: %lu  Memory Usage: %ldkB\n", mstate.stats.cache_hits, mstate.stats.cache_misses, mstate.stats.cache_evictions, mstate.stats.cache_overflows, memPeakKb);
    }
  }
  if (mstate.shared_info === null) {
    return;
  }
  // Show details from parallel workers
  for (let n: number = 0; n < mstate.shared_info.num_workers; n++) {
    let si: MemoizeInstrumentation = null;
    si = MemoizeInstrumentation.at(mstate.shared_info.sinstrument, n);
    // Skip workers that didn't do any work.  We needn't bother checking
    // for cache hits as a miss will always occur before a cache hit.
    if (si.cache_misses === 0n) {
      continue;
    }
    if (es.workers_state) {
      ExplainOpenWorker(n, es);
    }
    // Since the worker's MemoizeState.mem_used field is unavailable to
    // us, ExecEndMemoize will have set the
    // MemoizeInstrumentation.mem_peak field for us.  No need to do the
    // zero checks like we did for the serial case above.
    memPeakKb = BigInt.asIntN(64, BigInt.asUintN(64, si.mem_peak + 1023n) / 1024n);
    if (es.format === EXPLAIN_FORMAT_TEXT) {
      ExplainIndentText(es);
      appendStringInfo(es.str, "Hits: %lu  Misses: %lu  Evictions: %lu  Overflows: %lu  Memory Usage: %ldkB\n", si.cache_hits, si.cache_misses, si.cache_evictions, si.cache_overflows, memPeakKb);
    } else {
      ExplainPropertyInteger($("Cache Hits"), null, BigInt.asIntN(64, si.cache_hits), es);
      ExplainPropertyInteger($("Cache Misses"), null, BigInt.asIntN(64, si.cache_misses), es);
      ExplainPropertyInteger($("Cache Evictions"), null, BigInt.asIntN(64, si.cache_evictions), es);
      ExplainPropertyInteger($("Cache Overflows"), null, BigInt.asIntN(64, si.cache_overflows), es);
      ExplainPropertyInteger($("Peak Memory Usage"), $("kB"), memPeakKb, es);
    }
    if (es.workers_state) {
      ExplainCloseWorker(n, es);
    }
  }
}

/** Show information on hash aggregate memory usage and batches. */
export function show_hashagg_info(aggstate: AggState, es: ExplainState): void {
  const agg: Agg = aggstate.plan as any as Agg;
  let memPeakKb: bigint = BigInt(Math.trunc((aggstate.hash_mem_peak + 1023) / 1024));
  if (agg.aggstrategy !== AGG_HASHED && agg.aggstrategy !== AGG_MIXED) {
    return;
  }
  if (es.format !== EXPLAIN_FORMAT_TEXT) {
    if (es.costs) {
      ExplainPropertyInteger($("Planned Partitions"), null, BigInt(aggstate.hash_planned_partitions), es);
    }
    // During parallel query the leader may have not helped out.  We
    // detect this by checking how much memory it used.  If we find it
    // didn't do any work then we don't show its properties.
    if (es.analyze && aggstate.hash_mem_peak > 0) {
      ExplainPropertyInteger($("HashAgg Batches"), null, BigInt(aggstate.hash_batches_used), es);
      ExplainPropertyInteger($("Peak Memory Usage"), $("kB"), memPeakKb, es);
      ExplainPropertyInteger($("Disk Usage"), $("kB"), BigInt.asIntN(64, aggstate.hash_disk_used), es);
    }
  } else {
    let gotone: boolean = false;
    if (es.costs && aggstate.hash_planned_partitions > 0) {
      ExplainIndentText(es);
      appendStringInfo(es.str, "Planned Partitions: %d", aggstate.hash_planned_partitions);
      gotone = true;
    }
    // During parallel query the leader may have not helped out.  We
    // detect this by checking how much memory it used.  If we find it
    // didn't do any work then we don't show its properties.
    if (es.analyze && aggstate.hash_mem_peak > 0) {
      if (!gotone) {
        ExplainIndentText(es);
      } else {
        appendStringInfoSpaces(es.str, 2);
      }
      appendStringInfo(es.str, "Batches: %d  Memory Usage: %ldkB", aggstate.hash_batches_used, memPeakKb);
      gotone = true;
      // Only display disk usage if we spilled to disk
      if (aggstate.hash_batches_used > 1) {
        appendStringInfo(es.str, "  Disk Usage: %lukB", aggstate.hash_disk_used);
      }
    }
    if (gotone) {
      appendStringInfoChar(es.str, 10 /* \xa */);
    }
  }
  // Display stats for each parallel worker
  if (es.analyze && aggstate.shared_info !== null) {
    for (let n: number = 0; n < aggstate.shared_info.num_workers; n++) {
      let sinstrument: AggregateInstrumentation = null;
      let hash_disk_used: bigint = 0n;
      let hash_batches_used: number = 0;
      sinstrument = AggregateInstrumentation.at(aggstate.shared_info.sinstrument, n);
      // Skip workers that didn't do anything
      if (sinstrument.hash_mem_peak === 0) {
        continue;
      }
      hash_disk_used = sinstrument.hash_disk_used;
      hash_batches_used = sinstrument.hash_batches_used;
      memPeakKb = BigInt(Math.trunc((sinstrument.hash_mem_peak + 1023) / 1024));
      if (es.workers_state) {
        ExplainOpenWorker(n, es);
      }
      if (es.format === EXPLAIN_FORMAT_TEXT) {
        ExplainIndentText(es);
        appendStringInfo(es.str, "Batches: %d  Memory Usage: %ldkB", hash_batches_used, memPeakKb);
        // Only display disk usage if we spilled to disk
        if (hash_batches_used > 1) {
          appendStringInfo(es.str, "  Disk Usage: %lukB", hash_disk_used);
        }
        appendStringInfoChar(es.str, 10 /* \xa */);
      } else {
        ExplainPropertyInteger($("HashAgg Batches"), null, BigInt(hash_batches_used), es);
        ExplainPropertyInteger($("Peak Memory Usage"), $("kB"), memPeakKb, es);
        ExplainPropertyInteger($("Disk Usage"), $("kB"), BigInt.asIntN(64, hash_disk_used), es);
      }
      if (es.workers_state) {
        ExplainCloseWorker(n, es);
      }
    }
  }
}

/**
 * Show the total number of index searches for a
 * IndexScan/IndexOnlyScan/BitmapIndexScan node
 */
export function show_indexsearches_info(planstate: PlanState, es: ExplainState): void {
  const plan: Plan = planstate.plan;
  let SharedInfo: SharedIndexScanInstrumentation = null;
  let nsearches: bigint = 0n;
  if (!es.analyze) {
    return;
  }
  // Initialize counters with stats from the local process first
  switch ((plan as any as Node).type) {
    case T_IndexScan:
      {
        const indexstate: IndexScanState = planstate as any as IndexScanState;
        nsearches = indexstate.iss_Instrument.nsearches;
        SharedInfo = indexstate.iss_SharedInfo;
        break;
      }
    case T_IndexOnlyScan:
      {
        const indexstate: IndexOnlyScanState = planstate as any as IndexOnlyScanState;
        nsearches = indexstate.ioss_Instrument.nsearches;
        SharedInfo = indexstate.ioss_SharedInfo;
        break;
      }
    case T_BitmapIndexScan:
      {
        const indexstate: BitmapIndexScanState = planstate as any as BitmapIndexScanState;
        nsearches = indexstate.biss_Instrument.nsearches;
        SharedInfo = indexstate.biss_SharedInfo;
        break;
      }
    default:
      break;
  }
  // Next get the sum of the counters set within each and every process
  if (SharedInfo) {
    for (let i: number = 0; i < SharedInfo.num_workers; ++i) {
      const winstrument: IndexScanInstrumentation = IndexScanInstrumentation.at(SharedInfo.winstrument, i);
      nsearches = BigInt.asUintN(64, nsearches + winstrument.nsearches);
    }
  }
  ExplainPropertyUInteger($("Index Searches"), null, nsearches, es);
}

/** Show exact/lossy pages for a BitmapHeapScan node */
export function show_tidbitmap_info(planstate: BitmapHeapScanState, es: ExplainState): void {
  if (!es.analyze) {
    return;
  }
  if (es.format !== EXPLAIN_FORMAT_TEXT) {
    ExplainPropertyUInteger($("Exact Heap Blocks"), null, planstate.stats.exact_pages, es);
    ExplainPropertyUInteger($("Lossy Heap Blocks"), null, planstate.stats.lossy_pages, es);
  } else {
    if (planstate.stats.exact_pages > 0n || planstate.stats.lossy_pages > 0n) {
      ExplainIndentText(es);
      appendStringInfoString(es.str, $("Heap Blocks:"));
      if (planstate.stats.exact_pages > 0n) {
        appendStringInfo(es.str, " exact=%lu", planstate.stats.exact_pages);
      }
      if (planstate.stats.lossy_pages > 0n) {
        appendStringInfo(es.str, " lossy=%lu", planstate.stats.lossy_pages);
      }
      appendStringInfoChar(es.str, 10 /* \xa */);
    }
  }
  // Display stats for each parallel worker
  if (planstate.sinstrument !== null) {
    for (let n: number = 0; n < planstate.sinstrument.num_workers; n++) {
      const si: BitmapHeapScanInstrumentation = BitmapHeapScanInstrumentation.at(planstate.sinstrument.sinstrument, n);
      if (si.exact_pages === 0n && si.lossy_pages === 0n) {
        continue;
      }
      if (es.workers_state) {
        ExplainOpenWorker(n, es);
      }
      if (es.format === EXPLAIN_FORMAT_TEXT) {
        ExplainIndentText(es);
        appendStringInfoString(es.str, $("Heap Blocks:"));
        if (si.exact_pages > 0n) {
          appendStringInfo(es.str, " exact=%lu", si.exact_pages);
        }
        if (si.lossy_pages > 0n) {
          appendStringInfo(es.str, " lossy=%lu", si.lossy_pages);
        }
        appendStringInfoChar(es.str, 10 /* \xa */);
      } else {
        ExplainPropertyUInteger($("Exact Heap Blocks"), null, si.exact_pages, es);
        ExplainPropertyUInteger($("Lossy Heap Blocks"), null, si.lossy_pages, es);
      }
      if (es.workers_state) {
        ExplainCloseWorker(n, es);
      }
    }
  }
}

/**
 * Print I/O stats - prefetching and I/O performed
 *
 * This prints two types of stats - "prefetch" about the prefetching done by
 * ReadStream, and "I/O" issued by the stream. The prefetch stats are based
 * on buffers pulled from the stream (even if no I/O is needed). The I/O
 * information is related to I/O requests issued by the stream.
 *
 * The prefetch stats are printed if any buffer was pulled from the stream.
 * For the I/O stats it depend on the output format. In non-text formats the
 * information is printed if prefetch stats were printed. In text format it
 * gets printed only if there were any I/O requests.
 */
export function print_io_usage(es: ExplainState, stats: IOStats): void {
  // don't print prefetch stats if there's nothing to report
  if (stats.prefetch_count > 0n) {
    if (es.format === EXPLAIN_FORMAT_TEXT) {
      // prefetch distance info
      ExplainIndentText(es);
      appendStringInfo(es.str, "Prefetch: avg=%.2f max=%d capacity=%d\n", Number(stats.distance_sum) * 1 / Number(stats.prefetch_count), stats.distance_max, stats.distance_capacity);
      // prefetch I/O info (only if there were actual I/Os)
      if (stats.io_count > 0n) {
        ExplainIndentText(es);
        appendStringInfo(es.str, "I/O: count=%lu waits=%lu size=%.2f in-progress=%.2f\n", stats.io_count, stats.wait_count, Number(stats.io_nblocks) * 1 / Number(stats.io_count), Number(stats.io_in_progress) * 1 / Number(stats.io_count));
      }
    } else {
      ExplainPropertyFloat($("Average Prefetch Distance"), null, Number(stats.distance_sum) * 1 / Number(stats.prefetch_count), 3, es);
      ExplainPropertyInteger($("Max Prefetch Distance"), null, BigInt(stats.distance_max), es);
      ExplainPropertyInteger($("Prefetch Capacity"), null, BigInt(stats.distance_capacity), es);
      ExplainPropertyUInteger($("I/O Count"), null, stats.io_count, es);
      ExplainPropertyUInteger($("I/O Waits"), null, stats.wait_count, es);
      ExplainPropertyFloat($("Average I/O Size"), null, Number(stats.io_nblocks) * 1 / Number(1n > stats.io_count ? 1n : stats.io_count), 3, es);
      ExplainPropertyFloat($("Average I/Os In Progress"), null, Number(stats.io_in_progress) * 1 / Number(1n > stats.io_count ? 1n : stats.io_count), 3, es);
    }
  }
}

/** Show information about prefetch and I/O in a scan node. */
export function show_scan_io_usage(planstate: ScanState, es: ExplainState): void {
  const plan: Plan = planstate.plan;
  if (!es.io) {
    return;
  }
  let stats = IOStats.alloc();
  // Initialize counters with stats from the local process first.
  //
  // The scan descriptor may not exist, e.g. if the scan did not start, or
  // because of debug_parallel_query=regress. We still want to collect data
  // from workers.
  if (planstate.ss_currentScanDesc !== null && planstate.ss_currentScanDesc.rs_instrument !== null) {
    setPlain(stats, planstate.ss_currentScanDesc.rs_instrument, 56);
  }
  // Accumulate data from parallel workers (if any).
  switch ((plan as any as Node).type) {
    case T_BitmapHeapScan:
      {
        const sinstrument: SharedBitmapHeapInstrumentation = (planstate as any as BitmapHeapScanState).sinstrument;
        if (sinstrument) {
          for (let i: number = 0; i < sinstrument.num_workers; ++i) {
            const winstrument: BitmapHeapScanInstrumentation = BitmapHeapScanInstrumentation.at(sinstrument.sinstrument, i);
            AccumulateIOStats(stats, winstrument.stats);
            if (es.workers_state === null) {
              continue;
            }
            ExplainOpenWorker(i, es);
            print_io_usage(es, winstrument.stats);
            ExplainCloseWorker(i, es);
          }
        }
        break;
      }
    case T_SeqScan:
      {
        const sinstrument: SharedSeqScanInstrumentation = (planstate as any as SeqScanState).sinstrument;
        if (sinstrument) {
          for (let i: number = 0; i < sinstrument.num_workers; ++i) {
            const winstrument: SeqScanInstrumentation = SeqScanInstrumentation.at(sinstrument.sinstrument, i);
            AccumulateIOStats(stats, winstrument);
            if (es.workers_state === null) {
              continue;
            }
            ExplainOpenWorker(i, es);
            print_io_usage(es, winstrument);
            ExplainCloseWorker(i, es);
          }
        }
        break;
      }
    case T_TidRangeScan:
      {
        const sinstrument: SharedTidRangeScanInstrumentation = (planstate as any as TidRangeScanState).trss_sinstrument;
        if (sinstrument) {
          for (let i: number = 0; i < sinstrument.num_workers; ++i) {
            const winstrument: TidRangeScanInstrumentation = TidRangeScanInstrumentation.at(sinstrument.sinstrument, i);
            AccumulateIOStats(stats, winstrument);
            if (es.workers_state === null) {
              continue;
            }
            ExplainOpenWorker(i, es);
            print_io_usage(es, winstrument);
            ExplainCloseWorker(i, es);
          }
        }
        break;
      }
    default:
      // ignore other plans
      return;
  }
  print_io_usage(es, stats);
}

/**
 * If it's EXPLAIN ANALYZE, show instrumentation information for a plan node
 *
 * "which" identifies which instrumentation counter to print
 */
export function show_instrumentation_count(qlabel: Ptr, which: number, planstate: PlanState, es: ExplainState): void {
  let nfiltered: number = 0;
  let nloops: number = 0;
  if (!es.analyze || planstate.instrument === null) {
    return;
  }
  if (which === 2) {
    nfiltered = planstate.instrument.nfiltered2;
  } else {
    nfiltered = planstate.instrument.nfiltered1;
  }
  nloops = planstate.instrument.nloops;
  // In text mode, suppress zero counts; they're not interesting enough
  if (nfiltered > 0 || es.format !== EXPLAIN_FORMAT_TEXT) {
    if (nloops > 0) {
      ExplainPropertyFloat(qlabel, null, nfiltered / nloops, 0, es);
    } else {
      ExplainPropertyFloat(qlabel, null, 0, 0, es);
    }
  }
}

/** Show extra information for a ForeignScan node. */
export function show_foreignscan_info(fsstate: ForeignScanState, es: ExplainState): void {
  const fdwroutine: FdwRoutine = fsstate.fdwroutine;
  // Let the FDW emit whatever fields it wants
  if ((fsstate.plan as any as ForeignScan).operation !== CMD_SELECT) {
    if (fdwroutine.ExplainDirectModify !== null) {
      fdwroutine.ExplainDirectModify(fsstate, es);
    }
  } else {
    if (fdwroutine.ExplainForeignScan !== null) {
      fdwroutine.ExplainForeignScan(fsstate, es);
    }
  }
}

/**
 * Fetch the name of an index in an EXPLAIN
 *
 * We allow plugins to get control here so that plans involving hypothetical
 * indexes can be explained.
 *
 * Note: names returned by this function should be "raw"; the caller will
 * apply quoting if needed.  Formerly the convention was to do quoting here,
 * but we don't want that in non-text output formats.
 */
export function explain_get_index_name(indexId: Oid): Ptr {
  let result: Ptr = null;
  if (explain_get_index_name_hook) {
    result = explain_get_index_name_hook(indexId);
  } else {
    result = null;
  }
  if (result === null) {
    // default behavior: look it up in the catalogs
    result = get_rel_name(indexId);
    if (result === null) {
      throw elog(21, $c, 4241, 'explain_get_index_name')("cache lookup failed for index %u", indexId);
    }
  }
  return result;
}

/**
 * Return whether show_buffer_usage would have anything to print, if given
 * the same 'usage' data.  Note that when the format is anything other than
 * text, we print even if the counters are all zeroes.
 */
export function peek_buffer_usage(es: ExplainState, usage: BufferUsage): boolean {
  let has_shared: boolean = false;
  let has_local: boolean = false;
  let has_temp: boolean = false;
  let has_shared_timing: boolean = false;
  let has_local_timing: boolean = false;
  let has_temp_timing: boolean = false;
  if (usage === null) {
    return false;
  }
  if (es.format !== EXPLAIN_FORMAT_TEXT) {
    return true;
  }
  has_shared = usage.shared_blks_hit > 0 || usage.shared_blks_read > 0 || usage.shared_blks_dirtied > 0 || usage.shared_blks_written > 0;
  has_local = usage.local_blks_hit > 0 || usage.local_blks_read > 0 || usage.local_blks_dirtied > 0 || usage.local_blks_written > 0;
  has_temp = usage.temp_blks_read > 0 || usage.temp_blks_written > 0;
  has_shared_timing = usage.shared_blk_read_time.ticks !== 0n || usage.shared_blk_write_time.ticks !== 0n;
  has_local_timing = usage.local_blk_read_time.ticks !== 0n || usage.local_blk_write_time.ticks !== 0n;
  has_temp_timing = usage.temp_blk_read_time.ticks !== 0n || usage.temp_blk_write_time.ticks !== 0n;
  return has_shared || has_local || has_temp || has_shared_timing || has_local_timing || has_temp_timing;
}

/** Show buffer usage details.  This better be sync with peek_buffer_usage. */
export function show_buffer_usage(es: ExplainState, usage: BufferUsage): void {
  if (es.format === EXPLAIN_FORMAT_TEXT) {
    const has_shared: boolean = usage.shared_blks_hit > 0 || usage.shared_blks_read > 0 || usage.shared_blks_dirtied > 0 || usage.shared_blks_written > 0;
    const has_local: boolean = usage.local_blks_hit > 0 || usage.local_blks_read > 0 || usage.local_blks_dirtied > 0 || usage.local_blks_written > 0;
    const has_temp: boolean = usage.temp_blks_read > 0 || usage.temp_blks_written > 0;
    const has_shared_timing: boolean = usage.shared_blk_read_time.ticks !== 0n || usage.shared_blk_write_time.ticks !== 0n;
    const has_local_timing: boolean = usage.local_blk_read_time.ticks !== 0n || usage.local_blk_write_time.ticks !== 0n;
    const has_temp_timing: boolean = usage.temp_blk_read_time.ticks !== 0n || usage.temp_blk_write_time.ticks !== 0n;
    // Show only positive counter values.
    if (has_shared || has_local || has_temp) {
      ExplainIndentText(es);
      appendStringInfoString(es.str, $("Buffers:"));
      if (has_shared) {
        appendStringInfoString(es.str, $(" shared"));
        if (usage.shared_blks_hit > 0) {
          appendStringInfo(es.str, " hit=%ld", usage.shared_blks_hit);
        }
        if (usage.shared_blks_read > 0) {
          appendStringInfo(es.str, " read=%ld", usage.shared_blks_read);
        }
        if (usage.shared_blks_dirtied > 0) {
          appendStringInfo(es.str, " dirtied=%ld", usage.shared_blks_dirtied);
        }
        if (usage.shared_blks_written > 0) {
          appendStringInfo(es.str, " written=%ld", usage.shared_blks_written);
        }
        if (has_local || has_temp) {
          appendStringInfoChar(es.str, 44 /* ',' */);
        }
      }
      if (has_local) {
        appendStringInfoString(es.str, $(" local"));
        if (usage.local_blks_hit > 0) {
          appendStringInfo(es.str, " hit=%ld", usage.local_blks_hit);
        }
        if (usage.local_blks_read > 0) {
          appendStringInfo(es.str, " read=%ld", usage.local_blks_read);
        }
        if (usage.local_blks_dirtied > 0) {
          appendStringInfo(es.str, " dirtied=%ld", usage.local_blks_dirtied);
        }
        if (usage.local_blks_written > 0) {
          appendStringInfo(es.str, " written=%ld", usage.local_blks_written);
        }
        if (has_temp) {
          appendStringInfoChar(es.str, 44 /* ',' */);
        }
      }
      if (has_temp) {
        appendStringInfoString(es.str, $(" temp"));
        if (usage.temp_blks_read > 0) {
          appendStringInfo(es.str, " read=%ld", usage.temp_blks_read);
        }
        if (usage.temp_blks_written > 0) {
          appendStringInfo(es.str, " written=%ld", usage.temp_blks_written);
        }
      }
      appendStringInfoChar(es.str, 10 /* \xa */);
    }
    // As above, show only positive counter values.
    if (has_shared_timing || has_local_timing || has_temp_timing) {
      ExplainIndentText(es);
      appendStringInfoString(es.str, $("I/O Timings:"));
      if (has_shared_timing) {
        appendStringInfoString(es.str, $(" shared"));
        if (usage.shared_blk_read_time.ticks !== 0n) {
          appendStringInfo(es.str, " read=%0.3f", Number(pg_ticks_to_ns(usage.shared_blk_read_time.ticks)) / 1000000);
        }
        if (usage.shared_blk_write_time.ticks !== 0n) {
          appendStringInfo(es.str, " write=%0.3f", Number(pg_ticks_to_ns(usage.shared_blk_write_time.ticks)) / 1000000);
        }
        if (has_local_timing || has_temp_timing) {
          appendStringInfoChar(es.str, 44 /* ',' */);
        }
      }
      if (has_local_timing) {
        appendStringInfoString(es.str, $(" local"));
        if (usage.local_blk_read_time.ticks !== 0n) {
          appendStringInfo(es.str, " read=%0.3f", Number(pg_ticks_to_ns(usage.local_blk_read_time.ticks)) / 1000000);
        }
        if (usage.local_blk_write_time.ticks !== 0n) {
          appendStringInfo(es.str, " write=%0.3f", Number(pg_ticks_to_ns(usage.local_blk_write_time.ticks)) / 1000000);
        }
        if (has_temp_timing) {
          appendStringInfoChar(es.str, 44 /* ',' */);
        }
      }
      if (has_temp_timing) {
        appendStringInfoString(es.str, $(" temp"));
        if (usage.temp_blk_read_time.ticks !== 0n) {
          appendStringInfo(es.str, " read=%0.3f", Number(pg_ticks_to_ns(usage.temp_blk_read_time.ticks)) / 1000000);
        }
        if (usage.temp_blk_write_time.ticks !== 0n) {
          appendStringInfo(es.str, " write=%0.3f", Number(pg_ticks_to_ns(usage.temp_blk_write_time.ticks)) / 1000000);
        }
      }
      appendStringInfoChar(es.str, 10 /* \xa */);
    }
  } else {
    ExplainPropertyInteger($("Shared Hit Blocks"), null, BigInt(usage.shared_blks_hit), es);
    ExplainPropertyInteger($("Shared Read Blocks"), null, BigInt(usage.shared_blks_read), es);
    ExplainPropertyInteger($("Shared Dirtied Blocks"), null, BigInt(usage.shared_blks_dirtied), es);
    ExplainPropertyInteger($("Shared Written Blocks"), null, BigInt(usage.shared_blks_written), es);
    ExplainPropertyInteger($("Local Hit Blocks"), null, BigInt(usage.local_blks_hit), es);
    ExplainPropertyInteger($("Local Read Blocks"), null, BigInt(usage.local_blks_read), es);
    ExplainPropertyInteger($("Local Dirtied Blocks"), null, BigInt(usage.local_blks_dirtied), es);
    ExplainPropertyInteger($("Local Written Blocks"), null, BigInt(usage.local_blks_written), es);
    ExplainPropertyInteger($("Temp Read Blocks"), null, BigInt(usage.temp_blks_read), es);
    ExplainPropertyInteger($("Temp Written Blocks"), null, BigInt(usage.temp_blks_written), es);
    if (track_io_timing) {
      ExplainPropertyFloat($("Shared I/O Read Time"), $("ms"), Number(pg_ticks_to_ns(usage.shared_blk_read_time.ticks)) / 1000000, 3, es);
      ExplainPropertyFloat($("Shared I/O Write Time"), $("ms"), Number(pg_ticks_to_ns(usage.shared_blk_write_time.ticks)) / 1000000, 3, es);
      ExplainPropertyFloat($("Local I/O Read Time"), $("ms"), Number(pg_ticks_to_ns(usage.local_blk_read_time.ticks)) / 1000000, 3, es);
      ExplainPropertyFloat($("Local I/O Write Time"), $("ms"), Number(pg_ticks_to_ns(usage.local_blk_write_time.ticks)) / 1000000, 3, es);
      ExplainPropertyFloat($("Temp I/O Read Time"), $("ms"), Number(pg_ticks_to_ns(usage.temp_blk_read_time.ticks)) / 1000000, 3, es);
      ExplainPropertyFloat($("Temp I/O Write Time"), $("ms"), Number(pg_ticks_to_ns(usage.temp_blk_write_time.ticks)) / 1000000, 3, es);
    }
  }
}

/** Show WAL usage details. */
export function show_wal_usage(es: ExplainState, usage: WalUsage): void {
  if (es.format === EXPLAIN_FORMAT_TEXT) {
    // Show only positive counter values.
    if (usage.wal_records > 0 || usage.wal_fpi > 0 || usage.wal_bytes > 0 || usage.wal_buffers_full > 0 || usage.wal_fpi_bytes > 0) {
      ExplainIndentText(es);
      appendStringInfoString(es.str, $("WAL:"));
      if (usage.wal_records > 0) {
        appendStringInfo(es.str, " records=%ld", usage.wal_records);
      }
      if (usage.wal_fpi > 0) {
        appendStringInfo(es.str, " fpi=%ld", usage.wal_fpi);
      }
      if (usage.wal_bytes > 0) {
        appendStringInfo(es.str, " bytes=%lu", usage.wal_bytes);
      }
      if (usage.wal_fpi_bytes > 0) {
        appendStringInfo(es.str, " fpi bytes=%lu", usage.wal_fpi_bytes);
      }
      if (usage.wal_buffers_full > 0) {
        appendStringInfo(es.str, " buffers full=%ld", usage.wal_buffers_full);
      }
      appendStringInfoChar(es.str, 10 /* \xa */);
    }
  } else {
    ExplainPropertyInteger($("WAL Records"), null, BigInt(usage.wal_records), es);
    ExplainPropertyInteger($("WAL FPI"), null, BigInt(usage.wal_fpi), es);
    ExplainPropertyUInteger($("WAL Bytes"), null, BigInt(usage.wal_bytes), es);
    ExplainPropertyUInteger($("WAL FPI Bytes"), null, BigInt(usage.wal_fpi_bytes), es);
    ExplainPropertyInteger($("WAL Buffers Full"), null, BigInt(usage.wal_buffers_full), es);
  }
}

/** Show memory usage details. */
export function show_memory_counters(es: ExplainState, mem_counters: MemoryContextCounters): void {
  const memUsedkB: bigint = BigInt(Math.trunc((mem_counters.totalspace - mem_counters.freespace + 1023) / 1024));
  const memAllocatedkB: bigint = BigInt(Math.trunc((mem_counters.totalspace + 1023) / 1024));
  if (es.format === EXPLAIN_FORMAT_TEXT) {
    ExplainIndentText(es);
    appendStringInfo(es.str, "Memory: used=%ldkB  allocated=%ldkB", memUsedkB, memAllocatedkB);
    appendStringInfoChar(es.str, 10 /* \xa */);
  } else {
    ExplainPropertyInteger($("Memory Used"), $("kB"), memUsedkB, es);
    ExplainPropertyInteger($("Memory Allocated"), $("kB"), memAllocatedkB, es);
  }
}

/** Add some additional details about an IndexScan or IndexOnlyScan */
export function ExplainIndexScanDetails(indexid: Oid, indexorderdir: ScanDirection, es: ExplainState): void {
  const indexname: Ptr = explain_get_index_name(indexid);
  if (es.format === EXPLAIN_FORMAT_TEXT) {
    if ((indexorderdir | 0) === BackwardScanDirection) {
      appendStringInfoString(es.str, $(" Backward"));
    }
    appendStringInfo(es.str, " using %s", quote_identifier(indexname));
  } else {
    let scandir: Ptr = null;
    switch (indexorderdir | 0) {
      case BackwardScanDirection:
        scandir = $("Backward");
        break;
      case ForwardScanDirection:
        scandir = $("Forward");
        break;
      default:
        scandir = $("???");
        break;
    }
    ExplainPropertyText($("Scan Direction"), scandir, es);
    ExplainPropertyText($("Index Name"), indexname, es);
  }
}

/** Show the target of a Scan node */
export function ExplainScanTarget(plan: Scan, es: ExplainState): void {
  ExplainTargetRel(plan, plan.scanrelid, es);
}

/**
 * Show the target of a ModifyTable node
 *
 * Here we show the nominal target (ie, the relation that was named in the
 * original query).  If the actual target(s) is/are different, we'll show them
 * in show_modifytable_info().
 */
export function ExplainModifyTarget(plan: ModifyTable, es: ExplainState): void {
  ExplainTargetRel(plan, plan.nominalRelation, es);
}

/** Show the target relation of a scan or modify node */
export function ExplainTargetRel(plan: Plan, rti: Index, es: ExplainState): void {
  let objectname: Ptr = null;
  let namespace: Ptr = null;
  let objecttag: Ptr = null;
  let rte: RangeTblEntry = null;
  let refname: Ptr = null;
  rte = list_nth(es.rtable, (rti - 1) >>> 0 | 0);
  refname = list_nth(es.rtable_names, (rti - 1) >>> 0 | 0);
  if (refname === null) {
    refname = rte.eref.aliasname;
  }
  switch ((plan as any as Node).type) {
    case T_SeqScan:
    case T_SampleScan:
    case T_IndexScan:
    case T_IndexOnlyScan:
    case T_BitmapHeapScan:
    case T_TidScan:
    case T_TidRangeScan:
    case T_ForeignScan:
    case T_CustomScan:
    case T_ModifyTable:
      // Assert it's on a real relation
      objectname = get_rel_name(rte.relid);
      if (es.verbose) {
        namespace = get_namespace_name_or_temp(get_rel_namespace(rte.relid));
      }
      objecttag = $("Relation Name");
      break;
    case T_FunctionScan:
      {
        const fscan: FunctionScan = plan as any as FunctionScan;
        // Assert it's on a RangeFunction
        // If the expression is still a function call of a single
        // function, we can get the real name of the function.
        // Otherwise, punt.  (Even if it was a single function call
        // originally, the optimizer could have simplified it away.)
        if (list_length(fscan.functions) === 1) {
          const rtfunc: RangeTblFunction = list_nth_cell(fscan.functions, 0).ptr_value;
          if (rtfunc.funcexpr.type === T_FuncExpr) {
            const funcexpr: FuncExpr = rtfunc.funcexpr as any as FuncExpr;
            const funcid: Oid = funcexpr.funcid;
            objectname = get_func_name(funcid);
            if (es.verbose) {
              namespace = get_namespace_name_or_temp(get_func_namespace(funcid));
            }
          }
        }
        objecttag = $("Function Name");
      }
      break;
    case T_TableFuncScan:
      {
        const tablefunc: TableFunc = (plan as any as TableFuncScan).tablefunc;
        switch (tablefunc.functype) {
          case TFT_XMLTABLE:
            objectname = $("xmltable");
            break;
          case TFT_JSON_TABLE:
            objectname = $("json_table");
            break;
          default:
            throw elog(21, $c, 4670, 'ExplainTargetRel')("invalid TableFunc type %d", tablefunc.functype | 0);
        }
        objecttag = $("Table Function Name");
      }
      break;
    case T_ValuesScan:
      break;
    case T_CteScan:
      // Assert it's on a non-self-reference CTE
      objectname = rte.ctename;
      objecttag = $("CTE Name");
      break;
    case T_NamedTuplestoreScan:
      objectname = rte.enrname;
      objecttag = $("Tuplestore Name");
      break;
    case T_WorkTableScan:
      // Assert it's on a self-reference CTE
      objectname = rte.ctename;
      objecttag = $("CTE Name");
      break;
    default:
      break;
  }
  if (es.format === EXPLAIN_FORMAT_TEXT) {
    appendStringInfoString(es.str, $(" on"));
    if (namespace !== null) {
      appendStringInfo(es.str, " %s.%s", quote_identifier(namespace), quote_identifier(objectname));
    } else if (objectname !== null) {
      appendStringInfo(es.str, " %s", quote_identifier(objectname));
    }
    if (objectname === null || strcmp(refname, objectname) !== 0) {
      appendStringInfo(es.str, " %s", quote_identifier(refname));
    }
  } else {
    if (objecttag !== null && objectname !== null) {
      ExplainPropertyText(objecttag, objectname, es);
    }
    if (namespace !== null) {
      ExplainPropertyText($("Schema"), namespace, es);
    }
    ExplainPropertyText($("Alias"), refname, es);
  }
}

/**
 * Show extra information for a ModifyTable node
 *
 * We have three objectives here.  First, if there's more than one target
 * table or it's different from the nominal target, identify the actual
 * target(s).  Second, give FDWs a chance to display extra info about foreign
 * targets.  Third, show information about ON CONFLICT.
 */
export function show_modifytable_info(mtstate: ModifyTableState, ancestors: List, es: ExplainState): void {
  const node: ModifyTable = mtstate.plan as any as ModifyTable;
  let operation: Ptr = null;
  let foperation: Ptr = null;
  let labeltargets: boolean = false;
  let j: number = 0;
  let idxNames: List = null;
  let lst: ListCell = null;
  switch (node.operation) {
    case CMD_INSERT:
      operation = $("Insert");
      foperation = $("Foreign Insert");
      break;
    case CMD_UPDATE:
      operation = $("Update");
      foperation = $("Foreign Update");
      break;
    case CMD_DELETE:
      operation = $("Delete");
      foperation = $("Foreign Delete");
      break;
    case CMD_MERGE:
      operation = $("Merge");
      // XXX unsupported for now, but avoid compiler noise
      foperation = $("Foreign Merge");
      break;
    default:
      operation = $("???");
      foperation = $("Foreign ???");
      break;
  }
  // Should we explicitly label target relations?
  //
  // If there's only one target relation, do not list it if it's the
  // relation named in the query, or if it has been pruned.  (Normally
  // mtstate->resultRelInfo doesn't include pruned relations, but a single
  // pruned target relation may be present, if all other target relations
  // have been pruned.  See ExecInitModifyTable().)
  labeltargets = mtstate.mt_nrels > 1 || mtstate.mt_nrels === 1 && mtstate.resultRelInfo.ri_RangeTableIndex !== node.nominalRelation && bms_is_member(mtstate.resultRelInfo.ri_RangeTableIndex | 0, mtstate.state.es_unpruned_relids);
  if (labeltargets) {
    ExplainOpenGroup($("Target Tables"), $("Target Tables"), false, es);
  }
  for (j = 0; j < mtstate.mt_nrels; j++) {
    const resultRelInfo: ResultRelInfo = ResultRelInfo.at(mtstate.resultRelInfo, j);
    const fdwroutine: FdwRoutine = resultRelInfo.ri_FdwRoutine;
    if (labeltargets) {
      // Open a group for this target
      ExplainOpenGroup($("Target Table"), null, true, es);
      // In text mode, decorate each target with operation type, so that
      // ExplainTargetRel's output of " on foo" will read nicely.
      if (es.format === EXPLAIN_FORMAT_TEXT) {
        ExplainIndentText(es);
        appendStringInfoString(es.str, fdwroutine ? foperation : operation);
      }
      // Identify target
      ExplainTargetRel(node, resultRelInfo.ri_RangeTableIndex, es);
      if (es.format === EXPLAIN_FORMAT_TEXT) {
        appendStringInfoChar(es.str, 10 /* \xa */);
        es.indent++;
      }
    }
    // Give FDW a chance if needed
    if (!resultRelInfo.ri_usesFdwDirectModify && fdwroutine !== null && fdwroutine.ExplainForeignModify !== null) {
      const fdw_private: List = list_nth(mtstate.mt_fdwPrivLists, j);
      fdwroutine.ExplainForeignModify(mtstate, resultRelInfo, fdw_private, j, es);
    }
    if (labeltargets) {
      // Undo the indentation we added in text format
      if (es.format === EXPLAIN_FORMAT_TEXT) {
        es.indent--;
      }
      // Close the group
      ExplainCloseGroup($("Target Table"), null, true, es);
    }
  }
  // Gather names of ON CONFLICT arbiter indexes
  for (let lst__state = { l: node.arbiterIndexes, i: 0 } as ForEachState; lst__state.l !== null && lst__state.i < lst__state.l.length ? (lst = ListCell.at(lst__state.l.elements, lst__state.i), 1) : (lst = null, 0); lst__state.i++) {
    const indexname: Ptr = get_rel_name(lst.oid_value);
    idxNames = lappend(idxNames, indexname);
  }
  if (node.onConflictAction !== ONCONFLICT_NONE) {
    let resolution: Ptr = null;
    if (node.onConflictAction === ONCONFLICT_NOTHING) {
      resolution = $("NOTHING");
    } else if (node.onConflictAction === ONCONFLICT_UPDATE) {
      resolution = $("UPDATE");
    } else {
      switch (node.onConflictLockStrength) {
        case LCS_NONE:
          resolution = $("SELECT");
          break;
        case LCS_FORKEYSHARE:
          resolution = $("SELECT FOR KEY SHARE");
          break;
        case LCS_FORSHARE:
          resolution = $("SELECT FOR SHARE");
          break;
        case LCS_FORNOKEYUPDATE:
          resolution = $("SELECT FOR NO KEY UPDATE");
          break;
        case LCS_FORUPDATE:
          resolution = $("SELECT FOR UPDATE");
          break;
      }
    }
    ExplainPropertyText($("Conflict Resolution"), resolution, es);
    // Don't display arbiter indexes at all when DO NOTHING variant
    // implicitly ignores all conflicts
    if (idxNames) {
      ExplainPropertyList($("Conflict Arbiter Indexes"), idxNames, es);
    }
    // ON CONFLICT DO SELECT/UPDATE WHERE qual is specially displayed
    if (node.onConflictWhere) {
      show_upper_qual(node.onConflictWhere as any as List, $("Conflict Filter"), mtstate, ancestors, es);
      show_instrumentation_count($("Rows Removed by Conflict Filter"), 1, mtstate, es);
    }
    // EXPLAIN ANALYZE display of actual outcome for each tuple proposed
    if (es.analyze && mtstate.instrument !== null) {
      let total: number = 0;
      let insert_path: number = 0;
      let other_path: number = 0;
      InstrEndLoop(mtstate.lefttree.instrument);
      // count the number of source rows
      total = mtstate.lefttree.instrument.ntuples;
      other_path = mtstate.instrument.ntuples2;
      insert_path = total - other_path;
      ExplainPropertyFloat($("Tuples Inserted"), null, insert_path, 0, es);
      ExplainPropertyFloat($("Conflicting Tuples"), null, other_path, 0, es);
    }
  } else if (node.operation === CMD_MERGE) {
    // EXPLAIN ANALYZE display of tuples processed
    if (es.analyze && mtstate.instrument !== null) {
      let total: number = 0;
      let insert_path: number = 0;
      let update_path: number = 0;
      let delete_path: number = 0;
      let skipped_path: number = 0;
      InstrEndLoop(mtstate.lefttree.instrument);
      // count the number of source rows
      total = mtstate.lefttree.instrument.ntuples;
      insert_path = mtstate.mt_merge_inserted;
      update_path = mtstate.mt_merge_updated;
      delete_path = mtstate.mt_merge_deleted;
      skipped_path = total - insert_path - update_path - delete_path;
      if (es.format === EXPLAIN_FORMAT_TEXT) {
        if (total > 0) {
          ExplainIndentText(es);
          appendStringInfoString(es.str, $("Tuples:"));
          if (insert_path > 0) {
            appendStringInfo(es.str, " inserted=%.0f", insert_path);
          }
          if (update_path > 0) {
            appendStringInfo(es.str, " updated=%.0f", update_path);
          }
          if (delete_path > 0) {
            appendStringInfo(es.str, " deleted=%.0f", delete_path);
          }
          if (skipped_path > 0) {
            appendStringInfo(es.str, " skipped=%.0f", skipped_path);
          }
          appendStringInfoChar(es.str, 10 /* \xa */);
        }
      } else {
        ExplainPropertyFloat($("Tuples Inserted"), null, insert_path, 0, es);
        ExplainPropertyFloat($("Tuples Updated"), null, update_path, 0, es);
        ExplainPropertyFloat($("Tuples Deleted"), null, delete_path, 0, es);
        ExplainPropertyFloat($("Tuples Skipped"), null, skipped_path, 0, es);
      }
    }
  }
  if (labeltargets) {
    ExplainCloseGroup($("Target Tables"), $("Target Tables"), false, es);
  }
}

/** Explain what a "Result" node replaced. */
export function show_result_replacement_info(result: Result, es: ExplainState): void {
  let nrels: number = 0;
  let rti: number = -1;
  let found_non_result: boolean = false;
  let replacement_type: Ptr = $("???");
  // If the Result node has a subplan, it didn't replace anything.
  if (result.lefttree !== null) {
    return;
  }
  // Gating result nodes should have a subplan, and we don't.
  switch (result.result_type) {
    case RESULT_TYPE_GATING:
      replacement_type = $("Gating");
      break;
    case RESULT_TYPE_SCAN:
      replacement_type = $("Scan");
      break;
    case RESULT_TYPE_JOIN:
      replacement_type = $("Join");
      break;
    case RESULT_TYPE_UPPER:
      // a small white lie
      replacement_type = $("Aggregate");
      break;
    case RESULT_TYPE_MINMAX:
      replacement_type = $("MinMaxAggregate");
      break;
  }
  const buf = new StringInfoData();
  // Build up a comma-separated list of user-facing names for the range
  // table entries in the relids set.
  initStringInfo(buf);
  while ((rti = bms_next_member(result.relids, rti)) >= 0) {
    const rte: RangeTblEntry = list_nth(es.rtable, rti - 1);
    let refname: Ptr = null;
    // add_outer_joins_to_relids will add join RTIs to the relids set of a
    // join; if that join is then replaced with a Result node, we may see
    // such RTIs here. But we want to completely ignore those here,
    // because "a LEFT JOIN b ON whatever" is a join between a and b, not
    // a join between a, b, and an unnamed join.
    if (rte.rtekind === RTE_JOIN) {
      continue;
    }
    // Count the number of rels that aren't ignored completely.
    ++nrels;
    // Work out what reference name to use and add it to the string.
    refname = list_nth(es.rtable_names, rti - 1);
    if (refname === null) {
      refname = rte.eref.aliasname;
    }
    if (buf.len > 0) {
      appendStringInfoString(buf, $(", "));
    }
    appendStringInfoString(buf, refname);
    // Keep track of whether we see anything other than RTE_RESULT.
    if (rte.rtekind !== RTE_RESULT) {
      found_non_result = true;
    }
  }
  // If this Result node is because of a single RTE that is RTE_RESULT, it
  // is not really replacing anything at all, because there's no other
  // method for implementing a scan of such an RTE, so we don't display the
  // Replaces line in such cases.
  if (nrels <= 1 && !found_non_result && result.result_type === RESULT_TYPE_SCAN) {
    return;
  }
  // Say what we replaced, with list of rels if available.
  if (buf.len === 0) {
    ExplainPropertyText($("Replaces"), replacement_type, es);
  } else {
    const s: Ptr = psprintf("%s on %s", replacement_type, buf.data);
    ExplainPropertyText($("Replaces"), s, es);
  }
}

/**
 * Explain the constituent plans of an Append, MergeAppend,
 * BitmapAnd, or BitmapOr node.
 *
 * The ancestors list should already contain the immediate parent of these
 * plans.
 */
export function ExplainMemberNodes(planstates: Arr<PlanState>, nplans: number, ancestors: List, es: ExplainState): void {
  let j: number = 0;
  for (j = 0; j < nplans; j++) {
    ExplainNode(planstates[j], ancestors, $("Member"), null, es);
  }
}

/**
 * Report about any pruned subnodes of an Append or MergeAppend node.
 *
 * nplans indicates the number of live subplans.
 * nchildren indicates the original number of subnodes in the Plan;
 * some of these may have been pruned by the run-time pruning code.
 */
export function ExplainMissingMembers(nplans: number, nchildren: number, es: ExplainState): void {
  if (nplans < nchildren || es.format !== EXPLAIN_FORMAT_TEXT) {
    ExplainPropertyInteger($("Subplans Removed"), null, BigInt(nchildren - nplans), es);
  }
}

/**
 * Explain a list of SubPlans (or initPlans, which also use SubPlan nodes).
 *
 * The ancestors list should already contain the immediate parent of these
 * SubPlans.
 */
export function ExplainSubPlans(plans: List, ancestors: List, relationship: Ptr, es: ExplainState): void {
  let lst: ListCell = null;
  for (let lst__state = { l: plans, i: 0 } as ForEachState; lst__state.l !== null && lst__state.i < lst__state.l.length ? (lst = ListCell.at(lst__state.l.elements, lst__state.i), 1) : (lst = null, 0); lst__state.i++) {
    const sps: SubPlanState = lst.ptr_value;
    const sp: SubPlan = sps.subplan;
    let cooked_plan_name: Ptr = null;
    // There can be multiple SubPlan nodes referencing the same physical
    // subplan (same plan_id, which is its index in PlannedStmt.subplans).
    // We should print a subplan only once, so track which ones we already
    // printed.  This state must be global across the plan tree, since the
    // duplicate nodes could be in different plan nodes, eg both a bitmap
    // indexscan's indexqual and its parent heapscan's recheck qual.  (We
    // do not worry too much about which plan node we show the subplan as
    // attached to in such cases.)
    if (bms_is_member(sp.plan_id, es.printed_subplans)) {
      continue;
    }
    es.printed_subplans = bms_add_member(es.printed_subplans, sp.plan_id);
    // Treat the SubPlan node as an ancestor of the plan node(s) within
    // it, so that ruleutils.c can find the referents of subplan
    // parameters.
    ancestors = lcons(sp, ancestors);
    // The plan has a name like exists_1 or rowcompare_2, but here we want
    // to prefix that with CTE, InitPlan, or SubPlan, as appropriate, for
    // display purposes.
    if (sp.subLinkType === CTE_SUBLINK) {
      cooked_plan_name = psprintf("CTE %s", sp.plan_name);
    } else if (sp.isInitPlan) {
      cooked_plan_name = psprintf("InitPlan %s", sp.plan_name);
    } else {
      cooked_plan_name = psprintf("SubPlan %s", sp.plan_name);
    }
    ExplainNode(sps.planstate, ancestors, relationship, cooked_plan_name, es);
    ancestors = list_delete_first(ancestors);
  }
}

/** Explain a list of children of a CustomScan. */
export function ExplainCustomChildren(css: CustomScanState, ancestors: List, es: ExplainState): void {
  let cell: ListCell = null;
  const label: Ptr = list_length(css.custom_ps) !== 1 ? $("children") : $("child");
  for (let cell__state = { l: css.custom_ps, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    ExplainNode(cell.ptr_value, ancestors, label, null, es);
  }
}

/**
 * Create a per-plan-node workspace for collecting per-worker data.
 *
 * Output related to each worker will be temporarily "set aside" into a
 * separate buffer, which we'll merge into the main output stream once
 * we've processed all data for the plan node.  This makes it feasible to
 * generate a coherent sub-group of fields for each worker, even though the
 * code that produces the fields is in several different places in this file.
 * Formatting of such a set-aside field group is managed by
 * ExplainOpenSetAsideGroup and ExplainSaveGroup/ExplainRestoreGroup.
 */
export function ExplainCreateWorkersState(num_workers: number): ExplainWorkersState {
  let wstate: ExplainWorkersState = null;
  wstate = new ExplainWorkersState();
  wstate.num_workers = num_workers;
  wstate.worker_inited = newArray(num_workers, false);
  wstate.worker_str = allocObjs(StringInfoData, num_workers);
  wstate.worker_state_save = numbers(Int32Array, num_workers);
  return wstate;
}

/** Begin or resume output into the set-aside group for worker N. */
export function ExplainOpenWorker(n: number, es: ExplainState): void {
  const wstate: ExplainWorkersState = es.workers_state;
  // Save prior output buffer pointer
  wstate.prev_str = es.str;
  if (!wstate.worker_inited[n]) {
    // First time through, so create the buffer for this worker
    initStringInfo(StringInfoData.at(wstate.worker_str, n));
    es.str = StringInfoData.at(wstate.worker_str, n);
    // Push suitable initial formatting state for this worker's field
    // group.  We allow one extra logical nesting level, since this group
    // will eventually be wrapped in an outer "Workers" group.
    ExplainOpenSetAsideGroup($("Worker"), null, true, 2, es);
    // In non-TEXT formats we always emit a "Worker Number" field, even if
    // there's no other data for this worker.
    if (es.format !== EXPLAIN_FORMAT_TEXT) {
      ExplainPropertyInteger($("Worker Number"), null, BigInt(n), es);
    }
    wstate.worker_inited[n] = true;
  } else {
    // Resuming output for a worker we've already emitted some data for
    es.str = StringInfoData.at(wstate.worker_str, n);
    // Restore formatting state saved by last ExplainCloseWorker()
    ExplainRestoreGroup(es, 2, subArr(wstate.worker_state_save, n));
  }
  // In TEXT format, prefix the first output line for this worker with
  // "Worker N:".  Then, any additional lines should be indented one more
  // stop than the "Worker N" line is.
  if (es.format === EXPLAIN_FORMAT_TEXT) {
    if (es.str.len === 0) {
      ExplainIndentText(es);
      appendStringInfo(es.str, "Worker %d:  ", n);
    }
    es.indent++;
  }
}

/** End output for worker N --- must pair with previous ExplainOpenWorker call */
export function ExplainCloseWorker(n: number, es: ExplainState): void {
  const wstate: ExplainWorkersState = es.workers_state;
  // Save formatting state in case we do another ExplainOpenWorker(), then
  // pop the formatting stack.
  ExplainSaveGroup(es, 2, subArr(wstate.worker_state_save, n));
  // In TEXT format, if we didn't actually produce any output line(s) then
  // truncate off the partial line emitted by ExplainOpenWorker.  (This is
  // to avoid bogus output if, say, show_buffer_usage chooses not to print
  // anything for the worker.)  Also fix up the indent level.
  if (es.format === EXPLAIN_FORMAT_TEXT) {
    while (es.str.len > 0 && es.str.data.$i8(es.str.len - 1) !== 10 /* \xa */) {
      es.str.data.$put(--es.str.len, 0 /* \x0 */);
    }
    es.indent--;
  }
  // Restore prior output buffer pointer
  es.str = wstate.prev_str;
}

/** Print per-worker info for current node, then free the ExplainWorkersState. */
export function ExplainFlushWorkersState(es: ExplainState): void {
  const wstate: ExplainWorkersState = es.workers_state;
  ExplainOpenGroup($("Workers"), $("Workers"), false, es);
  for (let i: number = 0; i < wstate.num_workers; i++) {
    if (wstate.worker_inited[i]) {
      // This must match previous ExplainOpenSetAsideGroup call
      ExplainOpenGroup($("Worker"), null, true, es);
      appendStringInfoString(es.str, StringInfoData.at(wstate.worker_str, i).data);
      ExplainCloseGroup($("Worker"), null, true, es);
      pfree(StringInfoData.at(wstate.worker_str, i).data);
    }
  }
  ExplainCloseGroup($("Workers"), $("Workers"), false, es);
  pfree(typed(wstate.worker_inited, "bool"));
  pfree(wstate.worker_str);
  pfree(typed(wstate.worker_state_save, "i32"));
  pfree(wstate);
}

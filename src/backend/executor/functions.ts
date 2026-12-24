// functions.c
//   Execution of SQL-language functions
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/functions.c
import { CreateTupleDescCopy } from '../access/common/tupdesc.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { ExecFilterJunk, ExecInitJunkFilter, ExecInitJunkFilterConversion } from './execJunk.ts';
import { ExecutorEnd, ExecutorFinish, ExecutorRun, ExecutorStart } from './execMain.ts';
import { BlessTupleDesc, ExecFetchSlotHeapTupleDatum, MakeSingleTupleTableSlot, TTSOpsMinimalTuple } from './execTuples.ts';
import { ExecCleanTargetListLength, RegisterExprContextCallback, UnregisterExprContextCallback } from './execUtils.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { lappend, list_make1_impl } from '../nodes/list.ts';
import { makeAlias, makeConst, makeFromExpr, makeTargetEntry, makeVarFromTargetEntry } from '../nodes/makefuncs.ts';
import { exprType } from '../nodes/nodeFuncs.ts';
import { makeParamList } from '../nodes/params.ts';
import { stringToNode } from '../nodes/read.ts';
import { makeString } from '../nodes/value.ts';
import { coerce_to_target_type } from '../parser/parse_coerce.ts';
import { assign_expr_collations } from '../parser/parse_collate.ts';
import { ParseFuncOrColumn } from '../parser/parse_func.ts';
import { AcquireRewriteLocks } from '../rewrite/rewriteHandler.ts';
import { CreateDestReceiver, None_Receiver } from '../tcop/dest.ts';
import { pg_analyze_and_rewrite_withcb, pg_parse_query, pg_rewrite_query } from '../tcop/postgres.ts';
import { CreateQueryDesc, FreeQueryDesc } from '../tcop/pquery.ts';
import { CommandIsReadOnly, CreateCommandTag, ProcessUtility } from '../tcop/utility.ts';
import { datumCopy } from '../utils/adt/datum.ts';
import { MakeExpandedObjectReadOnlyInternal } from '../utils/adt/expandeddatum.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { text_to_cstring } from '../utils/adt/varlena.ts';
import { cached_function_compile } from '../utils/cache/funccache.ts';
import { get_typcollation, get_typlen, get_typlenbyval, get_typtype, type_is_rowtype } from '../utils/cache/lsyscache.ts';
import { CompleteCachedPlan, CreateCachedPlan, CreateCachedPlanForQuery, DropCachedPlan, GetCachedPlan, ReleaseCachedPlan, SaveCachedPlan, SetPostRewriteHook } from '../utils/cache/plancache.ts';
import { SysCacheGetAttr, SysCacheGetAttrNotNull } from '../utils/cache/syscache.ts';
import { errcode, errcontext_msg, errdetail, errmsg, error_context_stack, errposition, geterrposition, internalerrposition, internalerrquery, set_error_context_stack } from '../utils/error/elog.ts';
import { get_call_expr_argtype } from '../utils/fmgr/fmgr.ts';
import { get_call_result_type, get_func_input_arg_names } from '../utils/fmgr/funcapi.ts';
import { work_mem } from '../utils/init/globals.ts';
import { CacheMemoryContext, CurrentMemoryContext, MemoryContextDelete, MemoryContextRegisterResetCallback, MemoryContextReset, MemoryContextSetIdentifier, MemoryContextSetParent, MemoryContextStrdup, pstrdup } from '../utils/mmgr/mcxt.ts';
import { CurrentResourceOwner } from '../utils/resowner/resowner.ts';
import { tuplestore_begin_heap, tuplestore_end, tuplestore_puttupleslot } from '../utils/sort/tuplestore.ts';
import { GetActiveSnapshot, GetTransactionSnapshot, PopActiveSnapshot, PushActiveSnapshot, UpdateActiveSnapshotCommandId } from '../utils/time/snapmgr.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../include/access/tupdesc.inline.ts';
import { FormData_pg_proc } from '../../include/catalog/pg_proc.ts';
import { Anum_pg_proc_proargmodes, Anum_pg_proc_proargnames, Anum_pg_proc_prosqlbody, Anum_pg_proc_prosrc, PROKIND_PROCEDURE, PROVOLATILE_VOLATILE } from '../../include/catalog/pg_proc_d.ts';
import { INT4OID, RECORDOID, TYPTYPE_BASE, TYPTYPE_COMPOSITE, TYPTYPE_DOMAIN, TYPTYPE_ENUM, TYPTYPE_MULTIRANGE, TYPTYPE_RANGE, VOIDOID } from '../../include/catalog/pg_type_d.ts';
import { PROCNAMEARGSNSP, PROCOID } from '../../include/catalog/syscache_ids.ts';
import { EXEC_FLAG_SKIP_TRIGGERS } from '../../include/executor/executor.ts';
import { SQLFunctionParseInfo } from '../../include/executor/functions.ts';
import { ExecClearTuple, ExecMaterializeSlot, slot_getattr } from '../../include/executor/tuptable.inline.ts';
import { ExprEndResult, ExprMultipleResult, SFRM_Materialize, SFRM_Materialize_Preferred, SFRM_Materialize_Random, SFRM_ValuePerCall } from '../../include/nodes/execnodes.ts';
import { CMD_DELETE, CMD_INSERT, CMD_MERGE, CMD_SELECT, CMD_UPDATE, CMD_UTILITY, T_A_Star, T_CallStmt, T_CopyStmt, T_List, T_Param, T_Query, T_RangeTblEntry, T_RangeTblRef, T_ReturnSetInfo, T_TransactionStmt } from '../../include/nodes/nodes.ts';
import { PARAM_FLAG_CONST } from '../../include/nodes/params.ts';
import { CURSOR_OPT_NO_SCROLL, CURSOR_OPT_PARALLEL_OK, Query, RTE_SUBQUERY, RangeTblEntry } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_last_cell, list_length, list_make_ptr_cell, list_nth, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { COERCE_IMPLICIT_CAST, COERCION_ASSIGNMENT, PARAM_EXTERN, Param, RangeTblRef } from '../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { DestReceiver, DestSQLFunction } from '../../include/tcop/dest.ts';
import { PROCESS_UTILITY_QUERY } from '../../include/tcop/utility.ts';
import { CreateCommandName } from '../../include/tcop/utility.inline.ts';
import { ErrorContextCallback } from '../../include/utils/elog.ts';
import { CachedFunction } from '../../include/utils/funccache.ts';
import { MemoryContextCallback } from '../../include/utils/palloc.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocObjs, bare, copyNumbers, elemAt, fieldBox, makeNode, numbers, reallocOf, sizeof, toInt16 } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../runtime/memory.ts';
import type { Tuplestorestate } from '../utils/sort/tuplestore.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { QueryDesc } from '../../include/executor/execdesc.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { FmgrInfo, FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { JunkFilter, ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ParamExternData, ParamListInfoData } from '../../include/nodes/params.ts';
import type { CallStmt, ColumnRef, CopyStmt, ParamRef, RawStmt } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { PlannedStmt } from '../../include/nodes/plannodes.ts';
import type { Expr, TargetEntry, Var } from '../../include/nodes/primnodes.ts';
import type { String } from '../../include/nodes/value.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { CachedFunctionHashKey } from '../../include/utils/funccache.ts';
import type { CachedPlan, CachedPlanSource } from '../../include/utils/plancache.ts';
import type { ResourceOwnerData } from '../../include/utils/resowner.ts';

/**
 * We have an execution_state record for each query in a function.  Each
 * record references a plantree for its query.  If the query is currently in
 * F_EXEC_RUN state then there's a QueryDesc too.
 *
 * The "next" fields chain together all the execution_state records generated
 * from a single original parsetree.  (There will only be more than one in
 * case of rule expansion of the original parsetree.)  The chain structure is
 * quite vestigial at this point, because we allocate the records in an array
 * for ease of memory management.  But we'll get rid of it some other day.
 */

export const F_EXEC_START: number = 0;
export const F_EXEC_RUN: number = 1;
export const F_EXEC_DONE: number = 2;

export type ExecStatus = number;

/** Specialized DestReceiver for collecting query output in a SQL function */
export class DR_sqlfunction extends bare(DestReceiver) {
  /** where to put result tuples, or NULL */
  tstore: Tuplestorestate = null;
  /** filter to convert tuple type */
  filter: JunkFilter = null;
  constructor() { super(); this.receiveSlot = null; this.rStartup = null; this.rShutdown = null; this.rDestroy = null; this.mydest = 0; }
  $copy(s: any): void { super.$copy(s); this.tstore = s.tstore; this.filter = s.filter; }
  $clear(): void { super.$clear(); this.tstore = null; this.filter = null; }
  static at(p: DR_sqlfunction, i: number): DR_sqlfunction { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["tstore", 40, "ptr", 0], ["filter", 48, "ptr", 0]];
}

export class execution_state extends Struct {
  next: execution_state = null;
  status: number = 0;
  /** true if this query produces func's result */
  setsResult: boolean = false;
  /** true if should fetch one row at a time */
  lazyEval: boolean = false;
  /** plan for this query */
  stmt: PlannedStmt = null;
  /** null unless status == RUN */
  qd: QueryDesc = null;
  $copy(s: any): void { this.next = s.next; this.status = s.status; this.setsResult = s.setsResult; this.lazyEval = s.lazyEval; this.stmt = s.stmt; this.qd = s.qd; }
  $clear(): void { this.next = null; this.status = 0; this.setsResult = false; this.lazyEval = false; this.stmt = null; this.qd = null; }
  static at(p: execution_state, i: number): execution_state { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["next", 0, "ptr", 0], ["status", 8, "e32", 0], ["setsResult", 12, "bool", 0], ["lazyEval", 13, "bool", 0], ["stmt", 16, "ptr", 0], ["qd", 24, "ptr", 0]];
}

export class SQLFunctionHashEntry extends bare(CachedFunction) {
  /** function name (for error msgs) */
  fname: Ptr = null;
  /** function body text (for error msgs) */
  src: Ptr = null;
  /** data for parser callback hooks */
  pinfo: SQLFunctionParseInfo = null;
  /** lengths of the input argument types */
  argtyplen: Arr<number> = null;
  /** actual return type */
  rettype: Oid = 0;
  /** length of the return type */
  typlen$v: number = 0;
  typlen$p: Arr<number> = null;
  get typlen(): number { const p = this.typlen$p; return p === null ? this.typlen$v : p[0]; }
  set typlen(v: number) { const p = this.typlen$p; if (p === null) this.typlen$v = v; else p[0] = v; }
  get typlen$(): Arr<number> { return (this.typlen$p ??= fieldBox(this.typlen$v, "i16")); }
  /** true if return type is pass by value */
  typbyval$v: boolean = false;
  typbyval$p: Arr<boolean> = null;
  get typbyval(): boolean { const p = this.typbyval$p; return p === null ? this.typbyval$v : p[0]; }
  set typbyval(v: boolean) { const p = this.typbyval$p; if (p === null) this.typbyval$v = v; else p[0] = v; }
  get typbyval$(): Arr<boolean> { return (this.typbyval$p ??= fieldBox(this.typbyval$v, "bool")); }
  /** true if returning multiple rows */
  returnsSet: boolean = false;
  /** true if returning whole tuple result */
  returnsTuple: boolean = false;
  /** true to run in "read only" mode */
  readonly_func: boolean = false;
  /** prokind from pg_proc row */
  prokind: number = 0;
  /** result tuple descriptor */
  rettupdesc: TupleDescData = null;
  /** RawStmts or Queries read from pg_proc */
  source_list: List = null;
  /** original length of source_list */
  num_queries: number = 0;
  /** true if source_list contains RawStmts */
  raw_source: boolean = false;
  /** CachedPlanSources for fn's queries */
  plansource_list: List = null;
  /** memory context holding source_list */
  pcontext: MemoryContextData = null;
  /** memory context holding all else */
  hcontext: MemoryContextData = null;
  constructor() { super(); this.fn_hashkey = null; this.fn_xmin = 0; this.fn_tid = ItemPointerData.alloc(); this.dcallback = null; this.use_count = 0n; }
  $copy(s: any): void { super.$copy(s); this.fname = s.fname; this.src = s.src; this.pinfo = s.pinfo; this.argtyplen = s.argtyplen; this.rettype = s.rettype; this.typlen = s.typlen; this.typbyval = s.typbyval; this.returnsSet = s.returnsSet; this.returnsTuple = s.returnsTuple; this.readonly_func = s.readonly_func; this.prokind = s.prokind; this.rettupdesc = s.rettupdesc; this.source_list = s.source_list; this.num_queries = s.num_queries; this.raw_source = s.raw_source; this.plansource_list = s.plansource_list; this.pcontext = s.pcontext; this.hcontext = s.hcontext; }
  $clear(): void { super.$clear(); this.fname = null; this.src = null; this.pinfo = null; this.argtyplen = null; this.rettype = 0; this.typlen = 0; this.typbyval = false; this.returnsSet = false; this.returnsTuple = false; this.readonly_func = false; this.prokind = 0; this.rettupdesc = null; this.source_list = null; this.num_queries = 0; this.raw_source = false; this.plansource_list = null; this.pcontext = null; this.hcontext = null; }
  static at(p: SQLFunctionHashEntry, i: number): SQLFunctionHashEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 136;
  static $layout: Layout = [["fname", 40, "ptr", 0], ["src", 48, "ptr", 0], ["pinfo", 56, "ptr", 0], ["argtyplen", 64, "ptr", 0], ["rettype", 72, "u32", 0], ["typlen", 76, "i16", 0], ["typbyval", 78, "bool", 0], ["returnsSet", 79, "bool", 0], ["returnsTuple", 80, "bool", 0], ["readonly_func", 81, "bool", 0], ["prokind", 82, "i8", 0], ["rettupdesc", 88, "ptr", 0], ["source_list", 96, "ptr", 0], ["num_queries", 104, "i32", 0], ["raw_source", 108, "bool", 0], ["plansource_list", 112, "ptr", 0], ["pcontext", 120, "ptr", 0], ["hcontext", 128, "ptr", 0]];
}

export class SQLFunctionCache extends Struct {
  /** associated SQLFunctionHashEntry */
  func: SQLFunctionHashEntry = null;
  /** are we executing this cache entry? */
  active: boolean = false;
  /** true if lazyEval is safe */
  lazyEvalOK: boolean = false;
  /** true if registered shutdown callback */
  shutdown_reg: boolean = false;
  /** true if using lazyEval for result query */
  lazyEval: boolean = false;
  /** true if tstore needs random access */
  randomAccess: boolean = false;
  /** is subcontext really a separate context? */
  ownSubcontext: boolean = false;
  /** Param list representing current args */
  paramLI: ParamListInfoData = null;
  /** where we accumulate result for a SRF */
  tstore: Tuplestorestate = null;
  /** memory context that tstore should be in */
  tscontext: MemoryContextData = null;
  /** will be NULL if function returns VOID */
  junkFilter: JunkFilter = null;
  /** tracks whether junkFilter is up-to-date */
  jf_generation: number = 0;
  /** Plan for current query, if any */
  cplan: CachedPlan = null;
  /** CachedPlan is registered with this owner */
  cowner: ResourceOwnerData = null;
  /** index of next CachedPlanSource to run */
  next_query_index: number = 0;
  /** chain of execution_state records */
  eslist: execution_state = null;
  /** storage for eslist */
  esarray: execution_state = null;
  /** allocated length of esarray[] */
  esarray_len: number = 0;
  error_query_index: number = 0;
  fcontext: MemoryContextData = null;
  jfcontext: MemoryContextData = null;
  /** subsidiary memory context for sub-executor */
  subcontext: MemoryContextData = null;
  mcb: MemoryContextCallback = new MemoryContextCallback();
  $copy(s: any): void { this.func = s.func; this.active = s.active; this.lazyEvalOK = s.lazyEvalOK; this.shutdown_reg = s.shutdown_reg; this.lazyEval = s.lazyEval; this.randomAccess = s.randomAccess; this.ownSubcontext = s.ownSubcontext; this.paramLI = s.paramLI; this.tstore = s.tstore; this.tscontext = s.tscontext; this.junkFilter = s.junkFilter; this.jf_generation = s.jf_generation; this.cplan = s.cplan; this.cowner = s.cowner; this.next_query_index = s.next_query_index; this.eslist = s.eslist; this.esarray = s.esarray; this.esarray_len = s.esarray_len; this.error_query_index = s.error_query_index; this.fcontext = s.fcontext; this.jfcontext = s.jfcontext; this.subcontext = s.subcontext; this.mcb.$set(s.mcb); }
  $clear(): void { this.func = null; this.active = false; this.lazyEvalOK = false; this.shutdown_reg = false; this.lazyEval = false; this.randomAccess = false; this.ownSubcontext = false; this.paramLI = null; this.tstore = null; this.tscontext = null; this.junkFilter = null; this.jf_generation = 0; this.cplan = null; this.cowner = null; this.next_query_index = 0; this.eslist = null; this.esarray = null; this.esarray_len = 0; this.error_query_index = 0; this.fcontext = null; this.jfcontext = null; this.subcontext = null; this.mcb.$zero(); }
  static at(p: SQLFunctionCache, i: number): SQLFunctionCache { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 152;
  static $layout: Layout = [["func", 0, "ptr", 0], ["active", 8, "bool", 0], ["lazyEvalOK", 9, "bool", 0], ["shutdown_reg", 10, "bool", 0], ["lazyEval", 11, "bool", 0], ["randomAccess", 12, "bool", 0], ["ownSubcontext", 13, "bool", 0], ["paramLI", 16, "ptr", 0], ["tstore", 24, "ptr", 0], ["tscontext", 32, "ptr", 0], ["junkFilter", 40, "ptr", 0], ["jf_generation", 48, "i32", 0], ["cplan", 56, "ptr", 0], ["cowner", 64, "ptr", 0], ["next_query_index", 72, "i32", 0], ["eslist", 80, "ptr", 0], ["esarray", 88, "ptr", 0], ["esarray_len", 96, "i32", 0], ["error_query_index", 100, "i32", 0], ["fcontext", 104, "ptr", 0], ["jfcontext", 112, "ptr", 0], ["subcontext", 120, "ptr", 0], ["mcb", 128, "obj", 0, () => MemoryContextCallback]];
}

/** For error reports. */
const $c = 'functions.c';

// Specialized DestReceiver for collecting query output in a SQL function

// publicly-known function pointers

// where to put result tuples, or NULL

// filter to convert tuple type

// We have an execution_state record for each query in a function.  Each
// record references a plantree for its query.  If the query is currently in
// F_EXEC_RUN state then there's a QueryDesc too.
//
// The "next" fields chain together all the execution_state records generated
// from a single original parsetree.  (There will only be more than one in
// case of rule expansion of the original parsetree.)  The chain structure is
// quite vestigial at this point, because we allocate the records in an array
// for ease of memory management.  But we'll get rid of it some other day.

// true if this query produces func's result

// true if should fetch one row at a time

// plan for this query

// null unless status == RUN

// Data associated with a SQL-language function is kept in two main
// data structures:
//
// 1. SQLFunctionHashEntry is a long-lived (potentially session-lifespan)
// struct that holds all the info we need out of the function's pg_proc row.
// In addition it holds pointers to CachedPlanSource(s) that manage creation
// of plans for the query(s) within the function.  A SQLFunctionHashEntry is
// potentially shared across multiple concurrent executions of the function,
// so it must contain no execution-specific state; but its use_count must
// reflect the number of SQLFunctionCache structs pointing at it.
// If the function's pg_proc row is updated, we throw away and regenerate
// the SQLFunctionHashEntry and subsidiary data.  (Also note that if the
// function is polymorphic or used as a trigger, there is a separate
// SQLFunctionHashEntry for each usage, so that we need consider only one
// set of relevant data types.)  The struct itself is in memory managed by
// funccache.c, and its subsidiary data is kept in one of two contexts:
// * pcontext ("parse context") holds the raw parse trees or Query trees
//   that we read from the pg_proc row.  These will be converted to
//   CachedPlanSources as they are needed.  Once the last one is converted,
//   pcontext can be freed.
// * hcontext ("hash context") holds everything else belonging to the
//   SQLFunctionHashEntry.
//
// 2. SQLFunctionCache is subsidiary data for a single FmgrInfo struct.
// It is pointed to by the fn_extra field of the FmgrInfo struct, and is
// always allocated in the FmgrInfo's fn_mcxt.  It holds a reference to
// the CachedPlan for the current query, and other execution-specific data.
// A few subsidiary items such as the ParamListInfo object are also kept
// directly in fn_mcxt (which is also called fcontext here).  But most
// subsidiary data is in jfcontext or subcontext.

// fields managed by funccache.c

// function name (for error msgs)

// function body text (for error msgs)

// data for parser callback hooks

// lengths of the input argument types

// actual return type

// length of the return type

// true if return type is pass by value

// true if returning multiple rows

// true if returning whole tuple result

// true to run in "read only" mode

// prokind from pg_proc row

// result tuple descriptor

// RawStmts or Queries read from pg_proc

// original length of source_list

// true if source_list contains RawStmts

// CachedPlanSources for fn's queries

// memory context holding source_list

// memory context holding all else

// associated SQLFunctionHashEntry

// are we executing this cache entry?

// true if lazyEval is safe

// true if registered shutdown callback

// true if using lazyEval for result query

// true if tstore needs random access

// is subcontext really a separate context?

// Param list representing current args

// where we accumulate result for a SRF

// memory context that tstore should be in

// will be NULL if function returns VOID

// tracks whether junkFilter is up-to-date

// While executing a particular query within the function, cplan is the
// CachedPlan we've obtained for that query, and eslist is a chain of
// execution_state records for the individual plans within the CachedPlan.
// If eslist is not NULL at entry to fmgr_sql, then we are resuming
// execution of a lazyEval-mode set-returning function.
//
// next_query_index is the 0-based index of the next CachedPlanSource to
// get a CachedPlan from.

// Plan for current query, if any

// CachedPlan is registered with this owner

// index of next CachedPlanSource to run

// chain of execution_state records

// storage for eslist

// allocated length of esarray[]

// if positive, this is the 1-based index of the query we're processing

// memory context holding this struct and all
// subsidiary data

// subsidiary memory context holding
// junkFilter, result slot, and related data

// subsidiary memory context for sub-executor

// Callback to release our use-count on the SQLFunctionHashEntry

// non-export function prototypes

/**
 * Prepare the SQLFunctionParseInfo struct for parsing a SQL function body
 *
 * This includes resolving actual types of polymorphic arguments.
 *
 * call_expr can be passed as NULL, but then we will fail if there are any
 * polymorphic arguments.
 */
export function prepare_sql_fn_parse_info(procedureTuple: HeapTupleData, call_expr: Node, inputCollation: Oid): SQLFunctionParseInfo {
  let pinfo: SQLFunctionParseInfo = null;
  const procedureStruct: FormData_pg_proc = FormData_pg_proc.of(GETSTRUCT(procedureTuple));
  let nargs: number = 0;
  pinfo = new SQLFunctionParseInfo();
  // Function's name (only) can be used to qualify argument names
  pinfo.fname = pstrdup(procedureStruct.proname.data);
  // Save the function's input collation
  pinfo.collation = inputCollation;
  // Copy input argument types from the pg_proc entry, then resolve any
  // polymorphic types.
  pinfo.nargs = nargs = procedureStruct.pronargs;
  if (nargs > 0) {
    let argOidVect: Arr<Oid> = null;
    let argnum: number = 0;
    argOidVect = numbers(Uint32Array, nargs);
    copyNumbers(argOidVect, 0, procedureStruct.proargtypes.values, 0, "u32", nargs * 4);
    for (argnum = 0; argnum < nargs; argnum++) {
      let argtype: Oid = argOidVect[argnum];
      if (argtype === 2283 || argtype === 2277 || argtype === 2776 || argtype === 3500 || argtype === 3831 || argtype === 4537 || (argtype === 5077 || argtype === 5078 || argtype === 5079 || argtype === 5080 || argtype === 4538)) {
        argtype = get_call_expr_argtype(call_expr, argnum);
        if (argtype === InvalidOid) {
          throw ereport(21, $c, 291, 'prepare_sql_fn_parse_info')(errcode(67141764), errmsg("could not determine actual type of argument declared %s", format_type_be(argOidVect[argnum])));
        }
        argOidVect[argnum] = argtype;
      }
    }
    pinfo.argtypes = argOidVect;
  }
  // Collect names of arguments, too, if any
  if (nargs > 0) {
    let proargnames: Datum = 0;
    let proargmodes: Datum = 0;
    let n_arg_names: number = 0;
    const isNull = [false];
    proargnames = SysCacheGetAttr(PROCNAMEARGSNSP, procedureTuple, Anum_pg_proc_proargnames, isNull);
    if (isNull[0]) {
      proargnames = 0; // just to be sure
    }
    proargmodes = SysCacheGetAttr(PROCNAMEARGSNSP, procedureTuple, Anum_pg_proc_proargmodes, isNull);
    if (isNull[0]) {
      proargmodes = 0; // just to be sure
    }
    n_arg_names = get_func_input_arg_names(proargnames, proargmodes, pinfo.argnames$);
    // Paranoia: ignore the result if too few array entries
    if (n_arg_names < nargs) {
      pinfo.argnames = null;
    }
  } else {
    pinfo.argnames = null;
  }
  return pinfo;
}

/** Parser setup hook for parsing a SQL function body. */
export function sql_fn_parser_setup(pstate: ParseState, pinfo: SQLFunctionParseInfo): void {
  pstate.p_pre_columnref_hook = null;
  pstate.p_post_columnref_hook = sql_fn_post_column_ref;
  pstate.p_paramref_hook = sql_fn_param_ref;
  // no need to use p_coerce_param_hook
  pstate.p_ref_hook_state = pinfo;
}

/** sql_fn_post_column_ref    parser callback for ColumnRefs */
export function sql_fn_post_column_ref(pstate: ParseState, cref: ColumnRef, var_: Node): Node {
  const pinfo: SQLFunctionParseInfo = pstate.p_ref_hook_state;
  let nnames: number = 0;
  let field1: Node = null;
  let subfield: Node = null;
  let name1: Ptr = null;
  let name2: Ptr = null;
  let param: Node = null;
  // Never override a table-column reference.  This corresponds to
  // considering the parameter names to appear in a scope outside the
  // individual SQL commands, which is what we want.
  if (var_ !== null) {
    return null;
  }
  // The allowed syntaxes are:
  //
  // A    A = parameter name
  // A.B    A = function name, B = parameter name
  //     OR: A = record-typed parameter name, B = field name
  //     (the first possibility takes precedence)
  // A.B.C  A = function name, B = record-typed parameter name,
  //     C = field name
  // A.*    Whole-row reference to composite parameter A.
  // A.B.*  Same, with A = function name, B = parameter name
  //
  // Here, it's sufficient to ignore the "*" in the last two cases --- the
  // main parser will take care of expanding the whole-row reference.
  nnames = list_length(cref.fields);
  if (nnames > 3) {
    return null;
  }
  if (list_last_cell(cref.fields).ptr_value.type === T_A_Star) {
    nnames--;
  }
  field1 = list_nth_cell(cref.fields, 0).ptr_value;
  name1 = (field1 as any as String).sval;
  if (nnames > 1) {
    subfield = list_nth_cell(cref.fields, 1).ptr_value;
    name2 = (subfield as any as String).sval;
  }
  if (nnames === 3) {
    // Three-part name: if the first part doesn't match the function name,
    // we can fail immediately. Otherwise, look up the second part, and
    // take the third part to be a field reference.
    if (strcmp(name1, pinfo.fname) !== 0) {
      return null;
    }
    param = sql_fn_resolve_param_name(pinfo, name2, cref.location);
    subfield = list_nth_cell(cref.fields, 2).ptr_value;
  } else if (nnames === 2 && strcmp(name1, pinfo.fname) === 0) {
    // Two-part name with first part matching function name: first see if
    // second part matches any parameter name.
    param = sql_fn_resolve_param_name(pinfo, name2, cref.location);
    if (param) {
      // Yes, so this is a parameter reference, no subfield
      subfield = null;
    } else {
      // No, so try to match as parameter name and subfield
      param = sql_fn_resolve_param_name(pinfo, name1, cref.location);
    }
  } else {
    // Single name, or parameter name followed by subfield
    param = sql_fn_resolve_param_name(pinfo, name1, cref.location);
  }
  if (param === null) {
    return null; // No match
  }
  if (subfield) {
    // Must be a reference to a field of a composite parameter; otherwise
    // ParseFuncOrColumn will return NULL, and we'll fail back at the
    // caller.
    param = ParseFuncOrColumn(pstate, list_make1_impl(T_List, list_make_ptr_cell(subfield)), list_make1_impl(T_List, list_make_ptr_cell(param)), pstate.p_last_srf, null, false, cref.location);
  }
  return param;
}

/** sql_fn_param_ref    parser callback for ParamRefs ($n symbols) */
export function sql_fn_param_ref(pstate: ParseState, pref: ParamRef): Node {
  const pinfo: SQLFunctionParseInfo = pstate.p_ref_hook_state;
  const paramno: number = pref.number;
  // Check parameter number is valid
  if (paramno <= 0 || paramno > pinfo.nargs) {
    return null; // unknown parameter number
  }
  return sql_fn_make_param(pinfo, paramno, pref.location);
}

/** sql_fn_make_param    construct a Param node for the given paramno */
export function sql_fn_make_param(pinfo: SQLFunctionParseInfo, paramno: number, location: number): Node {
  let param: Param = null;
  param = makeNode(Param, T_Param);
  param.paramkind = PARAM_EXTERN;
  param.paramid = paramno;
  param.paramtype = pinfo.argtypes[paramno - 1];
  param.paramtypmod = -1;
  param.paramcollid = get_typcollation(param.paramtype);
  param.location = location;
  // If we have a function input collation, allow it to override the
  // type-derived collation for parameter symbols.  (XXX perhaps this should
  // not happen if the type collation is not default?)
  if (pinfo.collation !== 0 && param.paramcollid !== 0) {
    param.paramcollid = pinfo.collation;
  }
  return param as any as Node;
}

/**
 * Search for a function parameter of the given name; if there is one,
 * construct and return a Param node for it.  If not, return NULL.
 * Helper function for sql_fn_post_column_ref.
 */
export function sql_fn_resolve_param_name(pinfo: SQLFunctionParseInfo, paramname: Ptr, location: number): Node {
  let i: number = 0;
  if (pinfo.argnames === null) {
    return null;
  }
  for (i = 0; i < pinfo.nargs; i++) {
    if (pinfo.argnames[i] !== null && strcmp(pinfo.argnames[i], paramname) === 0) {
      return sql_fn_make_param(pinfo, i + 1, location);
    }
  }
  return null;
}

/** Initialize the SQLFunctionCache for a SQL function */
export function init_sql_fcache(fcinfo: FunctionCallInfoBaseData, lazyEvalOK: boolean): SQLFunctionCache {
  const finfo: FmgrInfo = fcinfo.flinfo;
  let func: SQLFunctionHashEntry = null;
  let fcache: SQLFunctionCache = null;
  // If this is the first execution for this FmgrInfo, set up a cache struct
  // (initially containing null pointers).  The cache must live as long as
  // the FmgrInfo, so it goes in fn_mcxt.  Also set up a memory context
  // callback that will be invoked when fn_mcxt is deleted.
  fcache = finfo.fn_extra;
  if (fcache === null) {
    fcache = new SQLFunctionCache();
    fcache.fcontext = finfo.fn_mcxt;
    fcache.mcb.func = RemoveSQLFunctionCache;
    fcache.mcb.arg = fcache;
    MemoryContextRegisterResetCallback(finfo.fn_mcxt, fcache.mcb);
    finfo.fn_extra = fcache;
  }
  // If the SQLFunctionCache is marked as active, we must have errored out
  // of a prior execution.  Reset state.  (It might seem that we could also
  // reach this during recursive invocation of a SQL function, but we won't
  // because that case won't involve re-use of the same FmgrInfo.)
  if (fcache.active) {
    // In general, this stanza should clear all the same fields that
    // ShutdownSQLFunction would.  Note we must clear fcache->cplan
    // without doing ReleaseCachedPlan, because error cleanup from the
    // prior execution would have taken care of releasing that plan.
    // Likewise, if tstore is still set then it is pointing at garbage.
    fcache.cplan = null;
    fcache.eslist = null;
    fcache.tstore = null;
    fcache.shutdown_reg = false;
    fcache.active = false;
  }
  // If we are resuming execution of a set-returning function, just keep
  // using the same cache.  We do not ask funccache.c to re-validate the
  // SQLFunctionHashEntry: we want to run to completion using the function's
  // initial definition.
  if (fcache.eslist !== null) {
    return fcache;
  }
  // Look up, or re-validate, the long-lived hash entry.  Make the hash key
  // depend on the result of get_call_result_type() when that's composite,
  // so that we can safely assume that we'll build a new hash entry if the
  // composite rowtype changes.
  func = cached_function_compile(fcinfo, fcache.func, sql_compile_callback, sql_delete_callback, sizeof(SQLFunctionHashEntry), true, false) as any as SQLFunctionHashEntry;
  // Install the hash pointer in the SQLFunctionCache, and increment its use
  // count to reflect that.  If cached_function_compile gave us back a
  // different hash entry than we were using before, we must decrement that
  // one's use count.
  if (func !== fcache.func) {
    if (fcache.func !== null) {
      fcache.func.use_count--;
    }
    fcache.func = func;
    func.use_count++;
    // Assume we need to rebuild the junkFilter
    fcache.junkFilter = null;
  }
  // We're beginning a new execution of the function, so convert params to
  // appropriate format.
  postquel_sub_params(fcache, fcinfo);
  // Also reset lazyEval state for the new execution.
  fcache.lazyEvalOK = lazyEvalOK;
  fcache.lazyEval = false;
  // Also reset data about where we are in the function.
  fcache.eslist = null;
  fcache.next_query_index = 0;
  fcache.error_query_index = 0;
  return fcache;
}

/**
 * Set up the per-query execution_state records for the next query within
 * the SQL function.
 *
 * Returns true if successful, false if there are no more queries.
 */
export function init_execution_state(fcache: SQLFunctionCache): boolean {
  let plansource: CachedPlanSource = null;
  let preves: execution_state = null;
  let lasttages: execution_state = null;
  let nstmts: number = 0;
  let lc: ListCell = null;
  // Clean up after previous query, if there was one.
  if (fcache.cplan) {
    ReleaseCachedPlan(fcache.cplan, fcache.cowner);
    fcache.cplan = null;
  }
  fcache.eslist = null;
  // Get the next CachedPlanSource, or stop if there are no more.  We might
  // need to create the next CachedPlanSource; if so, advance
  // error_query_index first, so that errors detected in prepare_next_query
  // are blamed on the right statement.
  if (fcache.next_query_index >= list_length(fcache.func.plansource_list)) {
    if (fcache.next_query_index >= fcache.func.num_queries) {
      return false;
    }
    fcache.error_query_index++;
    prepare_next_query(fcache.func);
  } else {
    fcache.error_query_index++;
  }
  plansource = list_nth(fcache.func.plansource_list, fcache.next_query_index);
  fcache.next_query_index++;
  // Generate plans for the query or queries within this CachedPlanSource.
  // Register the CachedPlan with the current resource owner.  (Saving
  // cowner here is mostly paranoia, but this way we needn't assume that
  // CurrentResourceOwner will be the same when ShutdownSQLFunction runs.)
  fcache.cowner = CurrentResourceOwner;
  fcache.cplan = GetCachedPlan(plansource, fcache.paramLI, fcache.cowner, null);
  // If necessary, make esarray[] bigger to hold the needed state.
  nstmts = list_length(fcache.cplan.stmt_list);
  if (nstmts > fcache.esarray_len) {
    if (fcache.esarray === null) {
      fcache.esarray = allocObjs(execution_state, nstmts);
    } else {
      fcache.esarray = reallocOf(fcache.esarray, execution_state, execution_state.$size * nstmts);
    }
    fcache.esarray_len = nstmts;
  }
  // Build execution_state list to match the number of contained plans.
  for (let lc__state = { l: fcache.cplan.stmt_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const stmt: PlannedStmt = lc.ptr_value;
    let newes: execution_state = null;
    // Precheck all commands for validity in a function.  This should
    // generally match the restrictions spi.c applies.
    if (stmt.commandType === CMD_UTILITY) {
      if (stmt.utilityStmt.type === T_CopyStmt && (stmt.utilityStmt as any as CopyStmt).filename === null) {
        throw ereport(21, $c, 736, 'init_execution_state')(errcode(1088), errmsg("cannot COPY to/from client in an SQL function"));
      }
      if (stmt.utilityStmt.type === T_TransactionStmt) {
        throw ereport(21, $c, 741, 'init_execution_state')(errcode(1088), errmsg("%s is not allowed in an SQL function", CreateCommandName(stmt.utilityStmt)));
      }
      // translator: %s is a SQL statement name
    }
    if (fcache.func.readonly_func && !CommandIsReadOnly(stmt)) {
      throw ereport(21, $c, 749, 'init_execution_state')(errcode(1088), errmsg("%s is not allowed in a non-volatile function", CreateCommandName(stmt as any as Node)));
    }
    // translator: %s is a SQL statement name
    // OK, build the execution_state for this query
    newes = execution_state.at(fcache.esarray, lc__state.i);
    if (preves) {
      preves.next = newes;
    } else {
      fcache.eslist = newes;
    }
    newes.next = null;
    newes.status = F_EXEC_START;
    newes.setsResult = false; // might change below
    newes.lazyEval = false; // might change below
    newes.stmt = stmt;
    newes.qd = null;
    if (stmt.canSetTag) {
      lasttages = newes;
    }
    preves = newes;
  }
  // If this isn't the last CachedPlanSource, we're done here.  Otherwise,
  // we need to prepare information about how to return the results.
  if (fcache.next_query_index < fcache.func.num_queries) {
    return true;
  }
  // Construct a JunkFilter we can use to coerce the returned rowtype to the
  // desired form, unless the result type is VOID, in which case there's
  // nothing to coerce to.  (XXX Frequently, the JunkFilter isn't doing
  // anything very interesting, but much of this module expects it to be
  // there anyway.)
  //
  // Normally we can re-use the JunkFilter across executions, but if the
  // plan for the last CachedPlanSource changed, we'd better rebuild it.
  //
  // The JunkFilter, its result slot, and its tupledesc are kept in a
  // subsidiary memory context so that we can free them easily when needed.
  if (fcache.func.rettype !== VOIDOID && (fcache.junkFilter === null || fcache.jf_generation !== fcache.cplan.generation)) {
    let slot: TupleTableSlot = null;
    let resulttlist: List = null;
    let oldcontext: MemoryContextData = null;
    // Create or reset the jfcontext
    if (fcache.jfcontext === null) {
      fcache.jfcontext = AllocSetContextCreateInternal(fcache.fcontext, $("SQL function junkfilter"), 0, 1024, 8192);
    } else {
      MemoryContextReset(fcache.jfcontext);
    }
    oldcontext = MemoryContextSwitchTo(fcache.jfcontext);
    slot = MakeSingleTupleTableSlot(null, TTSOpsMinimalTuple);
    // Re-fetch the (possibly modified) output tlist of the final
    // statement.  By this point, we should have thrown an error if there
    // is not one.
    resulttlist = get_sql_fn_result_tlist(plansource.query_list);
    // If the result is composite, *and* we are returning the whole tuple
    // result, we need to insert nulls for any dropped columns.  In the
    // single-column-result case, there might be dropped columns within
    // the composite column value, but it's not our problem here.  There
    // should be no resjunk entries in resulttlist, so in the second case
    // the JunkFilter is certainly a no-op.
    if (fcache.func.rettupdesc !== null && fcache.func.returnsTuple) {
      fcache.junkFilter = ExecInitJunkFilterConversion(resulttlist, fcache.func.rettupdesc, slot);
    } else {
      fcache.junkFilter = ExecInitJunkFilter(resulttlist, slot);
    }
    // The resulttlist tree belongs to the plancache and might disappear
    // underneath us due to plancache invalidation.  While we could
    // forestall that by copying it, that'd just be a waste of cycles,
    // because the junkfilter doesn't need it anymore.  (It'd only be used
    // by ExecFindJunkAttribute(), which we don't use here.)  To ensure
    // there's not a dangling pointer laying about, clear the junkFilter's
    // pointer.
    fcache.junkFilter.jf_targetList = null;
    // Make sure output rowtype is properly blessed
    if (fcache.func.returnsTuple) {
      BlessTupleDesc(fcache.junkFilter.jf_resultSlot.tts_tupleDescriptor);
    }
    // Mark the JunkFilter as up-to-date
    fcache.jf_generation = fcache.cplan.generation;
    MemoryContextSwitchTo(oldcontext);
  }
  if (fcache.func.returnsSet && !fcache.func.returnsTuple && type_is_rowtype(fcache.func.rettype)) {
    // Returning rowtype as if it were scalar --- materialize won't work.
    // Right now it's sufficient to override any caller preference for
    // materialize mode, but this might need more work in future.
    fcache.lazyEvalOK = true;
  }
  // Mark the last canSetTag query as delivering the function result; then,
  // if it is a plain SELECT, mark it for lazy evaluation. If it's not a
  // SELECT we must always run it to completion.
  //
  // Note: at some point we might add additional criteria for whether to use
  // lazy eval.  However, we should prefer to use it whenever the function
  // doesn't return set, since fetching more than one row is useless in that
  // case.
  //
  // Note: don't set setsResult if the function returns VOID, as evidenced
  // by not having made a junkfilter.  This ensures we'll throw away any
  // output from the last statement in such a function.
  if (lasttages !== null && fcache.junkFilter !== null) {
    lasttages.setsResult = true;
    if (fcache.lazyEvalOK && lasttages.stmt.commandType === CMD_SELECT && !lasttages.stmt.hasModifyingCTE) {
      fcache.lazyEval = lasttages.lazyEval = true;
    }
  }
  return true;
}

/**
 * Convert the SQL function's next query from source form (RawStmt or Query)
 * into a CachedPlanSource.  If it's the last query, also determine whether
 * the function returnsTuple.
 */
export function prepare_next_query(func: SQLFunctionHashEntry): void {
  let qindex: number = 0;
  let islast: boolean = false;
  let plansource: CachedPlanSource = null;
  let queryTree_list: List = null;
  let oldcontext: MemoryContextData = null;
  // Which query should we process?
  qindex = list_length(func.plansource_list); // else caller error
  islast = qindex + 1 >= func.num_queries;
  // Parse and/or rewrite the query, creating a CachedPlanSource that holds
  // a copy of the original parsetree.  Note fine point: we make a copy of
  // each original parsetree to ensure that the source_list in pcontext
  // remains unmodified during parse analysis and rewrite.  This is normally
  // unnecessary, but we have to do it in case an error is raised during
  // parse analysis.  Otherwise, a fresh attempt to execute the function
  // will arrive back here and try to work from a corrupted source_list.
  if (!func.raw_source) {
    // Source queries are already parse-analyzed
    let parsetree: Query = list_nth(func.source_list, qindex);
    parsetree = copyObjectImpl(parsetree);
    plansource = CreateCachedPlanForQuery(parsetree, func.src, CreateCommandTag(parsetree as any as Node));
    AcquireRewriteLocks(parsetree, true, false);
    queryTree_list = pg_rewrite_query(parsetree);
  } else {
    // Source queries are raw parsetrees
    let parsetree: RawStmt = list_nth(func.source_list, qindex);
    parsetree = copyObjectImpl(parsetree);
    plansource = CreateCachedPlan(parsetree, func.src, CreateCommandTag(parsetree.stmt));
    queryTree_list = pg_analyze_and_rewrite_withcb(parsetree, func.src, sql_fn_parser_setup as any, func.pinfo, null);
  }
  // Check that there are no statements we don't want to allow.
  check_sql_fn_statement(queryTree_list);
  // If this is the last query, check that the function returns the type it
  // claims to.  Although in simple cases this was already done when the
  // function was defined, we have to recheck because database objects used
  // in the function's queries might have changed type.  We'd have to
  // recheck anyway if the function had any polymorphic arguments. Moreover,
  // check_sql_stmt_retval takes care of injecting any required column type
  // coercions.  (But we don't ask it to insert nulls for dropped columns;
  // the junkfilter handles that.)
  //
  // Note: we set func->returnsTuple according to whether we are returning
  // the whole tuple result or just a single column.  In the latter case we
  // clear returnsTuple because we need not act different from the scalar
  // result case, even if it's a rowtype column.  (However, we have to force
  // lazy eval mode in that case; otherwise we'd need extra code to expand
  // the rowtype column into multiple columns, since we have no way to
  // notify the caller that it should do that.)
  if (islast) {
    func.returnsTuple = check_sql_stmt_retval(queryTree_list, func.rettype, func.rettupdesc, func.prokind, false);
  }
  // Now that check_sql_stmt_retval has done its thing, we can complete plan
  // cache entry creation.
  CompleteCachedPlan(plansource, queryTree_list, null, null, 0, sql_fn_parser_setup as any, func.pinfo, CURSOR_OPT_PARALLEL_OK | CURSOR_OPT_NO_SCROLL, false);
  // Install post-rewrite hook.  Its arg is the hash entry if this is the
  // last statement, else NULL.
  SetPostRewriteHook(plansource, sql_postrewrite_callback, islast ? func : null);
  // While the CachedPlanSources can take care of themselves, our List
  // pointing to them had better be in the hcontext.
  oldcontext = MemoryContextSwitchTo(func.hcontext);
  func.plansource_list = lappend(func.plansource_list, plansource);
  MemoryContextSwitchTo(oldcontext);
  // As soon as we've linked the CachedPlanSource into the list, mark it as
  // "saved".
  SaveCachedPlan(plansource);
  // Finally, if this was the last statement, we can flush the pcontext with
  // the original query trees; they're all safely copied into
  // CachedPlanSources now.
  if (islast) {
    func.source_list = null; // avoid dangling pointer
    MemoryContextDelete(func.pcontext);
    func.pcontext = null;
  }
}

/**
 * Fill a new SQLFunctionHashEntry.
 *
 * The passed-in "cfunc" struct is expected to be zeroes, except
 * for the CachedFunction fields, which we don't touch here.
 *
 * We expect to be called in a short-lived memory context (typically a
 * query's per-tuple context).  Data that is to be part of the hash entry
 * must be copied into the hcontext or pcontext as appropriate.
 */
export function sql_compile_callback(fcinfo: FunctionCallInfoBaseData, procedureTuple: HeapTupleData, hashkey: CachedFunctionHashKey, cfunc: CachedFunction, forValidator: boolean): void {
  const func: SQLFunctionHashEntry = cfunc as any as SQLFunctionHashEntry;
  const procedureStruct: FormData_pg_proc = FormData_pg_proc.of(GETSTRUCT(procedureTuple));
  let hcontext: MemoryContextData = null;
  let pcontext: MemoryContextData = null;
  const oldcontext: MemoryContextData = CurrentMemoryContext;
  const rettype = [0];
  const rettupdesc = [null] as Arr<TupleDescData>;
  let tmp: Datum = 0;
  const isNull = [false];
  let source_list: List = null;
  const comperrcontext = new ErrorContextCallback();
  // Setup error traceback support for ereport() during compile.  (This is
  // mainly useful for reporting parse errors from pg_parse_query.)
  comperrcontext.callback = sql_compile_error_callback;
  comperrcontext.arg = func;
  comperrcontext.previous = error_context_stack;
  set_error_context_stack(comperrcontext);
  // Create the hash entry's memory context.  For now it's a child of the
  // caller's context, so that it will go away if we fail partway through.
  hcontext = AllocSetContextCreateInternal(CurrentMemoryContext, $("SQL function"), 0, 1024, 8192);
  // Create the not-as-long-lived pcontext.  We make this a child of
  // hcontext so that it doesn't require separate deletion.
  pcontext = AllocSetContextCreateInternal(hcontext, $("SQL function parse trees"), 0, 1024, 8192);
  func.pcontext = pcontext;
  // copy function name immediately for use by error reporting callback, and
  // for use as memory context identifier
  func.fname = MemoryContextStrdup(hcontext, procedureStruct.proname.data);
  MemoryContextSetIdentifier(hcontext, func.fname);
  // Resolve any polymorphism, obtaining the actual result type, and the
  // corresponding tupdesc if it's a rowtype.
  get_call_result_type(fcinfo, rettype, rettupdesc);
  func.rettype = rettype[0];
  if (rettupdesc[0]) {
    MemoryContextSwitchTo(hcontext);
    func.rettupdesc = CreateTupleDescCopy(rettupdesc[0]);
    MemoryContextSwitchTo(oldcontext);
  }
  // Fetch the typlen and byval info for the result type
  get_typlenbyval(rettype[0], func.typlen$, func.typbyval$);
  // Remember whether we're returning setof something
  func.returnsSet = procedureStruct.proretset;
  // Remember if function is STABLE/IMMUTABLE
  func.readonly_func = procedureStruct.provolatile !== PROVOLATILE_VOLATILE;
  // Remember routine kind
  func.prokind = procedureStruct.prokind;
  // We need the actual argument types to pass to the parser.  Also make
  // sure that parameter symbols are considered to have the function's
  // resolved input collation.
  MemoryContextSwitchTo(hcontext);
  func.pinfo = prepare_sql_fn_parse_info(procedureTuple, fcinfo.flinfo.fn_expr, fcinfo.fncollation);
  MemoryContextSwitchTo(oldcontext);
  // Now that we have the resolved argument types, collect their typlens for
  // use in postquel_sub_params.
  func.argtyplen = numbers(Int16Array, func.pinfo.nargs);
  for (let i: number = 0; i < func.pinfo.nargs; i++) {
    func.argtyplen[i] = get_typlen(func.pinfo.argtypes[i]);
  }
  // And of course we need the function body text.
  tmp = SysCacheGetAttrNotNull(PROCOID, procedureTuple, Anum_pg_proc_prosrc);
  func.src = MemoryContextStrdup(hcontext, text_to_cstring(DatumGetPointer(tmp)));
  // If we have prosqlbody, pay attention to that not prosrc.
  tmp = SysCacheGetAttr(PROCOID, procedureTuple, Anum_pg_proc_prosqlbody, isNull);
  if (!isNull[0]) {
    // Source queries are already parse-analyzed
    let n: Node = null;
    n = stringToNode(text_to_cstring(DatumGetPointer(tmp)));
    if (n.type === T_List) {
      source_list = list_nth_cell(n as any as List, 0).ptr_value;
    } else {
      source_list = list_make1_impl(T_List, list_make_ptr_cell(n));
    }
    func.raw_source = false;
  } else {
    // Source queries are raw parsetrees
    source_list = pg_parse_query(func.src);
    func.raw_source = true;
  }
  // Note: we must save the number of queries so that we'll still remember
  // how many there are after we discard source_list.
  func.num_queries = list_length(source_list);
  // Edge case: empty function body is OK only if it returns VOID.  Normally
  // we validate that the last statement returns the right thing in
  // check_sql_stmt_retval, but we'll never reach that if there's no last
  // statement.
  if (func.num_queries === 0 && rettype[0] !== VOIDOID) {
    throw ereport(21, $c, 1184, 'sql_compile_callback')(errcode(50724996), errmsg("return type mismatch in function declared to return %s", format_type_be(rettype[0])), errdetail("Function's final statement must be SELECT or INSERT/UPDATE/DELETE/MERGE RETURNING."));
  }
  // Save the source trees in pcontext for now.
  MemoryContextSwitchTo(pcontext);
  func.source_list = copyObjectImpl(source_list);
  MemoryContextSwitchTo(oldcontext);
  // We now have a fully valid hash entry, so reparent hcontext under
  // CacheMemoryContext to make all the subsidiary data long-lived, and only
  // then install the hcontext link so that sql_delete_callback will know to
  // delete it.
  MemoryContextSetParent(hcontext, CacheMemoryContext);
  func.hcontext = hcontext;
  set_error_context_stack(comperrcontext.previous);
}

/**
 * Deletion callback used by funccache.c.
 *
 * Free any free-able subsidiary data of cfunc, but not the
 * struct CachedFunction itself.
 */
export function sql_delete_callback(cfunc: CachedFunction): void {
  const func: SQLFunctionHashEntry = cfunc as any as SQLFunctionHashEntry;
  let lc: ListCell = null;
  // Release the CachedPlanSources
  for (let lc__state = { l: func.plansource_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const plansource: CachedPlanSource = lc.ptr_value;
    DropCachedPlan(plansource);
  }
  func.plansource_list = null;
  // If we have an hcontext, free it, thereby getting rid of all subsidiary
  // data.  (If we still have a pcontext, this gets rid of that too.)
  if (func.hcontext) {
    MemoryContextDelete(func.hcontext);
  }
  func.hcontext = null;
}

/**
 * Post-rewrite callback used by plancache.c.
 *
 * This must match the processing that prepare_next_query() does between
 * rewriting and calling CompleteCachedPlan().
 */
export function sql_postrewrite_callback(querytree_list: List, arg: any): void {
  // Check that there are no statements we don't want to allow.  (Presently,
  // there's no real point in this because the result can't change from what
  // we saw originally.  But it's cheap and maybe someday it will matter.)
  check_sql_fn_statement(querytree_list);
  // If this is the last query, we must re-do what check_sql_stmt_retval did
  // to its targetlist.  Also check that returnsTuple didn't change (it
  // probably cannot, but be cautious).
  if (arg !== null) {
    const func: SQLFunctionHashEntry = arg;
    let returnsTuple: boolean = false;
    returnsTuple = check_sql_stmt_retval(querytree_list, func.rettype, func.rettupdesc, func.prokind, false);
    if (returnsTuple !== func.returnsTuple) {
      throw ereport(21, $c, 1269, 'sql_postrewrite_callback')(errcode(1088), errmsg("cached plan must not change result type"));
    }
  }
}

/** Start up execution of one execution_state node */
export function postquel_start(es: execution_state, fcache: SQLFunctionCache): void {
  let dest: DestReceiver = null;
  const oldcontext: MemoryContextData = CurrentMemoryContext;
  // Caller should have ensured a suitable snapshot is active
  // In lazyEval mode for a SRF, we must run the sub-executor in a child of
  // fcontext, so that it can survive across multiple calls to fmgr_sql.
  // (XXX in the case of a long-lived FmgrInfo, this policy potentially
  // causes memory leakage, but it's not very clear where we could keep
  // stuff instead.  Fortunately, there are few if any cases where
  // set-returning functions are invoked via FmgrInfos that would outlive
  // the calling query.)  Otherwise, we're going to run it to completion
  // before exiting fmgr_sql, so it can perfectly well run in the caller's
  // context.
  if (es.lazyEval && fcache.func.returnsSet) {
    fcache.subcontext = AllocSetContextCreateInternal(fcache.fcontext, $("SQL function execution"), 0, 8192, 8388608);
    fcache.ownSubcontext = true;
  } else if (es.stmt.commandType === CMD_UTILITY) {
    // The code path using a sub-executor is pretty good about cleaning up
    // cruft, since the executor will make its own sub-context.  We don't
    // really need an additional layer of sub-context in that case.
    // However, if this is a utility statement, it won't make its own
    // sub-context, so it seems advisable to make one that we can free on
    // completion.
    fcache.subcontext = AllocSetContextCreateInternal(CurrentMemoryContext, $("SQL function execution"), 0, 8192, 8388608);
    fcache.ownSubcontext = true;
  } else {
    fcache.subcontext = CurrentMemoryContext;
    fcache.ownSubcontext = false;
  }
  // Build a tuplestore if needed, that is if it's a set-returning function
  // and we're producing the function result without using lazyEval mode.
  if (es.setsResult) {
    if (fcache.func.returnsSet && !es.lazyEval) {
      MemoryContextSwitchTo(fcache.tscontext);
      fcache.tstore = tuplestore_begin_heap(fcache.randomAccess, false, work_mem);
    }
  }
  // Switch into the selected subcontext (might be a no-op)
  MemoryContextSwitchTo(fcache.subcontext);
  // If this query produces the function result, collect its output using
  // our custom DestReceiver; else discard any output.
  if (es.setsResult) {
    let myState: DR_sqlfunction = null;
    dest = CreateDestReceiver(DestSQLFunction);
    // pass down the needed info to the dest receiver routines
    myState = dest as any as DR_sqlfunction;
    myState.tstore = fcache.tstore; // might be NULL
    myState.filter = fcache.junkFilter;
    // Make very sure the junkfilter's result slot is empty
    ExecClearTuple(fcache.junkFilter.jf_resultSlot);
  } else {
    dest = None_Receiver;
  }
  es.qd = CreateQueryDesc(es.stmt, fcache.func.src, GetActiveSnapshot(), null, dest, fcache.paramLI, es.qd ? es.qd.queryEnv : null, 0);
  // Utility commands don't need Executor.
  if (es.qd.operation !== CMD_UTILITY) {
    // In lazyEval mode, do not let the executor set up an AfterTrigger
    // context.  This is necessary not just an optimization, because we
    // mustn't exit from the function execution with a stacked
    // AfterTrigger level still active.  We are careful not to select
    // lazyEval mode for any statement that could possibly queue triggers.
    let eflags: number = 0;
    if (es.lazyEval) {
      eflags = EXEC_FLAG_SKIP_TRIGGERS;
    } else {
      eflags = 0; // default run-to-completion flags
    }
    ExecutorStart(es.qd, eflags);
  }
  es.status = F_EXEC_RUN;
  MemoryContextSwitchTo(oldcontext);
}

// Run one execution_state; either to completion or to first result row

/** Returns true if we ran to completion */
export function postquel_getnext(es: execution_state, fcache: SQLFunctionCache): boolean {
  let result: boolean = false;
  let oldcontext: MemoryContextData = null;
  // Run the sub-executor in subcontext
  oldcontext = MemoryContextSwitchTo(fcache.subcontext);
  if (es.qd.operation === CMD_UTILITY) {
    ProcessUtility(es.qd.plannedstmt, fcache.func.src, true, PROCESS_UTILITY_QUERY, es.qd.params, es.qd.queryEnv, es.qd.dest, null);
    // protect function cache's parsetree
    result = true; // never stops early
  } else {
    // Run regular commands to completion unless lazyEval
    const count: bigint = BigInt.asUintN(64, BigInt(es.lazyEval ? 1 : 0));
    ExecutorRun(es.qd, ForwardScanDirection, count);
    // If we requested run to completion OR there was no tuple returned,
    // command must be complete.
    result = count === 0n || es.qd.estate.es_processed === 0n;
  }
  MemoryContextSwitchTo(oldcontext);
  return result;
}

/** Shut down execution of one execution_state node */
export function postquel_end(es: execution_state, fcache: SQLFunctionCache): void {
  let oldcontext: MemoryContextData = null;
  // Run the sub-executor in subcontext
  oldcontext = MemoryContextSwitchTo(fcache.subcontext);
  // mark status done to ensure we don't do ExecutorEnd twice
  es.status = F_EXEC_DONE;
  // Utility commands don't need Executor.
  if (es.qd.operation !== CMD_UTILITY) {
    ExecutorFinish(es.qd);
    ExecutorEnd(es.qd);
  }
  es.qd.dest.rDestroy(es.qd.dest);
  FreeQueryDesc(es.qd);
  es.qd = null;
  MemoryContextSwitchTo(oldcontext);
  // Delete the subcontext, if it's actually a separate context
  if (fcache.ownSubcontext) {
    MemoryContextDelete(fcache.subcontext);
  }
  fcache.subcontext = null;
}

/** Build ParamListInfo array representing current arguments */
export function postquel_sub_params(fcache: SQLFunctionCache, fcinfo: FunctionCallInfoBaseData): void {
  const nargs: number = fcinfo.nargs;
  if (nargs > 0) {
    let paramLI: ParamListInfoData = null;
    const argtypes: Arr<Oid> = fcache.func.pinfo.argtypes;
    const argtyplen: Arr<number> = fcache.func.argtyplen;
    if (fcache.paramLI === null) {
      // First time through: build a persistent ParamListInfo struct
      let oldcontext: MemoryContextData = null;
      oldcontext = MemoryContextSwitchTo(fcache.fcontext);
      paramLI = makeParamList(nargs);
      fcache.paramLI = paramLI;
      MemoryContextSwitchTo(oldcontext);
    } else {
      paramLI = fcache.paramLI;
    }
    for (let i: number = 0; i < nargs; i++) {
      const prm: ParamExternData = paramLI.params[i];
      // If an incoming parameter value is a R/W expanded datum, we
      // force it to R/O.  We'd be perfectly entitled to scribble on it,
      // but the problem is that if the parameter is referenced more
      // than once in the function, earlier references might mutate the
      // value seen by later references, which won't do at all.  We
      // could do better if we could be sure of the number of Param
      // nodes in the function's plans; but we might not have planned
      // all the statements yet, nor do we have plan tree walker
      // infrastructure.  (Examining the parse trees is not good enough,
      // because of possible function inlining during planning.)
      prm.isnull = fcinfo.args[i].isnull;
      prm.value = prm.isnull || argtyplen[i] !== -1 ? fcinfo.args[i].value : MakeExpandedObjectReadOnlyInternal(fcinfo.args[i].value);
      // Allow the value to be substituted into custom plans
      prm.pflags = PARAM_FLAG_CONST;
      prm.ptype = argtypes[i];
    }
  } else {
    fcache.paramLI = null;
  }
}

/**
 * Extract the SQL function's value from a single result row.  This is used
 * both for scalar (non-set) functions and for each row of a lazy-eval set
 * result.  We expect the current memory context to be that of the caller
 * of fmgr_sql.
 */
export function postquel_get_single_result(slot: TupleTableSlot, fcinfo: FunctionCallInfoBaseData, fcache: SQLFunctionCache): Datum {
  let value: Datum = 0;
  // Set up to return the function value.  For pass-by-reference datatypes,
  // be sure to copy the result into the current context.  We can't leave
  // the data in the TupleTableSlot because we must clear the slot before
  // returning.
  if (fcache.func.returnsTuple) {
    // We must return the whole tuple as a Datum.
    fcinfo.isnull = false;
    value = ExecFetchSlotHeapTupleDatum(slot);
  } else {
    // Returning a scalar, which we have to extract from the first column
    // of the SELECT result, and then copy into current context if needed.
    value = slot_getattr(slot, 1, fcinfo.isnull$);
    if (!fcinfo.isnull) {
      value = datumCopy(value, fcache.func.typbyval, fcache.func.typlen);
    }
  }
  // Clear the slot for next time
  ExecClearTuple(slot);
  return value;
}

/** fmgr_sql: function call manager for SQL functions */
export function fmgr_sql(fcinfo: FunctionCallInfoBaseData): Datum {
  let fcache: SQLFunctionCache = null;
  let tscontext: MemoryContextData = null;
  let randomAccess: boolean = false;
  let lazyEvalOK: boolean = false;
  let pushed_snapshot: boolean = false;
  let es: execution_state = null;
  let slot: TupleTableSlot = null;
  let result: Datum = 0;
  // Check call context
  if (fcinfo.flinfo.fn_retset) {
    const rsi: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
    // For simplicity, we require callers to support both set eval modes.
    // There are cases where we must use one or must use the other, and
    // it's not really worthwhile to postpone the check till we know. But
    // note we do not require caller to provide an expectedDesc.
    if (rsi === null || (rsi as any as Node).type !== T_ReturnSetInfo || (rsi.allowedModes & SFRM_ValuePerCall) === 0 || (rsi.allowedModes & SFRM_Materialize) === 0) {
      throw ereport(21, $c, 1603, 'fmgr_sql')(errcode(1088), errmsg("set-valued function called in context that cannot accept a set"));
    }
    randomAccess = (rsi.allowedModes & SFRM_Materialize_Random) !== 0;
    lazyEvalOK = (rsi.allowedModes & SFRM_Materialize_Preferred) === 0;
    // tuplestore, if used, must have query lifespan
    tscontext = rsi.econtext.ecxt_per_query_memory;
  } else {
    randomAccess = false;
    lazyEvalOK = true;
    // we won't need a tuplestore
    tscontext = null;
  }
  // Initialize fcache if starting a fresh execution.
  fcache = init_sql_fcache(fcinfo, lazyEvalOK);
  // Mark fcache as active
  fcache.active = true;
  // Remember info that we might need later to construct tuplestore
  fcache.tscontext = tscontext;
  fcache.randomAccess = randomAccess;
  const sqlerrcontext = new ErrorContextCallback();
  // Now we can set up error traceback support for ereport()
  sqlerrcontext.callback = sql_exec_error_callback;
  sqlerrcontext.arg = fcache;
  sqlerrcontext.previous = error_context_stack;
  set_error_context_stack(sqlerrcontext);
  // Find first unfinished execution_state.  If none, advance to the next
  // query in function.
  do {
    es = fcache.eslist;
    while (es !== null && es.status === F_EXEC_DONE) {
      es = es.next;
    }
    if (es) {
      break;
    }
  } while (init_execution_state(fcache));
  // Execute each command in the function one after another until we either
  // run out of commands or get a result row from a lazily-evaluated SELECT.
  //
  // Notes about snapshot management:
  //
  // In a read-only function, we just use the surrounding query's snapshot.
  //
  // In a non-read-only function, we rely on the fact that we'll never
  // suspend execution between queries of the function: the only reason to
  // suspend execution before completion is if we are returning a row from a
  // lazily-evaluated SELECT.  So, when first entering this loop, we'll
  // either start a new query (and push a fresh snapshot) or re-establish
  // the active snapshot from the existing query descriptor.  If we need to
  // start a new query in a subsequent execution of the loop, either we need
  // a fresh snapshot (and pushed_snapshot is false) or the existing
  // snapshot is on the active stack and we can just bump its command ID.
  pushed_snapshot = false;
  while (es) {
    let completed: boolean = false;
    if (es.status === F_EXEC_START) {
      // If not read-only, be sure to advance the command counter for
      // each command, so that all work to date in this transaction is
      // visible.  Take a new snapshot if we don't have one yet,
      // otherwise just bump the command ID in the existing snapshot.
      if (!fcache.func.readonly_func) {
        CommandCounterIncrement();
        if (!pushed_snapshot) {
          PushActiveSnapshot(GetTransactionSnapshot());
          pushed_snapshot = true;
        } else {
          UpdateActiveSnapshotCommandId();
        }
      }
      postquel_start(es, fcache);
    } else if (!fcache.func.readonly_func && !pushed_snapshot) {
      // Re-establish active snapshot when re-entering function
      PushActiveSnapshot(es.qd.snapshot);
      pushed_snapshot = true;
    }
    completed = postquel_getnext(es, fcache);
    // If we ran the command to completion, we can shut it down now. Any
    // row(s) we need to return are safely stashed in the result slot or
    // tuplestore, and we want to be sure that, for example, AFTER
    // triggers get fired before we return anything.  Also, if the
    // function doesn't return set, we can shut it down anyway because it
    // must be a SELECT and we don't care about fetching any more result
    // rows.
    if (completed || !fcache.func.returnsSet) {
      postquel_end(es, fcache);
    }
    // Break from loop if we didn't shut down (implying we got a
    // lazily-evaluated row).  Otherwise we'll press on till the whole
    // function is done, relying on the tuplestore to keep hold of the
    // data to eventually be returned.  This is necessary since an
    // INSERT/UPDATE/DELETE RETURNING that sets the result might be
    // followed by additional rule-inserted commands, and we want to
    // finish doing all those commands before we return anything.
    if (es.status !== F_EXEC_DONE) {
      break;
    }
    // Advance to next execution_state, and perhaps next query.
    es = es.next;
    while (es === null) {
      // Flush the current snapshot so that we will take a new one for
      // the new query list.  This ensures that new snaps are taken at
      // original-query boundaries, matching the behavior of interactive
      // execution.
      if (pushed_snapshot) {
        PopActiveSnapshot();
        pushed_snapshot = false;
      }
      if (!init_execution_state(fcache)) {
        break;
      }
      // end of function
      es = fcache.eslist;
    }
  }
  // The result slot or tuplestore now contains whatever row(s) we are
  // supposed to return.
  if (fcache.func.returnsSet) {
    const rsi: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
    if (es) {
      // If we stopped short of being done, we must have a lazy-eval
      // row.
      // The junkfilter's result slot contains the query result tuple
      slot = fcache.junkFilter.jf_resultSlot;
      // Extract the result as a datum, and copy out from the slot
      result = postquel_get_single_result(slot, fcinfo, fcache);
      // Let caller know we're not finished.
      rsi.isDone = ExprMultipleResult;
      // Ensure we will get shut down cleanly if the exprcontext is not
      // run to completion.
      if (!fcache.shutdown_reg) {
        RegisterExprContextCallback(rsi.econtext, ShutdownSQLFunction, fcache ?? 0);
        fcache.shutdown_reg = true;
      }
    } else if (fcache.lazyEval) {
      // We are done with a lazy evaluation.  Let caller know we're
      // finished.
      rsi.isDone = ExprEndResult;
      fcinfo.isnull = true;
      result = 0;
      // Deregister shutdown callback, if we made one
      if (fcache.shutdown_reg) {
        UnregisterExprContextCallback(rsi.econtext, ShutdownSQLFunction, fcache ?? 0);
        fcache.shutdown_reg = false;
      }
    } else {
      // We are done with a non-lazy evaluation.  Return whatever is in
      // the tuplestore.  (It is now caller's responsibility to free the
      // tuplestore when done.)
      //
      // Note an edge case: we could get here without having made a
      // tuplestore if the function is declared to return SETOF VOID.
      // ExecMakeTableFunctionResult will cope with null setResult.
      rsi.returnMode = SFRM_Materialize;
      rsi.setResult = fcache.tstore;
      fcache.tstore = null;
      // must copy desc because execSRF.c will free it
      if (fcache.junkFilter) {
        rsi.setDesc = CreateTupleDescCopy(fcache.junkFilter.jf_cleanTupType);
      }
      fcinfo.isnull = true;
      result = 0;
      // Deregister shutdown callback, if we made one
      if (fcache.shutdown_reg) {
        UnregisterExprContextCallback(rsi.econtext, ShutdownSQLFunction, fcache ?? 0);
        fcache.shutdown_reg = false;
      }
    }
  } else {
    // Non-set function.  If we got a row, return it; else return NULL.
    if (fcache.junkFilter) {
      // The junkfilter's result slot contains the query result tuple
      slot = fcache.junkFilter.jf_resultSlot;
      if (!((slot.tts_flags & 2) !== 0)) {
        result = postquel_get_single_result(slot, fcinfo, fcache);
      } else {
        fcinfo.isnull = true;
        result = 0;
      }
    } else {
      // Should only get here for VOID functions and procedures
      fcinfo.isnull = true;
      result = 0;
    }
  }
  // Pop snapshot if we have pushed one
  if (pushed_snapshot) {
    PopActiveSnapshot();
  }
  // If we've gone through every command in the function, we are done. Reset
  // state to start over again on next call.
  if (es === null) {
    fcache.eslist = null;
  }
  // Mark fcache as inactive
  fcache.active = false;
  set_error_context_stack(sqlerrcontext.previous);
  return result;
}

/** error context callback to let us supply a traceback during compile */
export function sql_compile_error_callback(arg: any): void {
  const func: SQLFunctionHashEntry = arg;
  let syntaxerrposition: number = 0;
  // We can do nothing useful if sql_compile_callback() didn't get as far as
  // copying the function name
  if (func.fname === null) {
    return;
  }
  // If there is a syntax error position, convert to internal syntax error
  syntaxerrposition = geterrposition();
  if (syntaxerrposition > 0 && func.src !== null) {
    errposition(0);
    internalerrposition(syntaxerrposition);
    internalerrquery(func.src);
  }
  // sql_compile_callback() doesn't do any per-query processing, so just
  // report the context as "during startup".
  errcontext_msg("SQL function \"%s\" during startup", func.fname);
}

/** error context callback to let us supply a call-stack traceback at runtime */
export function sql_exec_error_callback(arg: any): void {
  const fcache: SQLFunctionCache = arg;
  let syntaxerrposition: number = 0;
  // If there is a syntax error position, convert to internal syntax error
  syntaxerrposition = geterrposition();
  if (syntaxerrposition > 0 && fcache.func.src !== null) {
    errposition(0);
    internalerrposition(syntaxerrposition);
    internalerrquery(fcache.func.src);
  }
  // If we failed while executing an identifiable query within the function,
  // report that.  Otherwise say it was "during startup".
  if (fcache.error_query_index > 0) {
    errcontext_msg("SQL function \"%s\" statement %d", fcache.func.fname, fcache.error_query_index);
  } else {
    errcontext_msg("SQL function \"%s\" during startup", fcache.func.fname);
  }
}

/**
 * ExprContext callback function
 *
 * We register this in the active ExprContext while a set-returning SQL
 * function is running, in case the function needs to be shut down before it
 * has been run to completion.  Note that this will not be called during an
 * error abort, but we don't need it because transaction abort will take care
 * of releasing executor resources.
 */
export function ShutdownSQLFunction(arg: Datum): void {
  const fcache: SQLFunctionCache = DatumGetPointer(arg);
  let es: execution_state = null;
  es = fcache.eslist;
  while (es) {
    // Shut down anything still running
    if (es.status === F_EXEC_RUN) {
      // Re-establish active snapshot for any called functions
      if (!fcache.func.readonly_func) {
        PushActiveSnapshot(es.qd.snapshot);
      }
      postquel_end(es, fcache);
      if (!fcache.func.readonly_func) {
        PopActiveSnapshot();
      }
    }
    es = es.next;
  }
  fcache.eslist = null;
  // Release tuplestore if we have one
  if (fcache.tstore) {
    tuplestore_end(fcache.tstore);
  }
  fcache.tstore = null;
  // Release CachedPlan if we have one
  if (fcache.cplan) {
    ReleaseCachedPlan(fcache.cplan, fcache.cowner);
  }
  fcache.cplan = null;
  // execUtils will deregister the callback...
  fcache.shutdown_reg = false;
}

/**
 * MemoryContext callback function
 *
 * We register this in the memory context that contains a SQLFunctionCache
 * struct.  When the memory context is reset or deleted, we release the
 * reference count (if any) that the cache holds on the long-lived hash entry.
 * Note that this will happen even during error aborts.
 */
export function RemoveSQLFunctionCache(arg: any): void {
  const fcache: SQLFunctionCache = arg;
  // Release reference count on SQLFunctionHashEntry
  if (fcache.func !== null) {
    fcache.func.use_count--;
    // This should be unnecessary, but let's just be sure:
    fcache.func = null;
  }
}

/**
 * check_sql_fn_statements
 *
 * Check statements in an SQL function.  Error out if there is anything that
 * is not acceptable.
 */
export function check_sql_fn_statements(queryTreeLists: List): void {
  let lc: ListCell = null;
  // We are given a list of sublists of Queries
  for (let lc__state = { l: queryTreeLists, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const sublist: List = lc.ptr_value;
    check_sql_fn_statement(sublist);
  }
}

/** As above, for a single sublist of Queries. */
export function check_sql_fn_statement(queryTreeList: List): void {
  let lc: ListCell = null;
  for (let lc__state = { l: queryTreeList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const query: Query = lc.ptr_value;
    // Disallow calling procedures with output arguments.  The current
    // implementation would just throw the output values away, unless the
    // statement is the last one.  Per SQL standard, we should assign the
    // output values by name.  By disallowing this here, we preserve an
    // opportunity for future improvement.
    if (query.commandType === CMD_UTILITY && query.utilityStmt.type === T_CallStmt) {
      const stmt: CallStmt = query.utilityStmt as any as CallStmt;
      if (stmt.outargs !== null) {
        throw ereport(21, $c, 2074, 'check_sql_fn_statement')(errcode(1088), errmsg("calling procedures with output arguments is not supported in SQL functions"));
      }
    }
  }
}

/**
 * check_sql_fn_retval()
 *   Check return value of a list of lists of sql parse trees.
 *
 * The return value of a sql function is the value returned by the last
 * canSetTag query in the function.  We do some ad-hoc type checking and
 * coercion here to ensure that the function returns what it's supposed to.
 * Note that we may actually modify the last query to make it match!
 *
 * This function returns true if the sql function returns the entire tuple
 * result of its final statement, or false if it returns just the first column
 * result of that statement.  It throws an error if the final statement doesn't
 * return the right type at all.
 *
 * Note that because we allow "SELECT rowtype_expression", the result can be
 * false even when the declared function return type is a rowtype.
 *
 * For a polymorphic function the passed rettype must be the actual resolved
 * output type of the function.  (This means we can't check the type during
 * function definition of a polymorphic function.)  If we do see a polymorphic
 * rettype we'll throw an error, saying it is not a supported rettype.
 *
 * If the function returns composite, the passed rettupdesc should describe
 * the expected output.  If rettupdesc is NULL, we can't verify that the
 * output matches; that should only happen in fmgr_sql_validator(), or when
 * the function returns RECORD and the caller doesn't actually care which
 * composite type it is.
 *
 * (Typically, rettype and rettupdesc are computed by get_call_result_type
 * or a sibling function.)
 *
 * In addition to coercing individual output columns, we can modify the
 * output to include dummy NULL columns for any dropped columns appearing
 * in rettupdesc.  This is done only if the caller asks for it.
 */
export function check_sql_fn_retval(queryTreeLists: List, rettype: Oid, rettupdesc: TupleDescData, prokind: number, insertDroppedCols: boolean): boolean {
  let queryTreeList: List = null;
  // We consider only the last sublist of Query nodes, so that only the last
  // original statement is a candidate to produce the result.  This is a
  // change from pre-v18 versions, which would back up to the last statement
  // that includes a canSetTag query, thus ignoring any ending statement(s)
  // that rewrite to DO INSTEAD NOTHING.  That behavior was undocumented and
  // there seems no good reason for it, except that it was an artifact of
  // the original coding.
  //
  // If the function body is completely empty, handle that the same as if
  // the last query had rewritten to nothing.
  if (queryTreeLists !== null) {
    queryTreeList = list_last_cell(queryTreeLists).ptr_value;
  } else {
    queryTreeList = null;
  }
  return check_sql_stmt_retval(queryTreeList, rettype, rettupdesc, prokind, insertDroppedCols);
}

/**
 * As for check_sql_fn_retval, but we are given just the last query's
 * rewritten-queries list.
 */
export function check_sql_stmt_retval(queryTreeList: List, rettype: Oid, rettupdesc: TupleDescData, prokind: number, insertDroppedCols: boolean): boolean {
  let is_tuple_result: boolean = false;
  let parse: Query = null;
  let parse_cell: ListCell = null;
  let tlist: List = null;
  let tlistlen: number = 0;
  let tlist_is_modifiable: boolean = false;
  let fn_typtype: number = 0;
  let upper_tlist = [null] as Arr<List>;
  let upper_tlist_nontrivial = [false];
  let lc: ListCell = null;
  tlist_coercion_finished: {
    is_tuple_result = false;
    upper_tlist[0] = null;
    upper_tlist_nontrivial[0] = false;
    // If it's declared to return VOID, we don't care what's in the function.
    // (This takes care of procedures with no output parameters, as well.)
    if (rettype === VOIDOID) {
      return false;
    }
    // Find the last canSetTag query in the list of Query nodes.  This isn't
    // necessarily the last parsetree, because rule rewriting can insert
    // queries after what the user wrote.
    parse = null;
    parse_cell = null;
    for (let lc__state = { l: queryTreeList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const q: Query = lc.ptr_value;
      if (q.canSetTag) {
        parse = q;
        parse_cell = lc;
      }
    }
    // If it's a plain SELECT, it returns whatever the targetlist says.
    // Otherwise, if it's INSERT/UPDATE/DELETE/MERGE with RETURNING, it
    // returns that. Otherwise, the function return type must be VOID.
    //
    // Note: eventually replace this test with QueryReturnsTuples?  We'd need
    // a more general method of determining the output type, though.  Also, it
    // seems too dangerous to consider FETCH or EXECUTE as returning a
    // determinable rowtype, since they depend on relatively short-lived
    // entities.
    if (parse !== null && parse.commandType === CMD_SELECT) {
      tlist = parse.targetList;
      // tlist is modifiable unless it's a dummy in a setop query
      tlist_is_modifiable = parse.setOperations === null;
    } else if (parse !== null && (parse.commandType === CMD_INSERT || parse.commandType === CMD_UPDATE || parse.commandType === CMD_DELETE || parse.commandType === CMD_MERGE) && parse.returningList !== null) {
      tlist = parse.returningList;
      // returningList can always be modified
      tlist_is_modifiable = true;
    } else {
      // Last statement is a utility command, or it rewrote to nothing
      throw ereport(21, $c, 2223, 'check_sql_stmt_retval')(errcode(50724996), errmsg("return type mismatch in function declared to return %s", format_type_be(rettype)), errdetail("Function's final statement must be SELECT or INSERT/UPDATE/DELETE/MERGE RETURNING."));
      return false; // keep compiler quiet
    }
    // OK, check that the targetlist returns something matching the declared
    // type, and modify it if necessary.  If possible, we insert any coercion
    // steps right into the final statement's targetlist.  However, that might
    // risk changes in the statement's semantics --- we can't safely change
    // the output type of a grouping column, for instance.  In such cases we
    // handle coercions by inserting an extra level of Query that effectively
    // just does a projection.
    // Count the non-junk entries in the result targetlist.
    tlistlen = ExecCleanTargetListLength(tlist);
    fn_typtype = get_typtype(rettype);
    if (fn_typtype === TYPTYPE_BASE || fn_typtype === TYPTYPE_DOMAIN || fn_typtype === TYPTYPE_ENUM || fn_typtype === TYPTYPE_RANGE || fn_typtype === TYPTYPE_MULTIRANGE) {
      // For scalar-type returns, the target list must have exactly one
      // non-junk entry, and its type must be coercible to rettype.
      let tle: TargetEntry = null;
      if (tlistlen !== 1) {
        throw ereport(21, $c, 2261, 'check_sql_stmt_retval')(errcode(50724996), errmsg("return type mismatch in function declared to return %s", format_type_be(rettype)), errdetail("Final statement must return exactly one column."));
      }
      // We assume here that non-junk TLEs must come first in tlists
      tle = list_nth_cell(tlist, 0).ptr_value;
      if (!coerce_fn_result_column(tle, rettype, -1, tlist_is_modifiable, upper_tlist, upper_tlist_nontrivial)) {
        throw ereport(21, $c, 2275, 'check_sql_stmt_retval')(errcode(50724996), errmsg("return type mismatch in function declared to return %s", format_type_be(rettype)), errdetail("Actual return type is %s.", format_type_be(exprType(tle.expr as any as Node))));
      }
    } else if (fn_typtype === TYPTYPE_COMPOSITE || rettype === RECORDOID) {
      // Returns a rowtype.
      //
      // Note that we will not consider a domain over composite to be a
      // "rowtype" return type; it goes through the scalar case above.  This
      // is because we only provide column-by-column implicit casting, and
      // will not cast the complete record result.  So the only way to
      // produce a domain-over-composite result is to compute it as an
      // explicit single-column result.  The single-composite-column code
      // path just below could handle such cases, but it won't be reached.
      let tupnatts: number = 0; // physical number of columns in tuple
      let tuplogcols: number = 0; // # of nondeleted columns in tuple
      let colindex: number = 0; // physical column index
      // If the target list has one non-junk entry, and that expression has
      // or can be coerced to the declared return type, take it as the
      // result.  This allows, for example, 'SELECT func2()', where func2
      // has the same composite return type as the function that's calling
      // it.  This provision creates some ambiguity --- maybe the expression
      // was meant to be the lone field of the composite result --- but it
      // works well enough as long as we don't get too enthusiastic about
      // inventing coercions from scalar to composite types.
      //
      // XXX Note that if rettype is RECORD and the expression is of a named
      // composite type, or vice versa, this coercion will succeed, whether
      // or not the record type really matches.  For the moment we rely on
      // runtime type checking to catch any discrepancy, but it'd be nice to
      // do better at parse time.
      //
      // We must *not* do this for a procedure, however.  Procedures with
      // output parameter(s) have rettype RECORD, and the CALL code expects
      // to get results corresponding to the list of output parameters, even
      // when there's just one parameter that's composite.
      if (tlistlen === 1 && prokind !== PROKIND_PROCEDURE) {
        const tle: TargetEntry = list_nth_cell(tlist, 0).ptr_value;
        if (coerce_fn_result_column(tle, rettype, -1, tlist_is_modifiable, upper_tlist, upper_tlist_nontrivial)) {
          // Note that we're NOT setting is_tuple_result
          break tlist_coercion_finished;
        }
      }
      // If the caller didn't provide an expected tupdesc, we can't do any
      // further checking.  Assume we're returning the whole tuple.
      if (rettupdesc === null) {
        return true;
      }
      // Verify that the targetlist matches the return tuple type.  We scan
      // the non-resjunk columns, and coerce them if necessary to match the
      // datatypes of the non-deleted attributes.  For deleted attributes,
      // insert NULL result columns if the caller asked for that.
      tupnatts = rettupdesc.natts;
      tuplogcols = 0; // we'll count nondeleted cols as we go
      colindex = 0;
      for (let lc__state = { l: tlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const tle: TargetEntry = lc.ptr_value;
        let attr: FormData_pg_attribute = null;
        // resjunk columns can simply be ignored
        if (tle.resjunk) {
          continue;
        }
        do {
          colindex++;
          if (colindex > tupnatts) {
            throw ereport(21, $c, 2365, 'check_sql_stmt_retval')(errcode(50724996), errmsg("return type mismatch in function declared to return %s", format_type_be(rettype)), errdetail("Final statement returns too many columns."));
          }
          attr = TupleDescAttr(rettupdesc, colindex - 1);
          if (attr.attisdropped && insertDroppedCols) {
            let null_expr: Expr = null;
            // The type of the null we insert isn't important
            null_expr = makeConst(INT4OID, -1, InvalidOid, 4, 0, true, true);
            // isnull
            // byval
            upper_tlist[0] = lappend(upper_tlist[0], makeTargetEntry(null_expr, toInt16(list_length(upper_tlist[0]) + 1), null, false));
            upper_tlist_nontrivial[0] = true;
          }
        } while (attr.attisdropped);
        tuplogcols++;
        if (!coerce_fn_result_column(tle, attr.atttypid, attr.atttypmod, tlist_is_modifiable, upper_tlist, upper_tlist_nontrivial)) {
          throw ereport(21, $c, 2398, 'check_sql_stmt_retval')(errcode(50724996), errmsg("return type mismatch in function declared to return %s", format_type_be(rettype)), errdetail("Final statement returns %s instead of %s at column %d.", format_type_be(exprType(tle.expr as any as Node)), format_type_be(attr.atttypid), tuplogcols));
        }
      }
      // remaining columns in rettupdesc had better all be dropped
      for (colindex++; colindex <= tupnatts; colindex++) {
        if (!TupleDescCompactAttr(rettupdesc, colindex - 1).attisdropped) {
          throw ereport(21, $c, 2412, 'check_sql_stmt_retval')(errcode(50724996), errmsg("return type mismatch in function declared to return %s", format_type_be(rettype)), errdetail("Final statement returns too few columns."));
        }
        if (insertDroppedCols) {
          let null_expr: Expr = null;
          // The type of the null we insert isn't important
          null_expr = makeConst(INT4OID, -1, InvalidOid, 4, 0, true, true);
          // isnull
          // byval
          upper_tlist[0] = lappend(upper_tlist[0], makeTargetEntry(null_expr, toInt16(list_length(upper_tlist[0]) + 1), null, false));
          upper_tlist_nontrivial[0] = true;
        }
      }
      // Report that we are returning entire tuple result
      is_tuple_result = true;
    } else {
      throw ereport(21, $c, 2442, 'check_sql_stmt_retval')(errcode(50724996), errmsg("return type %s is not supported for SQL functions", format_type_be(rettype)));
    }
  }
  // If necessary, modify the final Query by injecting an extra Query level
  // that just performs a projection.  (It'd be dubious to do this to a
  // non-SELECT query, but we never have to; RETURNING lists can always be
  // modified in-place.)
  if (upper_tlist_nontrivial[0]) {
    let newquery: Query = null;
    let colnames: List = null;
    let rte: RangeTblEntry = null;
    let rtr: RangeTblRef = null;
    // Most of the upper Query struct can be left as zeroes/nulls
    newquery = makeNode(Query, T_Query);
    newquery.commandType = CMD_SELECT;
    newquery.querySource = parse.querySource;
    newquery.canSetTag = true;
    newquery.targetList = upper_tlist[0];
    // We need a moderately realistic colnames list for the subquery RTE
    colnames = null;
    for (let lc__state = { l: parse.targetList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const tle: TargetEntry = lc.ptr_value;
      if (tle.resjunk) {
        continue;
      }
      colnames = lappend(colnames, makeString(tle.resname ? tle.resname : $("")));
    }
    // Build a suitable RTE for the subquery
    rte = makeNode(RangeTblEntry, T_RangeTblEntry);
    rte.rtekind = RTE_SUBQUERY;
    rte.subquery = parse;
    rte.eref = makeAlias($("unnamed_subquery"), colnames);
    rte.lateral = false;
    rte.inh = false;
    rte.inFromCl = true;
    newquery.rtable = list_make1_impl(T_List, list_make_ptr_cell(rte));
    rtr = makeNode(RangeTblRef, T_RangeTblRef);
    rtr.rtindex = 1;
    newquery.jointree = makeFromExpr(list_make1_impl(T_List, list_make_ptr_cell(rtr)), null);
    // Make sure the new query is marked as having row security if the
    // original one does.
    newquery.hasRowSecurity = parse.hasRowSecurity;
    // Replace original query in the correct element of the query list
    parse_cell.ptr_value = newquery;
  }
  return is_tuple_result;
}

/**
 * Process one function result column for check_sql_fn_retval
 *
 * Coerce the output value to the required type/typmod, and add a column
 * to *upper_tlist for it.  Set *upper_tlist_nontrivial to true if we
 * add an upper tlist item that's not just a Var.
 *
 * Returns true if OK, false if could not coerce to required type
 * (in which case, no changes have been made)
 */
export function coerce_fn_result_column(src_tle: TargetEntry, res_type: Oid, res_typmod: number, tlist_is_modifiable: boolean, upper_tlist: Arr<List>, upper_tlist_nontrivial: Arr<boolean>): boolean {
  let new_tle: TargetEntry = null;
  let new_tle_expr: Expr = null;
  let cast_result: Node = null;
  // If the TLE has a sortgroupref marking, don't change it, as it probably
  // is referenced by ORDER BY, DISTINCT, etc, and changing its type would
  // break query semantics.  Otherwise, it's safe to modify in-place unless
  // the query as a whole has issues with that.
  if (tlist_is_modifiable && src_tle.ressortgroupref === 0) {
    // OK to modify src_tle in place, if necessary
    cast_result = coerce_to_target_type(null, src_tle.expr as any as Node, exprType(src_tle.expr as any as Node), res_type, res_typmod, COERCION_ASSIGNMENT, COERCE_IMPLICIT_CAST, -1);
    if (cast_result === null) {
      return false;
    }
    assign_expr_collations(null, cast_result);
    src_tle.expr = cast_result as any as Expr;
    // Make a Var referencing the possibly-modified TLE
    new_tle_expr = makeVarFromTargetEntry(1, src_tle);
  } else {
    // Any casting must happen in the upper tlist
    const var_: Var = makeVarFromTargetEntry(1, src_tle);
    cast_result = coerce_to_target_type(null, var_ as any as Node, var_.vartype, res_type, res_typmod, COERCION_ASSIGNMENT, COERCE_IMPLICIT_CAST, -1);
    if (cast_result === null) {
      return false;
    }
    assign_expr_collations(null, cast_result);
    // Did the coercion actually do anything?
    if (cast_result !== var_ as any as Node) {
      upper_tlist_nontrivial[0] = true;
    }
    new_tle_expr = cast_result as any as Expr;
  }
  new_tle = makeTargetEntry(new_tle_expr, toInt16(list_length(upper_tlist[0]) + 1), src_tle.resname, false);
  upper_tlist[0] = lappend(upper_tlist[0], new_tle);
  return true;
}

/**
 * Extract the targetlist of the last canSetTag query in the given list
 * of parsed-and-rewritten Queries.  Returns NIL if there is none.
 */
export function get_sql_fn_result_tlist(queryTreeList: List): List {
  let parse: Query = null;
  let lc: ListCell = null;
  for (let lc__state = { l: queryTreeList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const q: Query = lc.ptr_value;
    if (q.canSetTag) {
      parse = q;
    }
  }
  if (parse !== null && parse.commandType === CMD_SELECT) {
    return parse.targetList;
  } else if (parse !== null && (parse.commandType === CMD_INSERT || parse.commandType === CMD_UPDATE || parse.commandType === CMD_DELETE || parse.commandType === CMD_MERGE) && parse.returningList !== null) {
    return parse.returningList;
  } else {
    return null;
  }
}

/** CreateSQLFunctionDestReceiver -- create a suitable DestReceiver object */
export function CreateSQLFunctionDestReceiver(): DestReceiver {
  const self: DR_sqlfunction = new DR_sqlfunction();
  self.receiveSlot = sqlfunction_receive;
  self.rStartup = sqlfunction_startup;
  self.rShutdown = sqlfunction_shutdown;
  self.rDestroy = sqlfunction_destroy;
  self.mydest = DestSQLFunction;
  // private fields will be set by postquel_start
  return self;
}

/** sqlfunction_startup --- executor startup */
export function sqlfunction_startup(self: DestReceiver, operation: number, typeinfo: TupleDescData): void {
  // no-op
}

/** sqlfunction_receive --- receive one tuple */
export function sqlfunction_receive(slot: TupleTableSlot, self: DestReceiver): boolean {
  const myState: DR_sqlfunction = self as any as DR_sqlfunction;
  if (myState.tstore) {
    // We are collecting all of a set result into the tuplestore
    // Filter tuple as needed
    slot = ExecFilterJunk(myState.filter, slot);
    // Store the filtered tuple into the tuplestore
    tuplestore_puttupleslot(myState.tstore, slot);
  } else {
    // We only want the first tuple, which we'll save in the junkfilter's
    // result slot.  Ignore any additional tuples passed.
    if ((myState.filter.jf_resultSlot.tts_flags & 2) !== 0) {
      // Filter tuple as needed
      slot = ExecFilterJunk(myState.filter, slot);
      // Materialize the slot so it preserves pass-by-ref values
      ExecMaterializeSlot(slot);
    }
  }
  return true;
}

/** sqlfunction_shutdown --- executor end */
export function sqlfunction_shutdown(self: DestReceiver): void {
  // no-op
}

/** sqlfunction_destroy --- release DestReceiver object */
export function sqlfunction_destroy(self: DestReceiver): void {
  pfree(self);
}

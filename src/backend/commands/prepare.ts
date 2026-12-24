// prepare.c
//   Prepareable SQL statements via PREPARE, EXECUTE and DEALLOCATE
//
// This module also implements storage of prepared statements that are
// accessed via the extended FE/BE query protocol.
//
//
// Copyright (c) 2002-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/commands/prepare.c
import { CreateTupleDescCopy } from '../access/common/tupdesc.ts';
import { GetCurrentStatementStartTimestamp } from '../access/transam/xact.ts';
import { GetIntoRelEFlags } from './createas.ts';
import { ExplainOnePlan, ExplainOneUtility } from './explain.ts';
import { ExplainSeparatePlans } from './explain_format.ts';
import { ExecPrepareExprList } from '../executor/execExpr.ts';
import { CreateExecutorState, FreeExecutorState, MakePerTupleExprContext } from '../executor/execUtils.ts';
import { BufferUsageAccumDiff, pgBufferUsage } from '../executor/instrument.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { exprLocation, exprType } from '../nodes/nodeFuncs.ts';
import { makeParamList } from '../nodes/params.ts';
import { coerce_to_target_type } from '../parser/parse_coerce.ts';
import { assign_expr_collations } from '../parser/parse_collate.ts';
import { transformExpr } from '../parser/parse_expr.ts';
import { make_parsestate, parser_errposition } from '../parser/parse_node.ts';
import { typenameTypeId } from '../parser/parse_type.ts';
import { pg_analyze_and_rewrite_varparams } from '../tcop/postgres.ts';
import { PortalRun, PortalStart } from '../tcop/pquery.ts';
import { CreateCommandTag } from '../tcop/utility.ts';
import { construct_array_builtin } from '../utils/adt/arrayfuncs.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { cstring_to_text } from '../utils/adt/varlena.ts';
import { CachedPlanGetTargetList, CompleteCachedPlan, CreateCachedPlan, DropCachedPlan, GetCachedPlan, ReleaseCachedPlan, SaveCachedPlan } from '../utils/cache/plancache.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { InitMaterializedSRF } from '../utils/fmgr/funcapi.ts';
import { CurrentMemoryContext, MemoryContextMemConsumed, MemoryContextStrdup } from '../utils/mmgr/mcxt.ts';
import { CreateNewPortal, PortalDefineQuery, PortalDrop } from '../utils/mmgr/portalmem.ts';
import { CurrentResourceOwner } from '../utils/resowner/resowner.ts';
import { tuplestore_putvalues } from '../utils/sort/tuplestore.ts';
import { GetActiveSnapshot } from '../utils/time/snapmgr.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { REGTYPEOID } from '../../include/catalog/pg_type_d.ts';
import { PreparedStatement } from '../../include/commands/prepare.ts';
import { ExecEvalExprSwitchContext } from '../../include/executor/executor.inline.ts';
import { BufferUsage } from '../../include/executor/instrument.ts';
import { MemoryContextCounters } from '../../include/nodes/memnodes.ts';
import { CMD_SELECT, CMD_UTILITY, T_RawStmt } from '../../include/nodes/nodes.ts';
import { PARAM_FLAG_CONST } from '../../include/nodes/params.ts';
import { CURSOR_OPT_PARALLEL_OK, FETCH_ALL, RawStmt } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell, lnext } from '../../include/nodes/pg_list.inline.ts';
import { COERCE_IMPLICIT_CAST, COERCION_ASSIGNMENT } from '../../include/nodes/primnodes.ts';
import { EXPR_KIND_EXECUTE_PARAMETER } from '../../include/parser/parse_node.ts';
import { NAMEDATALEN } from '../../include/pg_config_manual.ts';
import { instr_time } from '../../include/portability/instr_time.ts';
import { HASHCTL, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_REMOVE, HASH_SEQ_STATUS, HASH_STRINGS } from '../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { TimestampTzGetDatum } from '../../include/utils/timestamp.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, elemAt, makeNode, memset, newArray, numbers, padArray } from '../../runtime/c.ts';
import { BoolGetDatum, Int64GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { hash_create, hash_search, hash_seq_init, hash_seq_search } from '../../runtime/hash.ts';
import { AllocSetContextCreateInternal } from '../../runtime/memory.ts';
import { pg_get_ticks } from '../../runtime/sys.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { ExplainState } from '../../include/commands/explain_state.ts';
import type { TimestampTz } from '../../include/datatype/timestamp.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { EState, ExprState, ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ParamExternData, ParamListInfoData } from '../../include/nodes/params.ts';
import type { DeallocateStmt, ExecuteStmt, PrepareStmt, TypeName } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { PlannedStmt } from '../../include/nodes/plannodes.ts';
import type { IntoClause } from '../../include/nodes/primnodes.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { QueryCompletion } from '../../include/tcop/cmdtag.ts';
import type { DestReceiver } from '../../include/tcop/dest.ts';
import type { ArrayType } from '../../include/utils/array.ts';
import type { CachedPlan, CachedPlanSource } from '../../include/utils/plancache.ts';
import type { PortalData } from '../../include/utils/portal.ts';
import type { HTAB } from '../../runtime/hash.ts';

/** For error reports. */
const $c = 'prepare.c';

// The hash table in which prepared queries are stored. This is
// per-backend: query plans are not shared between backends.
// The keys for this hash table are the arguments to PREPARE and EXECUTE
// (statement names); the entries are PreparedStatement structs.
export let prepared_queries: HTAB = null;
export function set_prepared_queries(v: HTAB): HTAB { return (prepared_queries = v); }

/** Implements the 'PREPARE' utility statement. */
export function PrepareQuery(pstate: ParseState, stmt: PrepareStmt, stmt_location: number, stmt_len: number): void {
  let rawstmt: RawStmt = null;
  let plansource: CachedPlanSource = null;
  const argtypes = [null] as Arr<Arr<Oid>>;
  const nargs = [0];
  let query_list: List = null;
  // Disallow empty-string statement name (conflicts with protocol-level
  // unnamed statement).
  if (stmt.name === null || stmt.name.$i8(0) === 0 /* \x0 */) {
    throw ereport(21, $c, 75, 'PrepareQuery')(errcode(67502212), errmsg("invalid statement name: must not be empty"));
  }
  // Need to wrap the contained statement in a RawStmt node to pass it to
  // parse analysis.
  rawstmt = makeNode(RawStmt, T_RawStmt);
  rawstmt.stmt = stmt.query;
  rawstmt.stmt_location = stmt_location;
  rawstmt.stmt_len = stmt_len;
  // Create the CachedPlanSource before we do parse analysis, since it needs
  // to see the unmodified raw parse tree.
  plansource = CreateCachedPlan(rawstmt, pstate.p_sourcetext, CreateCommandTag(stmt.query));
  // Transform list of TypeNames to array of type OIDs
  nargs[0] = list_length(stmt.argtypes);
  if (nargs[0]) {
    let i: number = 0;
    let l: ListCell = null;
    argtypes[0] = numbers(Uint32Array, nargs[0]);
    i = 0;
    for (let l__state = { l: stmt.argtypes, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const tn: TypeName = l.ptr_value;
      const toid: Oid = typenameTypeId(pstate, tn);
      argtypes[0][i++] = toid;
    }
  }
  // Analyze the statement using these parameter types (any parameters
  // passed in from above us will not be visible to it), allowing
  // information about unknown parameters to be deduced from context.
  // Rewrite the query. The result could be 0, 1, or many queries.
  query_list = pg_analyze_and_rewrite_varparams(rawstmt, pstate.p_sourcetext, argtypes, nargs, null);
  // Finish filling in the CachedPlanSource
  CompleteCachedPlan(plansource, query_list, null, argtypes[0], nargs[0], null, null, CURSOR_OPT_PARALLEL_OK, true);
  // allow parallel mode
  // fixed result
  // Save the results.
  StorePreparedStatement(stmt.name, plansource, true);
}

/**
 * ExecuteQuery --- implement the 'EXECUTE' utility statement.
 *
 * This code also supports CREATE TABLE ... AS EXECUTE.  That case is
 * indicated by passing a non-null intoClause.  The DestReceiver is already
 * set up correctly for CREATE TABLE AS, but we still have to make a few
 * other adjustments here.
 */
export function ExecuteQuery(pstate: ParseState, stmt: ExecuteStmt, intoClause: IntoClause, params: ParamListInfoData, dest: DestReceiver, qc: QueryCompletion): void {
  let entry: PreparedStatement = null;
  let cplan: CachedPlan = null;
  let plan_list: List = null;
  let paramLI: ParamListInfoData = null;
  let estate: EState = null;
  let portal: PortalData = null;
  let query_string: Ptr = null;
  let eflags: number = 0;
  let count: number = 0;
  // Look it up in the hash table
  entry = FetchPreparedStatement(stmt.name, true);
  // Shouldn't find a non-fixed-result cached plan
  if (!entry.plansource.fixed_result) {
    throw elog(21, $c, 172, 'ExecuteQuery')("EXECUTE does not support variable-result cached plans");
  }
  // Evaluate parameters, if any
  if (entry.plansource.num_params > 0) {
    // Need an EState to evaluate parameters; must not delete it till end
    // of query, in case parameters are pass-by-reference.  Note that the
    // passed-in "params" could possibly be referenced in the parameter
    // expressions.
    estate = CreateExecutorState();
    estate.es_param_list_info = params;
    paramLI = EvaluateParams(pstate, entry, stmt.params, estate);
  }
  // Create a new portal to run the query in
  portal = CreateNewPortal();
  // Don't display the portal in pg_cursors, it is for internal use only
  portal.visible = false;
  // Copy the plan's saved query string into the portal's memory
  query_string = MemoryContextStrdup(portal.portalContext, entry.plansource.query_string);
  // Replan if needed, and increment plan refcount for portal
  cplan = GetCachedPlan(entry.plansource, paramLI, null, null);
  plan_list = cplan.stmt_list;
  // DO NOT add any logic that could possibly throw an error between
  // GetCachedPlan and PortalDefineQuery, or you'll leak the plan refcount.
  PortalDefineQuery(portal, null, query_string, entry.plansource.commandTag, plan_list, cplan);
  // For CREATE TABLE ... AS EXECUTE, we must verify that the prepared
  // statement is one that produces tuples.  Currently we insist that it be
  // a plain old SELECT.  In future we might consider supporting other
  // things such as INSERT ... RETURNING, but there are a couple of issues
  // to be settled first, notably how WITH NO DATA should be handled in such
  // a case (do we really want to suppress execution?) and how to pass down
  // the OID-determining eflags (PortalStart won't handle them in such a
  // case, and for that matter it's not clear the executor will either).
  //
  // For CREATE TABLE ... AS EXECUTE, we also have to ensure that the proper
  // eflags and fetch count are passed to PortalStart/PortalRun.
  if (intoClause) {
    let pstmt: PlannedStmt = null;
    if (list_length(plan_list) !== 1) {
      throw ereport(21, $c, 230, 'ExecuteQuery')(errcode(151027844), errmsg("prepared statement is not a SELECT"));
    }
    pstmt = list_nth_cell(plan_list, 0).ptr_value;
    if (pstmt.commandType !== CMD_SELECT) {
      throw ereport(21, $c, 235, 'ExecuteQuery')(errcode(151027844), errmsg("prepared statement is not a SELECT"));
    }
    // Set appropriate eflags
    eflags = GetIntoRelEFlags(intoClause);
    // And tell PortalRun whether to run to completion or not
    if (intoClause.skipData) {
      count = 0;
    } else {
      count = 9223372036854775807;
    }
  } else {
    // Plain old EXECUTE
    eflags = 0;
    count = 9223372036854775807;
  }
  // Run the portal as appropriate.
  PortalStart(portal, paramLI, eflags, GetActiveSnapshot());
  PortalRun(portal, count, false, dest, dest, qc);
  PortalDrop(portal, false);
  if (estate) {
    FreeExecutorState(estate);
  }
  // No need to pfree other memory, MemoryContext will be reset
}

/**
 * EvaluateParams: evaluate a list of parameters.
 *
 * pstate: parse state
 * pstmt: statement we are getting parameters for.
 * params: list of given parameter expressions (raw parser output!)
 * estate: executor state to use.
 *
 * Returns a filled-in ParamListInfo -- this can later be passed to
 * CreateQueryDesc(), which allows the executor to make use of the parameters
 * during query execution.
 */
export function EvaluateParams(pstate: ParseState, pstmt: PreparedStatement, params: List, estate: EState): ParamListInfoData {
  const param_types: Arr<Oid> = pstmt.plansource.param_types;
  const num_params: number = pstmt.plansource.num_params;
  const nparams: number = list_length(params);
  let paramLI: ParamListInfoData = null;
  let exprstates: List = null;
  let l: ListCell = null;
  let i: number = 0;
  if (nparams !== num_params) {
    throw ereport(21, $c, 295, 'EvaluateParams')(errcode(16801924), errmsg("wrong number of parameters for prepared statement \"%s\"", pstmt.stmt_name), errdetail("Expected %d parameters but got %d.", num_params, nparams));
  }
  // Quick exit if no parameters
  if (num_params === 0) {
    return null;
  }
  // We have to run parse analysis for the expressions.  Since the parser is
  // not cool about scribbling on its input, copy first.
  params = copyObjectImpl(params);
  i = 0;
  for (let l__state = { l: params, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    let expr: Node = l.ptr_value;
    const expected_type_id: Oid = param_types[i];
    let given_type_id: Oid = 0;
    expr = transformExpr(pstate, expr, EXPR_KIND_EXECUTE_PARAMETER);
    given_type_id = exprType(expr);
    expr = coerce_to_target_type(pstate, expr, given_type_id, expected_type_id, -1, COERCION_ASSIGNMENT, COERCE_IMPLICIT_CAST, -1);
    if (expr === null) {
      throw ereport(21, $c, 330, 'EvaluateParams')(errcode(67141764), errmsg("parameter $%d of type %s cannot be coerced to the expected type %s", i + 1, format_type_be(given_type_id), format_type_be(expected_type_id)), errhint("You will need to rewrite or cast the expression."), parser_errposition(pstate, exprLocation(l.ptr_value)));
    }
    // Take care of collations in the finished expression.
    assign_expr_collations(pstate, expr);
    l.ptr_value = expr;
    i++;
  }
  // Prepare the expressions for execution
  exprstates = ExecPrepareExprList(params, estate);
  paramLI = makeParamList(num_params);
  i = 0;
  for (let l__state = { l: exprstates, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const n: ExprState = l.ptr_value;
    const prm: ParamExternData = paramLI.params[i];
    prm.ptype = param_types[i];
    prm.pflags = PARAM_FLAG_CONST;
    prm.value = ExecEvalExprSwitchContext(n, estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate), prm.isnull$);
    i++;
  }
  return paramLI;
}

/** Initialize query hash table upon first use. */
export function InitQueryHashTable(): void {
  const hash_ctl = new HASHCTL();
  hash_ctl.keysize = NAMEDATALEN;
  hash_ctl.entrysize = PreparedStatement.$size, hash_ctl.$entry = PreparedStatement;
  prepared_queries = hash_create($("Prepared Queries"), 32n, hash_ctl, HASH_ELEM | HASH_STRINGS);
}

/**
 * Store all the data pertaining to a query in the hash table using
 * the specified key.  The passed CachedPlanSource should be "unsaved"
 * in case we get an error here; we'll save it once we've created the hash
 * table entry.
 */
export function StorePreparedStatement(stmt_name: Ptr, plansource: CachedPlanSource, from_sql: boolean): void {
  let entry: PreparedStatement = null;
  const cur_ts: TimestampTz = GetCurrentStatementStartTimestamp();
  const found = [false];
  // Initialize the hash table, if necessary
  if (prepared_queries === null) {
    InitQueryHashTable();
  }
  // Add entry to hash table
  entry = hash_search(prepared_queries, stmt_name, HASH_ENTER, found);
  // Shouldn't get a duplicate entry
  if (found[0]) {
    throw ereport(21, $c, 414, 'StorePreparedStatement')(errcode(84017284), errmsg("prepared statement \"%s\" already exists", stmt_name));
  }
  // Fill in the hash table entry
  entry.plansource = plansource;
  entry.from_sql = from_sql;
  entry.prepare_time = cur_ts;
  // Now it's safe to move the CachedPlanSource to permanent memory
  SaveCachedPlan(plansource);
}

/**
 * Lookup an existing query in the hash table. If the query does not
 * actually exist, throw ereport(ERROR) or return NULL per second parameter.
 *
 * Note: this does not force the referenced plancache entry to be valid,
 * since not all callers care.
 */
export function FetchPreparedStatement(stmt_name: Ptr, throwError: boolean): PreparedStatement {
  let entry: PreparedStatement = null;
  // If the hash table hasn't been initialized, it can't be storing
  // anything, therefore it couldn't possibly store our plan.
  if (prepared_queries) {
    entry = hash_search(prepared_queries, stmt_name, HASH_FIND, null);
  } else {
    entry = null;
  }
  if (entry === null && throwError) {
    throw ereport(21, $c, 453, 'FetchPreparedStatement')(errcode(386), errmsg("prepared statement \"%s\" does not exist", stmt_name));
  }
  return entry;
}

/**
 * Given a prepared statement, determine the result tupledesc it will
 * produce.  Returns NULL if the execution will not return tuples.
 *
 * Note: the result is created or copied into current memory context.
 */
export function FetchPreparedStatementResultDesc(stmt: PreparedStatement): TupleDescData {
  // Since we don't allow prepared statements' result tupdescs to change,
  // there's no need to worry about revalidating the cached plan here.
  if (stmt.plansource.resultDesc) {
    return CreateTupleDescCopy(stmt.plansource.resultDesc);
  } else {
    return null;
  }
}

/**
 * Given a prepared statement that returns tuples, extract the query
 * targetlist.  Returns NIL if the statement doesn't have a determinable
 * targetlist.
 *
 * Note: this is pretty ugly, but since it's only used in corner cases like
 * Describe Statement on an EXECUTE command, we don't worry too much about
 * efficiency.
 */
export function FetchPreparedStatementTargetList(stmt: PreparedStatement): List {
  let tlist: List = null;
  // Get the plan's primary targetlist
  tlist = CachedPlanGetTargetList(stmt.plansource, null);
  // Copy into caller's context in case plan gets invalidated
  return copyObjectImpl(tlist);
}

/**
 * Implements the 'DEALLOCATE' utility statement: deletes the
 * specified plan from storage.
 */
export function DeallocateQuery(stmt: DeallocateStmt): void {
  if (stmt.name) {
    DropPreparedStatement(stmt.name, true);
  } else {
    DropAllPreparedStatements();
  }
}

/**
 * Internal version of DEALLOCATE
 *
 * If showError is false, dropping a nonexistent statement is a no-op.
 */
export function DropPreparedStatement(stmt_name: Ptr, showError: boolean): void {
  let entry: PreparedStatement = null;
  // Find the query's hash table entry; raise error if wanted
  entry = FetchPreparedStatement(stmt_name, showError);
  if (entry) {
    // Release the plancache entry
    DropCachedPlan(entry.plansource);
    // Now we can remove the hash table entry
    hash_search(prepared_queries, entry.stmt_name, HASH_REMOVE, null);
  }
}

/** Drop all cached statements. */
export function DropAllPreparedStatements(): void {
  let entry: PreparedStatement = null;
  // nothing cached
  if (prepared_queries === null) {
    return;
  }
  const seq = new HASH_SEQ_STATUS();
  // walk over cache
  hash_seq_init(seq, prepared_queries);
  while ((entry = hash_seq_search(seq)) !== null) {
    // Release the plancache entry
    DropCachedPlan(entry.plansource);
    // Now we can remove the hash table entry
    hash_search(prepared_queries, entry.stmt_name, HASH_REMOVE, null);
  }
}

/**
 * Implements the 'EXPLAIN EXECUTE' utility statement.
 *
 * "into" is NULL unless we are doing EXPLAIN CREATE TABLE AS EXECUTE,
 * in which case executing the query should result in creating that table.
 *
 * Note: the passed-in pstate's queryString is that of the EXPLAIN EXECUTE,
 * not the original PREPARE; we get the latter string from the plancache.
 */
export function ExplainExecuteQuery(execstmt: ExecuteStmt, into: IntoClause, es: ExplainState, pstate: ParseState, params: ParamListInfoData): void {
  let entry: PreparedStatement = null;
  let query_string: Ptr = null;
  let cplan: CachedPlan = null;
  let plan_list: List = null;
  let p: ListCell = null;
  let paramLI: ParamListInfoData = null;
  let estate: EState = null;
  let planner_ctx: MemoryContextData = null;
  let saved_ctx: MemoryContextData = null;
  if (es.memory) {
    // See ExplainOneQuery about this
    planner_ctx = AllocSetContextCreateInternal(CurrentMemoryContext, $("explain analyze planner context"), 0, 8192, 8388608);
    saved_ctx = MemoryContextSwitchTo(planner_ctx);
  }
  let bufusage_start = BufferUsage.alloc();
  if (es.buffers) {
    bufusage_start.$set(pgBufferUsage);
  }
  let planstart = new instr_time();
  planstart.$set(pg_get_ticks());
  // Look it up in the hash table
  entry = FetchPreparedStatement(execstmt.name, true);
  // Shouldn't find a non-fixed-result cached plan
  if (!entry.plansource.fixed_result) {
    throw elog(21, $c, 610, 'ExplainExecuteQuery')("EXPLAIN EXECUTE does not support variable-result cached plans");
  }
  query_string = entry.plansource.query_string;
  // Evaluate parameters, if any
  if (entry.plansource.num_params) {
    let pstate_params: ParseState = null;
    pstate_params = make_parsestate(null);
    pstate_params.p_sourcetext = pstate.p_sourcetext;
    // Need an EState to evaluate parameters; must not delete it till end
    // of query, in case parameters are pass-by-reference.  Note that the
    // passed-in "params" could possibly be referenced in the parameter
    // expressions.
    estate = CreateExecutorState();
    estate.es_param_list_info = params;
    paramLI = EvaluateParams(pstate_params, entry, execstmt.params, estate);
  }
  // Replan if needed, and acquire a transient refcount
  cplan = GetCachedPlan(entry.plansource, paramLI, CurrentResourceOwner, pstate.p_queryEnv);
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
  plan_list = cplan.stmt_list;
  // Explain each query
  for (let p__state = { l: plan_list, i: 0 } as ForEachState; p__state.l !== null && p__state.i < p__state.l.length ? (p = ListCell.at(p__state.l.elements, p__state.i), 1) : (p = null, 0); p__state.i++) {
    const pstmt: PlannedStmt = p.ptr_value;
    if (pstmt.commandType !== CMD_UTILITY) {
      ExplainOnePlan(pstmt, into, es, query_string, paramLI, pstate.p_queryEnv, planduration, es.buffers ? bufusage : null, es.memory ? mem_counters : null);
    } else {
      ExplainOneUtility(pstmt.utilityStmt, into, es, pstate, paramLI);
    }
    // No need for CommandCounterIncrement, as ExplainOnePlan did it
    // Separate plans with an appropriate separator
    if (lnext(plan_list, p) !== null) {
      ExplainSeparatePlans(es);
    }
  }
  if (estate) {
    FreeExecutorState(estate);
  }
  ReleaseCachedPlan(cplan, CurrentResourceOwner);
}

/**
 * This set returning function reads all the prepared statements and
 * returns a set of (name, statement, prepare_time, param_types, from_sql,
 * generic_plans, custom_plans).
 */
export function pg_prepared_statement(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  // We put all the tuples into a tuplestore in one scan of the hashtable.
  // This avoids any issue of the hashtable possibly changing between calls.
  InitMaterializedSRF(fcinfo, 0);
  // hash table might be uninitialized
  if (prepared_queries) {
    let prep_stmt: PreparedStatement = null;
    const hash_seq = new HASH_SEQ_STATUS();
    hash_seq_init(hash_seq, prepared_queries);
    while ((prep_stmt = hash_seq_search(hash_seq)) !== null) {
      let result_desc: TupleDescData = null;
      result_desc = prep_stmt.plansource.resultDesc;
      const values = newArray<Datum>(8, 0);
      values[0] = cstring_to_text(prep_stmt.stmt_name) ?? 0;
      values[1] = cstring_to_text(prep_stmt.plansource.query_string) ?? 0;
      values[2] = TimestampTzGetDatum(prep_stmt.prepare_time);
      values[3] = build_regtype_array(prep_stmt.plansource.param_types, prep_stmt.plansource.num_params);
      const nulls = padArray(newArray(8, false), [false]);
      if (result_desc) {
        let result_types: Arr<Oid> = null;
        result_types = numbers(Uint32Array, result_desc.natts);
        for (let i: number = 0; i < result_desc.natts; i++) {
          result_types[i] = TupleDescAttr(result_desc, i).atttypid;
        }
        values[4] = build_regtype_array(result_types, result_desc.natts);
      } else {
        // no result descriptor (for example, DML statement)
        nulls[4] = true;
      }
      values[5] = BoolGetDatum(prep_stmt.from_sql);
      values[6] = Int64GetDatum(prep_stmt.plansource.num_generic_plans);
      values[7] = Int64GetDatum(prep_stmt.plansource.num_custom_plans);
      tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
    }
  }
  return 0;
}

/**
 * This utility function takes a C array of Oids, and returns a Datum
 * pointing to a one-dimensional Postgres array of regtypes. An empty
 * array is returned as a zero-element array, not NULL.
 */
export function build_regtype_array(param_types: Arr<Oid>, num_params: number): Datum {
  let tmp_ary: Arr<Datum> = null;
  let result: ArrayType = null;
  let i: number = 0;
  tmp_ary = newArray<Datum>(num_params, 0);
  for (i = 0; i < num_params; i++) {
    tmp_ary[i] = ObjectIdGetDatum(param_types[i]);
  }
  result = construct_array_builtin(tmp_ary, num_params, REGTYPEOID);
  return result ?? 0;
}

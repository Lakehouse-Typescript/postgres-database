// pquery.c
//   POSTGRES process query command code
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/tcop/pquery.c
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { FetchPreparedStatement, FetchPreparedStatementTargetList } from '../commands/prepare.ts';
import { ExecutorEnd, ExecutorFinish, ExecutorRewind, ExecutorRun, ExecutorStart } from '../executor/execMain.ts';
import { ExecCleanTypeFromTL, ExecDropSingleTupleTableSlot, MakeSingleTupleTableSlot, TTSOpsMinimalTuple } from '../executor/execTuples.ts';
import { SetTuplestoreDestReceiverParams } from '../executor/tstoreReceiver.ts';
import { InitializeQueryCompletion } from './cmdtag.ts';
import { CreateDestReceiver, None_Receiver } from './dest.ts';
import { ResetUsage, ShowUsage } from './postgres.ts';
import { ProcessUtility, UtilityReturnsTuples, UtilityTupleDescriptor } from './utility.ts';
import { errcode, errhint, errmsg } from '../utils/error/elog.ts';
import { log_executor_stats } from '../utils/misc/guc_tables.ts';
import { CurrentMemoryContext, MemoryContextDeleteChildren, PortalContext, TopTransactionContext, set_PortalContext } from '../utils/mmgr/mcxt.ts';
import { GetPortalByName, MarkPortalActive, MarkPortalDone, MarkPortalFailed, PortalCreateHoldStore, PortalGetPrimaryStmt } from '../utils/mmgr/portalmem.ts';
import { CurrentResourceOwner, TopTransactionResourceOwner, set_CurrentResourceOwner } from '../utils/resowner/resowner.ts';
import { tuplestore_gettupleslot, tuplestore_rescan } from '../utils/sort/tuplestore.ts';
import { ActiveSnapshotSet, GetActiveSnapshot, GetTransactionSnapshot, PopActiveSnapshot, PushActiveSnapshot, PushActiveSnapshotWithLevel, PushCopiedSnapshot, RegisterSnapshot, UnregisterSnapshot, UpdateActiveSnapshotCommandId } from '../utils/time/snapmgr.ts';
import { BackwardScanDirection, ForwardScanDirection, NoMovementScanDirection } from '../../include/access/sdir.ts';
import { QueryDesc } from '../../include/executor/execdesc.ts';
import { EXEC_FLAG_BACKWARD, EXEC_FLAG_REWIND } from '../../include/executor/executor.ts';
import { ExecClearTuple } from '../../include/executor/tuptable.inline.ts';
import { CMD_DELETE, CMD_INSERT, CMD_MERGE, CMD_SELECT, CMD_UPDATE, CMD_UTILITY, T_CheckPointStmt, T_ConstraintsSetStmt, T_ExecuteStmt, T_FetchStmt, T_ListenStmt, T_LockStmt, T_NotifyStmt, T_PlannedStmt, T_Query, T_TransactionStmt, T_UnlistenStmt, T_VariableSetStmt, T_VariableShowStmt, T_WaitStmt } from '../../include/nodes/nodes.ts';
import { CURSOR_OPT_NO_SCROLL, CURSOR_OPT_SCROLL, FETCH_ABSOLUTE, FETCH_ALL, FETCH_BACKWARD, FETCH_FORWARD, FETCH_RELATIVE } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell, lnext } from '../../include/nodes/pg_list.inline.ts';
import { LONG_MAX } from '../../include/system.ts';
import { CMDTAG_DELETE, CMDTAG_INSERT, CMDTAG_MERGE, CMDTAG_SELECT, CMDTAG_UNKNOWN, CMDTAG_UPDATE, QueryCompletion } from '../../include/tcop/cmdtag.ts';
import { CopyQueryCompletion, SetQueryCompletion } from '../../include/tcop/cmdtag.inline.ts';
import { DestNone, DestRemoteExecute, DestTuplestore } from '../../include/tcop/dest.ts';
import { PROCESS_UTILITY_QUERY, PROCESS_UTILITY_TOPLEVEL } from '../../include/tcop/utility.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { PORTAL_MULTI_QUERY, PORTAL_ONE_MOD_WITH, PORTAL_ONE_RETURNING, PORTAL_ONE_SELECT, PORTAL_READY, PORTAL_UTIL_SELECT } from '../../include/utils/portal.ts';
import { $, Arr, Ptr, copyNumbers, numbers } from '../../runtime/c.ts';
import { catchError, elog, ereport, rethrow, tryEnd, tryStart } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { QueryEnvironment } from '../utils/misc/queryenvironment.ts';
import type { ScanDirection } from '../../include/access/sdir.ts';
import type { PreparedStatement } from '../../include/commands/prepare.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ParamListInfoData } from '../../include/nodes/params.ts';
import type { ExecuteStmt, FetchDirection, FetchStmt, Query } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { PlannedStmt } from '../../include/nodes/plannodes.ts';
import type { CommandTag } from '../../include/tcop/cmdtag.ts';
import type { DestReceiver } from '../../include/tcop/dest.ts';
import type { PortalData, PortalStrategy } from '../../include/utils/portal.ts';
import type { ResourceOwnerData } from '../../include/utils/resowner.ts';
import type { SnapshotData } from '../../include/utils/snapshot.ts';

/** For error reports. */
const $c = 'pquery.c';

// ActivePortal is the currently executing Portal (the most closely nested,
// if there are several).
export let ActivePortal: PortalData = null;
export function set_ActivePortal(v: PortalData): PortalData { return (ActivePortal = v); }

/** CreateQueryDesc */
export function CreateQueryDesc(plannedstmt: PlannedStmt, sourceText: Ptr, snapshot: SnapshotData, crosscheck_snapshot: SnapshotData, dest: DestReceiver, params: ParamListInfoData, queryEnv: QueryEnvironment, instrument_options: number): QueryDesc {
  const qd: QueryDesc = new QueryDesc();
  qd.operation = plannedstmt.commandType; // operation
  qd.plannedstmt = plannedstmt; // plan
  qd.sourceText = sourceText; // query text
  qd.snapshot = RegisterSnapshot(snapshot); // snapshot
  // RI check snapshot
  qd.crosscheck_snapshot = RegisterSnapshot(crosscheck_snapshot);
  qd.dest = dest; // output dest
  qd.params = params; // parameter values passed into query
  qd.queryEnv = queryEnv;
  qd.instrument_options = instrument_options; // instrumentation wanted?
  qd.query_instr_options = 0;
  // null these fields until set by ExecutorStart
  qd.tupDesc = null;
  qd.estate = null;
  qd.planstate = null;
  qd.query_instr = null;
  // not yet executed
  qd.already_executed = false;
  return qd;
}

/** FreeQueryDesc */
export function FreeQueryDesc(qdesc: QueryDesc): void {
  // Can't be a live query
  // forget our snapshots
  UnregisterSnapshot(qdesc.snapshot);
  UnregisterSnapshot(qdesc.crosscheck_snapshot);
  // Only the QueryDesc itself need be freed
  pfree(qdesc);
}

/**
 * ProcessQuery
 *   Execute a single plannable query within a PORTAL_MULTI_QUERY,
 *   PORTAL_ONE_RETURNING, or PORTAL_ONE_MOD_WITH portal
 *
 * plan: the plan tree for the query
 * sourceText: the source text of the query
 * params: any parameters needed
 * dest: where to send results
 * qc: where to store the command completion status data.
 *
 * qc may be NULL if caller doesn't want a status string.
 *
 * Must be called in a memory context that will be reset or deleted on
 * error; otherwise the executor's memory usage will be leaked.
 */
export function ProcessQuery(plan: PlannedStmt, sourceText: Ptr, params: ParamListInfoData, queryEnv: QueryEnvironment, dest: DestReceiver, qc: QueryCompletion): void {
  let queryDesc: QueryDesc = null;
  // Create the QueryDesc object
  queryDesc = CreateQueryDesc(plan, sourceText, GetActiveSnapshot(), null, dest, params, queryEnv, 0);
  // Call ExecutorStart to prepare the plan for execution
  ExecutorStart(queryDesc, 0);
  // Run the plan to completion.
  ExecutorRun(queryDesc, ForwardScanDirection, 0n);
  // Build command completion status data, if caller wants one.
  if (qc) {
    let tag: CommandTag = 0;
    if (queryDesc.operation === CMD_SELECT) {
      tag = CMDTAG_SELECT;
    } else if (queryDesc.operation === CMD_INSERT) {
      tag = CMDTAG_INSERT;
    } else if (queryDesc.operation === CMD_UPDATE) {
      tag = CMDTAG_UPDATE;
    } else if (queryDesc.operation === CMD_DELETE) {
      tag = CMDTAG_DELETE;
    } else if (queryDesc.operation === CMD_MERGE) {
      tag = CMDTAG_MERGE;
    } else {
      tag = CMDTAG_UNKNOWN;
    }
    SetQueryCompletion(qc, tag, queryDesc.estate.es_processed);
  }
  // Now, we close down all the scans and free allocated resources.
  ExecutorFinish(queryDesc);
  ExecutorEnd(queryDesc);
  FreeQueryDesc(queryDesc);
}

/**
 * ChoosePortalStrategy
 *   Select portal execution strategy given the intended statement list.
 *
 * The list elements can be Querys or PlannedStmts.
 * That's more general than portals need, but plancache.c uses this too.
 *
 * See the comments in portal.h.
 */
export function ChoosePortalStrategy(stmts: List): PortalStrategy {
  let nSetTag: number = 0;
  let lc: ListCell = null;
  // PORTAL_ONE_SELECT and PORTAL_UTIL_SELECT need only consider the
  // single-statement case, since there are no rewrite rules that can add
  // auxiliary queries to a SELECT or a utility command. PORTAL_ONE_MOD_WITH
  // likewise allows only one top-level statement.
  if (list_length(stmts) === 1) {
    const stmt: Node = list_nth_cell(stmts, 0).ptr_value;
    if (stmt.type === T_Query) {
      const query: Query = stmt as any as Query;
      if (query.canSetTag) {
        if (query.commandType === CMD_SELECT) {
          if (query.hasModifyingCTE) {
            return PORTAL_ONE_MOD_WITH;
          } else {
            return PORTAL_ONE_SELECT;
          }
        }
        if (query.commandType === CMD_UTILITY) {
          if (UtilityReturnsTuples(query.utilityStmt)) {
            return PORTAL_UTIL_SELECT;
          }
          // it can't be ONE_RETURNING, so give up
          return PORTAL_MULTI_QUERY;
        }
      }
    } else if (stmt.type === T_PlannedStmt) {
      const pstmt: PlannedStmt = stmt as any as PlannedStmt;
      if (pstmt.canSetTag) {
        if (pstmt.commandType === CMD_SELECT) {
          if (pstmt.hasModifyingCTE) {
            return PORTAL_ONE_MOD_WITH;
          } else {
            return PORTAL_ONE_SELECT;
          }
        }
        if (pstmt.commandType === CMD_UTILITY) {
          if (UtilityReturnsTuples(pstmt.utilityStmt)) {
            return PORTAL_UTIL_SELECT;
          }
          // it can't be ONE_RETURNING, so give up
          return PORTAL_MULTI_QUERY;
        }
      }
    } else {
      throw elog(21, $c, 266, 'ChoosePortalStrategy')("unrecognized node type: %d", stmt.type | 0);
    }
  }
  // PORTAL_ONE_RETURNING has to allow auxiliary queries added by rewrite.
  // Choose PORTAL_ONE_RETURNING if there is exactly one canSetTag query and
  // it has a RETURNING list.
  nSetTag = 0;
  for (let lc__state = { l: stmts, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const stmt: Node = lc.ptr_value;
    if (stmt.type === T_Query) {
      const query: Query = stmt as any as Query;
      if (query.canSetTag) {
        if (++nSetTag > 1) {
          return PORTAL_MULTI_QUERY; // no need to look further
        }
        if (query.commandType === CMD_UTILITY || query.returningList === null) {
          return PORTAL_MULTI_QUERY; // no need to look further
        }
      }
    } else if (stmt.type === T_PlannedStmt) {
      const pstmt: PlannedStmt = stmt as any as PlannedStmt;
      if (pstmt.canSetTag) {
        if (++nSetTag > 1) {
          return PORTAL_MULTI_QUERY; // no need to look further
        }
        if (pstmt.commandType === CMD_UTILITY || !pstmt.hasReturning) {
          return PORTAL_MULTI_QUERY; // no need to look further
        }
      }
    } else {
      throw elog(21, $c, 306, 'ChoosePortalStrategy')("unrecognized node type: %d", stmt.type | 0);
    }
  }
  if (nSetTag === 1) {
    return PORTAL_ONE_RETURNING;
  }
  // Else, it's the general case...
  return PORTAL_MULTI_QUERY;
}

/**
 * FetchPortalTargetList
 *   Given a portal that returns tuples, extract the query targetlist.
 *   Returns NIL if the portal doesn't have a determinable targetlist.
 *
 * Note: do not modify the result.
 */
export function FetchPortalTargetList(portal: PortalData): List {
  // no point in looking if we determined it doesn't return tuples
  if (portal.strategy === PORTAL_MULTI_QUERY) {
    return null;
  }
  // get the primary statement and find out what it returns
  return FetchStatementTargetList(PortalGetPrimaryStmt(portal) as any as Node);
}

/**
 * FetchStatementTargetList
 *   Given a statement that returns tuples, extract the query targetlist.
 *   Returns NIL if the statement doesn't have a determinable targetlist.
 *
 * This can be applied to a Query or a PlannedStmt.
 * That's more general than portals need, but plancache.c uses this too.
 *
 * Note: do not modify the result.
 *
 * XXX be careful to keep this in sync with UtilityReturnsTuples.
 */
export function FetchStatementTargetList(stmt: Node): List {
  if (stmt === null) {
    return null;
  }
  if (stmt.type === T_Query) {
    const query: Query = stmt as any as Query;
    if (query.commandType === CMD_UTILITY) {
      // transfer attention to utility statement
      stmt = query.utilityStmt;
    } else {
      if (query.commandType === CMD_SELECT) {
        return query.targetList;
      }
      if (query.returningList) {
        return query.returningList;
      }
      return null;
    }
  }
  if (stmt.type === T_PlannedStmt) {
    const pstmt: PlannedStmt = stmt as any as PlannedStmt;
    if (pstmt.commandType === CMD_UTILITY) {
      // transfer attention to utility statement
      stmt = pstmt.utilityStmt;
    } else {
      if (pstmt.commandType === CMD_SELECT) {
        return pstmt.planTree.targetlist;
      }
      if (pstmt.hasReturning) {
        return pstmt.planTree.targetlist;
      }
      return null;
    }
  }
  if (stmt.type === T_FetchStmt) {
    const fstmt: FetchStmt = stmt as any as FetchStmt;
    let subportal: PortalData = null;
    subportal = GetPortalByName(fstmt.portalname);
    if (subportal === null) {
      throw ereport(21, $c, 393, 'FetchStatementTargetList')(errcode(259), errmsg("cursor \"%s\" does not exist", fstmt.portalname));
    }
    return FetchPortalTargetList(subportal);
  }
  if (stmt.type === T_ExecuteStmt) {
    const estmt: ExecuteStmt = stmt as any as ExecuteStmt;
    let entry: PreparedStatement = null;
    entry = FetchPreparedStatement(estmt.name, true);
    return FetchPreparedStatementTargetList(entry);
  }
  return null;
}

/**
 * PortalStart
 *   Prepare a portal for execution.
 *
 * Caller must already have created the portal, done PortalDefineQuery(),
 * and adjusted portal options if needed.
 *
 * If parameters are needed by the query, they must be passed in "params"
 * (caller is responsible for giving them appropriate lifetime).
 *
 * The caller can also provide an initial set of "eflags" to be passed to
 * ExecutorStart (but note these can be modified internally, and they are
 * currently only honored for PORTAL_ONE_SELECT portals).  Most callers
 * should simply pass zero.
 *
 * The caller can optionally pass a snapshot to be used; pass InvalidSnapshot
 * for the normal behavior of setting a new snapshot.  This parameter is
 * presently ignored for non-PORTAL_ONE_SELECT portals (it's only intended
 * to be used for cursors).
 *
 * On return, portal is ready to accept PortalRun() calls, and the result
 * tupdesc (if any) is known.
 */
export function PortalStart(portal: PortalData, params: ParamListInfoData, eflags: number, snapshot: SnapshotData): void {
  let saveActivePortal: PortalData = null;
  let saveResourceOwner: ResourceOwnerData = null;
  let savePortalContext: MemoryContextData = null;
  let oldContext: MemoryContextData = null;
  let queryDesc: QueryDesc = null;
  let myeflags: number = 0;
  // Set up global portal context pointers.
  saveActivePortal = ActivePortal;
  saveResourceOwner = CurrentResourceOwner;
  savePortalContext = PortalContext;
  const $ctx1 = tryStart();
  try {
    {
      ActivePortal = portal;
      if (portal.resowner) {
        set_CurrentResourceOwner(portal.resowner);
      }
      set_PortalContext(portal.portalContext);
      oldContext = MemoryContextSwitchTo(PortalContext);
      // Must remember portal param list, if any
      portal.portalParams = params;
      // Determine the portal execution strategy
      portal.strategy = ChoosePortalStrategy(portal.stmts);
      // Fire her up according to the strategy
      switch (portal.strategy) {
        case PORTAL_ONE_SELECT:
          // Must set snapshot before starting executor.
          if (snapshot) {
            PushActiveSnapshot(snapshot);
          } else {
            PushActiveSnapshot(GetTransactionSnapshot());
          }
          // We could remember the snapshot in portal->portalSnapshot,
          // but presently there seems no need to, as this code path
          // cannot be used for non-atomic execution.  Hence there can't
          // be any commit/abort that might destroy the snapshot.  Since
          // we don't do that, there's also no need to force a
          // non-default nesting level for the snapshot.
          // Create QueryDesc in portal's context; for the moment, set
          // the destination to DestNone.
          queryDesc = CreateQueryDesc(list_nth_cell(portal.stmts, 0).ptr_value, portal.sourceText, GetActiveSnapshot(), null, None_Receiver, params, portal.queryEnv, 0);
          // If it's a scrollable cursor, executor needs to support
          // REWIND and backwards scan, as well as whatever the caller
          // might've asked for.
          if (portal.cursorOptions & CURSOR_OPT_SCROLL) {
            myeflags = eflags | EXEC_FLAG_REWIND | EXEC_FLAG_BACKWARD;
          } else {
            myeflags = eflags;
          }
          // Call ExecutorStart to prepare the plan for execution
          ExecutorStart(queryDesc, myeflags);
          // This tells PortalCleanup to shut down the executor
          portal.queryDesc = queryDesc;
          // Remember tuple descriptor (computed by ExecutorStart)
          portal.tupDesc = queryDesc.tupDesc;
          // Reset cursor position data to "start of query"
          portal.atStart = true;
          portal.atEnd = false; // allow fetches
          portal.portalPos = 0n;
          PopActiveSnapshot();
          break;
        case PORTAL_ONE_RETURNING:
        case PORTAL_ONE_MOD_WITH:
          {
            // We don't start the executor until we are told to run the
            // portal.  We do need to set up the result tupdesc.
            let pstmt: PlannedStmt = null;
            pstmt = PortalGetPrimaryStmt(portal);
            portal.tupDesc = ExecCleanTypeFromTL(pstmt.planTree.targetlist);
          }
          // Reset cursor position data to "start of query"
          portal.atStart = true;
          portal.atEnd = false; // allow fetches
          portal.portalPos = 0n;
          break;
        case PORTAL_UTIL_SELECT:
          {
            // We don't set snapshot here, because PortalRunUtility will
            // take care of it if needed.
            const pstmt: PlannedStmt = PortalGetPrimaryStmt(portal);
            portal.tupDesc = UtilityTupleDescriptor(pstmt.utilityStmt);
          }
          // Reset cursor position data to "start of query"
          portal.atStart = true;
          portal.atEnd = false; // allow fetches
          portal.portalPos = 0n;
          break;
        case PORTAL_MULTI_QUERY:
          // Need do nothing now
          portal.tupDesc = null;
          break;
      }
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      // Uncaught error while executing portal: mark it dead
      MarkPortalFailed(portal);
      // Restore global vars and propagate error
      ActivePortal = saveActivePortal;
      set_CurrentResourceOwner(saveResourceOwner);
      set_PortalContext(savePortalContext);
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  MemoryContextSwitchTo(oldContext);
  ActivePortal = saveActivePortal;
  set_CurrentResourceOwner(saveResourceOwner);
  set_PortalContext(savePortalContext);
  portal.status = PORTAL_READY;
}

/**
 * PortalSetResultFormat
 *   Select the format codes for a portal's output.
 *
 * This must be run after PortalStart for a portal that will be read by
 * a DestRemote or DestRemoteExecute destination.  It is not presently needed
 * for other destination types.
 *
 * formats[] is the client format request, as per Bind message conventions.
 */
export function PortalSetResultFormat(portal: PortalData, nFormats: number, formats: Arr<number>): void {
  let natts: number = 0;
  let i: number = 0;
  // Do nothing if portal won't return tuples
  if (portal.tupDesc === null) {
    return;
  }
  natts = portal.tupDesc.natts;
  portal.formats = numbers(Int16Array, natts);
  if (nFormats > 1) {
    // format specified for each column
    if (nFormats !== natts) {
      throw ereport(21, $c, 640, 'PortalSetResultFormat')(errcode(16908800), errmsg("bind message has %d result formats but query has %d columns", nFormats, natts));
    }
    copyNumbers(portal.formats, 0, formats, 0, "i16", natts * 2);
  } else if (nFormats > 0) {
    // single format specified, use for all columns
    const format1: number = formats[0];
    for (i = 0; i < natts; i++) {
      portal.formats[i] = format1;
    }
  } else {
    // use default format for all columns
    for (i = 0; i < natts; i++) {
      portal.formats[i] = 0;
    }
  }
}

/**
 * PortalRun
 *   Run a portal's query or queries.
 *
 * count <= 0 is interpreted as a no-op: the destination gets started up
 * and shut down, but nothing else happens.  Also, count == FETCH_ALL is
 * interpreted as "all rows".  Note that count is ignored in multi-query
 * situations, where we always run the portal to completion.
 *
 * isTopLevel: true if query is being executed at backend "top level"
 * (that is, directly from a client command message)
 *
 * dest: where to send output of primary (canSetTag) query
 *
 * altdest: where to send output of non-primary queries
 *
 * qc: where to store command completion status data.
 *   May be NULL if caller doesn't want status data.
 *
 * Returns true if the portal's execution is complete, false if it was
 * suspended due to exhaustion of the count parameter.
 */
export function PortalRun(portal: PortalData, count: number, isTopLevel: boolean, dest: DestReceiver, altdest: DestReceiver, qc: QueryCompletion): boolean {
  let result: boolean = false;
  let nprocessed: bigint = 0n;
  let saveTopTransactionResourceOwner: ResourceOwnerData = null;
  let saveTopTransactionContext: MemoryContextData = null;
  let saveActivePortal: PortalData = null;
  let saveResourceOwner: ResourceOwnerData = null;
  let savePortalContext: MemoryContextData = null;
  let saveMemoryContext: MemoryContextData = null;
  // Initialize empty completion data
  if (qc) {
    InitializeQueryCompletion(qc);
  }
  if (log_executor_stats && portal.strategy !== PORTAL_MULTI_QUERY) {
    elog(12, $c, 708, 'PortalRun')?.("PortalRun");
    // PORTAL_MULTI_QUERY logs its own stats per query
    ResetUsage();
  }
  // Check for improper portal use, and mark portal active.
  MarkPortalActive(portal);
  // Set up global portal context pointers.
  //
  // We have to play a special game here to support utility commands like
  // VACUUM and CLUSTER, which internally start and commit transactions.
  // When we are called to execute such a command, CurrentResourceOwner will
  // be pointing to the TopTransactionResourceOwner --- which will be
  // destroyed and replaced in the course of the internal commit and
  // restart.  So we need to be prepared to restore it as pointing to the
  // exit-time TopTransactionResourceOwner.  (Ain't that ugly?  This idea of
  // internally starting whole new transactions is not good.)
  // CurrentMemoryContext has a similar problem, but the other pointers we
  // save here will be NULL or pointing to longer-lived objects.
  saveTopTransactionResourceOwner = TopTransactionResourceOwner;
  saveTopTransactionContext = TopTransactionContext;
  saveActivePortal = ActivePortal;
  saveResourceOwner = CurrentResourceOwner;
  savePortalContext = PortalContext;
  saveMemoryContext = CurrentMemoryContext;
  const $ctx1 = tryStart();
  try {
    {
      ActivePortal = portal;
      if (portal.resowner) {
        set_CurrentResourceOwner(portal.resowner);
      }
      set_PortalContext(portal.portalContext);
      MemoryContextSwitchTo(PortalContext);
      switch (portal.strategy) {
        case PORTAL_ONE_SELECT:
        case PORTAL_ONE_RETURNING:
        case PORTAL_ONE_MOD_WITH:
        case PORTAL_UTIL_SELECT:
          // If we have not yet run the command, do so, storing its
          // results in the portal's tuplestore.  But we don't do that
          // for the PORTAL_ONE_SELECT case.
          if (portal.strategy !== PORTAL_ONE_SELECT && portal.holdStore === null) {
            FillPortalStore(portal, isTopLevel);
          }
          // Now fetch desired portion of results.
          nprocessed = PortalRunSelect(portal, true, count, dest);
          // If the portal result contains a command tag and the caller
          // gave us a pointer to store it, copy it and update the
          // rowcount.
          if (qc !== null && portal.qc.commandTag !== CMDTAG_UNKNOWN) {
            CopyQueryCompletion(qc, portal.qc);
            qc.nprocessed = nprocessed;
          }
          // Mark portal not active
          portal.status = PORTAL_READY;
          // Since it's a forward fetch, say DONE iff atEnd is now true.
          result = portal.atEnd;
          break;
        case PORTAL_MULTI_QUERY:
          PortalRunMulti(portal, isTopLevel, false, dest, altdest, qc);
          // Prevent portal's commands from being re-executed
          MarkPortalDone(portal);
          // Always complete at end of RunMulti
          result = true;
          break;
        default:
          throw elog(21, $c, 799, 'PortalRun')("unrecognized portal strategy: %d", portal.strategy | 0);
          result = false; // keep compiler quiet
          break;
      }
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      // Uncaught error while executing portal: mark it dead
      MarkPortalFailed(portal);
      // Restore global vars and propagate error
      if (saveMemoryContext === saveTopTransactionContext) {
        MemoryContextSwitchTo(TopTransactionContext);
      } else {
        MemoryContextSwitchTo(saveMemoryContext);
      }
      ActivePortal = saveActivePortal;
      if (saveResourceOwner === saveTopTransactionResourceOwner) {
        set_CurrentResourceOwner(TopTransactionResourceOwner);
      } else {
        set_CurrentResourceOwner(saveResourceOwner);
      }
      set_PortalContext(savePortalContext);
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  if (saveMemoryContext === saveTopTransactionContext) {
    MemoryContextSwitchTo(TopTransactionContext);
  } else {
    MemoryContextSwitchTo(saveMemoryContext);
  }
  ActivePortal = saveActivePortal;
  if (saveResourceOwner === saveTopTransactionResourceOwner) {
    set_CurrentResourceOwner(TopTransactionResourceOwner);
  } else {
    set_CurrentResourceOwner(saveResourceOwner);
  }
  set_PortalContext(savePortalContext);
  if (log_executor_stats && portal.strategy !== PORTAL_MULTI_QUERY) {
    ShowUsage($("EXECUTOR STATISTICS"));
  }
  return result;
}

/**
 * PortalRunSelect
 *   Execute a portal's query in PORTAL_ONE_SELECT mode, and also
 *   when fetching from a completed holdStore in PORTAL_ONE_RETURNING,
 *   PORTAL_ONE_MOD_WITH, and PORTAL_UTIL_SELECT cases.
 *
 * This handles simple N-rows-forward-or-backward cases.  For more complex
 * nonsequential access to a portal, see PortalRunFetch.
 *
 * count <= 0 is interpreted as a no-op: the destination gets started up
 * and shut down, but nothing else happens.  Also, count == FETCH_ALL is
 * interpreted as "all rows".  (cf FetchStmt.howMany)
 *
 * Caller must already have validated the Portal and done appropriate
 * setup (cf. PortalRun).
 *
 * Returns number of rows processed (suitable for use in result tag)
 */
export function PortalRunSelect(portal: PortalData, forward: boolean, count: number, dest: DestReceiver): bigint {
  let queryDesc: QueryDesc = null;
  let direction: ScanDirection = 0;
  let nprocessed: bigint = 0n;
  // NB: queryDesc will be NULL if we are fetching from a held cursor or a
  // completed utility query; can't use it in that path.
  queryDesc = portal.queryDesc;
  // Caller messed up if we have neither a ready query nor held data.
  // Force the queryDesc destination to the right thing.  This supports
  // MOVE, for example, which will pass in dest = DestNone.  This is okay to
  // change as long as we do it on every fetch.  (The Executor must not
  // assume that dest never changes.)
  if (queryDesc) {
    queryDesc.dest = dest;
  }
  // Determine which direction to go in, and check to see if we're already
  // at the end of the available tuples in that direction.  If so, set the
  // direction to NoMovement to avoid trying to fetch any tuples.  (This
  // check exists because not all plan node types are robust about being
  // called again if they've already returned NULL once.)  Then call the
  // executor (we must not skip this, because the destination needs to see a
  // setup and shutdown even if no tuples are available).  Finally, update
  // the portal position state depending on the number of tuples that were
  // retrieved.
  if (forward) {
    if (portal.atEnd || count <= 0) {
      direction = NoMovementScanDirection;
      count = 0; // don't pass negative count to executor
    } else {
      direction = ForwardScanDirection;
    }
    // In the executor, zero count processes all rows
    if (count === 9223372036854775807) {
      count = 0;
    }
    if (portal.holdStore) {
      nprocessed = RunFromStore(portal, direction, BigInt.asUintN(64, BigInt(count)), dest);
    } else {
      PushActiveSnapshot(queryDesc.snapshot);
      ExecutorRun(queryDesc, direction, BigInt.asUintN(64, BigInt(count)));
      nprocessed = queryDesc.estate.es_processed;
      PopActiveSnapshot();
    }
    if (!((direction | 0) === NoMovementScanDirection)) {
      if (nprocessed > 0n) {
        portal.atStart = false; // OK to go backward now
      }
      if (count === 0 || nprocessed < BigInt.asUintN(64, BigInt(count))) {
        portal.atEnd = true; // we retrieved 'em all
      }
      portal.portalPos = BigInt.asUintN(64, portal.portalPos + nprocessed);
    }
  } else {
    if (portal.cursorOptions & CURSOR_OPT_NO_SCROLL) {
      throw ereport(21, $c, 938, 'PortalRunSelect')(errcode(325), errmsg("cursor can only scan forward"), errhint("Declare it with SCROLL option to enable backward scan."));
    }
    if (portal.atStart || count <= 0) {
      direction = NoMovementScanDirection;
      count = 0; // don't pass negative count to executor
    } else {
      direction = 4294967295;
    }
    // In the executor, zero count processes all rows
    if (count === 9223372036854775807) {
      count = 0;
    }
    if (portal.holdStore) {
      nprocessed = RunFromStore(portal, direction, BigInt.asUintN(64, BigInt(count)), dest);
    } else {
      PushActiveSnapshot(queryDesc.snapshot);
      ExecutorRun(queryDesc, direction, BigInt.asUintN(64, BigInt(count)));
      nprocessed = queryDesc.estate.es_processed;
      PopActiveSnapshot();
    }
    if (!((direction | 0) === NoMovementScanDirection)) {
      if (nprocessed > 0n && portal.atEnd) {
        portal.atEnd = false; // OK to go forward now
        portal.portalPos++; // adjust for endpoint case
      }
      if (count === 0 || nprocessed < BigInt.asUintN(64, BigInt(count))) {
        portal.atStart = true; // we retrieved 'em all
        portal.portalPos = 0n;
      } else {
        portal.portalPos = BigInt.asUintN(64, portal.portalPos - nprocessed);
      }
    }
  }
  return nprocessed;
}

/**
 * FillPortalStore
 *   Run the query and load result tuples into the portal's tuple store.
 *
 * This is used for PORTAL_ONE_RETURNING, PORTAL_ONE_MOD_WITH, and
 * PORTAL_UTIL_SELECT cases only.
 */
export function FillPortalStore(portal: PortalData, isTopLevel: boolean): void {
  let treceiver: DestReceiver = null;
  const qc = new QueryCompletion();
  InitializeQueryCompletion(qc);
  PortalCreateHoldStore(portal);
  treceiver = CreateDestReceiver(DestTuplestore);
  SetTuplestoreDestReceiverParams(treceiver, portal.holdStore, portal.holdContext, false, portal.tupDesc, $("query result type does not match portal result type"));
  switch (portal.strategy) {
    case PORTAL_ONE_RETURNING:
    case PORTAL_ONE_MOD_WITH:
      // Run the portal to completion just as for the default
      // PORTAL_MULTI_QUERY case, but send the primary query's output to
      // the tuplestore.  Auxiliary query outputs are discarded. Set the
      // portal's holdSnapshot to the snapshot used (or a copy of it).
      PortalRunMulti(portal, isTopLevel, true, treceiver, None_Receiver, qc);
      break;
    case PORTAL_UTIL_SELECT:
      PortalRunUtility(portal, list_nth_cell(portal.stmts, 0).ptr_value, isTopLevel, true, treceiver, qc);
      break;
    default:
      throw elog(21, $c, 1031, 'FillPortalStore')("unsupported portal strategy: %d", portal.strategy | 0);
      break;
  }
  // Override portal completion data with actual command results
  if (qc.commandTag !== CMDTAG_UNKNOWN) {
    CopyQueryCompletion(portal.qc, qc);
  }
  treceiver.rDestroy(treceiver);
}

/**
 * RunFromStore
 *   Fetch tuples from the portal's tuple store.
 *
 * Calling conventions are similar to ExecutorRun, except that we
 * do not depend on having a queryDesc or estate.  Therefore we return the
 * number of tuples processed as the result, not in estate->es_processed.
 *
 * One difference from ExecutorRun is that the destination receiver functions
 * are run in the caller's memory context (since we have no estate).  Watch
 * out for memory leaks.
 */
export function RunFromStore(portal: PortalData, direction: ScanDirection, count: bigint, dest: DestReceiver): bigint {
  let current_tuple_count: bigint = 0n;
  let slot: TupleTableSlot = null;
  slot = MakeSingleTupleTableSlot(portal.tupDesc, TTSOpsMinimalTuple);
  dest.rStartup(dest, CMD_SELECT, portal.tupDesc);
  if ((direction | 0) === NoMovementScanDirection) {
    // do nothing except start/stop the destination
  } else {
    const forward: boolean = (direction | 0) === ForwardScanDirection;
    for (;;) {
      let oldcontext: MemoryContextData = null;
      let ok: boolean = false;
      oldcontext = MemoryContextSwitchTo(portal.holdContext);
      ok = tuplestore_gettupleslot(portal.holdStore, forward, false, slot);
      MemoryContextSwitchTo(oldcontext);
      if (!ok) {
        break;
      }
      // If we are not able to send the tuple, we assume the destination
      // has closed and no more tuples can be sent. If that's the case,
      // end the loop.
      if (!dest.receiveSlot(slot, dest)) {
        break;
      }
      ExecClearTuple(slot);
      // check our tuple count.. if we've processed the proper number
      // then quit, else loop again and process more tuples. Zero count
      // means no limit.
      current_tuple_count++;
      if (count !== 0n && count === current_tuple_count) {
        break;
      }
    }
  }
  dest.rShutdown(dest);
  ExecDropSingleTupleTableSlot(slot);
  return current_tuple_count;
}

/**
 * PortalRunUtility
 *   Execute a utility statement inside a portal.
 */
export function PortalRunUtility(portal: PortalData, pstmt: PlannedStmt, isTopLevel: boolean, setHoldSnapshot: boolean, dest: DestReceiver, qc: QueryCompletion): void {
  // Set snapshot if utility stmt needs one.
  if (PlannedStmtRequiresSnapshot(pstmt)) {
    let snapshot: SnapshotData = GetTransactionSnapshot();
    // If told to, register the snapshot we're using and save in portal
    if (setHoldSnapshot) {
      snapshot = RegisterSnapshot(snapshot);
      portal.holdSnapshot = snapshot;
    }
    // In any case, make the snapshot active and remember it in portal.
    // Because the portal now references the snapshot, we must tell
    // snapmgr.c that the snapshot belongs to the portal's transaction
    // level, else we risk portalSnapshot becoming a dangling pointer.
    PushActiveSnapshotWithLevel(snapshot, portal.createLevel);
    // PushActiveSnapshotWithLevel might have copied the snapshot
    portal.portalSnapshot = GetActiveSnapshot();
  } else {
    portal.portalSnapshot = null;
  }
  ProcessUtility(pstmt, portal.sourceText, portal.cplan !== null, (isTopLevel ? PROCESS_UTILITY_TOPLEVEL : PROCESS_UTILITY_QUERY) >>> 0, portal.portalParams, portal.queryEnv, dest, qc);
  // protect tree if in plancache
  // Some utility statements may change context on us
  MemoryContextSwitchTo(portal.portalContext);
  // Some utility commands (e.g., VACUUM, WAIT FOR) pop the ActiveSnapshot
  // stack from under us, so don't complain if it's now empty.  Otherwise,
  // our snapshot should be the top one; pop it.  Note that this could be a
  // different snapshot from the one we made above; see
  // EnsurePortalSnapshotExists.
  if (portal.portalSnapshot !== null && ActiveSnapshotSet()) {
    PopActiveSnapshot();
  }
  portal.portalSnapshot = null;
}

/**
 * PortalRunMulti
 *   Execute a portal's queries in the general case (multi queries
 *   or non-SELECT-like queries)
 */
export function PortalRunMulti(portal: PortalData, isTopLevel: boolean, setHoldSnapshot: boolean, dest: DestReceiver, altdest: DestReceiver, qc: QueryCompletion): void {
  let active_snapshot_set: boolean = false;
  let stmtlist_item: ListCell = null;
  // If the destination is DestRemoteExecute, change to DestNone.  The
  // reason is that the client won't be expecting any tuples, and indeed has
  // no way to know what they are, since there is no provision for Describe
  // to send a RowDescription message when this portal execution strategy is
  // in effect.  This presently will only affect SELECT commands added to
  // non-SELECT queries by rewrite rules: such commands will be executed,
  // but the results will be discarded unless you use "simple Query"
  // protocol.
  if (dest.mydest === DestRemoteExecute) {
    dest = None_Receiver;
  }
  if (altdest.mydest === DestRemoteExecute) {
    altdest = None_Receiver;
  }
  // Loop to handle the individual queries generated from a single parsetree
  // by analysis and rewrite.
  for (let stmtlist_item__state = { l: portal.stmts, i: 0 } as ForEachState; stmtlist_item__state.l !== null && stmtlist_item__state.i < stmtlist_item__state.l.length ? (stmtlist_item = ListCell.at(stmtlist_item__state.l.elements, stmtlist_item__state.i), 1) : (stmtlist_item = null, 0); stmtlist_item__state.i++) {
    const pstmt: PlannedStmt = stmtlist_item.ptr_value;
    // If we got a cancel signal in prior command, quit
    CHECK_FOR_INTERRUPTS();
    if (pstmt.utilityStmt === null) {
      // process a plannable query.
      if (log_executor_stats) {
        ResetUsage();
      }
      // Must always have a snapshot for plannable queries.  First time
      // through, take a new snapshot; for subsequent queries in the
      // same portal, just update the snapshot's copy of the command
      // counter.
      if (!active_snapshot_set) {
        let snapshot: SnapshotData = GetTransactionSnapshot();
        // If told to, register the snapshot and save in portal
        if (setHoldSnapshot) {
          snapshot = RegisterSnapshot(snapshot);
          portal.holdSnapshot = snapshot;
        }
        // We can't have the holdSnapshot also be the active one,
        // because UpdateActiveSnapshotCommandId would complain.  So
        // force an extra snapshot copy.  Plain PushActiveSnapshot
        // would have copied the transaction snapshot anyway, so this
        // only adds a copy step when setHoldSnapshot is true.  (It's
        // okay for the command ID of the active snapshot to diverge
        // from what holdSnapshot has.)
        PushCopiedSnapshot(snapshot);
        // As for PORTAL_ONE_SELECT portals, it does not seem
        // necessary to maintain portal->portalSnapshot here.
        active_snapshot_set = true;
      } else {
        UpdateActiveSnapshotCommandId();
      }
      if (pstmt.canSetTag) {
        // statement can set tag string
        ProcessQuery(pstmt, portal.sourceText, portal.portalParams, portal.queryEnv, dest, qc);
      } else {
        // stmt added by rewrite cannot set tag
        ProcessQuery(pstmt, portal.sourceText, portal.portalParams, portal.queryEnv, altdest, null);
      }
      if (log_executor_stats) {
        ShowUsage($("EXECUTOR STATISTICS"));
      }
    } else {
      // process utility functions (create, destroy, etc..)
      //
      // We must not set a snapshot here for utility commands (if one is
      // needed, PortalRunUtility will do it).  If a utility command is
      // alone in a portal then everything's fine.  The only case where
      // a utility command can be part of a longer list is that rules
      // are allowed to include NotifyStmt.  NotifyStmt doesn't care
      // whether it has a snapshot or not, so we just leave the current
      // snapshot alone if we have one.
      if (pstmt.canSetTag) {
        // statement can set tag string
        PortalRunUtility(portal, pstmt, isTopLevel, false, dest, qc);
      } else {
        // stmt added by rewrite cannot set tag
        PortalRunUtility(portal, pstmt, isTopLevel, false, altdest, null);
      }
    }
    // Clear subsidiary contexts to recover temporary memory.
    MemoryContextDeleteChildren(portal.portalContext);
    // Avoid crashing if portal->stmts has been reset.  This can only
    // occur if a CALL or DO utility statement executed an internal
    // COMMIT/ROLLBACK (cf PortalReleaseCachedPlan).  The CALL or DO must
    // have been the only statement in the portal, so there's nothing left
    // for us to do; but we don't want to dereference a now-dangling list
    // pointer.
    if (portal.stmts === null) {
      break;
    }
    // Increment command counter between queries, but not after the last
    // one.
    if (lnext(portal.stmts, stmtlist_item) !== null) {
      CommandCounterIncrement();
    }
  }
  // Pop the snapshot if we pushed one.
  if (active_snapshot_set) {
    PopActiveSnapshot();
  }
  // If a command tag was requested and we did not fill in a run-time-
  // determined tag above, copy the parse-time tag from the Portal.  (There
  // might not be any tag there either, in edge cases such as empty prepared
  // statements.  That's OK.)
  if (qc !== null && qc.commandTag === CMDTAG_UNKNOWN && portal.qc.commandTag !== CMDTAG_UNKNOWN) {
    CopyQueryCompletion(qc, portal.qc);
  }
}

/**
 * PortalRunFetch
 *   Variant form of PortalRun that supports SQL FETCH directions.
 *
 * Note: we presently assume that no callers of this want isTopLevel = true.
 *
 * count <= 0 is interpreted as a no-op: the destination gets started up
 * and shut down, but nothing else happens.  Also, count == FETCH_ALL is
 * interpreted as "all rows".  (cf FetchStmt.howMany)
 *
 * Returns number of rows processed (suitable for use in result tag)
 */
export function PortalRunFetch(portal: PortalData, fdirection: FetchDirection, count: number, dest: DestReceiver): bigint {
  let result: bigint = 0n;
  let saveActivePortal: PortalData = null;
  let saveResourceOwner: ResourceOwnerData = null;
  let savePortalContext: MemoryContextData = null;
  let oldContext: MemoryContextData = null;
  // Check for improper portal use, and mark portal active.
  MarkPortalActive(portal);
  // Set up global portal context pointers.
  saveActivePortal = ActivePortal;
  saveResourceOwner = CurrentResourceOwner;
  savePortalContext = PortalContext;
  const $ctx1 = tryStart();
  try {
    {
      ActivePortal = portal;
      if (portal.resowner) {
        set_CurrentResourceOwner(portal.resowner);
      }
      set_PortalContext(portal.portalContext);
      oldContext = MemoryContextSwitchTo(PortalContext);
      switch (portal.strategy) {
        case PORTAL_ONE_SELECT:
          result = DoPortalRunFetch(portal, fdirection, count, dest);
          break;
        case PORTAL_ONE_RETURNING:
        case PORTAL_ONE_MOD_WITH:
        case PORTAL_UTIL_SELECT:
          // If we have not yet run the command, do so, storing its
          // results in the portal's tuplestore.
          if (portal.holdStore === null) {
            FillPortalStore(portal, false); // isTopLevel
          }
          // Now fetch desired portion of results.
          result = DoPortalRunFetch(portal, fdirection, count, dest);
          break;
        default:
          throw elog(21, $c, 1435, 'PortalRunFetch')("unsupported portal strategy");
          result = 0n; // keep compiler quiet
          break;
      }
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      // Uncaught error while executing portal: mark it dead
      MarkPortalFailed(portal);
      // Restore global vars and propagate error
      ActivePortal = saveActivePortal;
      set_CurrentResourceOwner(saveResourceOwner);
      set_PortalContext(savePortalContext);
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  MemoryContextSwitchTo(oldContext);
  // Mark portal not active
  portal.status = PORTAL_READY;
  ActivePortal = saveActivePortal;
  set_CurrentResourceOwner(saveResourceOwner);
  set_PortalContext(savePortalContext);
  return result;
}

/**
 * DoPortalRunFetch
 *   Guts of PortalRunFetch --- the portal context is already set up
 *
 * Here, count < 0 typically reverses the direction.  Also, count == FETCH_ALL
 * is interpreted as "all rows".  (cf FetchStmt.howMany)
 *
 * Returns number of rows processed (suitable for use in result tag)
 */
export function DoPortalRunFetch(portal: PortalData, fdirection: FetchDirection, count: number, dest: DestReceiver): bigint {
  let forward: boolean = false;
  // Note: we disallow backwards fetch (including re-fetch of current row)
  // for NO SCROLL cursors, but we interpret that very loosely: you can use
  // any of the FetchDirection options, so long as the end result is to move
  // forwards by at least one row.  Currently it's sufficient to check for
  // NO SCROLL in DoPortalRewind() and in the forward == false path in
  // PortalRunSelect(); but someday we might prefer to account for that
  // restriction explicitly here.
  switch (fdirection) {
    case FETCH_FORWARD:
      if (count < 0) {
        fdirection = FETCH_BACKWARD;
        count = -count;
      }
      // fall out of switch to share code with FETCH_BACKWARD
      break;
    case FETCH_BACKWARD:
      if (count < 0) {
        fdirection = FETCH_FORWARD;
        count = -count;
      }
      // fall out of switch to share code with FETCH_FORWARD
      break;
    case FETCH_ABSOLUTE:
      if (count > 0) {
        // Definition: Rewind to start, advance count-1 rows, return
        // next row (if any).
        //
        // In practice, if the goal is less than halfway back to the
        // start, it's better to scan from where we are.
        //
        // Also, if current portalPos is outside the range of "long",
        // do it the hard way to avoid possible overflow of the count
        // argument to PortalRunSelect.  We must exclude exactly
        // LONG_MAX, as well, lest the count look like FETCH_ALL.
        //
        // In any case, we arrange to fetch the target row going
        // forwards.
        if (BigInt.asUintN(64, BigInt(count - 1)) <= portal.portalPos / 2n || portal.portalPos >= 9223372036854775807n) {
          DoPortalRewind(portal);
          if (count > 1) {
            PortalRunSelect(portal, true, count - 1, None_Receiver);
          }
        } else {
          let pos: number = Number(portal.portalPos);
          if (portal.atEnd) {
            pos++; // need one extra fetch if off end
          }
          if (count <= pos) {
            PortalRunSelect(portal, false, pos - count + 1, None_Receiver);
          } else if (count > pos + 1) {
            PortalRunSelect(portal, true, count - pos - 1, None_Receiver);
          }
        }
        return PortalRunSelect(portal, true, 1, dest);
      } else if (count < 0) {
        // Definition: Advance to end, back up abs(count)-1 rows,
        // return prior row (if any).  We could optimize this if we
        // knew in advance where the end was, but typically we won't.
        // (Is it worth considering case where count > half of size of
        // query?  We could rewind once we know the size ...)
        PortalRunSelect(portal, true, 9223372036854775807, None_Receiver);
        if (count < -1) {
          PortalRunSelect(portal, false, -count - 1, None_Receiver);
        }
        return PortalRunSelect(portal, false, 1, dest);
      } else {
        // count == 0
        // Rewind to start, return zero rows
        DoPortalRewind(portal);
        return PortalRunSelect(portal, true, 0, dest);
      }
      break;
    case FETCH_RELATIVE:
      if (count > 0) {
        // Definition: advance count-1 rows, return next row (if any).
        if (count > 1) {
          PortalRunSelect(portal, true, count - 1, None_Receiver);
        }
        return PortalRunSelect(portal, true, 1, dest);
      } else if (count < 0) {
        // Definition: back up abs(count)-1 rows, return prior row (if
        // any).
        if (count < -1) {
          PortalRunSelect(portal, false, -count - 1, None_Receiver);
        }
        return PortalRunSelect(portal, false, 1, dest);
      } else {
        // count == 0
        // Same as FETCH FORWARD 0, so fall out of switch
        fdirection = FETCH_FORWARD;
      }
      break;
    default:
      throw elog(21, $c, 1606, 'DoPortalRunFetch')("bogus direction");
      break;
  }
  // Get here with fdirection == FETCH_FORWARD or FETCH_BACKWARD, and count
  // >= 0.
  forward = fdirection === FETCH_FORWARD;
  // Zero count means to re-fetch the current row, if any (per SQL)
  if (count === 0) {
    let on_row: boolean = false;
    // Are we sitting on a row?
    on_row = !portal.atStart && !portal.atEnd;
    if (dest.mydest === DestNone) {
      // MOVE 0 returns 0/1 based on if FETCH 0 would return a row
      return BigInt.asUintN(64, BigInt(on_row ? 1 : 0));
    } else {
      // If we are sitting on a row, back up one so we can re-fetch it.
      // If we are not sitting on a row, we still have to start up and
      // shut down the executor so that the destination is initialized
      // and shut down correctly; so keep going.  To PortalRunSelect,
      // count == 0 means we will retrieve no row.
      if (on_row) {
        PortalRunSelect(portal, false, 1, None_Receiver);
        // Set up to fetch one row forward
        count = 1;
        forward = true;
      }
    }
  }
  // Optimize MOVE BACKWARD ALL into a Rewind.
  if (!forward && count === 9223372036854775807 && dest.mydest === DestNone) {
    let result: bigint = portal.portalPos;
    if (result > 0n && !portal.atEnd) {
      result--;
    }
    DoPortalRewind(portal);
    return result;
  }
  return PortalRunSelect(portal, forward, count, dest);
}

/** DoPortalRewind - rewind a Portal to starting point */
export function DoPortalRewind(portal: PortalData): void {
  let queryDesc: QueryDesc = null;
  // No work is needed if we've not advanced nor attempted to advance the
  // cursor (and we don't want to throw a NO SCROLL error in this case).
  if (portal.atStart && !portal.atEnd) {
    return;
  }
  // Otherwise, cursor must allow scrolling
  if (portal.cursorOptions & CURSOR_OPT_NO_SCROLL) {
    throw ereport(21, $c, 1683, 'DoPortalRewind')(errcode(325), errmsg("cursor can only scan forward"), errhint("Declare it with SCROLL option to enable backward scan."));
  }
  // Rewind holdStore, if we have one
  if (portal.holdStore) {
    let oldcontext: MemoryContextData = null;
    oldcontext = MemoryContextSwitchTo(portal.holdContext);
    tuplestore_rescan(portal.holdStore);
    MemoryContextSwitchTo(oldcontext);
  }
  // Rewind executor, if active
  queryDesc = portal.queryDesc;
  if (queryDesc) {
    PushActiveSnapshot(queryDesc.snapshot);
    ExecutorRewind(queryDesc);
    PopActiveSnapshot();
  }
  portal.atStart = true;
  portal.atEnd = false;
  portal.portalPos = 0n;
}

/** PlannedStmtRequiresSnapshot - what it says on the tin */
export function PlannedStmtRequiresSnapshot(pstmt: PlannedStmt): boolean {
  const utilityStmt: Node = pstmt.utilityStmt;
  // If it's not a utility statement, it definitely needs a snapshot
  if (utilityStmt === null) {
    return true;
  }
  // Most utility statements need a snapshot, and the default presumption
  // about new ones should be that they do too.  Hence, enumerate those that
  // do not need one.
  //
  // Transaction control, LOCK, and SET must *not* set a snapshot, since
  // they need to be executable at the start of a transaction-snapshot-mode
  // transaction without freezing a snapshot.  By extension we allow SHOW
  // not to set a snapshot.  The other stmts listed are just efficiency
  // hacks.  Beware of listing anything that can modify the database --- if,
  // say, it has to update an index with expressions that invoke
  // user-defined functions, then it had better have a snapshot.
  if (utilityStmt.type === T_TransactionStmt || utilityStmt.type === T_LockStmt || utilityStmt.type === T_VariableSetStmt || utilityStmt.type === T_VariableShowStmt || utilityStmt.type === T_ConstraintsSetStmt || utilityStmt.type === T_FetchStmt || utilityStmt.type === T_ListenStmt || utilityStmt.type === T_NotifyStmt || utilityStmt.type === T_UnlistenStmt || utilityStmt.type === T_CheckPointStmt || utilityStmt.type === T_WaitStmt) {
    // efficiency hacks from here down
    return false;
  }
  return true;
}

/**
 * EnsurePortalSnapshotExists - recreate Portal-level snapshot, if needed
 *
 * Generally, we will have an active snapshot whenever we are executing
 * inside a Portal, unless the Portal's query is one of the utility
 * statements exempted from that rule (see PlannedStmtRequiresSnapshot).
 * However, procedures and DO blocks can commit or abort the transaction,
 * and thereby destroy all snapshots.  This function can be called to
 * re-establish the Portal-level snapshot when none exists.
 */
export function EnsurePortalSnapshotExists(): void {
  let portal: PortalData = null;
  // Nothing to do if a snapshot is set.  (We take it on faith that the
  // outermost active snapshot belongs to some Portal; or if there is no
  // Portal, it's somebody else's responsibility to manage things.)
  if (ActiveSnapshotSet()) {
    return;
  }
  // Otherwise, we'd better have an active Portal
  portal = ActivePortal;
  if (portal === null) {
    throw elog(21, $c, 1780, 'EnsurePortalSnapshotExists')("cannot execute SQL without an outer snapshot or portal");
  }
  // Create a new snapshot, make it active, and remember it in portal.
  // Because the portal now references the snapshot, we must tell snapmgr.c
  // that the snapshot belongs to the portal's transaction level, else we
  // risk portalSnapshot becoming a dangling pointer.
  PushActiveSnapshotWithLevel(GetTransactionSnapshot(), portal.createLevel);
  // PushActiveSnapshotWithLevel might have copied the snapshot
  portal.portalSnapshot = GetActiveSnapshot();
}

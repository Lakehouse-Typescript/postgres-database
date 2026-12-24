// portalcmds.c
//   Utility commands affecting portals (that is, SQL cursor commands)
//
// Note: see also tcop/pquery.c, which implements portal operations for
// the FE/BE protocol.  This module uses pquery.c for some operations.
// And both modules depend on utils/mmgr/portalmem.c, which controls
// storage management for portals (but doesn't run any queries in them).
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/portalcmds.c
import { CreateTupleDescCopy } from '../access/common/tupdesc.ts';
import { RequireTransactionBlock } from '../access/transam/xact.ts';
import { ExecSupportsBackwardScan } from '../executor/execAmi.ts';
import { ExecutorEnd, ExecutorFinish, ExecutorRewind, ExecutorRun } from '../executor/execMain.ts';
import { SetTuplestoreDestReceiverParams } from '../executor/tstoreReceiver.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { list_make1_impl } from '../nodes/list.ts';
import { copyParamList } from '../nodes/params.ts';
import { JumbleQuery } from '../nodes/queryjumblefuncs.ts';
import { post_parse_analyze_hook } from '../parser/analyze.ts';
import { QueryRewrite } from '../rewrite/rewriteHandler.ts';
import { CreateDestReceiver, None_Receiver } from '../tcop/dest.ts';
import { pg_plan_query } from '../tcop/postgres.ts';
import { ActivePortal, FreeQueryDesc, PortalRunFetch, PortalStart, set_ActivePortal } from '../tcop/pquery.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { InSecurityRestrictedOperation } from '../utils/init/miscinit.ts';
import { MemoryContextDeleteChildren, PortalContext, pstrdup, set_PortalContext } from '../utils/mmgr/mcxt.ts';
import { CreatePortal, GetPortalByName, MarkPortalActive, MarkPortalFailed, PortalDefineQuery, PortalDrop, PortalHashTableDeleteAll } from '../utils/mmgr/portalmem.ts';
import { CurrentResourceOwner, set_CurrentResourceOwner } from '../utils/resowner/resowner.ts';
import { tuplestore_rescan, tuplestore_skiptuples } from '../utils/sort/tuplestore.ts';
import { GetActiveSnapshot, PopActiveSnapshot, PushActiveSnapshot } from '../utils/time/snapmgr.ts';
import { ForwardScanDirection, NoMovementScanDirection } from '../../include/access/sdir.ts';
import { CMD_SELECT, T_List } from '../../include/nodes/nodes.ts';
import { CURSOR_OPT_HOLD, CURSOR_OPT_NO_SCROLL, CURSOR_OPT_SCROLL } from '../../include/nodes/parsenodes.ts';
import { list_length, list_make_ptr_cell, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { IsQueryIdEnabled } from '../../include/nodes/queryjumble.inline.ts';
import { CMDTAG_FETCH, CMDTAG_MOVE, CMDTAG_SELECT } from '../../include/tcop/cmdtag.ts';
import { SetQueryCompletion } from '../../include/tcop/cmdtag.inline.ts';
import { DestTuplestore } from '../../include/tcop/dest.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { PORTAL_FAILED, PORTAL_READY } from '../../include/utils/portal.ts';
import { $, Ptr } from '../../runtime/c.ts';
import { catchError, elog, ereport, rethrow, tryEnd, tryStart } from '../../runtime/error.ts';
import type { ScanDirection } from '../../include/access/sdir.ts';
import type { QueryDesc } from '../../include/executor/execdesc.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { ParamListInfoData } from '../../include/nodes/params.ts';
import type { DeclareCursorStmt, FetchStmt, Query } from '../../include/nodes/parsenodes.ts';
import type { List } from '../../include/nodes/pg_list.ts';
import type { PlannedStmt } from '../../include/nodes/plannodes.ts';
import type { JumbleState } from '../../include/nodes/queryjumble.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { QueryCompletion } from '../../include/tcop/cmdtag.ts';
import type { DestReceiver } from '../../include/tcop/dest.ts';
import type { PortalData } from '../../include/utils/portal.ts';
import type { ResourceOwnerData } from '../../include/utils/resowner.ts';

/** For error reports. */
const $c = 'portalcmds.c';

/**
 * PerformCursorOpen
 *   Execute SQL DECLARE CURSOR command.
 */
export function PerformCursorOpen(pstate: ParseState, cstmt: DeclareCursorStmt, params: ParamListInfoData, isTopLevel: boolean): void {
  let query: Query = cstmt.query as any as Query;
  let jstate: JumbleState = null;
  let rewritten: List = null;
  let plan: PlannedStmt = null;
  let portal: PortalData = null;
  let oldContext: MemoryContextData = null;
  let queryString: Ptr = null;
  // Disallow empty-string cursor name (conflicts with protocol-level
  // unnamed portal).
  if (cstmt.portalname === null || cstmt.portalname.$i8(0) === 0 /* \x0 */) {
    throw ereport(21, $c, 61, 'PerformCursorOpen')(errcode(259), errmsg("invalid cursor name: must not be empty"));
  }
  // If this is a non-holdable cursor, we require that this statement has
  // been executed inside a transaction block (or else, it would have no
  // user-visible effect).
  if ((cstmt.options & CURSOR_OPT_HOLD) === 0) {
    RequireTransactionBlock(isTopLevel, $("DECLARE CURSOR"));
  } else if (InSecurityRestrictedOperation()) {
    throw ereport(21, $c, 73, 'PerformCursorOpen')(errcode(16797828), errmsg("cannot create a cursor WITH HOLD within security-restricted operation"));
  }
  // Query contained by DeclareCursor needs to be jumbled if requested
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
  rewritten = QueryRewrite(query);
  // SELECT should never rewrite to more or less than one query
  if (list_length(rewritten) !== 1) {
    throw elog(21, $c, 94, 'PerformCursorOpen')("non-SELECT statement in DECLARE CURSOR");
  }
  query = list_nth_cell(rewritten, 0).ptr_value;
  if (query.commandType !== CMD_SELECT) {
    throw elog(21, $c, 99, 'PerformCursorOpen')("non-SELECT statement in DECLARE CURSOR");
  }
  // Plan the query, applying the specified options
  plan = pg_plan_query(query, pstate.p_sourcetext, cstmt.options, params, null);
  // Create a portal and copy the plan and query string into its memory.
  portal = CreatePortal(cstmt.portalname, false, false);
  oldContext = MemoryContextSwitchTo(portal.portalContext);
  plan = copyObjectImpl(plan);
  queryString = pstrdup(pstate.p_sourcetext);
  PortalDefineQuery(portal, null, queryString, CMDTAG_SELECT, list_make1_impl(T_List, list_make_ptr_cell(plan)), null);
  // cursor's query is always a SELECT
  // Also copy the outer portal's parameter list into the inner portal's
  // memory context.  We want to pass down the parameter values in case we
  // had a command like
  //   DECLARE c CURSOR FOR SELECT ... WHERE foo = $1
  // This will have been parsed using the outer parameter set and the
  // parameter value needs to be preserved for use when the cursor is
  // executed.
  params = copyParamList(params);
  MemoryContextSwitchTo(oldContext);
  // Set up options for portal.
  //
  // If the user didn't specify a SCROLL type, allow or disallow scrolling
  // based on whether it would require any additional runtime overhead to do
  // so.  Also, we disallow scrolling for FOR UPDATE cursors.
  portal.cursorOptions = cstmt.options;
  if ((portal.cursorOptions & (CURSOR_OPT_SCROLL | CURSOR_OPT_NO_SCROLL)) === 0) {
    if (plan.rowMarks === null && ExecSupportsBackwardScan(plan.planTree)) {
      portal.cursorOptions |= CURSOR_OPT_SCROLL;
    } else {
      portal.cursorOptions |= CURSOR_OPT_NO_SCROLL;
    }
  }
  // Start execution, inserting parameters if any.
  PortalStart(portal, params, 0, GetActiveSnapshot());
  // We're done; the query won't actually be run until PerformPortalFetch is
  // called.
}

/**
 * PerformPortalFetch
 *   Execute SQL FETCH or MOVE command.
 *
 * stmt: parsetree node for command
 * dest: where to send results
 * qc: where to store a command completion status data.
 *
 * qc may be NULL if caller doesn't want status data.
 */
export function PerformPortalFetch(stmt: FetchStmt, dest: DestReceiver, qc: QueryCompletion): void {
  let portal: PortalData = null;
  let nprocessed: bigint = 0n;
  // Disallow empty-string cursor name (conflicts with protocol-level
  // unnamed portal).
  if (stmt.portalname === null || stmt.portalname.$i8(0) === 0 /* \x0 */) {
    throw ereport(21, $c, 190, 'PerformPortalFetch')(errcode(259), errmsg("invalid cursor name: must not be empty"));
  }
  // get the portal from the portal name
  portal = GetPortalByName(stmt.portalname);
  if (portal === null) {
    throw ereport(21, $c, 198, 'PerformPortalFetch')(errcode(259), errmsg("cursor \"%s\" does not exist", stmt.portalname));
    return; // keep compiler happy
  }
  // Adjust dest if needed.  MOVE wants destination DestNone
  if (stmt.ismove) {
    dest = None_Receiver;
  }
  // Do it
  nprocessed = PortalRunFetch(portal, stmt.direction, stmt.howMany, dest);
  // Return command status if wanted
  if (qc) {
    SetQueryCompletion(qc, (stmt.ismove ? CMDTAG_MOVE : CMDTAG_FETCH) >>> 0, nprocessed);
  }
}

/**
 * PerformPortalClose
 *   Close a cursor.
 */
export function PerformPortalClose(name: Ptr): void {
  let portal: PortalData = null;
  // NULL means CLOSE ALL
  if (name === null) {
    PortalHashTableDeleteAll();
    return;
  }
  // Disallow empty-string cursor name (conflicts with protocol-level
  // unnamed portal).
  if (name.$m.i8[name.$o] === 0 /* \x0 */) {
    throw ereport(21, $c, 241, 'PerformPortalClose')(errcode(259), errmsg("invalid cursor name: must not be empty"));
  }
  // get the portal from the portal name
  portal = GetPortalByName(name);
  if (portal === null) {
    throw ereport(21, $c, 251, 'PerformPortalClose')(errcode(259), errmsg("cursor \"%s\" does not exist", name));
    return; // keep compiler happy
  }
  // Note: PortalCleanup is called as a side-effect, if not already done.
  PortalDrop(portal, false);
}

/**
 * PortalCleanup
 *
 * Clean up a portal when it's dropped.  This is the standard cleanup hook
 * for portals.
 *
 * Note: if portal->status is PORTAL_FAILED, we are probably being called
 * during error abort, and must be careful to avoid doing anything that
 * is likely to fail again.
 */
export function PortalCleanup(portal: PortalData): void {
  let queryDesc: QueryDesc = null;
  // sanity checks
  // Shut down executor, if still running.  We skip this during error abort,
  // since other mechanisms will take care of releasing executor resources,
  // and we can't be sure that ExecutorEnd itself wouldn't fail.
  queryDesc = portal.queryDesc;
  if (queryDesc) {
    // Reset the queryDesc before anything else.  This prevents us from
    // trying to shut down the executor twice, in case of an error below.
    // The transaction abort mechanisms will take care of resource cleanup
    // in such a case.
    portal.queryDesc = null;
    if (portal.status !== PORTAL_FAILED) {
      let saveResourceOwner: ResourceOwnerData = null;
      // We must make the portal's resource owner current
      saveResourceOwner = CurrentResourceOwner;
      if (portal.resowner) {
        set_CurrentResourceOwner(portal.resowner);
      }
      ExecutorFinish(queryDesc);
      ExecutorEnd(queryDesc);
      FreeQueryDesc(queryDesc);
      set_CurrentResourceOwner(saveResourceOwner);
    }
  }
}

/**
 * PersistHoldablePortal
 *
 * Prepare the specified Portal for access outside of the current
 * transaction. When this function returns, all future accesses to the
 * portal must be done via the Tuplestore (not by invoking the
 * executor).
 */
export function PersistHoldablePortal(portal: PortalData): void {
  const queryDesc: QueryDesc = portal.queryDesc;
  let saveActivePortal: PortalData = null;
  let saveResourceOwner: ResourceOwnerData = null;
  let savePortalContext: MemoryContextData = null;
  let oldcxt: MemoryContextData = null;
  // If we're preserving a holdable portal, we had better be inside the
  // transaction that originally created it.
  // Caller must have created the tuplestore already ... but not a snapshot.
  // Before closing down the executor, we must copy the tupdesc into
  // long-term memory, since it was created in executor memory.
  oldcxt = MemoryContextSwitchTo(portal.holdContext);
  portal.tupDesc = CreateTupleDescCopy(portal.tupDesc);
  MemoryContextSwitchTo(oldcxt);
  // Check for improper portal use, and mark portal active.
  MarkPortalActive(portal);
  // Set up global portal context pointers.
  saveActivePortal = ActivePortal;
  saveResourceOwner = CurrentResourceOwner;
  savePortalContext = PortalContext;
  const $ctx1 = tryStart();
  try {
    {
      let direction: ScanDirection = ForwardScanDirection;
      set_ActivePortal(portal);
      if (portal.resowner) {
        set_CurrentResourceOwner(portal.resowner);
      }
      set_PortalContext(portal.portalContext);
      MemoryContextSwitchTo(PortalContext);
      PushActiveSnapshot(queryDesc.snapshot);
      // If the portal is marked scrollable, we need to store the entire
      // result set in the tuplestore, so that subsequent backward FETCHs
      // can be processed.  Otherwise, store only the not-yet-fetched rows.
      // (The latter is not only more efficient, but avoids semantic
      // problems if the query's output isn't stable.)
      //
      // In the no-scroll case, tuple indexes in the tuplestore will not
      // match the cursor's nominal position (portalPos).  Currently this
      // causes no difficulty because we only navigate in the tuplestore by
      // relative position, except for the tuplestore_skiptuples call below
      // and the tuplestore_rescan call in DoPortalRewind, both of which are
      // disabled for no-scroll cursors.  But someday we might need to track
      // the offset between the holdStore and the cursor's nominal position
      // explicitly.
      if (portal.cursorOptions & CURSOR_OPT_SCROLL) {
        ExecutorRewind(queryDesc);
      } else {
        // If we already reached end-of-query, set the direction to
        // NoMovement to avoid trying to fetch any tuples.  (This check
        // exists because not all plan node types are robust about being
        // called again if they've already returned NULL once.)  We'll
        // still set up an empty tuplestore, though, to keep this from
        // being a special case later.
        if (portal.atEnd) {
          direction = NoMovementScanDirection;
        }
      }
      // Change the destination to output to the tuplestore.  Note we tell
      // the tuplestore receiver to detoast all data passed through it; this
      // makes it safe to not keep a snapshot associated with the data.
      queryDesc.dest = CreateDestReceiver(DestTuplestore);
      SetTuplestoreDestReceiverParams(queryDesc.dest, portal.holdStore, portal.holdContext, true, null, null);
      // Fetch the result set into the tuplestore
      ExecutorRun(queryDesc, direction, 0n);
      queryDesc.dest.rDestroy(queryDesc.dest);
      queryDesc.dest = null;
      // Now shut down the inner executor.
      portal.queryDesc = null; // prevent double shutdown
      ExecutorFinish(queryDesc);
      ExecutorEnd(queryDesc);
      FreeQueryDesc(queryDesc);
      // Set the position in the result set.
      MemoryContextSwitchTo(portal.holdContext);
      if (portal.atEnd) {
        // Just force the tuplestore forward to its end.  The size of the
        // skip request here is arbitrary.
        while (tuplestore_skiptuples(portal.holdStore, 1000000n, true)) {
        }
        // continue
      } else {
        tuplestore_rescan(portal.holdStore);
        // In the no-scroll case, the start of the tuplestore is exactly
        // where we want to be, so no repositioning is wanted.
        if (portal.cursorOptions & CURSOR_OPT_SCROLL) {
          if (!tuplestore_skiptuples(portal.holdStore, BigInt.asIntN(64, portal.portalPos), true)) {
            throw elog(21, $c, 471, 'PersistHoldablePortal')("unexpected end of tuple stream");
          }
        }
      }
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      // Uncaught error while executing portal: mark it dead
      MarkPortalFailed(portal);
      // Restore global vars and propagate error
      set_ActivePortal(saveActivePortal);
      set_CurrentResourceOwner(saveResourceOwner);
      set_PortalContext(savePortalContext);
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  MemoryContextSwitchTo(oldcxt);
  // Mark portal not active
  portal.status = PORTAL_READY;
  set_ActivePortal(saveActivePortal);
  set_CurrentResourceOwner(saveResourceOwner);
  set_PortalContext(savePortalContext);
  PopActiveSnapshot();
  // We can now release any subsidiary memory of the portal's context; we'll
  // never use it again.  The executor already dropped its context, but this
  // will clean up anything that glommed onto the portal's context via
  // PortalContext.
  MemoryContextDeleteChildren(portal.portalContext);
}

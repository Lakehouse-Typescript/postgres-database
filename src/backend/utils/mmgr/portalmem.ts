// portalmem.c
//   backend portal memory management
//
// Portals are objects representing the execution state of a query.
// This module provides memory management services for portals, but it
// doesn't actually run the executor for them.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/mmgr/portalmem.c
import { GetCurrentStatementStartTimestamp, GetCurrentSubTransactionId, GetCurrentTransactionNestLevel } from '../../access/transam/xact.ts';
import { PersistHoldablePortal, PortalCleanup } from '../../commands/portalcmds.ts';
import { shmem_exit_inprogress } from '../../storage/ipc/ipc.ts';
import { cstring_to_text } from '../adt/varlena.ts';
import { ReleaseCachedPlan } from '../cache/plancache.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { InitMaterializedSRF } from '../fmgr/funcapi.ts';
import { work_mem } from '../init/globals.ts';
import { MemoryContextDelete, MemoryContextDeleteChildren, MemoryContextSetIdentifier, TopMemoryContext } from './mcxt.ts';
import { CurTransactionResourceOwner, ResourceOwnerCreate, ResourceOwnerDelete, ResourceOwnerNewParent, ResourceOwnerRelease } from '../resowner/resowner.ts';
import { tuplestore_begin_heap, tuplestore_end, tuplestore_putvalues } from '../sort/tuplestore.ts';
import { ActiveSnapshotSet, PopActiveSnapshot, UnregisterSnapshotFromOwner } from '../time/snapmgr.ts';
import { InvalidSubTransactionId } from '../../../include/c.ts';
import { CURSOR_OPT_BINARY, CURSOR_OPT_HOLD, CURSOR_OPT_NO_SCROLL, CURSOR_OPT_SCROLL } from '../../../include/nodes/parsenodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { SetQueryCompletion } from '../../../include/tcop/cmdtag.inline.ts';
import { HASHCTL, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_REMOVE, HASH_SEQ_STATUS, HASH_STRINGS } from '../../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { PORTAL_ACTIVE, PORTAL_DEFINED, PORTAL_DONE, PORTAL_FAILED, PORTAL_MULTI_QUERY, PORTAL_NEW, PORTAL_ONE_SELECT, PORTAL_READY, PortalData } from '../../../include/utils/portal.ts';
import { RESOURCE_RELEASE_AFTER_LOCKS, RESOURCE_RELEASE_BEFORE_LOCKS, RESOURCE_RELEASE_LOCKS } from '../../../include/utils/resowner.ts';
import { TimestampTzGetDatum } from '../../../include/utils/timestamp.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, elemAt, newArray, newBytes, padArray, setArr, zeroArr } from '../../../runtime/c.ts';
import { BoolGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { hash_create, hash_search, hash_seq_init, hash_seq_search, hash_seq_term } from '../../../runtime/hash.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import { pg_sprintf } from '../../../runtime/printf.ts';
import type { QueryEnvironment } from '../misc/queryenvironment.ts';
import type { SubTransactionId } from '../../../include/c.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { PlannedStmt } from '../../../include/nodes/plannodes.ts';
import type { CommandTag } from '../../../include/tcop/cmdtag.ts';
import type { CachedPlan } from '../../../include/utils/plancache.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const MAX_PORTALNAME_LEN = 64;
export const PORTALS_PER_USER = 16;

export class PortalHashEnt extends Struct {
  portalname: Ptr = newBytes(64);
  portal: PortalData = null;
  $copy(s: any): void { setArr(this.portalname, s.portalname, 64); this.portal = s.portal; }
  $clear(): void { zeroArr(this.portalname, "mem", 64, null); this.portal = null; }
  static at(p: PortalHashEnt, i: number): PortalHashEnt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["portalname", 0, "mem[]", 64], ["portal", 64, "ptr", 0]];
}

/** For error reports. */
const $c = 'portalmem.c';

// Estimate of the maximum number of open portals a user would have,
// used in initially sizing the PortalHashTable in EnablePortalManager().
// Since the hash table can expand, there's no need to make this overly
// generous, and keeping it small avoids unnecessary overhead in the
// hash_seq_search() calls executed during transaction end.
// Global state
export let PortalHashTable: HTAB = null;
export function set_PortalHashTable(v: HTAB): HTAB { return (PortalHashTable = v); }

// To avoid duplicate storage, make PORTAL->name point to htab entry
export let TopPortalContext: MemoryContextData = null;
export function set_TopPortalContext(v: MemoryContextData): MemoryContextData { return (TopPortalContext = v); }

// public portal interface functions

/**
 * EnablePortalManager
 *   Enables the portal management module at backend startup.
 */
export function EnablePortalManager(): void {
  TopPortalContext = AllocSetContextCreateInternal(TopMemoryContext, $("TopPortalContext"), 0, 8192, 8388608);
  const ctl = new HASHCTL();
  ctl.keysize = MAX_PORTALNAME_LEN;
  ctl.entrysize = PortalHashEnt.$size, ctl.$entry = PortalHashEnt;
  // use PORTALS_PER_USER as a guess of how many hash table entries to
  // create, initially
  PortalHashTable = hash_create($("Portal hash"), 16n, ctl, HASH_ELEM | HASH_STRINGS);
}

/**
 * GetPortalByName
 *   Returns a portal given a portal name, or NULL if name not found.
 */
export function GetPortalByName(name: Ptr): PortalData {
  let portal: PortalData = null;
  if (name) {
    {
      let hentry: PortalHashEnt = null;
      hentry = hash_search(PortalHashTable, name, HASH_FIND, null);
      if (hentry) {
        portal = hentry.portal;
      } else {
        portal = null;
      }
    }
  } else {
    portal = null;
  }
  return portal;
}

/**
 * PortalGetPrimaryStmt
 *   Get the "primary" stmt within a portal, ie, the one marked canSetTag.
 *
 * Returns NULL if no such stmt.  If multiple PlannedStmt structs within the
 * portal are marked canSetTag, returns the first one.  Neither of these
 * cases should occur in present usages of this function.
 */
export function PortalGetPrimaryStmt(portal: PortalData): PlannedStmt {
  let lc: ListCell = null;
  for (let lc__state = { l: portal.stmts, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const stmt: PlannedStmt = lc.ptr_value;
    if (stmt.canSetTag) {
      return stmt;
    }
  }
  return null;
}

/**
 * CreatePortal
 *   Returns a new portal given a name.
 *
 * allowDup: if true, automatically drop any pre-existing portal of the
 * same name (if false, an error is raised).
 *
 * dupSilent: if true, don't even emit a WARNING.
 */
export function CreatePortal(name: Ptr, allowDup: boolean, dupSilent: boolean): PortalData {
  let portal: PortalData = null;
  portal = GetPortalByName(name);
  if (portal !== null) {
    if (!allowDup) {
      throw ereport(21, $c, 187, 'CreatePortal')(errcode(50462852), errmsg("cursor \"%s\" already exists", name));
    }
    if (!dupSilent) {
      ereport(19, $c, 191, 'CreatePortal')?.(errcode(50462852), errmsg("closing existing cursor \"%s\"", name));
    }
    PortalDrop(portal, false);
  }
  // make new portal structure
  portal = new PortalData();
  // initialize portal context; typically it won't store much
  portal.portalContext = AllocSetContextCreateInternal(TopPortalContext, $("PortalContext"), 0, 1024, 8192);
  // create a resource owner for the portal
  portal.resowner = ResourceOwnerCreate(CurTransactionResourceOwner, $("Portal"));
  // initialize portal fields that don't start off zero
  portal.status = PORTAL_NEW;
  portal.cleanup = PortalCleanup;
  portal.createSubid = GetCurrentSubTransactionId();
  portal.activeSubid = portal.createSubid;
  portal.createLevel = GetCurrentTransactionNestLevel();
  portal.strategy = PORTAL_MULTI_QUERY;
  portal.cursorOptions = CURSOR_OPT_NO_SCROLL;
  portal.atStart = true;
  portal.atEnd = true; // disallow fetches until query is set
  portal.visible = true;
  portal.creation_time = GetCurrentStatementStartTimestamp();
  // put portal in table (sets portal->name)
  {
    let hentry: PortalHashEnt = null;
    const found = [false];
    hentry = hash_search(PortalHashTable, name, HASH_ENTER, found);
    if (found[0]) {
      throw elog(21, $c, 224, 'CreatePortal')("duplicate portal name");
    }
    hentry.portal = portal;
    portal.name = hentry.portalname;
  }
  // for named portals reuse portal->name copy
  MemoryContextSetIdentifier(portal.portalContext, portal.name.$i8(0) ? portal.name : $("<unnamed>"));
  return portal;
}

/**
 * CreateNewPortal
 *   Create a new portal, assigning it a random nonconflicting name.
 */
let CreateNewPortal$unnamed_portal_count: number = 0;

export function CreateNewPortal(): PortalData {
  const portalname = newBytes(64);
  // Select a nonconflicting name
  for (;;) {
    CreateNewPortal$unnamed_portal_count = (CreateNewPortal$unnamed_portal_count + 1) >>> 0;
    pg_sprintf(portalname, "<unnamed portal %u>", CreateNewPortal$unnamed_portal_count);
    if (GetPortalByName(portalname) === null) {
      break;
    }
  }
  return CreatePortal(portalname, false, false);
}

/**
 * PortalDefineQuery
 *   A simple subroutine to establish a portal's query.
 *
 * Notes: as of PG 8.4, caller MUST supply a sourceText string; it is not
 * allowed anymore to pass NULL.  (If you really don't have source text,
 * you can pass a constant string, perhaps "(query not available)".)
 *
 * commandTag shall be NULL if and only if the original query string
 * (before rewriting) was an empty string.  Also, the passed commandTag must
 * be a pointer to a constant string, since it is not copied.
 *
 * If cplan is provided, then it is a cached plan containing the stmts, and
 * the caller must have done GetCachedPlan(), causing a refcount increment.
 * The refcount will be released when the portal is destroyed.
 *
 * If cplan is NULL, then it is the caller's responsibility to ensure that
 * the passed plan trees have adequate lifetime.  Typically this is done by
 * copying them into the portal's context.
 *
 * The caller is also responsible for ensuring that the passed prepStmtName
 * (if not NULL) and sourceText have adequate lifetime.
 *
 * NB: this function mustn't do much beyond storing the passed values; in
 * particular don't do anything that risks elog(ERROR).  If that were to
 * happen here before storing the cplan reference, we'd leak the plancache
 * refcount that the caller is trying to hand off to us.
 */
export function PortalDefineQuery(portal: PortalData, prepStmtName: Ptr, sourceText: Ptr, commandTag: CommandTag, stmts: List, cplan: CachedPlan): void {
  portal.prepStmtName = prepStmtName;
  portal.sourceText = sourceText;
  portal.commandTag = commandTag;
  SetQueryCompletion(portal.qc, commandTag, 0n);
  portal.stmts = stmts;
  portal.cplan = cplan;
  portal.status = PORTAL_DEFINED;
}

/**
 * PortalReleaseCachedPlan
 *   Release a portal's reference to its cached plan, if any.
 */
export function PortalReleaseCachedPlan(portal: PortalData): void {
  if (portal.cplan) {
    ReleaseCachedPlan(portal.cplan, null);
    portal.cplan = null;
    // We must also clear portal->stmts which is now a dangling reference
    // to the cached plan's plan list.  This protects any code that might
    // try to examine the Portal later.
    portal.stmts = null;
  }
}

/**
 * PortalCreateHoldStore
 *   Create the tuplestore for a portal.
 */
export function PortalCreateHoldStore(portal: PortalData): void {
  let oldcxt: MemoryContextData = null;
  // Create the memory context that is used for storage of the tuple set.
  // Note this is NOT a child of the portal's portalContext.
  portal.holdContext = AllocSetContextCreateInternal(TopPortalContext, $("PortalHoldContext"), 0, 8192, 8388608);
  // Create the tuple store, selecting cross-transaction temp files, and
  // enabling random access only if cursor requires scrolling.
  //
  // XXX: Should maintenance_work_mem be used for the portal size?
  oldcxt = MemoryContextSwitchTo(portal.holdContext);
  portal.holdStore = tuplestore_begin_heap((portal.cursorOptions & CURSOR_OPT_SCROLL) !== 0, true, work_mem);
  MemoryContextSwitchTo(oldcxt);
}

/**
 * PinPortal
 *   Protect a portal from dropping.
 *
 * A pinned portal is still unpinned and dropped at transaction or
 * subtransaction abort.
 */
export function PinPortal(portal: PortalData): void {
  if (portal.portalPinned) {
    throw elog(21, $c, 375, 'PinPortal')("portal already pinned");
  }
  portal.portalPinned = true;
}

export function UnpinPortal(portal: PortalData): void {
  if (!portal.portalPinned) {
    throw elog(21, $c, 384, 'UnpinPortal')("portal not pinned");
  }
  portal.portalPinned = false;
}

/**
 * MarkPortalActive
 *   Transition a portal from READY to ACTIVE state.
 *
 * NOTE: never set portal->status = PORTAL_ACTIVE directly; call this instead.
 */
export function MarkPortalActive(portal: PortalData): void {
  // For safety, this is a runtime test not just an Assert
  if (portal.status !== PORTAL_READY) {
    throw ereport(21, $c, 400, 'MarkPortalActive')(errcode(325), errmsg("portal \"%s\" cannot be run", portal.name));
  }
  // Perform the state transition
  portal.status = PORTAL_ACTIVE;
  portal.activeSubid = GetCurrentSubTransactionId();
}

/**
 * MarkPortalDone
 *   Transition a portal from ACTIVE to DONE state.
 *
 * NOTE: never set portal->status = PORTAL_DONE directly; call this instead.
 */
export function MarkPortalDone(portal: PortalData): void {
  // Perform the state transition
  portal.status = PORTAL_DONE;
  // Allow portalcmds.c to clean up the state it knows about.  We might as
  // well do that now, since the portal can't be executed any more.
  //
  // In some cases involving execution of a ROLLBACK command in an already
  // aborted transaction, this is necessary, or we'd reach AtCleanup_Portals
  // with the cleanup hook still unexecuted.
  if (portal.cleanup) {
    portal.cleanup(portal);
    portal.cleanup = null;
  }
}

/**
 * MarkPortalFailed
 *   Transition a portal into FAILED state.
 *
 * NOTE: never set portal->status = PORTAL_FAILED directly; call this instead.
 */
export function MarkPortalFailed(portal: PortalData): void {
  // Perform the state transition
  portal.status = PORTAL_FAILED;
  // Allow portalcmds.c to clean up the state it knows about.  We might as
  // well do that now, since the portal can't be executed any more.
  //
  // In some cases involving cleanup of an already aborted transaction, this
  // is necessary, or we'd reach AtCleanup_Portals with the cleanup hook
  // still unexecuted.
  if (portal.cleanup) {
    portal.cleanup(portal);
    portal.cleanup = null;
  }
}

/**
 * PortalDrop
 *   Destroy the portal.
 */
export function PortalDrop(portal: PortalData, isTopCommit: boolean): void {
  // Don't allow dropping a pinned portal, it's still needed by whoever
  // pinned it.
  if (portal.portalPinned) {
    throw ereport(21, $c, 478, 'PortalDrop')(errcode(258), errmsg("cannot drop pinned portal \"%s\"", portal.name));
  }
  // Don't allow dropping a portal being set up.
  if (portal.status === PORTAL_NEW || portal.status === PORTAL_DEFINED) {
    throw ereport(21, $c, 486, 'PortalDrop')(errcode(258), errmsg("cannot drop portal \"%s\" while it is being set up", portal.name));
  }
  // Not sure if the PORTAL_ACTIVE case can validly happen or not...
  if (portal.status === PORTAL_ACTIVE) {
    throw ereport(21, $c, 496, 'PortalDrop')(errcode(258), errmsg("cannot drop active portal \"%s\"", portal.name));
  }
  // Allow portalcmds.c to clean up the state it knows about, in particular
  // shutting down the executor if still active.  This step potentially runs
  // user-defined code so failure has to be expected.  It's the cleanup
  // hook's responsibility to not try to do that more than once, in the case
  // that failure occurs and then we come back to drop the portal again
  // during transaction abort.
  //
  // Note: in most paths of control, this will have been done already in
  // MarkPortalDone or MarkPortalFailed.  We're just making sure.
  if (portal.cleanup) {
    portal.cleanup(portal);
    portal.cleanup = null;
  }
  // There shouldn't be an active snapshot anymore, except after error
  // Remove portal from hash table.  Because we do this here, we will not
  // come back to try to remove the portal again if there's any error in the
  // subsequent steps.  Better to leak a little memory than to get into an
  // infinite error-recovery loop.
  {
    let hentry: PortalHashEnt = null;
    hentry = hash_search(PortalHashTable, portal.name, HASH_REMOVE, null);
    if (hentry === null) {
      elog(19, $c, 526, 'PortalDrop')?.("trying to delete portal name that does not exist");
    }
  }
  // drop cached plan reference, if any
  PortalReleaseCachedPlan(portal);
  // If portal has a snapshot protecting its data, release that.  This needs
  // a little care since the registration will be attached to the portal's
  // resowner; if the portal failed, we will already have released the
  // resowner (and the snapshot) during transaction abort.
  if (portal.holdSnapshot) {
    if (portal.resowner) {
      UnregisterSnapshotFromOwner(portal.holdSnapshot, portal.resowner);
    }
    portal.holdSnapshot = null;
  }
  // Release any resources still attached to the portal.  There are several
  // cases being covered here:
  //
  // Top transaction commit (indicated by isTopCommit): normally we should
  // do nothing here and let the regular end-of-transaction resource
  // releasing mechanism handle these resources too.  However, if we have a
  // FAILED portal (eg, a cursor that got an error), we'd better clean up
  // its resources to avoid resource-leakage warning messages.
  //
  // Sub transaction commit: never comes here at all, since we don't kill
  // any portals in AtSubCommit_Portals().
  //
  // Main or sub transaction abort: we will do nothing here because
  // portal->resowner was already set NULL; the resources were already
  // cleaned up in transaction abort.
  //
  // Ordinary portal drop: must release resources.  However, if the portal
  // is not FAILED then we do not release its locks.  The locks become the
  // responsibility of the transaction's ResourceOwner (since it is the
  // parent of the portal's owner) and will be released when the transaction
  // eventually ends.
  if (portal.resowner !== null && (!isTopCommit || portal.status === PORTAL_FAILED)) {
    const isCommit: boolean = portal.status !== PORTAL_FAILED;
    ResourceOwnerRelease(portal.resowner, RESOURCE_RELEASE_BEFORE_LOCKS, isCommit, false);
    ResourceOwnerRelease(portal.resowner, RESOURCE_RELEASE_LOCKS, isCommit, false);
    ResourceOwnerRelease(portal.resowner, RESOURCE_RELEASE_AFTER_LOCKS, isCommit, false);
    ResourceOwnerDelete(portal.resowner);
  }
  portal.resowner = null;
  // Delete tuplestore if present.  We should do this even under error
  // conditions; since the tuplestore would have been using cross-
  // transaction storage, its temp files need to be explicitly deleted.
  if (portal.holdStore) {
    let oldcontext: MemoryContextData = null;
    oldcontext = MemoryContextSwitchTo(portal.holdContext);
    tuplestore_end(portal.holdStore);
    MemoryContextSwitchTo(oldcontext);
    portal.holdStore = null;
  }
  // delete tuplestore storage, if any
  if (portal.holdContext) {
    MemoryContextDelete(portal.holdContext);
  }
  // release subsidiary storage
  MemoryContextDelete(portal.portalContext);
  // release portal struct (it's in TopPortalContext)
  pfree(portal);
}

/**
 * Delete all declared cursors.
 *
 * Used by commands: CLOSE ALL, DISCARD ALL
 */
export function PortalHashTableDeleteAll(): void {
  let hentry: PortalHashEnt = null;
  if (PortalHashTable === null) {
    return;
  }
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, PortalHashTable);
  while ((hentry = hash_seq_search(status)) !== null) {
    const portal: PortalData = hentry.portal;
    // Can't close the active portal (the one running the command), or
    // portals being set up.
    if (portal.status === PORTAL_ACTIVE || portal.status === PORTAL_NEW || portal.status === PORTAL_DEFINED) {
      continue;
    }
    PortalDrop(portal, false);
    // Restart the iteration in case that led to other drops
    hash_seq_term(status);
    hash_seq_init(status, PortalHashTable);
  }
}

/** Drop portals dependent on the given queryEnv. */
export function DropQueryEnvPortals(queryEnv: QueryEnvironment): void {
  let hentry: PortalHashEnt = null;
  if (PortalHashTable === null) {
    return;
  }
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, PortalHashTable);
  while ((hentry = hash_seq_search(status)) !== null) {
    const portal: PortalData = hentry.portal;
    if (portal.queryEnv !== queryEnv) {
      continue;
    }
    // It's safe to unpin and close, because any reference preserved past
    // SPI_finish() must be by name, not a raw pointer.
    portal.portalPinned = false;
    PortalDrop(portal, false);
    // Restart the iteration in case that led to other drops
    hash_seq_term(status);
    hash_seq_init(status, PortalHashTable);
  }
}

/** "Hold" a portal.  Prepare it for access by later transactions. */
export function HoldPortal(portal: PortalData): void {
  // Note that PersistHoldablePortal() must release all resources used by
  // the portal that are local to the creating transaction.
  PortalCreateHoldStore(portal);
  PersistHoldablePortal(portal);
  // drop cached plan reference, if any
  PortalReleaseCachedPlan(portal);
  // Any resources belonging to the portal will be released in the upcoming
  // transaction-wide cleanup; the portal will no longer have its own
  // resources.
  portal.resowner = null;
  // Having successfully exported the holdable cursor, mark it as not
  // belonging to this transaction.
  portal.createSubid = InvalidSubTransactionId;
  portal.activeSubid = InvalidSubTransactionId;
  portal.createLevel = 0;
}

/**
 * Pre-commit processing for portals.
 *
 * Holdable cursors created in this transaction need to be converted to
 * materialized form, since we are going to close down the executor and
 * release locks.  Non-holdable portals created in this transaction are
 * simply removed.  Portals remaining from prior transactions should be
 * left untouched.
 *
 * Returns true if any portals changed state (possibly causing user-defined
 * code to be run), false if not.
 */
export function PreCommit_Portals(isPrepare: boolean): boolean {
  let result: boolean = false;
  let hentry: PortalHashEnt = null;
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, PortalHashTable);
  while ((hentry = hash_seq_search(status)) !== null) {
    const portal: PortalData = hentry.portal;
    // There should be no pinned portals anymore. Complain if someone
    // leaked one. Auto-held portals are allowed; we assume that whoever
    // pinned them is managing them.
    if (portal.portalPinned && !portal.autoHeld) {
      throw elog(21, $c, 745, 'PreCommit_Portals')("cannot commit while a portal is pinned");
    }
    // Do not touch active portals --- this can only happen in the case of
    // a multi-transaction utility command, such as VACUUM, or a commit in
    // a procedure.
    //
    // Note however that any resource owner attached to such a portal is
    // still going to go away, so don't leave a dangling pointer.  Also
    // unregister any snapshots held by the portal, mainly to avoid
    // snapshot leak warnings from ResourceOwnerRelease().
    if (portal.status === PORTAL_ACTIVE) {
      if (portal.holdSnapshot) {
        if (portal.resowner) {
          UnregisterSnapshotFromOwner(portal.holdSnapshot, portal.resowner);
        }
        portal.holdSnapshot = null;
      }
      portal.resowner = null;
      // Clear portalSnapshot too, for cleanliness
      portal.portalSnapshot = null;
      continue;
    }
    // Is it a holdable portal created in the current xact?
    if ((portal.cursorOptions & CURSOR_OPT_HOLD) !== 0 && portal.createSubid !== InvalidSubTransactionId && portal.status === PORTAL_READY) {
      // We are exiting the transaction that created a holdable cursor.
      // Instead of dropping the portal, prepare it for access by later
      // transactions.
      //
      // However, if this is PREPARE TRANSACTION rather than COMMIT,
      // refuse PREPARE, because the semantics seem pretty unclear.
      if (isPrepare) {
        throw ereport(21, $c, 786, 'PreCommit_Portals')(errcode(1088), errmsg("cannot PREPARE a transaction that has created a cursor WITH HOLD"));
      }
      HoldPortal(portal);
      // Report we changed state
      result = true;
    } else if (portal.createSubid === InvalidSubTransactionId) {
      // Do nothing to cursors held over from a previous transaction
      // (including ones we just froze in a previous cycle of this loop)
      continue;
    } else {
      // Zap all non-holdable portals
      PortalDrop(portal, true);
      // Report we changed state
      result = true;
    }
    // After either freezing or dropping a portal, we have to restart the
    // iteration, because we could have invoked user-defined code that
    // caused a drop of the next portal in the hash chain.
    hash_seq_term(status);
    hash_seq_init(status, PortalHashTable);
  }
  return result;
}

/**
 * Abort processing for portals.
 *
 * At this point we run the cleanup hook if present, but we can't release the
 * portal's memory until the cleanup call.
 */
export function AtAbort_Portals(): void {
  let hentry: PortalHashEnt = null;
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, PortalHashTable);
  while ((hentry = hash_seq_search(status)) !== null) {
    const portal: PortalData = hentry.portal;
    // When elog(FATAL) is progress, we need to set the active portal to
    // failed, so that PortalCleanup() doesn't run the executor shutdown.
    if (portal.status === PORTAL_ACTIVE && shmem_exit_inprogress) {
      MarkPortalFailed(portal);
    }
    // Do nothing else to cursors held over from a previous transaction.
    if (portal.createSubid === InvalidSubTransactionId) {
      continue;
    }
    // Do nothing to auto-held cursors.  This is similar to the case of a
    // cursor from a previous transaction, but it could also be that the
    // cursor was auto-held in this transaction, so it wants to live on.
    if (portal.autoHeld) {
      continue;
    }
    // If it was created in the current transaction, we can't do normal
    // shutdown on a READY portal either; it might refer to objects
    // created in the failed transaction.  See comments in
    // AtSubAbort_Portals.
    //
    // A portal that was still being set up is also failed here, so that
    // PortalDrop() accepts it later.
    if (portal.status === PORTAL_NEW || portal.status === PORTAL_DEFINED || portal.status === PORTAL_READY) {
      MarkPortalFailed(portal);
    }
    // Allow portalcmds.c to clean up the state it knows about, if we
    // haven't already.
    if (portal.cleanup) {
      portal.cleanup(portal);
      portal.cleanup = null;
    }
    // drop cached plan reference, if any
    PortalReleaseCachedPlan(portal);
    // Any resources belonging to the portal will be released in the
    // upcoming transaction-wide cleanup; they will be gone before we run
    // PortalDrop.
    portal.resowner = null;
    // Although we can't delete the portal data structure proper, we can
    // release any memory in subsidiary contexts, such as executor state.
    // The cleanup hook was the last thing that might have needed data
    // there.  But leave active portals alone.
    if (portal.status !== PORTAL_ACTIVE) {
      MemoryContextDeleteChildren(portal.portalContext);
    }
  }
}

/**
 * Post-abort cleanup for portals.
 *
 * Delete all portals not held over from prior transactions.
 */
export function AtCleanup_Portals(): void {
  let hentry: PortalHashEnt = null;
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, PortalHashTable);
  while ((hentry = hash_seq_search(status)) !== null) {
    const portal: PortalData = hentry.portal;
    // Do not touch active portals --- this can only happen in the case of
    // a multi-transaction command.
    if (portal.status === PORTAL_ACTIVE) {
      continue;
    }
    // Do nothing to cursors held over from a previous transaction or
    // auto-held ones.
    if (portal.createSubid === InvalidSubTransactionId || portal.autoHeld) {
      continue;
    }
    // If a portal is still pinned, forcibly unpin it. PortalDrop will not
    // let us drop the portal otherwise. Whoever pinned the portal was
    // interrupted by the abort too and won't try to use it anymore.
    if (portal.portalPinned) {
      portal.portalPinned = false;
    }
    // We had better not call any user-defined code during cleanup, so if
    // the cleanup hook hasn't been run yet, too bad; we'll just skip it.
    if (portal.cleanup) {
      elog(19, $c, 957, 'AtCleanup_Portals')?.("skipping cleanup for portal \"%s\"", portal.name);
      portal.cleanup = null;
    }
    // Zap it.
    PortalDrop(portal, false);
  }
}

/**
 * Portal-related cleanup when we return to the main loop on error.
 *
 * This is different from the cleanup at transaction abort.  Auto-held portals
 * are cleaned up on error but not on transaction abort.
 *
 * If an error happened while a portal was being set up and the transaction
 * is already aborted, whoever was setting up the portal is gone, so mark it
 * as droppable.
 */
export function PortalErrorCleanup(): void {
  let hentry: PortalHashEnt = null;
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, PortalHashTable);
  while ((hentry = hash_seq_search(status)) !== null) {
    const portal: PortalData = hentry.portal;
    if (portal.autoHeld) {
      portal.portalPinned = false;
      PortalDrop(portal, false);
    } else if (portal.status === PORTAL_NEW || portal.status === PORTAL_DEFINED) {
      portal.portalPinned = false;
      MarkPortalFailed(portal);
    }
  }
}

/**
 * Pre-subcommit processing for portals.
 *
 * Reassign portals created or used in the current subtransaction to the
 * parent subtransaction.
 */
export function AtSubCommit_Portals(mySubid: SubTransactionId, parentSubid: SubTransactionId, parentLevel: number, parentXactOwner: ResourceOwnerData): void {
  let hentry: PortalHashEnt = null;
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, PortalHashTable);
  while ((hentry = hash_seq_search(status)) !== null) {
    const portal: PortalData = hentry.portal;
    if (portal.createSubid === mySubid) {
      portal.createSubid = parentSubid;
      portal.createLevel = parentLevel;
      if (portal.resowner) {
        ResourceOwnerNewParent(portal.resowner, parentXactOwner);
      }
    }
    if (portal.activeSubid === mySubid) {
      portal.activeSubid = parentSubid;
    }
  }
}

/**
 * Subtransaction abort handling for portals.
 *
 * Deactivate portals created or used during the failed subtransaction.
 * Note that per AtSubCommit_Portals, this will catch portals created/used
 * in descendants of the subtransaction too.
 *
 * We don't destroy any portals here; that's done in AtSubCleanup_Portals.
 */
export function AtSubAbort_Portals(mySubid: SubTransactionId, parentSubid: SubTransactionId, myXactOwner: ResourceOwnerData, parentXactOwner: ResourceOwnerData): void {
  let hentry: PortalHashEnt = null;
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, PortalHashTable);
  while ((hentry = hash_seq_search(status)) !== null) {
    const portal: PortalData = hentry.portal;
    // Was it created in this subtransaction?
    if (portal.createSubid !== mySubid) {
      // No, but maybe it was used in this subtransaction?
      if (portal.activeSubid === mySubid) {
        // Maintain activeSubid until the portal is removed
        portal.activeSubid = parentSubid;
        // A MarkPortalActive() caller ran an upper-level portal in
        // this subtransaction and left the portal ACTIVE.  This can't
        // happen, but force the portal into FAILED state for the same
        // reasons discussed below.
        //
        // We assume we can get away without forcing upper-level READY
        // portals to fail, even if they were run and then suspended.
        // In theory a suspended upper-level portal could have
        // acquired some references to objects that are about to be
        // destroyed, but there should be sufficient defenses against
        // such cases: the portal's original query cannot contain such
        // references, and any references within, say, cached plans of
        // PL/pgSQL functions are not from active queries and should
        // be protected by revalidation logic.
        if (portal.status === PORTAL_ACTIVE) {
          MarkPortalFailed(portal);
        }
        // Also, if we failed it during the current subtransaction
        // (either just above, or earlier), reattach its resource
        // owner to the current subtransaction's resource owner, so
        // that any resources it still holds will be released while
        // cleaning up this subtransaction.  This prevents some corner
        // cases wherein we might get Asserts or worse while cleaning
        // up objects created during the current subtransaction
        // (because they're still referenced within this portal).
        if (portal.status === PORTAL_FAILED && portal.resowner !== null) {
          ResourceOwnerNewParent(portal.resowner, myXactOwner);
          portal.resowner = null;
        }
      }
      // Done if it wasn't created in this subtransaction
      continue;
    }
    // Force any live portals of my own subtransaction into FAILED state.
    // We have to do this because they might refer to objects created or
    // changed in the failed subtransaction, leading to crashes within
    // ExecutorEnd when portalcmds.c tries to close down the portal.
    // Currently, every MarkPortalActive() caller ensures it updates the
    // portal status again before relinquishing control, so ACTIVE can't
    // happen here.  If it does happen, dispose the portal like existing
    // MarkPortalActive() callers would.
    if (portal.status === PORTAL_NEW || portal.status === PORTAL_DEFINED || portal.status === PORTAL_READY || portal.status === PORTAL_ACTIVE) {
      MarkPortalFailed(portal);
    }
    // Allow portalcmds.c to clean up the state it knows about, if we
    // haven't already.
    if (portal.cleanup) {
      portal.cleanup(portal);
      portal.cleanup = null;
    }
    // drop cached plan reference, if any
    PortalReleaseCachedPlan(portal);
    // Any resources belonging to the portal will be released in the
    // upcoming transaction-wide cleanup; they will be gone before we run
    // PortalDrop.
    portal.resowner = null;
    // Although we can't delete the portal data structure proper, we can
    // release any memory in subsidiary contexts, such as executor state.
    // The cleanup hook was the last thing that might have needed data
    // there.
    MemoryContextDeleteChildren(portal.portalContext);
  }
}

/**
 * Post-subabort cleanup for portals.
 *
 * Drop all portals created in the failed subtransaction (but note that
 * we will not drop any that were reassigned to the parent above).
 */
export function AtSubCleanup_Portals(mySubid: SubTransactionId): void {
  let hentry: PortalHashEnt = null;
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, PortalHashTable);
  while ((hentry = hash_seq_search(status)) !== null) {
    const portal: PortalData = hentry.portal;
    if (portal.createSubid !== mySubid) {
      continue;
    }
    // If a portal is still pinned, forcibly unpin it. PortalDrop will not
    // let us drop the portal otherwise. Whoever pinned the portal was
    // interrupted by the abort too and won't try to use it anymore.
    if (portal.portalPinned) {
      portal.portalPinned = false;
    }
    // We had better not call any user-defined code during cleanup, so if
    // the cleanup hook hasn't been run yet, too bad; we'll just skip it.
    if (portal.cleanup) {
      elog(19, $c, 1188, 'AtSubCleanup_Portals')?.("skipping cleanup for portal \"%s\"", portal.name);
      portal.cleanup = null;
    }
    // Zap it.
    PortalDrop(portal, false);
  }
}

/** Find all available cursors */
export function pg_cursor(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let hentry: PortalHashEnt = null;
  // We put all the tuples into a tuplestore in one scan of the hashtable.
  // This avoids any issue of the hashtable possibly changing between calls.
  InitMaterializedSRF(fcinfo, 0);
  const hash_seq = new HASH_SEQ_STATUS();
  hash_seq_init(hash_seq, PortalHashTable);
  while ((hentry = hash_seq_search(hash_seq)) !== null) {
    const portal: PortalData = hentry.portal;
    // report only "visible" entries
    if (!portal.visible) {
      continue;
    }
    // also ignore it if PortalDefineQuery hasn't been called yet
    if (portal.sourceText === null) {
      continue;
    }
    const values = newArray<Datum>(6, 0);
    values[0] = cstring_to_text(portal.name) ?? 0;
    values[1] = cstring_to_text(portal.sourceText) ?? 0;
    values[2] = BoolGetDatum((portal.cursorOptions & CURSOR_OPT_HOLD) !== 0);
    values[3] = BoolGetDatum((portal.cursorOptions & CURSOR_OPT_BINARY) !== 0);
    values[4] = BoolGetDatum((portal.cursorOptions & CURSOR_OPT_SCROLL) !== 0);
    values[5] = TimestampTzGetDatum(portal.creation_time);
    const nulls = padArray(newArray(6, false), [false]);
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  return 0;
}

export function ThereAreNoReadyPortals(): boolean {
  let hentry: PortalHashEnt = null;
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, PortalHashTable);
  while ((hentry = hash_seq_search(status)) !== null) {
    const portal: PortalData = hentry.portal;
    if (portal.status === PORTAL_READY) {
      return false;
    }
  }
  return true;
}

/**
 * Hold all pinned portals.
 *
 * When initiating a COMMIT or ROLLBACK inside a procedure, this must be
 * called to protect internally-generated cursors from being dropped during
 * the transaction shutdown.  Currently, SPI calls this automatically; PLs
 * that initiate COMMIT or ROLLBACK some other way are on the hook to do it
 * themselves.  (Note that we couldn't do this in, say, AtAbort_Portals
 * because we need to run user-defined code while persisting a portal.
 * It's too late to do that once transaction abort has started.)
 *
 * We protect such portals by converting them to held cursors.  We mark them
 * as "auto-held" so that exception exit knows to clean them up.  (In normal,
 * non-exception code paths, the PL needs to clean such portals itself, since
 * transaction end won't do it anymore; but that should be normal practice
 * anyway.)
 */
export function HoldPinnedPortals(): void {
  let hentry: PortalHashEnt = null;
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, PortalHashTable);
  while ((hentry = hash_seq_search(status)) !== null) {
    const portal: PortalData = hentry.portal;
    if (portal.portalPinned && !portal.autoHeld) {
      // Doing transaction control, especially abort, inside a cursor
      // loop that is not read-only, for example using UPDATE ...
      // RETURNING, has weird semantics issues.  Also, this
      // implementation wouldn't work, because such portals cannot be
      // held.  (The core grammar enforces that only SELECT statements
      // can drive a cursor, but for example PL/pgSQL does not restrict
      // it.)
      if (portal.strategy !== PORTAL_ONE_SELECT) {
        throw ereport(21, $c, 1298, 'HoldPinnedPortals')(errcode(325), errmsg("cannot perform transaction commands inside a cursor loop that is not read-only"));
      }
      // Verify it's in a suitable state to be held
      if (portal.status !== PORTAL_READY) {
        throw elog(21, $c, 1304, 'HoldPinnedPortals')("pinned portal is not ready to be auto-held");
      }
      HoldPortal(portal);
      portal.autoHeld = true;
    }
  }
}

/**
 * Drop the outer active snapshots for all portals, so that no snapshots
 * remain active.
 *
 * Like HoldPinnedPortals, this must be called when initiating a COMMIT or
 * ROLLBACK inside a procedure.  This has to be separate from that since it
 * should not be run until we're done with steps that are likely to fail.
 *
 * It's tempting to fold this into PreCommit_Portals, but to do so, we'd
 * need to clean up snapshot management in VACUUM and perhaps other places.
 */
export function ForgetPortalSnapshots(): void {
  let hentry: PortalHashEnt = null;
  let numPortalSnaps: number = 0;
  let numActiveSnaps: number = 0;
  const status = new HASH_SEQ_STATUS();
  // First, scan PortalHashTable and clear portalSnapshot fields
  hash_seq_init(status, PortalHashTable);
  while ((hentry = hash_seq_search(status)) !== null) {
    const portal: PortalData = hentry.portal;
    if (portal.portalSnapshot !== null) {
      portal.portalSnapshot = null;
      numPortalSnaps++;
    }
    // portal->holdSnapshot will be cleaned up in PreCommit_Portals
  }
  // Now, pop all the active snapshots, which should be just those that were
  // portal snapshots.  Ideally we'd drive this directly off the portal
  // scan, but there's no good way to visit the portals in the correct
  // order.  So just cross-check after the fact.
  while (ActiveSnapshotSet()) {
    PopActiveSnapshot();
    numActiveSnaps++;
  }
  if (numPortalSnaps !== numActiveSnaps) {
    throw elog(21, $c, 1359, 'ForgetPortalSnapshots')("portal snapshots (%d) did not account for all active snapshots (%d)", numPortalSnaps, numActiveSnaps);
  }
}

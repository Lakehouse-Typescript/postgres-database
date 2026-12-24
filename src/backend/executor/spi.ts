// spi.c
//       Server Programming Interface
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/spi.c
import { DatumGetHeapTupleHeader, heap_copy_tuple_as_datum, heap_copytuple, heap_deform_tuple, heap_form_tuple, heap_freetuple } from '../access/common/heaptuple.ts';
import { CreateTupleDescCopy } from '../access/common/tupdesc.ts';
import { AbortCurrentTransaction, CommandCounterIncrement, CommitTransactionCommand, GetCurrentSubTransactionId, IsSubTransaction, RestoreTransactionCharacteristics, SaveTransactionCharacteristics, StartTransactionCommand } from '../access/transam/xact.ts';
import { SystemAttributeByName, SystemAttributeDefinition } from '../catalog/heap.ts';
import { ExecSupportsBackwardScan } from './execAmi.ts';
import { ExecutorEnd, ExecutorFinish, ExecutorRun, ExecutorStart } from './execMain.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { lappend } from '../nodes/list.ts';
import { copyParamList, makeParamList } from '../nodes/params.ts';
import { raw_parser } from '../parser/parser.ts';
import { GetCommandTagName, InitializeQueryCompletion } from '../tcop/cmdtag.ts';
import { CreateDestReceiver, None_Receiver } from '../tcop/dest.ts';
import { pg_analyze_and_rewrite_fixedparams, pg_analyze_and_rewrite_withcb } from '../tcop/postgres.ts';
import { CreateQueryDesc, EnsurePortalSnapshotExists, FreeQueryDesc, PlannedStmtRequiresSnapshot, PortalRunFetch, PortalStart } from '../tcop/pquery.ts';
import { CommandIsReadOnly, CreateCommandTag, ProcessUtility } from '../tcop/utility.ts';
import { datumTransfer } from '../utils/adt/datum.ts';
import { namestrcmp } from '../utils/adt/name.ts';
import { getTypeOutputInfo, get_namespace_name } from '../utils/cache/lsyscache.ts';
import { CachedPlanIsValid, CachedPlanSetParentContext, CompleteCachedPlan, CopyCachedPlan, CreateCachedPlan, CreateOneShotCachedPlan, DropCachedPlan, GetCachedPlan, ReleaseCachedPlan, SaveCachedPlan } from '../utils/cache/plancache.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../utils/cache/syscache.ts';
import { assign_record_type_typmod } from '../utils/cache/typcache.ts';
import { CopyErrorData, FlushErrorState, ReThrowError, errcode, errcontext_msg, errdetail, errhint, errmsg, error_context_stack, errposition, geterrposition, internalerrposition, internalerrquery, set_error_context_stack } from '../utils/error/elog.ts';
import { OidOutputFunctionCall } from '../utils/fmgr/fmgr.ts';
import { create_queryEnv, get_ENR, register_ENR, unregister_ENR } from '../utils/misc/queryenvironment.ts';
import { CacheMemoryContext, CurrentMemoryContext, MemoryContextDelete, MemoryContextReset, MemoryContextSetParent, MemoryContextStrdup, PortalContext, TopMemoryContext, TopTransactionContext, pstrdup } from '../utils/mmgr/mcxt.ts';
import { CreateNewPortal, CreatePortal, DropQueryEnvPortals, ForgetPortalSnapshots, GetPortalByName, HoldPinnedPortals, PortalDefineQuery, PortalDrop } from '../utils/mmgr/portalmem.ts';
import { CurrentResourceOwner } from '../utils/resowner/resowner.ts';
import { tuplestore_tuple_count } from '../utils/sort/tuplestore.ts';
import { ActiveSnapshotSet, GetActiveSnapshot, GetTransactionSnapshot, PopActiveSnapshot, PushActiveSnapshot, PushCopiedSnapshot, UpdateActiveSnapshotCommandId } from '../utils/time/snapmgr.ts';
import { GETSTRUCT, HeapTupleHeaderIsVersionedDatum, heap_getattr } from '../../include/access/htup_details.inline.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../include/access/sysattr.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { SavedTransactionCharacteristics } from '../../include/access/xact.ts';
import { InvalidSubTransactionId } from '../../include/c.ts';
import { FormData_pg_type } from '../../include/catalog/pg_type.ts';
import { RECORDOID } from '../../include/catalog/pg_type_d.ts';
import { TYPEOID } from '../../include/catalog/syscache_ids.ts';
import { EXEC_FLAG_SKIP_TRIGGERS } from '../../include/executor/executor.ts';
import { SPIExecuteOptions, SPITupleTable, SPI_ERROR_ARGUMENT, SPI_ERROR_CONNECT, SPI_ERROR_COPY, SPI_ERROR_NOATTRIBUTE, SPI_ERROR_NOOUTFUNC, SPI_ERROR_OPUNKNOWN, SPI_ERROR_PARAM, SPI_ERROR_REL_DUPLICATE, SPI_ERROR_REL_NOT_FOUND, SPI_ERROR_TRANSACTION, SPI_ERROR_TYPUNKNOWN, SPI_ERROR_UNCONNECTED, SPI_OK_CONNECT, SPI_OK_CURSOR, SPI_OK_DELETE, SPI_OK_DELETE_RETURNING, SPI_OK_FETCH, SPI_OK_FINISH, SPI_OK_INSERT, SPI_OK_INSERT_RETURNING, SPI_OK_MERGE, SPI_OK_MERGE_RETURNING, SPI_OK_REL_REGISTER, SPI_OK_REL_UNREGISTER, SPI_OK_REWRITTEN, SPI_OK_SELECT, SPI_OK_SELINTO, SPI_OK_TD_REGISTER, SPI_OK_UPDATE, SPI_OK_UPDATE_RETURNING, SPI_OK_UTILITY, SPI_OPT_NONATOMIC } from '../../include/executor/spi.ts';
import { _SPI_PLAN_MAGIC, _SPI_connection, _SPI_plan } from '../../include/executor/spi_priv.ts';
import { ExecCopySlotHeapTuple } from '../../include/executor/tuptable.inline.ts';
import { slist_mutable_iter } from '../../include/lib/ilist.ts';
import { slist_delete_current, slist_init, slist_push_head } from '../../include/lib/ilist.inline.ts';
import { CMD_DELETE, CMD_INSERT, CMD_MERGE, CMD_SELECT, CMD_UPDATE, CMD_UTILITY, T_CopyStmt, T_CreateTableAsStmt, T_TransactionStmt } from '../../include/nodes/nodes.ts';
import { PARAM_FLAG_CONST } from '../../include/nodes/params.ts';
import { CURSOR_OPT_NO_SCROLL, CURSOR_OPT_PARALLEL_OK, CURSOR_OPT_SCROLL, FETCH_BACKWARD, FETCH_FORWARD } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { RAW_PARSE_DEFAULT, RAW_PARSE_PLPGSQL_ASSIGN1, RAW_PARSE_PLPGSQL_ASSIGN2, RAW_PARSE_PLPGSQL_ASSIGN3, RAW_PARSE_PLPGSQL_EXPR } from '../../include/parser/parser.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { ItemPointerIsValid } from '../../include/storage/itemptr.inline.ts';
import { CMDTAG_SELECT, QueryCompletion } from '../../include/tcop/cmdtag.ts';
import { DestNone, DestSPI } from '../../include/tcop/dest.ts';
import { PROCESS_UTILITY_QUERY, PROCESS_UTILITY_QUERY_NONATOMIC } from '../../include/tcop/utility.ts';
import { CreateCommandName } from '../../include/tcop/utility.inline.ts';
import { ErrorContextCallback } from '../../include/utils/elog.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { ENR_NAMED_TUPLESTORE, EphemeralNamedRelationData } from '../../include/utils/queryenvironment.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocObjs, containerOf, copyNumbers, elemAt, newArray, newBytes, numbers, reallocArr, reallocOf, setPlain, sizeof, toInt16, typed } from '../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../runtime/datum.ts';
import { catchError, elog, ereport, tryEnd, tryStart } from '../../runtime/error.ts';
import { AllocSetContextCreateInternal, MemoryContextAlloc, pfree, repalloc } from '../../runtime/memory.ts';
import { pg_sprintf } from '../../runtime/printf.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { HeapTupleHeaderData } from '../../include/access/htup_details.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { SubTransactionId } from '../../include/c.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { TriggerData } from '../../include/commands/trigger.ts';
import type { QueryDesc } from '../../include/executor/execdesc.ts';
import type { SPIParseOpenOptions, SPIPrepareOptions } from '../../include/executor/spi.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ParamExternData, ParamListInfoData, ParserSetupHook } from '../../include/nodes/params.ts';
import type { CopyStmt, CreateTableAsStmt, FetchDirection, RawStmt } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { PlannedStmt } from '../../include/nodes/plannodes.ts';
import type { RawParseMode } from '../../include/parser/parser.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { DestReceiver } from '../../include/tcop/dest.ts';
import type { ProcessUtilityContext } from '../../include/tcop/utility.ts';
import type { ErrorData } from '../../include/utils/elog.ts';
import type { CachedPlan, CachedPlanSource } from '../../include/utils/plancache.ts';
import type { PortalData } from '../../include/utils/portal.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { ResourceOwnerData } from '../../include/utils/resowner.ts';
import type { SnapshotData } from '../../include/utils/snapshot.ts';

export class SPICallbackArg extends Struct {
  query: Ptr = null;
  mode: RawParseMode = 0;
  $copy(s: any): void { this.query = s.query; this.mode = s.mode; }
  $clear(): void { this.query = null; this.mode = 0; }
  static at(p: SPICallbackArg, i: number): SPICallbackArg { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["query", 0, "ptr", 0], ["mode", 8, "e32", 0]];
}

/** For error reports. */
const $c = 'spi.c';

// These global variables are part of the API for various SPI functions
// (a horrible API choice, but it's too late now).  To reduce the risk of
// interference between different SPI callers, we save and restore them
// when entering/exiting a SPI nesting level.
export let SPI_processed: bigint = 0n;
export function set_SPI_processed(v: bigint): bigint { return (SPI_processed = v); }

export let SPI_tuptable: SPITupleTable = null;
export function set_SPI_tuptable(v: SPITupleTable): SPITupleTable { return (SPI_tuptable = v); }

export let SPI_result: number = 0;
export function set_SPI_result(v: number): number { return (SPI_result = v); }

export let _SPI_stack: _SPI_connection = null;
export function set__SPI_stack(v: _SPI_connection): _SPI_connection { return (_SPI_stack = v); }

export let _SPI_current: _SPI_connection = null;
export function set__SPI_current(v: _SPI_connection): _SPI_connection { return (_SPI_current = v); }

export let _SPI_stack_depth: number = 0; // allocated size of _SPI_stack
export function set__SPI_stack_depth(v: number): number { return (_SPI_stack_depth = v); }

export let _SPI_connected: number = -1; // current stack index
export function set__SPI_connected(v: number): number { return (_SPI_connected = v); }

/** =================== interface functions =================== */
export function SPI_connect(): number {
  return SPI_connect_ext(0);
}

export function SPI_connect_ext(options: number): number {
  let newdepth: number = 0;
  // Enlarge stack if necessary
  if (_SPI_stack === null) {
    if (_SPI_connected !== -1 || _SPI_stack_depth !== 0) {
      throw elog(21, $c, 109, 'SPI_connect_ext')("SPI stack corrupted");
    }
    newdepth = 16;
    _SPI_stack = allocObjs(_SPI_connection, newdepth);
    _SPI_stack_depth = newdepth;
  } else {
    if (_SPI_stack_depth <= 0 || _SPI_stack_depth <= _SPI_connected) {
      throw elog(21, $c, 119, 'SPI_connect_ext')("SPI stack corrupted");
    }
    if (_SPI_stack_depth === _SPI_connected + 1) {
      newdepth = _SPI_stack_depth * 2;
      _SPI_stack = reallocOf(_SPI_stack, _SPI_connection, newdepth * _SPI_connection.$size);
      _SPI_stack_depth = newdepth;
    }
  }
  // Enter new stack level
  _SPI_connected++;
  _SPI_current = _SPI_connection.at(_SPI_stack, _SPI_connected);
  _SPI_current.processed = 0n;
  _SPI_current.tuptable = null;
  _SPI_current.execSubid = InvalidSubTransactionId;
  slist_init(_SPI_current.tuptables);
  _SPI_current.procCxt = null; // in case we fail to create 'em
  _SPI_current.execCxt = null;
  _SPI_current.connectSubid = GetCurrentSubTransactionId();
  _SPI_current.queryEnv = null;
  _SPI_current.atomic = options & SPI_OPT_NONATOMIC ? false : true;
  _SPI_current.internal_xact = false;
  _SPI_current.outer_processed = SPI_processed;
  _SPI_current.outer_tuptable = SPI_tuptable;
  _SPI_current.outer_result = SPI_result;
  // Create memory contexts for this procedure
  //
  // In atomic contexts (the normal case), we use TopTransactionContext,
  // otherwise PortalContext, so that it lives across transaction
  // boundaries.
  //
  // XXX It could be better to use PortalContext as the parent context in
  // all cases, but we may not be inside a portal (consider deferred-trigger
  // execution).  Perhaps CurTransactionContext could be an option?  For now
  // it doesn't matter because we clean up explicitly in AtEOSubXact_SPI();
  // but see also AtEOXact_SPI().
  _SPI_current.procCxt = AllocSetContextCreateInternal(_SPI_current.atomic ? TopTransactionContext : PortalContext, $("SPI Proc"), 0, 8192, 8388608);
  _SPI_current.execCxt = AllocSetContextCreateInternal(_SPI_current.atomic ? TopTransactionContext : _SPI_current.procCxt, $("SPI Exec"), 0, 8192, 8388608);
  // ... and switch to procedure's context
  _SPI_current.savedcxt = MemoryContextSwitchTo(_SPI_current.procCxt);
  // Reset API global variables so that current caller cannot accidentally
  // depend on state of an outer caller.
  SPI_processed = 0n;
  SPI_tuptable = null;
  SPI_result = 0;
  return SPI_OK_CONNECT;
}

export function SPI_finish(): number {
  let res: number = 0;
  res = _SPI_begin_call(false); // just check we're connected
  if (res < 0) {
    return res;
  }
  // Restore memory context as it was before procedure call
  MemoryContextSwitchTo(_SPI_current.savedcxt);
  // queryEnv will become invalid; drop portals that need it
  if (_SPI_current.queryEnv !== null) {
    DropQueryEnvPortals(_SPI_current.queryEnv);
  }
  // Release memory used in procedure call (including tuptables)
  MemoryContextDelete(_SPI_current.execCxt);
  _SPI_current.execCxt = null;
  MemoryContextDelete(_SPI_current.procCxt);
  _SPI_current.procCxt = null;
  // Restore outer API variables, especially SPI_tuptable which is probably
  // pointing at a just-deleted tuptable
  SPI_processed = _SPI_current.outer_processed;
  SPI_tuptable = _SPI_current.outer_tuptable;
  SPI_result = _SPI_current.outer_result;
  // Exit stack level
  _SPI_connected--;
  if (_SPI_connected < 0) {
    _SPI_current = null;
  } else {
    _SPI_current = _SPI_connection.at(_SPI_stack, _SPI_connected);
  }
  return SPI_OK_FINISH;
}

/**
 * SPI_start_transaction is a no-op, kept for backwards compatibility.
 * SPI callers are *always* inside a transaction.
 */
export function SPI_start_transaction(): void {

}

export function _SPI_commit(chain: boolean): void {
  const oldcontext: MemoryContextData = CurrentMemoryContext;
  // Complain if we are in a context that doesn't permit transaction
  // termination.  (Note: here and _SPI_rollback should be the only places
  // that throw ERRCODE_INVALID_TRANSACTION_TERMINATION, so that callers can
  // test for that with security that they know what happened.)
  if (_SPI_current.atomic) {
    throw ereport(21, $c, 244, '_SPI_commit')(errcode(1282), errmsg("invalid transaction termination"));
  }
  // This restriction is required by PLs implemented on top of SPI.  They
  // use subtransactions to establish exception blocks that are supposed to
  // be rolled back together if there is an error.  Terminating the
  // top-level transaction in such a block violates that idea.  A future PL
  // implementation might have different ideas about this, in which case
  // this restriction would have to be refined or the check possibly be
  // moved out of SPI into the PLs.  Note however that the code below relies
  // on not being within a subtransaction.
  if (IsSubTransaction()) {
    throw ereport(21, $c, 259, '_SPI_commit')(errcode(1282), errmsg("cannot commit while a subtransaction is active"));
  }
  const savetc = new SavedTransactionCharacteristics();
  if (chain) {
    SaveTransactionCharacteristics(savetc);
  }
  // Catch any error occurring during the COMMIT
  const $ctx1 = tryStart();
  try {
    {
      // Protect current SPI stack entry against deletion
      _SPI_current.internal_xact = true;
      // Hold any pinned portals that any PLs might be using.  We have to do
      // this before changing transaction state, since this will run
      // user-defined code that might throw an error.
      HoldPinnedPortals();
      // Release snapshots associated with portals
      ForgetPortalSnapshots();
      // Do the deed
      CommitTransactionCommand();
      // Immediately start a new transaction
      StartTransactionCommand();
      if (chain) {
        RestoreTransactionCharacteristics(savetc);
      }
      MemoryContextSwitchTo(oldcontext);
      _SPI_current.internal_xact = false;
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      let edata: ErrorData = null;
      // Save error info in caller's context
      MemoryContextSwitchTo(oldcontext);
      edata = CopyErrorData();
      FlushErrorState();
      // Abort the failed transaction.  If this fails too, we'll just
      // propagate the error out ... there's not that much we can do.
      AbortCurrentTransaction();
      // ... and start a new one
      StartTransactionCommand();
      if (chain) {
        RestoreTransactionCharacteristics(savetc);
      }
      MemoryContextSwitchTo(oldcontext);
      _SPI_current.internal_xact = false;
      // Now that we've cleaned up the transaction, re-throw the error
      ReThrowError(edata);
    }
  }
  tryEnd($ctx1);
}

export function SPI_commit(): void {
  _SPI_commit(false);
}

export function SPI_commit_and_chain(): void {
  _SPI_commit(true);
}

export function _SPI_rollback(chain: boolean): void {
  const oldcontext: MemoryContextData = CurrentMemoryContext;
  // see comments in _SPI_commit()
  if (_SPI_current.atomic) {
    throw ereport(21, $c, 344, '_SPI_rollback')(errcode(1282), errmsg("invalid transaction termination"));
  }
  // see comments in _SPI_commit()
  if (IsSubTransaction()) {
    throw ereport(21, $c, 350, '_SPI_rollback')(errcode(1282), errmsg("cannot roll back while a subtransaction is active"));
  }
  const savetc = new SavedTransactionCharacteristics();
  if (chain) {
    SaveTransactionCharacteristics(savetc);
  }
  // Catch any error occurring during the ROLLBACK
  const $ctx1 = tryStart();
  try {
    {
      // Protect current SPI stack entry against deletion
      _SPI_current.internal_xact = true;
      // Hold any pinned portals that any PLs might be using.  We have to do
      // this before changing transaction state, since this will run
      // user-defined code that might throw an error, and in any case
      // couldn't be run in an already-aborted transaction.
      HoldPinnedPortals();
      // Release snapshots associated with portals
      ForgetPortalSnapshots();
      // Do the deed
      AbortCurrentTransaction();
      // Immediately start a new transaction
      StartTransactionCommand();
      if (chain) {
        RestoreTransactionCharacteristics(savetc);
      }
      MemoryContextSwitchTo(oldcontext);
      _SPI_current.internal_xact = false;
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      let edata: ErrorData = null;
      // Save error info in caller's context
      MemoryContextSwitchTo(oldcontext);
      edata = CopyErrorData();
      FlushErrorState();
      // Try again to abort the failed transaction.  If this fails too,
      // we'll just propagate the error out ... there's not that much we can
      // do.
      AbortCurrentTransaction();
      // ... and start a new one
      StartTransactionCommand();
      if (chain) {
        RestoreTransactionCharacteristics(savetc);
      }
      MemoryContextSwitchTo(oldcontext);
      _SPI_current.internal_xact = false;
      // Now that we've cleaned up the transaction, re-throw the error
      ReThrowError(edata);
    }
  }
  tryEnd($ctx1);
}

export function SPI_rollback(): void {
  _SPI_rollback(false);
}

export function SPI_rollback_and_chain(): void {
  _SPI_rollback(true);
}

/** Clean up SPI state at transaction commit or abort. */
export function AtEOXact_SPI(isCommit: boolean): void {
  let found: boolean = false;
  // Pop stack entries, stopping if we find one marked internal_xact (that
  // one belongs to the caller of SPI_commit or SPI_rollback).
  while (_SPI_connected >= 0) {
    const connection: _SPI_connection = _SPI_connection.at(_SPI_stack, _SPI_connected);
    if (connection.internal_xact) {
      break;
    }
    found = true;
    // We need not release the procedure's memory contexts explicitly, as
    // they'll go away automatically when their parent context does; see
    // notes in SPI_connect_ext.
    // Restore outer global variables and pop the stack entry.  Unlike
    // SPI_finish(), we don't risk switching to memory contexts that might
    // be already gone.
    SPI_processed = connection.outer_processed;
    SPI_tuptable = connection.outer_tuptable;
    SPI_result = connection.outer_result;
    _SPI_connected--;
    if (_SPI_connected < 0) {
      _SPI_current = null;
    } else {
      _SPI_current = _SPI_connection.at(_SPI_stack, _SPI_connected);
    }
  }
  // We should only find entries to pop during an ABORT.
  if (found && isCommit) {
    ereport(19, $c, 474, 'AtEOXact_SPI')?.(errcode(64), errmsg("transaction left non-empty SPI stack"), errhint("Check for missing \"SPI_finish\" calls."));
  }
}

/**
 * Clean up SPI state at subtransaction commit or abort.
 *
 * During commit, there shouldn't be any unclosed entries remaining from
 * the current subtransaction; we emit a warning if any are found.
 */
export function AtEOSubXact_SPI(isCommit: boolean, mySubid: SubTransactionId): void {
  let found: boolean = false;
  while (_SPI_connected >= 0) {
    const connection: _SPI_connection = _SPI_connection.at(_SPI_stack, _SPI_connected);
    if (connection.connectSubid !== mySubid) {
      break;
    }
    // couldn't be any underneath it either
    if (connection.internal_xact) {
      break;
    }
    found = true;
    // Release procedure memory explicitly (see note in SPI_connect)
    if (connection.execCxt) {
      MemoryContextDelete(connection.execCxt);
      connection.execCxt = null;
    }
    if (connection.procCxt) {
      MemoryContextDelete(connection.procCxt);
      connection.procCxt = null;
    }
    // Restore outer global variables and pop the stack entry.  Unlike
    // SPI_finish(), we don't risk switching to memory contexts that might
    // be already gone.
    SPI_processed = connection.outer_processed;
    SPI_tuptable = connection.outer_tuptable;
    SPI_result = connection.outer_result;
    _SPI_connected--;
    if (_SPI_connected < 0) {
      _SPI_current = null;
    } else {
      _SPI_current = _SPI_connection.at(_SPI_stack, _SPI_connected);
    }
  }
  if (found && isCommit) {
    ereport(19, $c, 534, 'AtEOSubXact_SPI')?.(errcode(64), errmsg("subtransaction left non-empty SPI stack"), errhint("Check for missing \"SPI_finish\" calls."));
  }
  // If we are aborting a subtransaction and there is an open SPI context
  // surrounding the subxact, clean up to prevent memory leakage.
  if (_SPI_current !== null && !isCommit) {
    // Throw away executor state if current executor operation was started
    // within current subxact (essentially, force a _SPI_end_call(true)).
    if (_SPI_current.execSubid >= mySubid) {
      _SPI_current.execSubid = InvalidSubTransactionId;
      MemoryContextReset(_SPI_current.execCxt);
    }
    const siter = new slist_mutable_iter();
    // throw away any tuple tables created within current subxact
    for (siter.prev = _SPI_current.tuptables, siter.cur = siter.prev.next, siter.next = siter.cur ? siter.cur.next : null; siter.cur !== null; siter.prev = siter.cur, siter.cur = siter.next, siter.next = siter.next ? siter.next.next : null) {
      let tuptable: SPITupleTable = null;
      tuptable = containerOf(siter.cur, SPITupleTable, 40);
      if (tuptable.subid >= mySubid) {
        // If we used SPI_freetuptable() here, its internal search of
        // the tuptables list would make this operation O(N^2).
        // Instead, just free the tuptable manually.  This should
        // match what SPI_freetuptable() does.
        slist_delete_current(siter);
        if (tuptable === _SPI_current.tuptable) {
          _SPI_current.tuptable = null;
        }
        if (tuptable === SPI_tuptable) {
          SPI_tuptable = null;
        }
        MemoryContextDelete(tuptable.tuptabcxt);
      }
    }
  }
}

/** Are we executing inside a procedure (that is, a nonatomic SPI context)? */
export function SPI_inside_nonatomic_context(): boolean {
  if (_SPI_current === null) {
    return false; // not in any SPI context at all
  }
  // these tests must match _SPI_commit's opinion of what's atomic:
  if (_SPI_current.atomic) {
    return false; // it's atomic (ie function not procedure)
  }
  if (IsSubTransaction()) {
    return false; // if within subtransaction, it's atomic
  }
  return true;
}

/** Parse, plan, and execute a query string */
export function SPI_execute(src: Ptr, read_only: boolean, tcount: number): number {
  let res: number = 0;
  if (src === null || tcount < 0) {
    return SPI_ERROR_ARGUMENT;
  }
  res = _SPI_begin_call(true);
  if (res < 0) {
    return res;
  }
  const plan = new _SPI_plan();
  plan.magic = _SPI_PLAN_MAGIC;
  plan.parse_mode = RAW_PARSE_DEFAULT;
  plan.cursor_options = CURSOR_OPT_PARALLEL_OK;
  _SPI_prepare_oneshot_plan(src, plan);
  const options = new SPIExecuteOptions();
  options.read_only = read_only;
  options.tcount = BigInt.asUintN(64, BigInt(tcount));
  res = _SPI_execute_plan(plan, options, null, null, true);
  _SPI_end_call(true);
  return res;
}

/** Obsolete version of SPI_execute */
export function SPI_exec(src: Ptr, tcount: number): number {
  return SPI_execute(src, false, tcount);
}

/** Parse, plan, and execute a query string, with extensible options */
export function SPI_execute_extended(src: Ptr, options: SPIExecuteOptions): number {
  let res: number = 0;
  if (src === null || options === null) {
    return SPI_ERROR_ARGUMENT;
  }
  res = _SPI_begin_call(true);
  if (res < 0) {
    return res;
  }
  const plan = new _SPI_plan();
  plan.magic = _SPI_PLAN_MAGIC;
  plan.parse_mode = RAW_PARSE_DEFAULT;
  plan.cursor_options = CURSOR_OPT_PARALLEL_OK;
  if (options.params) {
    plan.parserSetup = options.params.parserSetup;
    plan.parserSetupArg = options.params.parserSetupArg;
  }
  _SPI_prepare_oneshot_plan(src, plan);
  res = _SPI_execute_plan(plan, options, null, null, true);
  _SPI_end_call(true);
  return res;
}

/** Execute a previously prepared plan */
export function SPI_execute_plan(plan: _SPI_plan, Values: Arr<Datum>, Nulls: Ptr, read_only: boolean, tcount: number): number {
  let res: number = 0;
  if (plan === null || plan.magic !== _SPI_PLAN_MAGIC || tcount < 0) {
    return SPI_ERROR_ARGUMENT;
  }
  if (plan.nargs > 0 && Values === null) {
    return SPI_ERROR_PARAM;
  }
  res = _SPI_begin_call(true);
  if (res < 0) {
    return res;
  }
  const options = new SPIExecuteOptions();
  options.params = _SPI_convert_params(plan.nargs, plan.argtypes, Values, Nulls);
  options.read_only = read_only;
  options.tcount = BigInt.asUintN(64, BigInt(tcount));
  res = _SPI_execute_plan(plan, options, null, null, true);
  _SPI_end_call(true);
  return res;
}

/** Obsolete version of SPI_execute_plan */
export function SPI_execp(plan: _SPI_plan, Values: Arr<Datum>, Nulls: Ptr, tcount: number): number {
  return SPI_execute_plan(plan, Values, Nulls, false, tcount);
}

/** Execute a previously prepared plan */
export function SPI_execute_plan_extended(plan: _SPI_plan, options: SPIExecuteOptions): number {
  let res: number = 0;
  if (plan === null || plan.magic !== _SPI_PLAN_MAGIC || options === null) {
    return SPI_ERROR_ARGUMENT;
  }
  res = _SPI_begin_call(true);
  if (res < 0) {
    return res;
  }
  res = _SPI_execute_plan(plan, options, null, null, true);
  _SPI_end_call(true);
  return res;
}

/** Execute a previously prepared plan */
export function SPI_execute_plan_with_paramlist(plan: _SPI_plan, params: ParamListInfoData, read_only: boolean, tcount: number): number {
  let res: number = 0;
  if (plan === null || plan.magic !== _SPI_PLAN_MAGIC || tcount < 0) {
    return SPI_ERROR_ARGUMENT;
  }
  res = _SPI_begin_call(true);
  if (res < 0) {
    return res;
  }
  const options = new SPIExecuteOptions();
  options.params = params;
  options.read_only = read_only;
  options.tcount = BigInt.asUintN(64, BigInt(tcount));
  res = _SPI_execute_plan(plan, options, null, null, true);
  _SPI_end_call(true);
  return res;
}

/**
 * SPI_execute_snapshot -- identical to SPI_execute_plan, except that we allow
 * the caller to specify exactly which snapshots to use, which will be
 * registered here.  Also, the caller may specify that AFTER triggers should be
 * queued as part of the outer query rather than being fired immediately at the
 * end of the command.
 *
 * This is currently not documented in spi.sgml because it is only intended
 * for use by RI triggers.
 *
 * Passing snapshot == InvalidSnapshot will select the normal behavior of
 * fetching a new snapshot for each query.
 */
export function SPI_execute_snapshot(plan: _SPI_plan, Values: Arr<Datum>, Nulls: Ptr, snapshot: SnapshotData, crosscheck_snapshot: SnapshotData, read_only: boolean, fire_triggers: boolean, tcount: number): number {
  let res: number = 0;
  if (plan === null || plan.magic !== _SPI_PLAN_MAGIC || tcount < 0) {
    return SPI_ERROR_ARGUMENT;
  }
  if (plan.nargs > 0 && Values === null) {
    return SPI_ERROR_PARAM;
  }
  res = _SPI_begin_call(true);
  if (res < 0) {
    return res;
  }
  const options = new SPIExecuteOptions();
  options.params = _SPI_convert_params(plan.nargs, plan.argtypes, Values, Nulls);
  options.read_only = read_only;
  options.tcount = BigInt.asUintN(64, BigInt(tcount));
  res = _SPI_execute_plan(plan, options, snapshot, crosscheck_snapshot, fire_triggers);
  _SPI_end_call(true);
  return res;
}

/**
 * SPI_execute_with_args -- plan and execute a query with supplied arguments
 *
 * This is functionally equivalent to SPI_prepare followed by
 * SPI_execute_plan.
 */
export function SPI_execute_with_args(src: Ptr, nargs: number, argtypes: Arr<Oid>, Values: Arr<Datum>, Nulls: Ptr, read_only: boolean, tcount: number): number {
  let res: number = 0;
  let paramLI: ParamListInfoData = null;
  if (src === null || nargs < 0 || tcount < 0) {
    return SPI_ERROR_ARGUMENT;
  }
  if (nargs > 0 && (argtypes === null || Values === null)) {
    return SPI_ERROR_PARAM;
  }
  res = _SPI_begin_call(true);
  if (res < 0) {
    return res;
  }
  const plan = new _SPI_plan();
  plan.magic = _SPI_PLAN_MAGIC;
  plan.parse_mode = RAW_PARSE_DEFAULT;
  plan.cursor_options = CURSOR_OPT_PARALLEL_OK;
  plan.nargs = nargs;
  plan.argtypes = argtypes;
  plan.parserSetup = null;
  plan.parserSetupArg = null;
  paramLI = _SPI_convert_params(nargs, argtypes, Values, Nulls);
  _SPI_prepare_oneshot_plan(src, plan);
  const options = new SPIExecuteOptions();
  options.params = paramLI;
  options.read_only = read_only;
  options.tcount = BigInt.asUintN(64, BigInt(tcount));
  res = _SPI_execute_plan(plan, options, null, null, true);
  _SPI_end_call(true);
  return res;
}

export function SPI_prepare(src: Ptr, nargs: number, argtypes: Arr<Oid>): _SPI_plan {
  return SPI_prepare_cursor(src, nargs, argtypes, 0);
}

export function SPI_prepare_cursor(src: Ptr, nargs: number, argtypes: Arr<Oid>, cursorOptions: number): _SPI_plan {
  let result: _SPI_plan = null;
  if (src === null || nargs < 0 || nargs > 0 && argtypes === null) {
    SPI_result = SPI_ERROR_ARGUMENT;
    return null;
  }
  SPI_result = _SPI_begin_call(true);
  if (SPI_result < 0) {
    return null;
  }
  const plan = new _SPI_plan();
  plan.magic = _SPI_PLAN_MAGIC;
  plan.parse_mode = RAW_PARSE_DEFAULT;
  plan.cursor_options = cursorOptions;
  plan.nargs = nargs;
  plan.argtypes = argtypes;
  plan.parserSetup = null;
  plan.parserSetupArg = null;
  _SPI_prepare_plan(src, plan);
  // copy plan to procedure context
  result = _SPI_make_plan_non_temp(plan);
  _SPI_end_call(true);
  return result;
}

export function SPI_prepare_extended(src: Ptr, options: SPIPrepareOptions): _SPI_plan {
  let result: _SPI_plan = null;
  if (src === null || options === null) {
    SPI_result = SPI_ERROR_ARGUMENT;
    return null;
  }
  SPI_result = _SPI_begin_call(true);
  if (SPI_result < 0) {
    return null;
  }
  const plan = new _SPI_plan();
  plan.magic = _SPI_PLAN_MAGIC;
  plan.parse_mode = options.parseMode;
  plan.cursor_options = options.cursorOptions;
  plan.nargs = 0;
  plan.argtypes = null;
  plan.parserSetup = options.parserSetup;
  plan.parserSetupArg = options.parserSetupArg;
  _SPI_prepare_plan(src, plan);
  // copy plan to procedure context
  result = _SPI_make_plan_non_temp(plan);
  _SPI_end_call(true);
  return result;
}

export function SPI_prepare_params(src: Ptr, parserSetup: ParserSetupHook, parserSetupArg: any, cursorOptions: number): _SPI_plan {
  let result: _SPI_plan = null;
  if (src === null) {
    SPI_result = SPI_ERROR_ARGUMENT;
    return null;
  }
  SPI_result = _SPI_begin_call(true);
  if (SPI_result < 0) {
    return null;
  }
  const plan = new _SPI_plan();
  plan.magic = _SPI_PLAN_MAGIC;
  plan.parse_mode = RAW_PARSE_DEFAULT;
  plan.cursor_options = cursorOptions;
  plan.nargs = 0;
  plan.argtypes = null;
  plan.parserSetup = parserSetup;
  plan.parserSetupArg = parserSetupArg;
  _SPI_prepare_plan(src, plan);
  // copy plan to procedure context
  result = _SPI_make_plan_non_temp(plan);
  _SPI_end_call(true);
  return result;
}

export function SPI_keepplan(plan: _SPI_plan): number {
  let lc: ListCell = null;
  if (plan === null || plan.magic !== _SPI_PLAN_MAGIC || plan.saved || plan.oneshot) {
    return SPI_ERROR_ARGUMENT;
  }
  // Mark it saved, reparent it under CacheMemoryContext, and mark all the
  // component CachedPlanSources as saved.  This sequence cannot fail
  // partway through, so there's no risk of long-term memory leakage.
  plan.saved = true;
  MemoryContextSetParent(plan.plancxt, CacheMemoryContext);
  for (let lc__state = { l: plan.plancache_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const plansource: CachedPlanSource = lc.ptr_value;
    SaveCachedPlan(plansource);
  }
  return 0;
}

export function SPI_saveplan(plan: _SPI_plan): _SPI_plan {
  let newplan: _SPI_plan = null;
  if (plan === null || plan.magic !== _SPI_PLAN_MAGIC) {
    SPI_result = SPI_ERROR_ARGUMENT;
    return null;
  }
  SPI_result = _SPI_begin_call(false); // don't change context
  if (SPI_result < 0) {
    return null;
  }
  newplan = _SPI_save_plan(plan);
  SPI_result = _SPI_end_call(false);
  return newplan;
}

export function SPI_freeplan(plan: _SPI_plan): number {
  let lc: ListCell = null;
  if (plan === null || plan.magic !== _SPI_PLAN_MAGIC) {
    return SPI_ERROR_ARGUMENT;
  }
  // Release the plancache entries
  for (let lc__state = { l: plan.plancache_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const plansource: CachedPlanSource = lc.ptr_value;
    DropCachedPlan(plansource);
  }
  // Now get rid of the _SPI_plan and subsidiary data in its plancxt
  MemoryContextDelete(plan.plancxt);
  return 0;
}

export function SPI_copytuple(tuple: HeapTupleData): HeapTupleData {
  let oldcxt: MemoryContextData = null;
  let ctuple: HeapTupleData = null;
  if (tuple === null) {
    SPI_result = SPI_ERROR_ARGUMENT;
    return null;
  }
  if (_SPI_current === null) {
    SPI_result = SPI_ERROR_UNCONNECTED;
    return null;
  }
  oldcxt = MemoryContextSwitchTo(_SPI_current.savedcxt);
  ctuple = heap_copytuple(tuple);
  MemoryContextSwitchTo(oldcxt);
  return ctuple;
}

export function SPI_returntuple(tuple: HeapTupleData, tupdesc: TupleDescData): HeapTupleHeaderData {
  let oldcxt: MemoryContextData = null;
  let dtup: HeapTupleHeaderData = null;
  if (tuple === null || tupdesc === null) {
    SPI_result = SPI_ERROR_ARGUMENT;
    return null;
  }
  if (_SPI_current === null) {
    SPI_result = SPI_ERROR_UNCONNECTED;
    return null;
  }
  // For RECORD results, make sure a typmod has been assigned
  if (tupdesc.tdtypeid === RECORDOID && tupdesc.tdtypmod < 0) {
    assign_record_type_typmod(tupdesc);
  }
  oldcxt = MemoryContextSwitchTo(_SPI_current.savedcxt);
  // NB: This could "launder" an "outdated" input tuple, stamping it with
  // the current version of the tupledesc used here. But we can't really do
  // a good job protecting against that here, because we don't have the
  // "original" tupledesc to check against. Existing callers all seem fine.
  dtup = DatumGetHeapTupleHeader(heap_copy_tuple_as_datum(tuple, tupdesc));
  MemoryContextSwitchTo(oldcxt);
  return dtup;
}

export function SPI_modifytuple(rel: RelationData, tuple: HeapTupleData, natts: number, attnum: Arr<number>, Values: Arr<Datum>, Nulls: Ptr): HeapTupleData {
  let oldcxt: MemoryContextData = null;
  let mtuple: HeapTupleData = null;
  let numberOfAttributes: number = 0;
  let v: Arr<Datum> = null;
  let n: Arr<boolean> = null;
  let i: number = 0;
  if (rel === null || tuple === null || natts < 0 || attnum === null || Values === null) {
    SPI_result = SPI_ERROR_ARGUMENT;
    return null;
  }
  if (_SPI_current === null) {
    SPI_result = SPI_ERROR_UNCONNECTED;
    return null;
  }
  oldcxt = MemoryContextSwitchTo(_SPI_current.savedcxt);
  SPI_result = 0;
  numberOfAttributes = rel.rd_att.natts;
  v = newArray<Datum>(numberOfAttributes, 0);
  n = newArray(numberOfAttributes, false);
  // fetch old values and nulls
  heap_deform_tuple(tuple, rel.rd_att, v, n);
  // replace values and nulls
  for (i = 0; i < natts; i++) {
    if (attnum[i] <= 0 || attnum[i] > numberOfAttributes) {
      break;
    }
    v[attnum[i] - 1] = Values[i];
    n[attnum[i] - 1] = Nulls !== null && Nulls.$m.i8[Nulls.$o + i] === 110 /* 'n' */;
  }
  if (i === natts) {
    // no errors in *attnum
    mtuple = heap_form_tuple(rel.rd_att, v, n);
    // Copy the identification info of the old tuple: t_self, and OID (if
    // any). If the source is not a versioned tuple and has a valid
    // t_ctid, also copy t_ctid, which makes mtuple an unversioned datum.
    //
    // This is not optimal behavior, but this function is effectively
    // unused (there seem to be no out-of-core extensions using it when
    // building against a recent PG and there's no in-core user), so it
    // doesn't seem worth doing more.
    if (!HeapTupleHeaderIsVersionedDatum(tuple.t_data) && ItemPointerIsValid(tuple.t_data.t_ctid)) {
      setPlain(mtuple.t_data.t_ctid, tuple.t_data.t_ctid, 6);
    }
    setPlain(mtuple.t_self, tuple.t_self, 6);
    mtuple.t_tableOid = tuple.t_tableOid;
  } else {
    mtuple = null;
    SPI_result = SPI_ERROR_NOATTRIBUTE;
  }
  pfree(v);
  pfree(typed(n, "bool"));
  MemoryContextSwitchTo(oldcxt);
  return mtuple;
}

export function SPI_fnumber(tupdesc: TupleDescData, fname: Ptr): number {
  let res: number = 0;
  let sysatt: FormData_pg_attribute = null;
  for (res = 0; res < tupdesc.natts; res++) {
    const attr: FormData_pg_attribute = TupleDescAttr(tupdesc, res);
    if (namestrcmp(attr.attname, fname) === 0 && !attr.attisdropped) {
      return res + 1;
    }
  }
  sysatt = SystemAttributeByName(fname);
  if (sysatt !== null) {
    return sysatt.attnum;
  }
  // SPI_ERROR_NOATTRIBUTE is different from all sys column numbers
  return SPI_ERROR_NOATTRIBUTE;
}

export function SPI_fname(tupdesc: TupleDescData, fnumber: number): Ptr {
  let att: FormData_pg_attribute = null;
  SPI_result = 0;
  if (fnumber > tupdesc.natts || fnumber === 0 || fnumber <= FirstLowInvalidHeapAttributeNumber) {
    SPI_result = SPI_ERROR_NOATTRIBUTE;
    return null;
  }
  if (fnumber > 0) {
    att = TupleDescAttr(tupdesc, fnumber - 1);
  } else {
    att = SystemAttributeDefinition(toInt16(fnumber));
  }
  return pstrdup(att.attname.data);
}

export function SPI_getvalue(tuple: HeapTupleData, tupdesc: TupleDescData, fnumber: number): Ptr {
  let val: Datum = 0;
  const isnull = [false];
  let typoid: Oid = 0;
  const foutoid = [0];
  const typisvarlena = [false];
  SPI_result = 0;
  if (fnumber > tupdesc.natts || fnumber === 0 || fnumber <= FirstLowInvalidHeapAttributeNumber) {
    SPI_result = SPI_ERROR_NOATTRIBUTE;
    return null;
  }
  val = heap_getattr(tuple, fnumber, tupdesc, isnull);
  if (isnull[0]) {
    return null;
  }
  if (fnumber > 0) {
    typoid = TupleDescAttr(tupdesc, fnumber - 1).atttypid;
  } else {
    typoid = SystemAttributeDefinition(toInt16(fnumber)).atttypid;
  }
  getTypeOutputInfo(typoid, foutoid, typisvarlena);
  return OidOutputFunctionCall(foutoid[0], val);
}

export function SPI_getbinval(tuple: HeapTupleData, tupdesc: TupleDescData, fnumber: number, isnull: Arr<boolean>): Datum {
  SPI_result = 0;
  if (fnumber > tupdesc.natts || fnumber === 0 || fnumber <= FirstLowInvalidHeapAttributeNumber) {
    SPI_result = SPI_ERROR_NOATTRIBUTE;
    isnull[0] = true;
    return 0;
  }
  return heap_getattr(tuple, fnumber, tupdesc, isnull);
}

export function SPI_gettype(tupdesc: TupleDescData, fnumber: number): Ptr {
  let typoid: Oid = 0;
  let typeTuple: HeapTupleData = null;
  let result: Ptr = null;
  SPI_result = 0;
  if (fnumber > tupdesc.natts || fnumber === 0 || fnumber <= FirstLowInvalidHeapAttributeNumber) {
    SPI_result = SPI_ERROR_NOATTRIBUTE;
    return null;
  }
  if (fnumber > 0) {
    typoid = TupleDescAttr(tupdesc, fnumber - 1).atttypid;
  } else {
    typoid = SystemAttributeDefinition(toInt16(fnumber)).atttypid;
  }
  typeTuple = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typoid));
  if (typeTuple === null) {
    SPI_result = SPI_ERROR_TYPUNKNOWN;
    return null;
  }
  result = pstrdup(FormData_pg_type.of(GETSTRUCT(typeTuple)).typname.data);
  ReleaseSysCache(typeTuple);
  return result;
}

/**
 * Get the data type OID for a column.
 *
 * There's nothing similar for typmod and typcollation.  The rare consumers
 * thereof should inspect the TupleDesc directly.
 */
export function SPI_gettypeid(tupdesc: TupleDescData, fnumber: number): Oid {
  SPI_result = 0;
  if (fnumber > tupdesc.natts || fnumber === 0 || fnumber <= FirstLowInvalidHeapAttributeNumber) {
    SPI_result = SPI_ERROR_NOATTRIBUTE;
    return InvalidOid;
  }
  if (fnumber > 0) {
    return TupleDescAttr(tupdesc, fnumber - 1).atttypid;
  } else {
    return SystemAttributeDefinition(toInt16(fnumber)).atttypid;
  }
}

export function SPI_getrelname(rel: RelationData): Ptr {
  return pstrdup(rel.rd_rel.relname.data);
}

export function SPI_getnspname(rel: RelationData): Ptr {
  return get_namespace_name(rel.rd_rel.relnamespace);
}

export function SPI_palloc(size: number): any {
  if (_SPI_current === null) {
    throw elog(21, $c, 1361, 'SPI_palloc')("SPI_palloc called while not connected to SPI");
  }
  return MemoryContextAlloc(_SPI_current.savedcxt, size);
}

export function SPI_repalloc(pointer: any, size: number): any {
  // No longer need to worry which context chunk was in...
  return repalloc(pointer, size);
}

export function SPI_pfree(pointer: any): void {
  // No longer need to worry which context chunk was in...
  pfree(pointer);
}

export function SPI_datumTransfer(value: Datum, typByVal: boolean, typLen: number): Datum {
  let oldcxt: MemoryContextData = null;
  let result: Datum = 0;
  if (_SPI_current === null) {
    throw elog(21, $c, 1387, 'SPI_datumTransfer')("SPI_datumTransfer called while not connected to SPI");
  }
  oldcxt = MemoryContextSwitchTo(_SPI_current.savedcxt);
  result = datumTransfer(value, typByVal, typLen);
  MemoryContextSwitchTo(oldcxt);
  return result;
}

export function SPI_freetuple(tuple: HeapTupleData): void {
  // No longer need to worry which context tuple was in...
  heap_freetuple(tuple);
}

export function SPI_freetuptable(tuptable: SPITupleTable): void {
  let found: boolean = false;
  // ignore call if NULL pointer
  if (tuptable === null) {
    return;
  }
  // Search only the topmost SPI context for a matching tuple table.
  if (_SPI_current !== null) {
    const siter = new slist_mutable_iter();
    // find tuptable in active list, then remove it
    for (siter.prev = _SPI_current.tuptables, siter.cur = siter.prev.next, siter.next = siter.cur ? siter.cur.next : null; siter.cur !== null; siter.prev = siter.cur, siter.cur = siter.next, siter.next = siter.next ? siter.next.next : null) {
      let tt: SPITupleTable = null;
      tt = containerOf(siter.cur, SPITupleTable, 40);
      if (tt === tuptable) {
        slist_delete_current(siter);
        found = true;
        break;
      }
    }
  }
  // Refuse the deletion if we didn't find it in the topmost SPI context.
  // This is primarily a guard against double deletion, but might prevent
  // other errors as well.  Since the worst consequence of not deleting a
  // tuptable would be a transient memory leak, this is just a WARNING.
  if (!found) {
    elog(19, $c, 1444, 'SPI_freetuptable')?.("attempt to delete invalid SPITupleTable %p", tuptable);
    return;
  }
  // for safety, reset global variables that might point at tuptable
  if (tuptable === _SPI_current.tuptable) {
    _SPI_current.tuptable = null;
  }
  if (tuptable === SPI_tuptable) {
    SPI_tuptable = null;
  }
  // release all memory belonging to tuptable
  MemoryContextDelete(tuptable.tuptabcxt);
}

/**
 * SPI_cursor_open()
 *
 * Open a prepared SPI plan as a portal
 */
export function SPI_cursor_open(name: Ptr, plan: _SPI_plan, Values: Arr<Datum>, Nulls: Ptr, read_only: boolean): PortalData {
  let portal: PortalData = null;
  let paramLI: ParamListInfoData = null;
  // build transient ParamListInfo in caller's context
  paramLI = _SPI_convert_params(plan.nargs, plan.argtypes, Values, Nulls);
  portal = SPI_cursor_open_internal(name, plan, paramLI, read_only);
  // done with the transient ParamListInfo
  if (paramLI) {
    pfree(paramLI);
  }
  return portal;
}

/**
 * SPI_cursor_open_with_args()
 *
 * Parse and plan a query and open it as a portal.
 */
export function SPI_cursor_open_with_args(name: Ptr, src: Ptr, nargs: number, argtypes: Arr<Oid>, Values: Arr<Datum>, Nulls: Ptr, read_only: boolean, cursorOptions: number): PortalData {
  let result: PortalData = null;
  let paramLI: ParamListInfoData = null;
  if (src === null || nargs < 0) {
    throw elog(21, $c, 1503, 'SPI_cursor_open_with_args')("SPI_cursor_open_with_args called with invalid arguments");
  }
  if (nargs > 0 && (argtypes === null || Values === null)) {
    throw elog(21, $c, 1506, 'SPI_cursor_open_with_args')("SPI_cursor_open_with_args called with missing parameters");
  }
  SPI_result = _SPI_begin_call(true);
  if (SPI_result < 0) {
    throw elog(21, $c, 1510, 'SPI_cursor_open_with_args')("SPI_cursor_open_with_args called while not connected");
  }
  const plan = new _SPI_plan();
  plan.magic = _SPI_PLAN_MAGIC;
  plan.parse_mode = RAW_PARSE_DEFAULT;
  plan.cursor_options = cursorOptions;
  plan.nargs = nargs;
  plan.argtypes = argtypes;
  plan.parserSetup = null;
  plan.parserSetupArg = null;
  // build transient ParamListInfo in executor context
  paramLI = _SPI_convert_params(nargs, argtypes, Values, Nulls);
  _SPI_prepare_plan(src, plan);
  // We needn't copy the plan; SPI_cursor_open_internal will do so
  result = SPI_cursor_open_internal(name, plan, paramLI, read_only);
  // And clean up
  _SPI_end_call(true);
  return result;
}

/**
 * SPI_cursor_open_with_paramlist()
 *
 * Same as SPI_cursor_open except that parameters (if any) are passed
 * as a ParamListInfo, which supports dynamic parameter set determination
 */
export function SPI_cursor_open_with_paramlist(name: Ptr, plan: _SPI_plan, params: ParamListInfoData, read_only: boolean): PortalData {
  return SPI_cursor_open_internal(name, plan, params, read_only);
}

/** Parse a query and open it as a cursor */
export function SPI_cursor_parse_open(name: Ptr, src: Ptr, options: SPIParseOpenOptions): PortalData {
  let result: PortalData = null;
  if (src === null || options === null) {
    throw elog(21, $c, 1561, 'SPI_cursor_parse_open')("SPI_cursor_parse_open called with invalid arguments");
  }
  SPI_result = _SPI_begin_call(true);
  if (SPI_result < 0) {
    throw elog(21, $c, 1565, 'SPI_cursor_parse_open')("SPI_cursor_parse_open called while not connected");
  }
  const plan = new _SPI_plan();
  plan.magic = _SPI_PLAN_MAGIC;
  plan.parse_mode = RAW_PARSE_DEFAULT;
  plan.cursor_options = options.cursorOptions;
  if (options.params) {
    plan.parserSetup = options.params.parserSetup;
    plan.parserSetupArg = options.params.parserSetupArg;
  }
  _SPI_prepare_plan(src, plan);
  // We needn't copy the plan; SPI_cursor_open_internal will do so
  result = SPI_cursor_open_internal(name, plan, options.params, options.read_only);
  // And clean up
  _SPI_end_call(true);
  return result;
}

/**
 * SPI_cursor_open_internal()
 *
 * Common code for SPI_cursor_open variants
 */
export function SPI_cursor_open_internal(name: Ptr, plan: _SPI_plan, paramLI: ParamListInfoData, read_only: boolean): PortalData {
  let plansource: CachedPlanSource = null;
  let cplan: CachedPlan = null;
  let stmt_list: List = null;
  let query_string: Ptr = null;
  let snapshot: SnapshotData = null;
  let oldcontext: MemoryContextData = null;
  let portal: PortalData = null;
  // Check that the plan is something the Portal code will special-case as
  // returning one tupleset.
  if (!SPI_is_cursor_plan(plan)) {
    // try to give a good error message
    let cmdtag: Ptr = null;
    if (list_length(plan.plancache_list) !== 1) {
      throw ereport(21, $c, 1620, 'SPI_cursor_open_internal')(errcode(17170564), errmsg("cannot open multi-query plan as cursor"));
    }
    plansource = list_nth_cell(plan.plancache_list, 0).ptr_value;
    // A SELECT that fails SPI_is_cursor_plan() must be SELECT INTO
    if (plansource.commandTag === CMDTAG_SELECT) {
      cmdtag = $("SELECT INTO");
    } else {
      cmdtag = GetCommandTagName(plansource.commandTag);
    }
    throw ereport(21, $c, 1629, 'SPI_cursor_open_internal')(errcode(17170564), errmsg("cannot open %s query as cursor", cmdtag));
    // translator: %s is name of a SQL command, eg INSERT
  }
  plansource = list_nth_cell(plan.plancache_list, 0).ptr_value;
  // Push the SPI stack
  if (_SPI_begin_call(true) < 0) {
    throw elog(21, $c, 1640, 'SPI_cursor_open_internal')("SPI_cursor_open called while not connected");
  }
  // Reset SPI result (note we deliberately don't touch lastoid)
  SPI_processed = 0n;
  SPI_tuptable = null;
  _SPI_current.processed = 0n;
  _SPI_current.tuptable = null;
  // Create the portal
  if (name === null || name.$m.i8[name.$o] === 0 /* \x0 */) {
    // Use a random nonconflicting name
    portal = CreateNewPortal();
  } else {
    // In this path, error if portal of same name already exists
    portal = CreatePortal(name, false, false);
  }
  // Copy the plan's query string into the portal
  query_string = MemoryContextStrdup(portal.portalContext, plansource.query_string);
  const spicallbackarg = new SPICallbackArg();
  // Setup error traceback support for ereport(), in case GetCachedPlan
  // throws an error.
  spicallbackarg.query = plansource.query_string;
  spicallbackarg.mode = plan.parse_mode;
  const spierrcontext = new ErrorContextCallback();
  spierrcontext.callback = _SPI_error_callback;
  spierrcontext.arg = spicallbackarg;
  spierrcontext.previous = error_context_stack;
  set_error_context_stack(spierrcontext);
  // Note: for a saved plan, we mustn't have any failure occur between
  // GetCachedPlan and PortalDefineQuery; that would result in leaking our
  // plancache refcount.
  // Replan if needed, and increment plan refcount for portal
  cplan = GetCachedPlan(plansource, paramLI, null, _SPI_current.queryEnv);
  stmt_list = cplan.stmt_list;
  if (!plan.saved) {
    // We don't want the portal to depend on an unsaved CachedPlanSource,
    // so must copy the plan into the portal's context.  An error here
    // will result in leaking our refcount on the plan, but it doesn't
    // matter because the plan is unsaved and hence transient anyway.
    oldcontext = MemoryContextSwitchTo(portal.portalContext);
    stmt_list = copyObjectImpl(stmt_list);
    MemoryContextSwitchTo(oldcontext);
    ReleaseCachedPlan(cplan, null);
    cplan = null; // portal shouldn't depend on cplan
  }
  // Set up the portal.
  PortalDefineQuery(portal, null, query_string, plansource.commandTag, stmt_list, cplan);
  // no statement name
  // Set up options for portal.  Default SCROLL type is chosen the same way
  // as PerformCursorOpen does it.
  portal.cursorOptions = plan.cursor_options;
  if ((portal.cursorOptions & (CURSOR_OPT_SCROLL | CURSOR_OPT_NO_SCROLL)) === 0) {
    if (list_length(stmt_list) === 1 && list_nth_cell(stmt_list, 0).ptr_value.commandType !== CMD_UTILITY && list_nth_cell(stmt_list, 0).ptr_value.rowMarks === null && ExecSupportsBackwardScan(list_nth_cell(stmt_list, 0).ptr_value.planTree)) {
      portal.cursorOptions |= CURSOR_OPT_SCROLL;
    } else {
      portal.cursorOptions |= CURSOR_OPT_NO_SCROLL;
    }
  }
  // Disallow SCROLL with SELECT FOR UPDATE.  This is not redundant with the
  // check in transformDeclareCursorStmt because the cursor options might
  // not have come through there.
  if (portal.cursorOptions & CURSOR_OPT_SCROLL) {
    if (list_length(stmt_list) === 1 && list_nth_cell(stmt_list, 0).ptr_value.commandType !== CMD_UTILITY && list_nth_cell(stmt_list, 0).ptr_value.rowMarks !== null) {
      throw ereport(21, $c, 1736, 'SPI_cursor_open_internal')(errcode(1088), errmsg("DECLARE SCROLL CURSOR ... FOR UPDATE/SHARE is not supported"), errdetail("Scrollable cursors must be READ ONLY."));
    }
  }
  // Make current query environment available to portal at execution time.
  portal.queryEnv = _SPI_current.queryEnv;
  // If told to be read-only, we'd better check for read-only queries. This
  // can't be done earlier because we need to look at the finished, planned
  // queries.  (In particular, we don't want to do it between GetCachedPlan
  // and PortalDefineQuery, because throwing an error between those steps
  // would result in leaking our plancache refcount.)
  if (read_only) {
    let lc: ListCell = null;
    for (let lc__state = { l: stmt_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const pstmt: PlannedStmt = lc.ptr_value;
      if (!CommandIsReadOnly(pstmt)) {
        throw ereport(21, $c, 1761, 'SPI_cursor_open_internal')(errcode(1088), errmsg("%s is not allowed in a non-volatile function", CreateCommandName(pstmt as any as Node)));
      }
      // translator: %s is a SQL statement name
    }
  }
  // Set up the snapshot to use.
  if (read_only) {
    snapshot = GetActiveSnapshot();
  } else {
    CommandCounterIncrement();
    snapshot = GetTransactionSnapshot();
  }
  // If the plan has parameters, copy them into the portal.  Note that this
  // must be done after revalidating the plan, because in dynamic parameter
  // cases the set of parameters could have changed during re-parsing.
  if (paramLI) {
    oldcontext = MemoryContextSwitchTo(portal.portalContext);
    paramLI = copyParamList(paramLI);
    MemoryContextSwitchTo(oldcontext);
  }
  // Start portal execution.
  PortalStart(portal, paramLI, 0, snapshot);
  // Pop the error context stack
  set_error_context_stack(spierrcontext.previous);
  // Pop the SPI stack
  _SPI_end_call(true);
  // Return the created portal
  return portal;
}

/**
 * SPI_cursor_find()
 *
 * Find the portal of an existing open cursor
 */
export function SPI_cursor_find(name: Ptr): PortalData {
  return GetPortalByName(name);
}

/**
 * SPI_cursor_fetch()
 *
 * Fetch rows in a cursor
 */
export function SPI_cursor_fetch(portal: PortalData, forward: boolean, count: number): void {
  _SPI_cursor_operation(portal, (forward ? FETCH_FORWARD : FETCH_BACKWARD) >>> 0, count, CreateDestReceiver(DestSPI));
  // we know that the DestSPI receiver doesn't need a destroy call
}

/**
 * SPI_cursor_move()
 *
 * Move in a cursor
 */
export function SPI_cursor_move(portal: PortalData, forward: boolean, count: number): void {
  _SPI_cursor_operation(portal, (forward ? FETCH_FORWARD : FETCH_BACKWARD) >>> 0, count, None_Receiver);
}

/**
 * SPI_scroll_cursor_fetch()
 *
 * Fetch rows in a scrollable cursor
 */
export function SPI_scroll_cursor_fetch(portal: PortalData, direction: FetchDirection, count: number): void {
  _SPI_cursor_operation(portal, direction, count, CreateDestReceiver(DestSPI));
  // we know that the DestSPI receiver doesn't need a destroy call
}

/**
 * SPI_scroll_cursor_move()
 *
 * Move in a scrollable cursor
 */
export function SPI_scroll_cursor_move(portal: PortalData, direction: FetchDirection, count: number): void {
  _SPI_cursor_operation(portal, direction, count, None_Receiver);
}

/**
 * SPI_cursor_close()
 *
 * Close a cursor
 */
export function SPI_cursor_close(portal: PortalData): void {
  if (portal === null) {
    throw elog(21, $c, 1885, 'SPI_cursor_close')("invalid portal in SPI cursor operation");
  }
  PortalDrop(portal, false);
}

/**
 * Returns the Oid representing the type id for argument at argIndex. First
 * parameter is at index zero.
 */
export function SPI_getargtypeid(plan: _SPI_plan, argIndex: number): Oid {
  if (plan === null || plan.magic !== _SPI_PLAN_MAGIC || argIndex < 0 || argIndex >= plan.nargs) {
    SPI_result = SPI_ERROR_ARGUMENT;
    return InvalidOid;
  }
  return plan.argtypes[argIndex];
}

/** Returns the number of arguments for the prepared plan. */
export function SPI_getargcount(plan: _SPI_plan): number {
  if (plan === null || plan.magic !== _SPI_PLAN_MAGIC) {
    SPI_result = SPI_ERROR_ARGUMENT;
    return -1;
  }
  return plan.nargs;
}

/**
 * Returns true if the plan contains exactly one command
 * and that command returns tuples to the caller (eg, SELECT or
 * INSERT ... RETURNING, but not SELECT ... INTO). In essence,
 * the result indicates if the command can be used with SPI_cursor_open
 *
 * Parameters
 *   plan: A plan previously prepared using SPI_prepare
 */
export function SPI_is_cursor_plan(plan: _SPI_plan): boolean {
  let plansource: CachedPlanSource = null;
  if (plan === null || plan.magic !== _SPI_PLAN_MAGIC) {
    SPI_result = SPI_ERROR_ARGUMENT;
    return false;
  }
  if (list_length(plan.plancache_list) !== 1) {
    SPI_result = 0;
    return false; // not exactly 1 pre-rewrite command
  }
  plansource = list_nth_cell(plan.plancache_list, 0).ptr_value;
  // We used to force revalidation of the cached plan here, but that seems
  // unnecessary: invalidation could mean a change in the rowtype of the
  // tuples returned by a plan, but not whether it returns tuples at all.
  SPI_result = 0;
  // Does it return tuples?
  if (plansource.resultDesc) {
    return true;
  }
  return false;
}

/**
 * SPI_plan_is_valid --- test whether a SPI plan is currently valid
 * (that is, not marked as being in need of revalidation).
 *
 * See notes for CachedPlanIsValid before using this.
 */
export function SPI_plan_is_valid(plan: _SPI_plan): boolean {
  let lc: ListCell = null;
  for (let lc__state = { l: plan.plancache_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const plansource: CachedPlanSource = lc.ptr_value;
    if (!CachedPlanIsValid(plansource)) {
      return false;
    }
  }
  return true;
}

/**
 * SPI_result_code_string --- convert any SPI return code to a string
 *
 * This is often useful in error messages.  Most callers will probably
 * only pass negative (error-case) codes, but for generality we recognize
 * the success codes too.
 */
let SPI_result_code_string$buf: Ptr = newBytes(64);

export function SPI_result_code_string(code: number): Ptr {
  switch (code) {
    case SPI_ERROR_CONNECT:
      return $("SPI_ERROR_CONNECT");
    case SPI_ERROR_COPY:
      return $("SPI_ERROR_COPY");
    case SPI_ERROR_OPUNKNOWN:
      return $("SPI_ERROR_OPUNKNOWN");
    case SPI_ERROR_UNCONNECTED:
      return $("SPI_ERROR_UNCONNECTED");
    case SPI_ERROR_ARGUMENT:
      return $("SPI_ERROR_ARGUMENT");
    case SPI_ERROR_PARAM:
      return $("SPI_ERROR_PARAM");
    case SPI_ERROR_TRANSACTION:
      return $("SPI_ERROR_TRANSACTION");
    case SPI_ERROR_NOATTRIBUTE:
      return $("SPI_ERROR_NOATTRIBUTE");
    case SPI_ERROR_NOOUTFUNC:
      return $("SPI_ERROR_NOOUTFUNC");
    case SPI_ERROR_TYPUNKNOWN:
      return $("SPI_ERROR_TYPUNKNOWN");
    case SPI_ERROR_REL_DUPLICATE:
      return $("SPI_ERROR_REL_DUPLICATE");
    case SPI_ERROR_REL_NOT_FOUND:
      return $("SPI_ERROR_REL_NOT_FOUND");
    case SPI_OK_CONNECT:
      return $("SPI_OK_CONNECT");
    case SPI_OK_FINISH:
      return $("SPI_OK_FINISH");
    case SPI_OK_FETCH:
      return $("SPI_OK_FETCH");
    case SPI_OK_UTILITY:
      return $("SPI_OK_UTILITY");
    case SPI_OK_SELECT:
      return $("SPI_OK_SELECT");
    case SPI_OK_SELINTO:
      return $("SPI_OK_SELINTO");
    case SPI_OK_INSERT:
      return $("SPI_OK_INSERT");
    case SPI_OK_DELETE:
      return $("SPI_OK_DELETE");
    case SPI_OK_UPDATE:
      return $("SPI_OK_UPDATE");
    case SPI_OK_CURSOR:
      return $("SPI_OK_CURSOR");
    case SPI_OK_INSERT_RETURNING:
      return $("SPI_OK_INSERT_RETURNING");
    case SPI_OK_DELETE_RETURNING:
      return $("SPI_OK_DELETE_RETURNING");
    case SPI_OK_UPDATE_RETURNING:
      return $("SPI_OK_UPDATE_RETURNING");
    case SPI_OK_REWRITTEN:
      return $("SPI_OK_REWRITTEN");
    case SPI_OK_REL_REGISTER:
      return $("SPI_OK_REL_REGISTER");
    case SPI_OK_REL_UNREGISTER:
      return $("SPI_OK_REL_UNREGISTER");
    case SPI_OK_TD_REGISTER:
      return $("SPI_OK_TD_REGISTER");
    case SPI_OK_MERGE:
      return $("SPI_OK_MERGE");
    case SPI_OK_MERGE_RETURNING:
      return $("SPI_OK_MERGE_RETURNING");
  }
  // Unrecognized code ... return something useful ...
  pg_sprintf(SPI_result_code_string$buf, "Unrecognized SPI code %d", code);
  return SPI_result_code_string$buf;
}

/**
 * SPI_plan_get_plan_sources --- get a SPI plan's underlying list of
 * CachedPlanSources.
 *
 * CAUTION: there is no check on whether the CachedPlanSources are up-to-date.
 *
 * This is exported so that PL/pgSQL can use it (this beats letting PL/pgSQL
 * look directly into the SPIPlan for itself).  It's not documented in
 * spi.sgml because we'd just as soon not have too many places using this.
 */
export function SPI_plan_get_plan_sources(plan: _SPI_plan): List {
  return plan.plancache_list;
}

/**
 * SPI_plan_get_cached_plan --- get a SPI plan's generic CachedPlan,
 * if the SPI plan contains exactly one CachedPlanSource.  If not,
 * return NULL.
 *
 * The plan's refcount is incremented (and logged in CurrentResourceOwner,
 * if it's a saved plan).  Caller is responsible for doing ReleaseCachedPlan.
 *
 * This is exported so that PL/pgSQL can use it (this beats letting PL/pgSQL
 * look directly into the SPIPlan for itself).  It's not documented in
 * spi.sgml because we'd just as soon not have too many places using this.
 */
export function SPI_plan_get_cached_plan(plan: _SPI_plan): CachedPlan {
  let plansource: CachedPlanSource = null;
  let cplan: CachedPlan = null;
  // Can't support one-shot plans here
  if (plan.oneshot) {
    return null;
  }
  // Must have exactly one CachedPlanSource
  if (list_length(plan.plancache_list) !== 1) {
    return null;
  }
  plansource = list_nth_cell(plan.plancache_list, 0).ptr_value;
  const spicallbackarg = new SPICallbackArg();
  // Setup error traceback support for ereport()
  spicallbackarg.query = plansource.query_string;
  spicallbackarg.mode = plan.parse_mode;
  const spierrcontext = new ErrorContextCallback();
  spierrcontext.callback = _SPI_error_callback;
  spierrcontext.arg = spicallbackarg;
  spierrcontext.previous = error_context_stack;
  set_error_context_stack(spierrcontext);
  // Get the generic plan for the query
  cplan = GetCachedPlan(plansource, null, plan.saved ? CurrentResourceOwner : null, _SPI_current.queryEnv);
  // Pop the error context stack
  set_error_context_stack(spierrcontext.previous);
  return cplan;
}

// =================== private functions ===================

/**
 * spi_dest_startup
 *   Initialize to receive tuples from Executor into SPITupleTable
 *   of current SPI procedure
 */
export function spi_dest_startup(self: DestReceiver, operation: number, typeinfo: TupleDescData): void {
  let tuptable: SPITupleTable = null;
  let oldcxt: MemoryContextData = null;
  let tuptabcxt: MemoryContextData = null;
  if (_SPI_current === null) {
    throw elog(21, $c, 2150, 'spi_dest_startup')("spi_dest_startup called while not connected to SPI");
  }
  if (_SPI_current.tuptable !== null) {
    throw elog(21, $c, 2153, 'spi_dest_startup')("improper call to spi_dest_startup");
  }
  // We create the tuple table context as a child of procCxt
  oldcxt = _SPI_procmem(); // switch to procedure memory context
  tuptabcxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("SPI TupTable"), 0, 8192, 8388608);
  MemoryContextSwitchTo(tuptabcxt);
  _SPI_current.tuptable = tuptable = new SPITupleTable();
  tuptable.tuptabcxt = tuptabcxt;
  tuptable.subid = GetCurrentSubTransactionId();
  // The tuptable is now valid enough to be freed by AtEOSubXact_SPI, so put
  // it onto the SPI context's tuptables list.  This will ensure it's not
  // leaked even in the unlikely event the following few lines fail.
  slist_push_head(_SPI_current.tuptables, tuptable.next);
  // set up initial allocations
  tuptable.alloced = 128n;
  tuptable.vals = newArray(Number(tuptable.alloced), null);
  tuptable.numvals = 0n;
  tuptable.tupdesc = CreateTupleDescCopy(typeinfo);
  MemoryContextSwitchTo(oldcxt);
}

/**
 * spi_printtup
 *   store tuple retrieved by Executor into SPITupleTable
 *   of current SPI procedure
 */
export function spi_printtup(slot: TupleTableSlot, self: DestReceiver): boolean {
  let tuptable: SPITupleTable = null;
  let oldcxt: MemoryContextData = null;
  if (_SPI_current === null) {
    throw elog(21, $c, 2196, 'spi_printtup')("spi_printtup called while not connected to SPI");
  }
  tuptable = _SPI_current.tuptable;
  if (tuptable === null) {
    throw elog(21, $c, 2200, 'spi_printtup')("improper call to spi_printtup");
  }
  oldcxt = MemoryContextSwitchTo(tuptable.tuptabcxt);
  if (tuptable.numvals >= tuptable.alloced) {
    // Double the size of the pointer array
    const newalloced: bigint = BigInt.asUintN(64, tuptable.alloced * 2n);
    tuptable.vals = reallocArr(tuptable.vals, "ptr", Number(BigInt.asUintN(64, newalloced * 8n)));
    tuptable.alloced = newalloced;
  }
  tuptable.vals[Number(tuptable.numvals)] = ExecCopySlotHeapTuple(slot);
  tuptable.numvals++;
  MemoryContextSwitchTo(oldcxt);
  return true;
}

// Static functions

/**
 * Parse and analyze a querystring.
 *
 * At entry, plan->argtypes and plan->nargs (or alternatively plan->parserSetup
 * and plan->parserSetupArg) must be valid, as must plan->parse_mode and
 * plan->cursor_options.
 *
 * Results are stored into *plan (specifically, plan->plancache_list).
 * Note that the result data is all in CurrentMemoryContext or child contexts
 * thereof; in practice this means it is in the SPI executor context, and
 * what we are creating is a "temporary" SPIPlan.  Cruft generated during
 * parsing is also left in CurrentMemoryContext.
 */
export function _SPI_prepare_plan(src: Ptr, plan: _SPI_plan): void {
  let raw_parsetree_list: List = null;
  let plancache_list: List = null;
  let list_item: ListCell = null;
  const spicallbackarg = new SPICallbackArg();
  // Setup error traceback support for ereport()
  spicallbackarg.query = src;
  spicallbackarg.mode = plan.parse_mode;
  const spierrcontext = new ErrorContextCallback();
  spierrcontext.callback = _SPI_error_callback;
  spierrcontext.arg = spicallbackarg;
  spierrcontext.previous = error_context_stack;
  set_error_context_stack(spierrcontext);
  // Parse the request string into a list of raw parse trees.
  raw_parsetree_list = raw_parser(src, plan.parse_mode);
  // Do parse analysis and rule rewrite for each raw parsetree, storing the
  // results into unsaved plancache entries.
  plancache_list = null;
  for (let list_item__state = { l: raw_parsetree_list, i: 0 } as ForEachState; list_item__state.l !== null && list_item__state.i < list_item__state.l.length ? (list_item = ListCell.at(list_item__state.l.elements, list_item__state.i), 1) : (list_item = null, 0); list_item__state.i++) {
    const parsetree: RawStmt = list_item.ptr_value;
    let stmt_list: List = null;
    let plansource: CachedPlanSource = null;
    // Create the CachedPlanSource before we do parse analysis, since it
    // needs to see the unmodified raw parse tree.
    plansource = CreateCachedPlan(parsetree, src, CreateCommandTag(parsetree.stmt));
    // Parameter datatypes are driven by parserSetup hook if provided,
    // otherwise we use the fixed parameter list.
    if (plan.parserSetup !== null) {
      stmt_list = pg_analyze_and_rewrite_withcb(parsetree, src, plan.parserSetup, plan.parserSetupArg, _SPI_current.queryEnv);
    } else {
      stmt_list = pg_analyze_and_rewrite_fixedparams(parsetree, src, plan.argtypes, plan.nargs, _SPI_current.queryEnv);
    }
    // Finish filling in the CachedPlanSource
    CompleteCachedPlan(plansource, stmt_list, null, plan.argtypes, plan.nargs, plan.parserSetup, plan.parserSetupArg, plan.cursor_options, false); // not fixed result
    plancache_list = lappend(plancache_list, plansource);
  }
  plan.plancache_list = plancache_list;
  plan.oneshot = false;
  // Pop the error context stack
  set_error_context_stack(spierrcontext.previous);
}

/**
 * Parse, but don't analyze, a querystring.
 *
 * This is a stripped-down version of _SPI_prepare_plan that only does the
 * initial raw parsing.  It creates "one shot" CachedPlanSources
 * that still require parse analysis before execution is possible.
 *
 * The advantage of using the "one shot" form of CachedPlanSource is that
 * we eliminate data copying and invalidation overhead.  Postponing parse
 * analysis also prevents issues if some of the raw parsetrees are DDL
 * commands that affect validity of later parsetrees.  Both of these
 * attributes are good things for SPI_execute() and similar cases.
 *
 * Results are stored into *plan (specifically, plan->plancache_list).
 * Note that the result data is all in CurrentMemoryContext or child contexts
 * thereof; in practice this means it is in the SPI executor context, and
 * what we are creating is a "temporary" SPIPlan.  Cruft generated during
 * parsing is also left in CurrentMemoryContext.
 */
export function _SPI_prepare_oneshot_plan(src: Ptr, plan: _SPI_plan): void {
  let raw_parsetree_list: List = null;
  let plancache_list: List = null;
  let list_item: ListCell = null;
  const spicallbackarg = new SPICallbackArg();
  // Setup error traceback support for ereport()
  spicallbackarg.query = src;
  spicallbackarg.mode = plan.parse_mode;
  const spierrcontext = new ErrorContextCallback();
  spierrcontext.callback = _SPI_error_callback;
  spierrcontext.arg = spicallbackarg;
  spierrcontext.previous = error_context_stack;
  set_error_context_stack(spierrcontext);
  // Parse the request string into a list of raw parse trees.
  raw_parsetree_list = raw_parser(src, plan.parse_mode);
  // Construct plancache entries, but don't do parse analysis yet.
  plancache_list = null;
  for (let list_item__state = { l: raw_parsetree_list, i: 0 } as ForEachState; list_item__state.l !== null && list_item__state.i < list_item__state.l.length ? (list_item = ListCell.at(list_item__state.l.elements, list_item__state.i), 1) : (list_item = null, 0); list_item__state.i++) {
    const parsetree: RawStmt = list_item.ptr_value;
    let plansource: CachedPlanSource = null;
    plansource = CreateOneShotCachedPlan(parsetree, src, CreateCommandTag(parsetree.stmt));
    plancache_list = lappend(plancache_list, plansource);
  }
  plan.plancache_list = plancache_list;
  plan.oneshot = true;
  // Pop the error context stack
  set_error_context_stack(spierrcontext.previous);
}

/**
 * _SPI_execute_plan: execute the given plan with the given options
 *
 * options contains options accessible from outside SPI:
 * params: parameter values to pass to query
 * read_only: true for read-only execution (no CommandCounterIncrement)
 * allow_nonatomic: true to allow nonatomic CALL/DO execution
 * must_return_tuples: throw error if query doesn't return tuples
 * tcount: execution tuple-count limit, or 0 for none
 * dest: DestReceiver to receive output, or NULL for normal SPI output
 * owner: ResourceOwner that will be used to hold refcount on plan;
 *   if NULL, CurrentResourceOwner is used (ignored for non-saved plan)
 *
 * Additional, only-internally-accessible options:
 * snapshot: query snapshot to use, or InvalidSnapshot for the normal
 *   behavior of taking a new snapshot for each query.
 * crosscheck_snapshot: for RI use, all others pass InvalidSnapshot
 * fire_triggers: true to fire AFTER triggers at end of query (normal case);
 *   false means any AFTER triggers are postponed to end of outer query
 */
export function _SPI_execute_plan(plan: _SPI_plan, options: SPIExecuteOptions, snapshot: SnapshotData, crosscheck_snapshot: SnapshotData, fire_triggers: boolean): number {
  let my_res: number = 0;
  let my_processed: bigint = 0n;
  let my_tuptable: SPITupleTable = null;
  let res: number = 0;
  let allow_nonatomic: boolean = false;
  let pushed_active_snap: boolean = false;
  let plan_owner: ResourceOwnerData = null;
  let spicallbackarg: SPICallbackArg;
  let spierrcontext: ErrorContextCallback;
  let cplan: CachedPlan = null;
  let lc1: ListCell = null;
  fail: {
    my_res = 0;
    my_processed = 0n;
    my_tuptable = null;
    res = 0;
    pushed_active_snap = false;
    plan_owner = options.owner;
    spicallbackarg = new SPICallbackArg();
    spierrcontext = new ErrorContextCallback();
    cplan = null;
    // We allow nonatomic behavior only if options->allow_nonatomic is set
    // *and* the SPI_OPT_NONATOMIC flag was given when connecting and we are
    // not inside a subtransaction.  The latter two tests match whether
    // _SPI_commit() would allow a commit; see there for more commentary.
    allow_nonatomic = options.allow_nonatomic && !_SPI_current.atomic && !IsSubTransaction();
    // Setup error traceback support for ereport()
    spicallbackarg.query = null; // we'll fill this below
    spicallbackarg.mode = plan.parse_mode;
    spierrcontext.callback = _SPI_error_callback;
    spierrcontext.arg = spicallbackarg;
    spierrcontext.previous = error_context_stack;
    set_error_context_stack(spierrcontext);
    // We support four distinct snapshot management behaviors:
    //
    // snapshot != InvalidSnapshot, read_only = true: use exactly the given
    // snapshot.
    //
    // snapshot != InvalidSnapshot, read_only = false: use the given snapshot,
    // modified by advancing its command ID before each querytree.
    //
    // snapshot == InvalidSnapshot, read_only = true: do nothing for queries
    // that require no snapshot.  For those that do, ensure that a Portal
    // snapshot exists; then use that, or use the entry-time ActiveSnapshot if
    // that exists and is different.
    //
    // snapshot == InvalidSnapshot, read_only = false: do nothing for queries
    // that require no snapshot.  For those that do, ensure that a Portal
    // snapshot exists; then, in atomic execution (!allow_nonatomic) take a
    // full new snapshot for each user command, and advance its command ID
    // before each querytree within the command.  In allow_nonatomic mode we
    // just use the Portal snapshot unmodified.
    //
    // In the first two cases, we can just push the snap onto the stack once
    // for the whole plan list.
    //
    // Note that snapshot != InvalidSnapshot implies an atomic execution
    // context.
    if (snapshot !== null) {
      // this intentionally tests the options field not the derived value
      if (options.read_only) {
        PushActiveSnapshot(snapshot);
        pushed_active_snap = true;
      } else {
        // Make sure we have a private copy of the snapshot to modify
        PushCopiedSnapshot(snapshot);
        pushed_active_snap = true;
      }
    }
    // Ensure that we have a resource owner if plan is saved, and not if it
    // isn't.
    if (!plan.saved) {
      plan_owner = null;
    } else if (plan_owner === null) {
      plan_owner = CurrentResourceOwner;
    }
    // We interpret must_return_tuples as "there must be at least one query,
    // and all of them must return tuples".  This is a bit laxer than
    // SPI_is_cursor_plan's check, but there seems no reason to enforce that
    // there be only one query.
    if (options.must_return_tuples && plan.plancache_list === null) {
      throw ereport(21, $c, 2513, '_SPI_execute_plan')(errcode(16801924), errmsg("empty query does not return tuples"));
    }
    for (let lc1__state = { l: plan.plancache_list, i: 0 } as ForEachState; lc1__state.l !== null && lc1__state.i < lc1__state.l.length ? (lc1 = ListCell.at(lc1__state.l.elements, lc1__state.i), 1) : (lc1 = null, 0); lc1__state.i++) {
      const plansource: CachedPlanSource = lc1.ptr_value;
      let stmt_list: List = null;
      let lc2: ListCell = null;
      spicallbackarg.query = plansource.query_string;
      // If this is a one-shot plan, we still need to do parse analysis.
      if (plan.oneshot) {
        const parsetree: RawStmt = plansource.raw_parse_tree;
        const src: Ptr = plansource.query_string;
        let querytree_list: List = null;
        // Parameter datatypes are driven by parserSetup hook if provided,
        // otherwise we use the fixed parameter list.
        if (parsetree === null) {
          querytree_list = null;
        } else if (plan.parserSetup !== null) {
          querytree_list = pg_analyze_and_rewrite_withcb(parsetree, src, plan.parserSetup, plan.parserSetupArg, _SPI_current.queryEnv);
        } else {
          querytree_list = pg_analyze_and_rewrite_fixedparams(parsetree, src, plan.argtypes, plan.nargs, _SPI_current.queryEnv);
        }
        // Finish filling in the CachedPlanSource
        CompleteCachedPlan(plansource, querytree_list, null, plan.argtypes, plan.nargs, plan.parserSetup, plan.parserSetupArg, plan.cursor_options, false); // not fixed result
      }
      // If asked to, complain when query does not return tuples.
      // (Replanning can't change this, so we can check it before that.
      // However, we can't check it till after parse analysis, so in the
      // case of a one-shot plan this is the earliest we could check.)
      if (options.must_return_tuples && plansource.resultDesc === null) {
        // try to give a good error message
        let cmdtag: Ptr = null;
        // A SELECT without resultDesc must be SELECT INTO
        if (plansource.commandTag === CMDTAG_SELECT) {
          cmdtag = $("SELECT INTO");
        } else {
          cmdtag = GetCommandTagName(plansource.commandTag);
        }
        throw ereport(21, $c, 2586, '_SPI_execute_plan')(errcode(16801924), errmsg("%s query does not return tuples", cmdtag));
        // translator: %s is name of a SQL command, eg INSERT
      }
      // Replan if needed, and increment plan refcount.  If it's a saved
      // plan, the refcount must be backed by the plan_owner.
      cplan = GetCachedPlan(plansource, options.params, plan_owner, _SPI_current.queryEnv);
      stmt_list = cplan.stmt_list;
      // If we weren't given a specific snapshot to use, and the statement
      // list requires a snapshot, set that up.
      if (snapshot === null && (list_length(stmt_list) > 1 || list_length(stmt_list) === 1 && PlannedStmtRequiresSnapshot(list_nth_cell(stmt_list, 0).ptr_value))) {
        // First, ensure there's a Portal-level snapshot.  This back-fills
        // the snapshot stack in case the previous operation was a COMMIT
        // or ROLLBACK inside a procedure or DO block.  (We can't put back
        // the Portal snapshot any sooner, or we'd break cases like doing
        // SET or LOCK just after COMMIT.)  It's enough to check once per
        // statement list, since COMMIT/ROLLBACK/CALL/DO can't appear
        // within a multi-statement list.
        EnsurePortalSnapshotExists();
        // In the default non-read-only case, get a new per-statement-list
        // snapshot, replacing any that we pushed in a previous cycle.
        // Skip it when doing non-atomic execution, though (we rely
        // entirely on the Portal snapshot in that case).
        if (!options.read_only && !allow_nonatomic) {
          if (pushed_active_snap) {
            PopActiveSnapshot();
          }
          PushActiveSnapshot(GetTransactionSnapshot());
          pushed_active_snap = true;
        }
      }
      for (let lc2__state = { l: stmt_list, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
        const stmt: PlannedStmt = lc2.ptr_value;
        const canSetTag: boolean = stmt.canSetTag;
        let dest: DestReceiver = null;
        // Reset output state.  (Note that if a non-SPI receiver is used,
        // _SPI_current->processed will stay zero, and that's what we'll
        // report to the caller.  It's the receiver's job to count tuples
        // in that case.)
        _SPI_current.processed = 0n;
        _SPI_current.tuptable = null;
        // Check for unsupported cases.
        if (stmt.utilityStmt) {
          if (stmt.utilityStmt.type === T_CopyStmt) {
            const cstmt: CopyStmt = stmt.utilityStmt as any as CopyStmt;
            if (cstmt.filename === null) {
              my_res = SPI_ERROR_COPY;
              break fail;
            }
          } else if (stmt.utilityStmt.type === T_TransactionStmt) {
            my_res = SPI_ERROR_TRANSACTION;
            break fail;
          }
        }
        if (options.read_only && !CommandIsReadOnly(stmt)) {
          throw ereport(21, $c, 2673, '_SPI_execute_plan')(errcode(1088), errmsg("%s is not allowed in a non-volatile function", CreateCommandName(stmt as any as Node)));
        }
        // translator: %s is a SQL statement name
        // If not read-only mode, advance the command counter before each
        // command and update the snapshot.  (But skip it if the snapshot
        // isn't under our control.)
        if (!options.read_only && pushed_active_snap) {
          CommandCounterIncrement();
          UpdateActiveSnapshotCommandId();
        }
        // Select appropriate tuple receiver.  Output from non-canSetTag
        // subqueries always goes to the bit bucket.
        if (!canSetTag) {
          dest = CreateDestReceiver(DestNone);
        } else if (options.dest) {
          dest = options.dest;
        } else {
          dest = CreateDestReceiver(DestSPI);
        }
        if (stmt.utilityStmt === null) {
          let qdesc: QueryDesc = null;
          let snap: SnapshotData = null;
          if (ActiveSnapshotSet()) {
            snap = GetActiveSnapshot();
          } else {
            snap = null;
          }
          qdesc = CreateQueryDesc(stmt, plansource.query_string, snap, crosscheck_snapshot, dest, options.params, _SPI_current.queryEnv, 0);
          res = _SPI_pquery(qdesc, fire_triggers, canSetTag ? options.tcount : 0n);
          FreeQueryDesc(qdesc);
        } else {
          let context: ProcessUtilityContext = 0;
          // If we're not allowing nonatomic operations, tell
          // ProcessUtility this is an atomic execution context.
          if (allow_nonatomic) {
            context = PROCESS_UTILITY_QUERY_NONATOMIC;
          } else {
            context = PROCESS_UTILITY_QUERY;
          }
          const qc = new QueryCompletion();
          InitializeQueryCompletion(qc);
          ProcessUtility(stmt, plansource.query_string, true, context, options.params, _SPI_current.queryEnv, dest, qc);
          // protect plancache's node tree
          // Update "processed" if stmt returned tuples
          if (_SPI_current.tuptable) {
            _SPI_current.processed = _SPI_current.tuptable.numvals;
          }
          res = SPI_OK_UTILITY;
          // Some utility statements return a row count, even though the
          // tuples are not returned to the caller.
          if (stmt.utilityStmt.type === T_CreateTableAsStmt) {
            const ctastmt: CreateTableAsStmt = stmt.utilityStmt as any as CreateTableAsStmt;
            if (qc.commandTag === CMDTAG_SELECT) {
              _SPI_current.processed = qc.nprocessed;
            } else {
              // Must be an IF NOT EXISTS that did nothing, or a
              // CREATE ... WITH NO DATA.
              _SPI_current.processed = 0n;
            }
            // For historical reasons, if CREATE TABLE AS was spelled
            // as SELECT INTO, return a special return code.
            if (ctastmt.is_select_into) {
              res = SPI_OK_SELINTO;
            }
          } else if (stmt.utilityStmt.type === T_CopyStmt) {
            _SPI_current.processed = qc.nprocessed;
          }
        }
        // The last canSetTag query sets the status values returned to the
        // caller.  Be careful to free any tuptables not returned, to
        // avoid intra-transaction memory leak.
        if (canSetTag) {
          my_processed = _SPI_current.processed;
          SPI_freetuptable(my_tuptable);
          my_tuptable = _SPI_current.tuptable;
          my_res = res;
        } else {
          SPI_freetuptable(_SPI_current.tuptable);
          _SPI_current.tuptable = null;
        }
        // We don't issue a destroy call to the receiver.  The SPI and
        // None receivers would ignore it anyway, while if the caller
        // supplied a receiver, it's not our job to destroy it.
        if (res < 0) {
          my_res = res;
          break fail;
        }
      }
      // Done with this plan, so release refcount
      ReleaseCachedPlan(cplan, plan_owner);
      cplan = null;
      // If not read-only mode, advance the command counter after the last
      // command.  This ensures that its effects are visible, in case it was
      // DDL that would affect the next CachedPlanSource.
      if (!options.read_only) {
        CommandCounterIncrement();
      }
    }
  }
  // Pop the snapshot off the stack if we pushed one
  if (pushed_active_snap) {
    PopActiveSnapshot();
  }
  // We no longer need the cached plan refcount, if any
  if (cplan) {
    ReleaseCachedPlan(cplan, plan_owner);
  }
  // Pop the error context stack
  set_error_context_stack(spierrcontext.previous);
  // Save results for caller
  SPI_processed = my_processed;
  SPI_tuptable = my_tuptable;
  // tuptable now is caller's responsibility, not SPI's
  _SPI_current.tuptable = null;
  // If none of the queries had canSetTag, return SPI_OK_REWRITTEN. Prior to
  // 8.4, we used return the last query's result code, but not its auxiliary
  // results, but that's confusing.
  if (my_res === 0) {
    my_res = SPI_OK_REWRITTEN;
  }
  return my_res;
}

/** Convert arrays of query parameters to form wanted by planner and executor */
export function _SPI_convert_params(nargs: number, argtypes: Arr<Oid>, Values: Arr<Datum>, Nulls: Ptr): ParamListInfoData {
  let paramLI: ParamListInfoData = null;
  if (nargs > 0) {
    paramLI = makeParamList(nargs);
    for (let i: number = 0; i < nargs; i++) {
      const prm: ParamExternData = paramLI.params[i];
      prm.value = Values[i];
      prm.isnull = Nulls !== null && Nulls.$m.i8[Nulls.$o + i] === 110 /* 'n' */;
      prm.pflags = PARAM_FLAG_CONST;
      prm.ptype = argtypes[i];
    }
  } else {
    paramLI = null;
  }
  return paramLI;
}

export function _SPI_pquery(queryDesc: QueryDesc, fire_triggers: boolean, tcount: bigint): number {
  const operation: number = queryDesc.operation | 0;
  let eflags: number = 0;
  let res: number = 0;
  switch (operation) {
    case CMD_SELECT:
      if (queryDesc.dest.mydest === DestNone) {
        // Don't return SPI_OK_SELECT if we're discarding result
        res = SPI_OK_UTILITY;
      } else {
        res = SPI_OK_SELECT;
      }
      break;
    case CMD_INSERT:
      if (queryDesc.plannedstmt.hasReturning) {
        res = SPI_OK_INSERT_RETURNING;
      } else {
        res = SPI_OK_INSERT;
      }
      break;
    case CMD_DELETE:
      if (queryDesc.plannedstmt.hasReturning) {
        res = SPI_OK_DELETE_RETURNING;
      } else {
        res = SPI_OK_DELETE;
      }
      break;
    case CMD_UPDATE:
      if (queryDesc.plannedstmt.hasReturning) {
        res = SPI_OK_UPDATE_RETURNING;
      } else {
        res = SPI_OK_UPDATE;
      }
      break;
    case CMD_MERGE:
      if (queryDesc.plannedstmt.hasReturning) {
        res = SPI_OK_MERGE_RETURNING;
      } else {
        res = SPI_OK_MERGE;
      }
      break;
    default:
      return SPI_ERROR_OPUNKNOWN;
  }
  // Select execution options
  if (fire_triggers) {
    eflags = 0; // default run-to-completion flags
  } else {
    eflags = EXEC_FLAG_SKIP_TRIGGERS;
  }
  ExecutorStart(queryDesc, eflags);
  ExecutorRun(queryDesc, ForwardScanDirection, tcount);
  _SPI_current.processed = queryDesc.estate.es_processed;
  if ((res === SPI_OK_SELECT || queryDesc.plannedstmt.hasReturning) && queryDesc.dest.mydest === DestSPI) {
    if (_SPI_checktuples()) {
      throw elog(21, $c, 2959, '_SPI_pquery')("consistency check on SPI tuple count failed");
    }
  }
  ExecutorFinish(queryDesc);
  ExecutorEnd(queryDesc);
  // FreeQueryDesc is done by the caller
  return res;
}

/**
 * _SPI_error_callback
 *
 * Add context information when a query invoked via SPI fails
 */
export function _SPI_error_callback(arg: any): void {
  const carg: SPICallbackArg = arg;
  const query: Ptr = carg.query;
  let syntaxerrposition: number = 0;
  if (query === null) {
    // in case arg wasn't set yet
    return;
  }
  // If there is a syntax error position, convert to internal syntax error;
  // otherwise treat the query as an item of context stack
  syntaxerrposition = geterrposition();
  if (syntaxerrposition > 0) {
    errposition(0);
    internalerrposition(syntaxerrposition);
    internalerrquery(query);
  } else {
    // Use the parse mode to decide how to describe the query
    switch (carg.mode) {
      case RAW_PARSE_PLPGSQL_EXPR:
        errcontext_msg("PL/pgSQL expression \"%s\"", query);
        break;
      case RAW_PARSE_PLPGSQL_ASSIGN1:
      case RAW_PARSE_PLPGSQL_ASSIGN2:
      case RAW_PARSE_PLPGSQL_ASSIGN3:
        errcontext_msg("PL/pgSQL assignment \"%s\"", query);
        break;
      default:
        errcontext_msg("SQL statement \"%s\"", query);
        break;
    }
  }
}

/**
 * _SPI_cursor_operation()
 *
 * Do a FETCH or MOVE in a cursor
 */
export function _SPI_cursor_operation(portal: PortalData, direction: FetchDirection, count: number, dest: DestReceiver): void {
  let nfetched: bigint = 0n;
  // Check that the portal is valid
  if (portal === null) {
    throw elog(21, $c, 3033, '_SPI_cursor_operation')("invalid portal in SPI cursor operation");
  }
  // Push the SPI stack
  if (_SPI_begin_call(true) < 0) {
    throw elog(21, $c, 3037, '_SPI_cursor_operation')("SPI cursor operation called while not connected");
  }
  // Reset the SPI result (note we deliberately don't touch lastoid)
  SPI_processed = 0n;
  SPI_tuptable = null;
  _SPI_current.processed = 0n;
  _SPI_current.tuptable = null;
  // Run the cursor
  nfetched = PortalRunFetch(portal, direction, count, dest);
  // Think not to combine this store with the preceding function call. If
  // the portal contains calls to functions that use SPI, then _SPI_stack is
  // likely to move around while the portal runs.  When control returns,
  // _SPI_current will point to the correct stack entry... but the pointer
  // may be different than it was beforehand. So we must be sure to re-fetch
  // the pointer after the function call completes.
  _SPI_current.processed = nfetched;
  if (dest.mydest === DestSPI && _SPI_checktuples()) {
    throw elog(21, $c, 3062, '_SPI_cursor_operation')("consistency check on SPI tuple count failed");
  }
  // Put the result into place for access by caller
  SPI_processed = _SPI_current.processed;
  SPI_tuptable = _SPI_current.tuptable;
  // tuptable now is caller's responsibility, not SPI's
  _SPI_current.tuptable = null;
  // Pop the SPI stack
  _SPI_end_call(true);
}

export function _SPI_execmem(): MemoryContextData {
  return MemoryContextSwitchTo(_SPI_current.execCxt);
}

export function _SPI_procmem(): MemoryContextData {
  return MemoryContextSwitchTo(_SPI_current.procCxt);
}

/**
 * _SPI_begin_call: begin a SPI operation within a connected procedure
 *
 * use_exec is true if we intend to make use of the procedure's execCxt
 * during this SPI operation.  We'll switch into that context, and arrange
 * for it to be cleaned up at _SPI_end_call or if an error occurs.
 */
export function _SPI_begin_call(use_exec: boolean): number {
  if (_SPI_current === null) {
    return SPI_ERROR_UNCONNECTED;
  }
  if (use_exec) {
    // remember when the Executor operation started
    _SPI_current.execSubid = GetCurrentSubTransactionId();
    // switch to the Executor memory context
    _SPI_execmem();
  }
  return 0;
}

/**
 * _SPI_end_call: end a SPI operation within a connected procedure
 *
 * use_exec must be the same as in the previous _SPI_begin_call
 *
 * Note: this currently has no failure return cases, so callers don't check
 */
export function _SPI_end_call(use_exec: boolean): number {
  if (use_exec) {
    // switch to the procedure memory context
    _SPI_procmem();
    // mark Executor context no longer in use
    _SPI_current.execSubid = InvalidSubTransactionId;
    // and free Executor memory
    MemoryContextReset(_SPI_current.execCxt);
  }
  return 0;
}

export function _SPI_checktuples(): boolean {
  const processed: bigint = _SPI_current.processed;
  const tuptable: SPITupleTable = _SPI_current.tuptable;
  let failed: boolean = false;
  if (tuptable === null) {
    // spi_dest_startup was not called
    failed = true;
  } else if (processed !== tuptable.numvals) {
    failed = true;
  }
  return failed;
}

/**
 * Convert a "temporary" SPIPlan into an "unsaved" plan.
 *
 * The passed _SPI_plan struct is on the stack, and all its subsidiary data
 * is in or under the current SPI executor context.  Copy the plan into the
 * SPI procedure context so it will survive _SPI_end_call().  To minimize
 * data copying, this destructively modifies the input plan, by taking the
 * plancache entries away from it and reparenting them to the new SPIPlan.
 */
export function _SPI_make_plan_non_temp(plan: _SPI_plan): _SPI_plan {
  let newplan: _SPI_plan = null;
  const parentcxt: MemoryContextData = _SPI_current.procCxt;
  let plancxt: MemoryContextData = null;
  let oldcxt: MemoryContextData = null;
  let lc: ListCell = null;
  // Assert the input is a temporary SPIPlan
  // One-shot plans can't be saved
  // Create a memory context for the plan, underneath the procedure context.
  // We don't expect the plan to be very large.
  plancxt = AllocSetContextCreateInternal(parentcxt, $("SPI Plan"), 0, 1024, 8192);
  oldcxt = MemoryContextSwitchTo(plancxt);
  // Copy the _SPI_plan struct and subsidiary data into the new context
  newplan = new _SPI_plan();
  newplan.magic = _SPI_PLAN_MAGIC;
  newplan.plancxt = plancxt;
  newplan.parse_mode = plan.parse_mode;
  newplan.cursor_options = plan.cursor_options;
  newplan.nargs = plan.nargs;
  if (plan.nargs > 0) {
    newplan.argtypes = numbers(Uint32Array, plan.nargs);
    copyNumbers(newplan.argtypes, 0, plan.argtypes, 0, "u32", plan.nargs * 4);
  } else {
    newplan.argtypes = null;
  }
  newplan.parserSetup = plan.parserSetup;
  newplan.parserSetupArg = plan.parserSetupArg;
  // Reparent all the CachedPlanSources into the procedure context.  In
  // theory this could fail partway through due to the pallocs, but we don't
  // care too much since both the procedure context and the executor context
  // would go away on error.
  for (let lc__state = { l: plan.plancache_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const plansource: CachedPlanSource = lc.ptr_value;
    CachedPlanSetParentContext(plansource, parentcxt);
    // Build new list, with list cells in plancxt
    newplan.plancache_list = lappend(newplan.plancache_list, plansource);
  }
  MemoryContextSwitchTo(oldcxt);
  // For safety, unlink the CachedPlanSources from the temporary plan
  plan.plancache_list = null;
  return newplan;
}

/** Make a "saved" copy of the given plan. */
export function _SPI_save_plan(plan: _SPI_plan): _SPI_plan {
  let newplan: _SPI_plan = null;
  let plancxt: MemoryContextData = null;
  let oldcxt: MemoryContextData = null;
  let lc: ListCell = null;
  // One-shot plans can't be saved
  // Create a memory context for the plan.  We don't expect the plan to be
  // very large, so use smaller-than-default alloc parameters.  It's a
  // transient context until we finish copying everything.
  plancxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("SPI Plan"), 0, 1024, 8192);
  oldcxt = MemoryContextSwitchTo(plancxt);
  // Copy the SPI plan into its own context
  newplan = new _SPI_plan();
  newplan.magic = _SPI_PLAN_MAGIC;
  newplan.plancxt = plancxt;
  newplan.parse_mode = plan.parse_mode;
  newplan.cursor_options = plan.cursor_options;
  newplan.nargs = plan.nargs;
  if (plan.nargs > 0) {
    newplan.argtypes = numbers(Uint32Array, plan.nargs);
    copyNumbers(newplan.argtypes, 0, plan.argtypes, 0, "u32", plan.nargs * 4);
  } else {
    newplan.argtypes = null;
  }
  newplan.parserSetup = plan.parserSetup;
  newplan.parserSetupArg = plan.parserSetupArg;
  // Copy all the plancache entries
  for (let lc__state = { l: plan.plancache_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const plansource: CachedPlanSource = lc.ptr_value;
    let newsource: CachedPlanSource = null;
    newsource = CopyCachedPlan(plansource);
    newplan.plancache_list = lappend(newplan.plancache_list, newsource);
  }
  MemoryContextSwitchTo(oldcxt);
  // Mark it saved, reparent it under CacheMemoryContext, and mark all the
  // component CachedPlanSources as saved.  This sequence cannot fail
  // partway through, so there's no risk of long-term memory leakage.
  newplan.saved = true;
  MemoryContextSetParent(newplan.plancxt, CacheMemoryContext);
  for (let lc__state = { l: newplan.plancache_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const plansource: CachedPlanSource = lc.ptr_value;
    SaveCachedPlan(plansource);
  }
  return newplan;
}

/** Internal lookup of ephemeral named relation by name. */
export function _SPI_find_ENR_by_name(name: Ptr): EphemeralNamedRelationData {
  // internal static function; any error is bug in SPI itself
  // fast exit if no tuplestores have been added
  if (_SPI_current.queryEnv === null) {
    return null;
  }
  return get_ENR(_SPI_current.queryEnv, name);
}

/**
 * Register an ephemeral named relation for use by the planner and executor on
 * subsequent calls using this SPI connection.
 *
 * NB: The query environment for the ENR will not last after the SPI
 * connection; if SPI_register_relation() is called, all portals created on
 * this SPI connection must be closed.  Remaining portals (e.g. returned using
 * a refcursor) will be closed at SPI_finish time.
 */
export function SPI_register_relation(enr: EphemeralNamedRelationData): number {
  let match: EphemeralNamedRelationData = null;
  let res: number = 0;
  if (enr === null || enr.name === null) {
    return SPI_ERROR_ARGUMENT;
  }
  res = _SPI_begin_call(false); // keep current memory context
  if (res < 0) {
    return res;
  }
  match = _SPI_find_ENR_by_name(enr.name);
  if (match) {
    res = SPI_ERROR_REL_DUPLICATE;
  } else {
    if (_SPI_current.queryEnv === null) {
      _SPI_current.queryEnv = create_queryEnv();
    }
    register_ENR(_SPI_current.queryEnv, enr);
    res = SPI_OK_REL_REGISTER;
  }
  _SPI_end_call(false);
  return res;
}

/**
 * Unregister an ephemeral named relation by name.  This will probably be a
 * rarely used function, since SPI_finish will clear it automatically.
 */
export function SPI_unregister_relation(name: Ptr): number {
  let match: EphemeralNamedRelationData = null;
  let res: number = 0;
  if (name === null) {
    return SPI_ERROR_ARGUMENT;
  }
  res = _SPI_begin_call(false); // keep current memory context
  if (res < 0) {
    return res;
  }
  match = _SPI_find_ENR_by_name(name);
  if (match) {
    unregister_ENR(_SPI_current.queryEnv, match.name);
    res = SPI_OK_REL_UNREGISTER;
  } else {
    res = SPI_ERROR_REL_NOT_FOUND;
  }
  _SPI_end_call(false);
  return res;
}

/**
 * Register the transient relations from 'tdata' using this SPI connection.
 * This should be called by PL implementations' trigger handlers after
 * connecting, in order to make transition tables visible to any queries run
 * in this connection.
 *
 * NB: The query environment for the ENR will not last after the SPI
 * connection; if SPI_register_trigger_data() is called, all portals created
 * on this SPI connection must be closed.  Remaining portals (e.g. returned
 * using a refcursor) will be closed at SPI_finish time.
 */
export function SPI_register_trigger_data(tdata: TriggerData): number {
  if (tdata === null) {
    return SPI_ERROR_ARGUMENT;
  }
  if (tdata.tg_newtable) {
    const enr: EphemeralNamedRelationData = new EphemeralNamedRelationData();
    let rc: number = 0;
    enr.name = tdata.tg_trigger.tgnewtable;
    enr.reliddesc = tdata.tg_relation.rd_id;
    enr.tupdesc = null;
    enr.enrtype = ENR_NAMED_TUPLESTORE;
    enr.enrtuples = Number(tuplestore_tuple_count(tdata.tg_newtable));
    enr.reldata = tdata.tg_newtable;
    rc = SPI_register_relation(enr);
    if (rc !== SPI_OK_REL_REGISTER) {
      return rc;
    }
  }
  if (tdata.tg_oldtable) {
    const enr: EphemeralNamedRelationData = new EphemeralNamedRelationData();
    let rc: number = 0;
    enr.name = tdata.tg_trigger.tgoldtable;
    enr.reliddesc = tdata.tg_relation.rd_id;
    enr.tupdesc = null;
    enr.enrtype = ENR_NAMED_TUPLESTORE;
    enr.enrtuples = Number(tuplestore_tuple_count(tdata.tg_oldtable));
    enr.reldata = tdata.tg_oldtable;
    rc = SPI_register_relation(enr);
    if (rc !== SPI_OK_REL_REGISTER) {
      return rc;
    }
  }
  return SPI_OK_TD_REGISTER;
}

// logical.c
//    PostgreSQL logical decoding coordination
//
// Copyright (c) 2012-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/replication/logical/logical.c
//
// NOTES
//   This file coordinates interaction between the various modules that
//   together provide logical decoding, primarily by providing so
//   called LogicalDecodingContexts. The goal is to encapsulate most of the
//   internal complexity for consumers of logical decoding, so they can
//   create and consume a changestream with a low amount of code. Builtin
//   consumers are the walsender and SQL SRF interface, but it's possible to
//   add further ones without changing core code, e.g. to consume changes in
//   a bgworker.
//
//   The idea is that a consumer provides three callbacks, one to read WAL,
//   one to prepare a data write, and a final one for actually writing since
//   their implementation depends on the type of consumer.  Check
//   logicalfuncs.c for an example implementation of a fairly simple consumer
//   and an implementation of a WAL reading callback that's suitable for
//   simple consumers.
import { GetTopTransactionIdIfAny, IsTransactionOrTransactionBlock, IsTransactionState, set_CheckXidAlive, set_bsysscan } from '../../access/transam/xact.ts';
import { RecoveryInProgress, wal_segment_size } from '../../access/transam/xlog.ts';
import { XLogBeginRead, XLogReadRecord, XLogReaderAllocate, XLogReaderFree } from '../../access/transam/xlogreader.ts';
import { read_local_xlog_page, wal_segment_close, wal_segment_open } from '../../access/transam/xlogutils.ts';
import { AmRepackWorker } from '../../commands/repack_worker.ts';
import { list_free } from '../../nodes/list.ts';
import { LogicalDecodingProcessRecord } from './decode.ts';
import { IsLogicalDecodingEnabled } from './logicalctl.ts';
import { ReorderBufferAllocate, ReorderBufferFree } from './reorderbuffer.ts';
import { IsSyncingReplicationSlots } from './slotsync.ts';
import { AllocateSnapshotBuilder, FreeSnapshotBuilder, SnapBuildCurrentState, SnapBuildSetTwoPhaseAt } from './snapbuild.ts';
import { CheckSlotRequirements, MyReplicationSlot, ReplicationSlotMarkDirty, ReplicationSlotReserveWal, ReplicationSlotSave, ReplicationSlotsComputeRequiredLSN, ReplicationSlotsComputeRequiredXmin, WaitForStandbyConfirmation } from '../slot.ts';
import { GetOldestSafeDecodingTransactionId } from '../../storage/ipc/procarray.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { MyProc, ProcGlobal } from '../../storage/lmgr/proc.ts';
import { pgstat_report_replslot } from '../../utils/activity/pgstat_replslot.ts';
import { namestrcpy } from '../../utils/adt/name.ts';
import { SplitGUCList } from '../../utils/adt/varlena.ts';
import { InvalidateSystemCaches } from '../../utils/cache/inval.ts';
import { errcode, errcontext_msg, errdetail, errdetail_log, errhint, errmsg, error_context_stack, format_elog_string, pre_format_elog_string, set_error_context_stack } from '../../utils/error/elog.ts';
import { load_external_function } from '../../utils/fmgr/dfmgr.ts';
import { MyDatabaseId } from '../../utils/init/globals.ts';
import { MyBackendType } from '../../utils/init/miscinit.ts';
import { guc_free, guc_strdup, set_GUC_check_errdetail_string } from '../../utils/misc/guc.ts';
import { InjectionPointRun } from '../../utils/misc/injection_point.ts';
import { CurrentMemoryContext, MemoryContextDelete, pstrdup } from '../../utils/mmgr/mcxt.ts';
import { makeStringInfo } from '../../../common/stringinfo.ts';
import { InvalidTransactionId } from '../../../include/access/transam.ts';
import { TransactionIdPrecedesOrEquals } from '../../../include/access/transam.inline.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { XLogReaderRoutine } from '../../../include/access/xlogreader.ts';
import { NameData } from '../../../include/c.ts';
import { B_BACKEND } from '../../../include/miscadmin.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { PgStat_StatReplSlotEntry } from '../../../include/pgstat.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { LogicalDecodingContext } from '../../../include/replication/logical.ts';
import { SNAPBUILD_CONSISTENT } from '../../../include/replication/snapbuild.ts';
import { LWLockPadded, LW_EXCLUSIVE } from '../../../include/storage/lwlock.ts';
import { PROC_IN_LOGICAL_DECODING } from '../../../include/storage/proc.ts';
import { ErrorContextCallback, LOG } from '../../../include/utils/elog.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Layout, Ptr, Struct, elemAt, intPtr, refAt, setPlain, shr64, struct } from '../../../runtime/c.ts';
import { catchError, elog, ereport, rethrow, tryEnd, tryStart } from '../../../runtime/error.ts';
import { errno, strcmp } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS, spinOff, spinOn } from '../../../runtime/process.ts';
import { testing } from '../../../runtime/testing.ts';
import type { ReplOriginId, XLogRecPtr, XLogSegNo } from '../../../include/access/xlogdefs.ts';
import type { XLogRecord } from '../../../include/access/xlogrecord.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { LogicalOutputPluginWriterPrepareWrite, LogicalOutputPluginWriterUpdateProgress, LogicalOutputPluginWriterWrite } from '../../../include/replication/logical.ts';
import type { LogicalOutputPluginInit, OutputPluginCallbacks, OutputPluginOptions } from '../../../include/replication/output_plugin.ts';
import type { ReorderBuffer, ReorderBufferChange, ReorderBufferTXN } from '../../../include/replication/reorderbuffer.ts';
import type { ReplicationSlot } from '../../../include/replication/slot.ts';
import type { GucSource } from '../../../include/utils/guc.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** data for errcontext callback */
export class LogicalErrorCallbackState extends Struct {
  ctx: LogicalDecodingContext = null;
  callback_name: Ptr = null;
  report_location: XLogRecPtr = 0;
  $copy(s: any): void { this.ctx = s.ctx; this.callback_name = s.callback_name; this.report_location = s.report_location; }
  $clear(): void { this.ctx = null; this.callback_name = null; this.report_location = 0; }
  static at(p: LogicalErrorCallbackState, i: number): LogicalErrorCallbackState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["ctx", 0, "ptr", 0], ["callback_name", 8, "ptr", 0], ["report_location", 16, "un64", 0]];
}

/** For error reports. */
const $c = 'logical.c';

// data for errcontext callback
// GUC variables
export let output_plugin_libraries_string: Ptr = null;
export function set_output_plugin_libraries_string(v: Ptr): Ptr { return (output_plugin_libraries_string = v); }

// wrappers around output plugin callbacks

// streaming callbacks

// callback to update txn's progress

/** check_hook: validate new output_plugin_libraries value */
export function check_output_plugin_libraries(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  let copy: Ptr = null;
  const components = [null] as Arr<List>;
  let ok: boolean = true;
  copy = guc_strdup(LOG, newval[0]);
  if (copy === null) {
    return false;
  }
  // XXX SplitGUCList won't respect guc_malloc requirements, but this is
  // consistent with other check_hook implementations...
  if (!SplitGUCList(copy, 44 /* ',' */, components)) {
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("List syntax is invalid."));
    ok = false;
  }
  // Like with related GUC_LIST_QUOTE variables, we check only syntax here
  // and not the existence of the plugins themselves.
  list_free(components[0]);
  guc_free(copy);
  return ok;
}

/**
 * Make sure the current settings & environment are capable of doing logical
 * decoding.
 */
export function CheckLogicalDecodingRequirements(repack: boolean): void {
  CheckSlotRequirements(repack);
  // NB: Adding a new requirement likely means that RestoreSlotFromDisk()
  // needs the same check.
  if (MyDatabaseId === InvalidOid) {
    throw ereport(21, $c, 161, 'CheckLogicalDecodingRequirements')(errcode(325), errmsg("logical decoding requires a database connection"));
  }
  // CheckSlotRequirements() has already checked if wal_level >= 'replica'
  // Check if logical decoding is available on standby
  if (RecoveryInProgress() && !IsLogicalDecodingEnabled()) {
    throw ereport(21, $c, 170, 'CheckLogicalDecodingRequirements')(errcode(325), errmsg("logical decoding on standby requires \"effective_wal_level\" >= \"logical\" on the primary"), errhint("Set \"wal_level\" >= \"logical\" or create at least one logical slot when \"wal_level\" = \"replica\"."));
  }
}

/**
 * Helper function for CreateInitDecodingContext() and
 * CreateDecodingContext() performing common tasks.
 */
export function StartupDecodingContext(output_plugin_options: List, start_lsn: XLogRecPtr, xmin_horizon: TransactionId, need_full_snapshot: boolean, fast_forward: boolean, in_create: boolean, for_repack: boolean, xl_routine: XLogReaderRoutine, prepare_write: LogicalOutputPluginWriterPrepareWrite, do_write: LogicalOutputPluginWriterWrite, update_progress: LogicalOutputPluginWriterUpdateProgress): LogicalDecodingContext {
  let slot: ReplicationSlot = null;
  let context: MemoryContextData = null;
  let old_context: MemoryContextData = null;
  let ctx: LogicalDecodingContext = null;
  // shorter lines...
  slot = MyReplicationSlot;
  context = AllocSetContextCreateInternal(CurrentMemoryContext, $("Logical decoding context"), 0, 8192, 8388608);
  old_context = MemoryContextSwitchTo(context);
  ctx = new LogicalDecodingContext();
  ctx.context = context;
  // (re-)load output plugins, so we detect a bad (removed) output plugin
  // now.
  if (!fast_forward) {
    // Before loading this library, make sure it's been blessed for
    // logical decoding.
    const plugin: Ptr = slot.data.plugin.data;
    let plugin_allowed: boolean = false;
    if (strcmp(plugin, $("pgrepack")) === 0) {
      // REPACK is a special case -- print a more helpful error message
      // here if we're not being called in the correct context.
      if (!for_repack || !AmRepackWorker()) {
        throw ereport(21, $c, 229, 'StartupDecodingContext')(errcode(1088), errmsg("unsupported use of logical decoding plugin \"%s\"", "pgrepack"), errdetail("This plugin can only be used by %s.", "REPACK (CONCURRENTLY)"));
      }
      plugin_allowed = true;
    } else if (output_plugin_libraries_string !== null && output_plugin_libraries_string.$m.i8[output_plugin_libraries_string.$o] !== 0) {
      // Check this plugin against output_plugin_libraries.
      let rawstring: Ptr = null;
      const elemlist = [null] as Arr<List>;
      // Need a modifiable copy
      rawstring = pstrdup(output_plugin_libraries_string);
      // The check_hook should have already handled syntax errors.
      if (!SplitGUCList(rawstring, 44 /* ',' */, elemlist)) {
        throw elog(21, $c, 250, 'StartupDecodingContext')("internal error: invalid output_plugin_libraries syntax after check_hook");
      }
      {
        let allowed: Ptr = null;
        let allowed__outerloop: Ptr = intPtr(1);
        for (; allowed__outerloop; allowed__outerloop = null) {
          for (let allowed__state = { l: elemlist[0], i: 0 } as ForEachState; allowed__state.l !== null && allowed__state.i < allowed__state.l.length && (allowed = ListCell.at(allowed__state.l.elements, allowed__state.i).ptr_value, true); allowed__state.i++) {
            if (strcmp(allowed, plugin) === 0) {
              plugin_allowed = true;
              break;
            }
          }
        }
      }
      list_free(elemlist[0]);
      pfree(rawstring);
    }
    if (!plugin_allowed) {
      // Use the same error message as check_restricted_library_name(),
      // but provide additional context for the DBA in the logs. (The
      // HINT will be sent to the client, but that's not a secret.)
      throw ereport(21, $c, 272, 'StartupDecodingContext')(errcode(16797828), errmsg("library \"%s\" may not be used as an output plugin", plugin), errdetail_log("The configuration parameter \"%s\" (currently '%s') does not name this library as a trusted output plugin.", "output_plugin_libraries", output_plugin_libraries_string), errhint("If it is safe for all REPLICATION users to use this library as an output plugin, add it to \"%s\" and reload the server configuration.", "output_plugin_libraries"));
      /* - translator: The second %s is the value of the output_plugin_libraries GUC, which may contain whitespace, commas, and double-quotes (") */
    }
    LoadOutputPlugin(ctx.callbacks, plugin);
  }
  // Now that the slot's xmin has been set, we can announce ourselves as a
  // logical decoding backend which doesn't need to be checked individually
  // when computing the xmin horizon because the xmin is enforced via
  // replication slots.
  //
  // We can only do so if we're outside of a transaction (i.e. the case when
  // streaming changes via walsender), otherwise an already setup
  // snapshot/xid would end up being ignored. That's not a particularly
  // bothersome restriction since the SQL interface can't be used for
  // streaming anyway.
  if (!IsTransactionOrTransactionBlock()) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
    MyProc.statusFlags |= PROC_IN_LOGICAL_DECODING;
    ProcGlobal.statusFlags.$put(MyProc.pgxactoff, MyProc.statusFlags);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  }
  ctx.slot = slot;
  ctx.reader = XLogReaderAllocate(wal_segment_size, null, xl_routine, ctx);
  if (ctx.reader === null) {
    throw ereport(21, $c, 311, 'StartupDecodingContext')(errcode(8389), errmsg("out of memory"), errdetail("Failed while allocating a WAL reading processor."));
  }
  ctx.reorder = ReorderBufferAllocate();
  ctx.snapshot_builder = AllocateSnapshotBuilder(ctx.reorder, xmin_horizon, start_lsn, need_full_snapshot, in_create, slot.$m.getUn64(slot.$o + 128 /* data.two_phase_at */));
  ctx.reorder.private_data = ctx;
  // wrap output plugin callbacks, so we can add error context information
  ctx.reorder.begin = begin_cb_wrapper;
  ctx.reorder.apply_change = change_cb_wrapper;
  ctx.reorder.apply_truncate = truncate_cb_wrapper;
  ctx.reorder.commit = commit_cb_wrapper;
  ctx.reorder.message = message_cb_wrapper;
  // To support streaming, we require start/stop/abort/commit/change
  // callbacks. The message and truncate callbacks are optional, similar to
  // regular output plugins. We however enable streaming when at least one
  // of the methods is enabled so that we can easily identify missing
  // methods.
  //
  // We decide it here, but only check it later in the wrappers.
  ctx.streaming = ctx.callbacks.stream_start_cb !== null || ctx.callbacks.stream_stop_cb !== null || ctx.callbacks.stream_abort_cb !== null || ctx.callbacks.stream_commit_cb !== null || ctx.callbacks.stream_change_cb !== null || ctx.callbacks.stream_message_cb !== null || ctx.callbacks.stream_truncate_cb !== null;
  // streaming callbacks
  //
  // stream_message and stream_truncate callbacks are optional, so we do not
  // fail with ERROR when missing, but the wrappers simply do nothing. We
  // must set the ReorderBuffer callbacks to something, otherwise the calls
  // from there will crash (we don't want to move the checks there).
  ctx.reorder.stream_start = stream_start_cb_wrapper;
  ctx.reorder.stream_stop = stream_stop_cb_wrapper;
  ctx.reorder.stream_abort = stream_abort_cb_wrapper;
  ctx.reorder.stream_prepare = stream_prepare_cb_wrapper;
  ctx.reorder.stream_commit = stream_commit_cb_wrapper;
  ctx.reorder.stream_change = stream_change_cb_wrapper;
  ctx.reorder.stream_message = stream_message_cb_wrapper;
  ctx.reorder.stream_truncate = stream_truncate_cb_wrapper;
  // To support two-phase logical decoding, we require
  // begin_prepare/prepare/commit-prepare/abort-prepare callbacks. The
  // filter_prepare callback is optional. We however enable two-phase
  // logical decoding when at least one of the methods is enabled so that we
  // can easily identify missing methods.
  //
  // We decide it here, but only check it later in the wrappers.
  ctx.twophase = ctx.callbacks.begin_prepare_cb !== null || ctx.callbacks.prepare_cb !== null || ctx.callbacks.commit_prepared_cb !== null || ctx.callbacks.rollback_prepared_cb !== null || ctx.callbacks.stream_prepare_cb !== null || ctx.callbacks.filter_prepare_cb !== null;
  // Callback to support decoding at prepare time.
  ctx.reorder.begin_prepare = begin_prepare_cb_wrapper;
  ctx.reorder.prepare = prepare_cb_wrapper;
  ctx.reorder.commit_prepared = commit_prepared_cb_wrapper;
  ctx.reorder.rollback_prepared = rollback_prepared_cb_wrapper;
  // Callback to support updating progress during sending data of a
  // transaction (and its subtransactions) to the output plugin.
  ctx.reorder.update_progress_txn = update_progress_txn_cb_wrapper;
  ctx.out = makeStringInfo();
  ctx.prepare_write = prepare_write;
  ctx.write = do_write;
  ctx.update_progress = update_progress;
  ctx.output_plugin_options = output_plugin_options;
  ctx.fast_forward = fast_forward;
  MemoryContextSwitchTo(old_context);
  return ctx;
}

/**
 * Create a new decoding context, for a new logical slot.
 *
 * plugin -- contains the name of the output plugin
 * output_plugin_options -- contains options passed to the output plugin
 * need_full_snapshot -- if true, must obtain a snapshot able to read all
 *   tables; if false, one that can read only catalogs is acceptable.
 * for_repack -- if true, we're going to be decoding for REPACK.
 * restart_lsn -- if given as invalid, it's this routine's responsibility to
 *   mark WAL as reserved by setting a convenient restart_lsn for the slot.
 *   Otherwise, we set for decoding to start from the given LSN without
 *   marking WAL reserved beforehand.  In that scenario, it's up to the
 *   caller to guarantee that WAL remains available.
 * xl_routine -- XLogReaderRoutine for underlying XLogReader
 * prepare_write, do_write, update_progress --
 *   callbacks that perform the use-case dependent, actual, work.
 *
 * Needs to be called while in a memory context that's at least as long lived
 * as the decoding context because further memory contexts will be created
 * inside it.
 *
 * Returns an initialized decoding context after calling the output plugin's
 * startup function.
 */
export function CreateInitDecodingContext(plugin: Ptr, output_plugin_options: List, need_full_snapshot: boolean, for_repack: boolean, restart_lsn: XLogRecPtr, xl_routine: XLogReaderRoutine, prepare_write: LogicalOutputPluginWriterPrepareWrite, do_write: LogicalOutputPluginWriterWrite, update_progress: LogicalOutputPluginWriterUpdateProgress): LogicalDecodingContext {
  let xmin_horizon: TransactionId = InvalidTransactionId;
  let slot: ReplicationSlot = null;
  let ctx: LogicalDecodingContext = null;
  let old_context: MemoryContextData = null;
  // On a standby, this check is also required while creating the slot.
  // Check the comments in the function.
  CheckLogicalDecodingRequirements(for_repack);
  // shorter lines...
  slot = MyReplicationSlot;
  // first some sanity checks that are unlikely to be violated
  if (slot === null) {
    throw elog(21, $c, 461, 'CreateInitDecodingContext')("cannot perform logical decoding without an acquired slot");
  }
  if (plugin === null) {
    throw elog(21, $c, 464, 'CreateInitDecodingContext')("cannot initialize logical decoding without a specified plugin");
  }
  // Make sure the passed slot is suitable. These are user facing errors.
  if (slot.$m.getU32(slot.$o + 88 /* data.database */) === 0) {
    throw ereport(21, $c, 468, 'CreateInitDecodingContext')(errcode(325), errmsg("cannot use physical replication slot for logical decoding"));
  }
  if (slot.$m.getU32(slot.$o + 88 /* data.database */) !== MyDatabaseId) {
    throw ereport(21, $c, 473, 'CreateInitDecodingContext')(errcode(325), errmsg("replication slot \"%s\" was not created in this database", slot.data.data));
  }
  if (IsTransactionState() && GetTopTransactionIdIfAny() !== InvalidTransactionId) {
    throw ereport(21, $c, 480, 'CreateInitDecodingContext')(errcode(16777538), errmsg("cannot create logical replication slot in transaction that has performed writes"));
  }
  const plugin_name = NameData.alloc();
  // Register output plugin name with slot.  We need the mutex to avoid
  // concurrent reading of a partially copied string.  But we don't want any
  // complicated code while holding a spinlock, so do namestrcpy() outside.
  namestrcpy(plugin_name, plugin);
  spinOn(slot.$m, slot.$o);
  setPlain(slot.data.plugin, plugin_name, 64);
  spinOff(slot.$m, slot.$o);
  if (restart_lsn === 0) {
    ReplicationSlotReserveWal();
  } else {
    spinOn(slot.$m, slot.$o);
    slot.$m.setUn64(slot.$o + 104 /* data.restart_lsn */, restart_lsn);
    spinOff(slot.$m, slot.$o);
  }
  // This is a bit tricky: We need to determine a safe xmin horizon to start
  // decoding from, to avoid starting from a running xacts record referring
  // to xids whose rows have been vacuumed or pruned
  // already. GetOldestSafeDecodingTransactionId() returns such a value, but
  // without further interlock its return value might immediately be out of
  // date.
  //
  // So we have to acquire both the ReplicationSlotControlLock and the
  // ProcArrayLock to prevent concurrent computation and update of new xmin
  // horizons by other backends, get the safe decoding xid, and inform the
  // slot machinery about the new limit. Once that's done both locks can be
  // released as the slot machinery now is protecting against vacuum.
  //
  // Note that, temporarily, the data, not just the catalog, xmin has to be
  // reserved if a data snapshot is to be exported.  Otherwise the initial
  // data snapshot created here is not guaranteed to be valid. After that
  // the data xmin doesn't need to be managed anymore and the global xmin
  // should be recomputed. As we are fine with losing the pegged data xmin
  // after crash - no chance a snapshot would get exported anymore - we can
  // get away with just setting the slot's
  // effective_xmin. ReplicationSlotRelease will reset it again.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_EXCLUSIVE);
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
  xmin_horizon = GetOldestSafeDecodingTransactionId(!need_full_snapshot);
  spinOn(slot.$m, slot.$o);
  slot.effective_catalog_xmin = xmin_horizon;
  slot.$m.setU32(slot.$o + 100 /* data.catalog_xmin */, xmin_horizon);
  if (need_full_snapshot) {
    slot.effective_xmin = xmin_horizon;
  }
  spinOff(slot.$m, slot.$o);
  ReplicationSlotsComputeRequiredXmin(true);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
  ReplicationSlotMarkDirty();
  ReplicationSlotSave();
  ctx = StartupDecodingContext(null, restart_lsn, xmin_horizon, need_full_snapshot, false, true, for_repack, xl_routine, prepare_write, do_write, update_progress);
  // call output plugin initialization callback
  old_context = MemoryContextSwitchTo(ctx.context);
  if (ctx.callbacks.startup_cb !== null) {
    startup_cb_wrapper(ctx, ctx.options, true);
  }
  MemoryContextSwitchTo(old_context);
  // We allow decoding of prepared transactions when the two_phase is
  // enabled at the time of slot creation, or when the two_phase option is
  // given at the streaming start, provided the plugin supports all the
  // callbacks for two-phase.
  ctx.twophase = (+ctx.twophase & +slot.$m.getBool(slot.$o + 136 /* data.two_phase */)) !== 0;
  ctx.reorder.output_rewrites = ctx.options.receive_rewrites;
  return ctx;
}

/**
 * Create a new decoding context, for a logical slot that has previously been
 * used already.
 *
 * start_lsn
 *   The LSN at which to start decoding.  If InvalidXLogRecPtr, restart
 *   from the slot's confirmed_flush; otherwise, start from the specified
 *   location (but move it forwards to confirmed_flush if it's older than
 *   that, see below).
 *
 * output_plugin_options
 *   options passed to the output plugin.
 *
 * fast_forward
 *   bypass the generation of logical changes.
 *
 * xl_routine
 *   XLogReaderRoutine used by underlying xlogreader
 *
 * prepare_write, do_write, update_progress
 *   callbacks that have to be filled to perform the use-case dependent,
 *   actual work.
 *
 * Needs to be called while in a memory context that's at least as long lived
 * as the decoding context because further memory contexts will be created
 * inside it.
 *
 * Returns an initialized decoding context after calling the output plugin's
 * startup function.
 */
export function CreateDecodingContext(start_lsn: XLogRecPtr, output_plugin_options: List, fast_forward: boolean, xl_routine: XLogReaderRoutine, prepare_write: LogicalOutputPluginWriterPrepareWrite, do_write: LogicalOutputPluginWriterWrite, update_progress: LogicalOutputPluginWriterUpdateProgress): LogicalDecodingContext {
  let ctx: LogicalDecodingContext = null;
  let slot: ReplicationSlot = null;
  let old_context: MemoryContextData = null;
  // shorter lines...
  slot = MyReplicationSlot;
  // first some sanity checks that are unlikely to be violated
  if (slot === null) {
    throw elog(21, $c, 620, 'CreateDecodingContext')("cannot perform logical decoding without an acquired slot");
  }
  // make sure the passed slot is suitable, these are user facing errors
  if (slot.$m.getU32(slot.$o + 88 /* data.database */) === 0) {
    throw ereport(21, $c, 624, 'CreateDecodingContext')(errcode(325), errmsg("cannot use physical replication slot for logical decoding"));
  }
  // We need to access the system tables during decoding to build the
  // logical changes unless we are in fast_forward mode where no changes are
  // generated.
  if (slot.$m.getU32(slot.$o + 88 /* data.database */) !== MyDatabaseId && !fast_forward) {
    throw ereport(21, $c, 634, 'CreateDecodingContext')(errcode(325), errmsg("replication slot \"%s\" was not created in this database", slot.data.data));
  }
  // The slots being synced from the primary can't be used for decoding as
  // they are used after failover. However, we do allow advancing the LSNs
  // during the synchronization of slots. See update_local_synced_slot.
  if (RecoveryInProgress() && slot.$m.getBool(slot.$o + 201 /* data.synced */) && !IsSyncingReplicationSlots()) {
    throw ereport(21, $c, 645, 'CreateDecodingContext')(errcode(325), errmsg("cannot use replication slot \"%s\" for logical decoding", slot.data.data), errdetail("This replication slot is being synchronized from the primary server."), errhint("Specify another replication slot."));
  }
  // slot must be valid to allow decoding
  if (start_lsn === 0) {
    // continue from last position
    start_lsn = slot.$m.getUn64(slot.$o + 120 /* data.confirmed_flush */);
  } else if (start_lsn < slot.$m.getUn64(slot.$o + 120 /* data.confirmed_flush */)) {
    // It might seem like we should error out in this case, but it's
    // pretty common for a client to acknowledge a LSN it doesn't have to
    // do anything for, and thus didn't store persistently, because the
    // xlog records didn't result in anything relevant for logical
    // decoding. Clients have to be able to do that to support synchronous
    // replication.
    //
    // Starting at a different LSN than requested might not catch certain
    // kinds of client errors; so the client may wish to check that
    // confirmed_flush_lsn matches its expectations.
    elog(15, $c, 675, 'CreateDecodingContext')?.("%X/%08X has been already streamed, forwarding to %X/%08X", shr64(start_lsn, 32) >>> 0, start_lsn >>> 0, shr64(slot.$m.getUn64(slot.$o + 120 /* data.confirmed_flush */), 32) >>> 0, slot.$m.getUn64(slot.$o + 120 /* data.confirmed_flush */) >>> 0);
    start_lsn = slot.$m.getUn64(slot.$o + 120 /* data.confirmed_flush */);
  }
  ctx = StartupDecodingContext(output_plugin_options, start_lsn, InvalidTransactionId, false, fast_forward, false, false, xl_routine, prepare_write, do_write, update_progress);
  // call output plugin initialization callback
  old_context = MemoryContextSwitchTo(ctx.context);
  if (ctx.callbacks.startup_cb !== null) {
    startup_cb_wrapper(ctx, ctx.options, false);
  }
  MemoryContextSwitchTo(old_context);
  // We allow decoding of prepared transactions when the two_phase is
  // enabled at the time of slot creation, or when the two_phase option is
  // given at the streaming start, provided the plugin supports all the
  // callbacks for two-phase.
  ctx.twophase = (+ctx.twophase & +(slot.$m.getBool(slot.$o + 136 /* data.two_phase */) || ctx.twophase_opt_given)) !== 0;
  // Mark slot to allow two_phase decoding if not already marked
  if (ctx.twophase && !slot.$m.getBool(slot.$o + 136 /* data.two_phase */)) {
    spinOn(slot.$m, slot.$o);
    slot.$m.setBool(slot.$o + 136 /* data.two_phase */, true);
    slot.$m.setUn64(slot.$o + 128 /* data.two_phase_at */, start_lsn);
    spinOff(slot.$m, slot.$o);
    ReplicationSlotMarkDirty();
    ReplicationSlotSave();
    SnapBuildSetTwoPhaseAt(ctx.snapshot_builder, start_lsn);
  }
  ctx.reorder.output_rewrites = ctx.options.receive_rewrites;
  ereport(MyBackendType === B_BACKEND ? 14 : 15, $c, 716, 'CreateDecodingContext')?.(errmsg("starting logical decoding for slot \"%s\"", slot.data.data), errdetail("Streaming transactions committing after %X/%08X, reading WAL from %X/%08X.", shr64(slot.$m.getUn64(slot.$o + 120 /* data.confirmed_flush */), 32) >>> 0, slot.$m.getUn64(slot.$o + 120 /* data.confirmed_flush */) >>> 0, shr64(slot.$m.getUn64(slot.$o + 104 /* data.restart_lsn */), 32) >>> 0, slot.$m.getUn64(slot.$o + 104 /* data.restart_lsn */) >>> 0));
  return ctx;
}

/** Returns true if a consistent initial decoding snapshot has been built. */
export function DecodingContextReady(ctx: LogicalDecodingContext): boolean {
  return (SnapBuildCurrentState(ctx.snapshot_builder) | 0) === SNAPBUILD_CONSISTENT;
}

/** Read from the decoding slot, until it is ready to start extracting changes. */
export function DecodingContextFindStartpoint(ctx: LogicalDecodingContext): void {
  const slot: ReplicationSlot = ctx.slot;
  // Initialize from where to start reading WAL.
  XLogBeginRead(ctx.reader, slot.$m.getUn64(slot.$o + 104 /* data.restart_lsn */));
  elog(14, $c, 746, 'DecodingContextFindStartpoint')?.("searching for logical decoding starting point, starting at %X/%08X", shr64(slot.$m.getUn64(slot.$o + 104 /* data.restart_lsn */), 32) >>> 0, slot.$m.getUn64(slot.$o + 104 /* data.restart_lsn */) >>> 0);
  // Wait for a consistent starting point
  for (;;) {
    let record: XLogRecord = null;
    const err = [null] as Arr<Ptr>;
    // the read_page callback waits for new WAL
    record = XLogReadRecord(ctx.reader, err);
    if (err[0]) {
      throw elog(21, $c, 758, 'DecodingContextFindStartpoint')("could not find logical decoding starting point: %s", err[0]);
    }
    if (record === null) {
      throw elog(21, $c, 760, 'DecodingContextFindStartpoint')("could not find logical decoding starting point");
    }
    LogicalDecodingProcessRecord(ctx, ctx.reader);
    // only continue till we found a consistent spot
    if (DecodingContextReady(ctx)) {
      break;
    }
    CHECK_FOR_INTERRUPTS();
  }
  spinOn(slot.$m, slot.$o);
  slot.$m.setUn64(slot.$o + 120 /* data.confirmed_flush */, ctx.reader.EndRecPtr);
  if (slot.$m.getBool(slot.$o + 136 /* data.two_phase */)) {
    slot.$m.setUn64(slot.$o + 128 /* data.two_phase_at */, ctx.reader.EndRecPtr);
  }
  spinOff(slot.$m, slot.$o);
}

/**
 * Free a previously allocated decoding context, invoking the shutdown
 * callback if necessary.
 */
export function FreeDecodingContext(ctx: LogicalDecodingContext): void {
  if (ctx.callbacks.shutdown_cb !== null) {
    shutdown_cb_wrapper(ctx);
  }
  ReorderBufferFree(ctx.reorder);
  FreeSnapshotBuilder(ctx.snapshot_builder);
  XLogReaderFree(ctx.reader);
  MemoryContextDelete(ctx.context);
}

/** Prepare a write using the context's output routine. */
export function OutputPluginPrepareWrite(ctx: LogicalDecodingContext, last_write: boolean): void {
  if (!ctx.accept_writes) {
    throw elog(21, $c, 801, 'OutputPluginPrepareWrite')("writes are only accepted in commit, begin and change callbacks");
  }
  ctx.prepare_write(ctx, ctx.write_location, ctx.write_xid, last_write);
  ctx.prepared_write = true;
}

/** Perform a write using the context's output routine. */
export function OutputPluginWrite(ctx: LogicalDecodingContext, last_write: boolean): void {
  if (!ctx.prepared_write) {
    throw elog(21, $c, 814, 'OutputPluginWrite')("OutputPluginPrepareWrite needs to be called before OutputPluginWrite");
  }
  ctx.write(ctx, ctx.write_location, ctx.write_xid, last_write);
  ctx.prepared_write = false;
}

/** Update progress tracking (if supported). */
export function OutputPluginUpdateProgress(ctx: LogicalDecodingContext, skipped_xact: boolean): void {
  if (ctx.update_progress === null) {
    return;
  }
  ctx.update_progress(ctx, ctx.write_location, ctx.write_xid, skipped_xact);
}

/**
 * Load the output plugin, lookup its output plugin init function, and check
 * that it provides the required callbacks. The caller must have checked that
 * the current user has the necessary privileges to load the given plugin;
 * standard LOAD restrictions are not applied here.
 */
export function LoadOutputPlugin(callbacks: OutputPluginCallbacks, plugin: Ptr): void {
  let plugin_init: LogicalOutputPluginInit = null;
  plugin_init = load_external_function(plugin, $("_PG_output_plugin_init"), false, null);
  if (plugin_init === null) {
    throw elog(21, $c, 849, 'LoadOutputPlugin')("output plugins have to declare the _PG_output_plugin_init symbol");
  }
  // ask the output plugin to fill the callback struct
  plugin_init(callbacks);
  if (callbacks.begin_cb === null) {
    throw elog(21, $c, 855, 'LoadOutputPlugin')("output plugins have to register a begin callback");
  }
  if (callbacks.change_cb === null) {
    throw elog(21, $c, 857, 'LoadOutputPlugin')("output plugins have to register a change callback");
  }
  if (callbacks.commit_cb === null) {
    throw elog(21, $c, 859, 'LoadOutputPlugin')("output plugins have to register a commit callback");
  }
}

export function output_plugin_error_callback(arg: any): void {
  const state_: LogicalErrorCallbackState = arg;
  // not all callbacks have an associated LSN
  if (state_.report_location !== 0) {
    errcontext_msg("slot \"%s\", output plugin \"%s\", in the %s callback, associated LSN %X/%08X", state_.ctx.slot.data.data, state_.ctx.slot.data.plugin.data, state_.callback_name, shr64(state_.report_location, 32) >>> 0, state_.report_location >>> 0);
  } else {
    errcontext_msg("slot \"%s\", output plugin \"%s\", in the %s callback", state_.ctx.slot.data.data, state_.ctx.slot.data.plugin.data, state_.callback_name);
  }
}

export function startup_cb_wrapper(ctx: LogicalDecodingContext, opt: OutputPluginOptions, is_init: boolean): void {
  const state_ = new LogicalErrorCallbackState();
  // Push callback + info on the error context stack
  state_.ctx = ctx;
  state_.callback_name = $("startup");
  state_.report_location = InvalidXLogRecPtr;
  const errcallback = new ErrorContextCallback();
  errcallback.callback = output_plugin_error_callback;
  errcallback.arg = state_;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // set output state
  ctx.accept_writes = false;
  ctx.end_xact = false;
  // do the actual work: call callback
  ctx.callbacks.startup_cb(ctx, opt, is_init);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
}

export function shutdown_cb_wrapper(ctx: LogicalDecodingContext): void {
  const state_ = new LogicalErrorCallbackState();
  // Push callback + info on the error context stack
  state_.ctx = ctx;
  state_.callback_name = $("shutdown");
  state_.report_location = InvalidXLogRecPtr;
  const errcallback = new ErrorContextCallback();
  errcallback.callback = output_plugin_error_callback;
  errcallback.arg = state_;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // set output state
  ctx.accept_writes = false;
  ctx.end_xact = false;
  // do the actual work: call callback
  ctx.callbacks.shutdown_cb(ctx);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
}

/**
 * Callbacks for ReorderBuffer which add in some more information and then call
 * output_plugin.h plugins.
 */
export function begin_cb_wrapper(cache: ReorderBuffer, txn: ReorderBufferTXN): void {
  const ctx: LogicalDecodingContext = cache.private_data;
  const state_ = new LogicalErrorCallbackState();
  // Push callback + info on the error context stack
  state_.ctx = ctx;
  state_.callback_name = $("begin");
  state_.report_location = txn.first_lsn;
  const errcallback = new ErrorContextCallback();
  errcallback.callback = output_plugin_error_callback;
  errcallback.arg = state_;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // set output state
  ctx.accept_writes = true;
  ctx.write_xid = txn.xid;
  ctx.write_location = txn.first_lsn;
  ctx.end_xact = false;
  // do the actual work: call callback
  ctx.callbacks.begin_cb(ctx, txn);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
}

export function commit_cb_wrapper(cache: ReorderBuffer, txn: ReorderBufferTXN, commit_lsn: XLogRecPtr): void {
  const ctx: LogicalDecodingContext = cache.private_data;
  const state_ = new LogicalErrorCallbackState();
  // Push callback + info on the error context stack
  state_.ctx = ctx;
  state_.callback_name = $("commit");
  state_.report_location = txn.final_lsn; // beginning of commit record
  const errcallback = new ErrorContextCallback();
  errcallback.callback = output_plugin_error_callback;
  errcallback.arg = state_;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // set output state
  ctx.accept_writes = true;
  ctx.write_xid = txn.xid;
  ctx.write_location = txn.end_lsn; // points to the end of the record
  ctx.end_xact = true;
  // do the actual work: call callback
  ctx.callbacks.commit_cb(ctx, txn, commit_lsn);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
}

/**
 * The functionality of begin_prepare is quite similar to begin with the
 * exception that this will have gid (global transaction id) information which
 * can be used by plugin. Now, we thought about extending the existing begin
 * but that would break the replication protocol and additionally this looks
 * cleaner.
 */
export function begin_prepare_cb_wrapper(cache: ReorderBuffer, txn: ReorderBufferTXN): void {
  const ctx: LogicalDecodingContext = cache.private_data;
  // We're only supposed to call this when two-phase commits are supported
  const state_ = new LogicalErrorCallbackState();
  // Push callback + info on the error context stack
  state_.ctx = ctx;
  state_.callback_name = $("begin_prepare");
  state_.report_location = txn.first_lsn;
  const errcallback = new ErrorContextCallback();
  errcallback.callback = output_plugin_error_callback;
  errcallback.arg = state_;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // set output state
  ctx.accept_writes = true;
  ctx.write_xid = txn.xid;
  ctx.write_location = txn.first_lsn;
  ctx.end_xact = false;
  // If the plugin supports two-phase commits then begin prepare callback is
  // mandatory
  if (ctx.callbacks.begin_prepare_cb === null) {
    throw ereport(21, $c, 1044, 'begin_prepare_cb_wrapper')(errcode(325), errmsg("logical replication at prepare time requires a %s callback", "begin_prepare_cb"));
  }
  // do the actual work: call callback
  ctx.callbacks.begin_prepare_cb(ctx, txn);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
}

export function prepare_cb_wrapper(cache: ReorderBuffer, txn: ReorderBufferTXN, prepare_lsn: XLogRecPtr): void {
  const ctx: LogicalDecodingContext = cache.private_data;
  // We're only supposed to call this when two-phase commits are supported
  const state_ = new LogicalErrorCallbackState();
  // Push callback + info on the error context stack
  state_.ctx = ctx;
  state_.callback_name = $("prepare");
  state_.report_location = txn.final_lsn; // beginning of prepare record
  const errcallback = new ErrorContextCallback();
  errcallback.callback = output_plugin_error_callback;
  errcallback.arg = state_;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // set output state
  ctx.accept_writes = true;
  ctx.write_xid = txn.xid;
  ctx.write_location = txn.end_lsn; // points to the end of the record
  ctx.end_xact = true;
  // If the plugin supports two-phase commits then prepare callback is
  // mandatory
  if (ctx.callbacks.prepare_cb === null) {
    throw ereport(21, $c, 1089, 'prepare_cb_wrapper')(errcode(325), errmsg("logical replication at prepare time requires a %s callback", "prepare_cb"));
  }
  // do the actual work: call callback
  ctx.callbacks.prepare_cb(ctx, txn, prepare_lsn);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
}

export function commit_prepared_cb_wrapper(cache: ReorderBuffer, txn: ReorderBufferTXN, commit_lsn: XLogRecPtr): void {
  const ctx: LogicalDecodingContext = cache.private_data;
  // We're only supposed to call this when two-phase commits are supported
  const state_ = new LogicalErrorCallbackState();
  // Push callback + info on the error context stack
  state_.ctx = ctx;
  state_.callback_name = $("commit_prepared");
  state_.report_location = txn.final_lsn; // beginning of commit record
  const errcallback = new ErrorContextCallback();
  errcallback.callback = output_plugin_error_callback;
  errcallback.arg = state_;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // set output state
  ctx.accept_writes = true;
  ctx.write_xid = txn.xid;
  ctx.write_location = txn.end_lsn; // points to the end of the record
  ctx.end_xact = true;
  // If the plugin support two-phase commits then commit prepared callback
  // is mandatory
  if (ctx.callbacks.commit_prepared_cb === null) {
    throw ereport(21, $c, 1134, 'commit_prepared_cb_wrapper')(errcode(325), errmsg("logical replication at prepare time requires a %s callback", "commit_prepared_cb"));
  }
  // do the actual work: call callback
  ctx.callbacks.commit_prepared_cb(ctx, txn, commit_lsn);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
}

export function rollback_prepared_cb_wrapper(cache: ReorderBuffer, txn: ReorderBufferTXN, prepare_end_lsn: XLogRecPtr, prepare_time: TimestampTz): void {
  const ctx: LogicalDecodingContext = cache.private_data;
  // We're only supposed to call this when two-phase commits are supported
  const state_ = new LogicalErrorCallbackState();
  // Push callback + info on the error context stack
  state_.ctx = ctx;
  state_.callback_name = $("rollback_prepared");
  state_.report_location = txn.final_lsn; // beginning of commit record
  const errcallback = new ErrorContextCallback();
  errcallback.callback = output_plugin_error_callback;
  errcallback.arg = state_;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // set output state
  ctx.accept_writes = true;
  ctx.write_xid = txn.xid;
  ctx.write_location = txn.end_lsn; // points to the end of the record
  ctx.end_xact = true;
  // If the plugin support two-phase commits then rollback prepared callback
  // is mandatory
  if (ctx.callbacks.rollback_prepared_cb === null) {
    throw ereport(21, $c, 1180, 'rollback_prepared_cb_wrapper')(errcode(325), errmsg("logical replication at prepare time requires a %s callback", "rollback_prepared_cb"));
  }
  // do the actual work: call callback
  ctx.callbacks.rollback_prepared_cb(ctx, txn, prepare_end_lsn, prepare_time);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
}

export function change_cb_wrapper(cache: ReorderBuffer, txn: ReorderBufferTXN, relation: RelationData, change: ReorderBufferChange): void {
  const ctx: LogicalDecodingContext = cache.private_data;
  const state_ = new LogicalErrorCallbackState();
  // Push callback + info on the error context stack
  state_.ctx = ctx;
  state_.callback_name = $("change");
  state_.report_location = change.lsn;
  const errcallback = new ErrorContextCallback();
  errcallback.callback = output_plugin_error_callback;
  errcallback.arg = state_;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // set output state
  ctx.accept_writes = true;
  ctx.write_xid = txn.xid;
  // Report this change's lsn so replies from clients can give an up-to-date
  // answer. This won't ever be enough (and shouldn't be!) to confirm
  // receipt of this transaction, but it might allow another transaction's
  // commit to be confirmed with one message.
  ctx.write_location = change.lsn;
  ctx.end_xact = false;
  ctx.callbacks.change_cb(ctx, txn, relation, change);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
}

export function truncate_cb_wrapper(cache: ReorderBuffer, txn: ReorderBufferTXN, nrelations: number, relations: Arr<RelationData>, change: ReorderBufferChange): void {
  const ctx: LogicalDecodingContext = cache.private_data;
  if (ctx.callbacks.truncate_cb === null) {
    return;
  }
  const state_ = new LogicalErrorCallbackState();
  // Push callback + info on the error context stack
  state_.ctx = ctx;
  state_.callback_name = $("truncate");
  state_.report_location = change.lsn;
  const errcallback = new ErrorContextCallback();
  errcallback.callback = output_plugin_error_callback;
  errcallback.arg = state_;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // set output state
  ctx.accept_writes = true;
  ctx.write_xid = txn.xid;
  // Report this change's lsn so replies from clients can give an up-to-date
  // answer. This won't ever be enough (and shouldn't be!) to confirm
  // receipt of this transaction, but it might allow another transaction's
  // commit to be confirmed with one message.
  ctx.write_location = change.lsn;
  ctx.end_xact = false;
  ctx.callbacks.truncate_cb(ctx, txn, nrelations, relations, change);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
}

export function filter_prepare_cb_wrapper(ctx: LogicalDecodingContext, xid: TransactionId, gid: Ptr): boolean {
  let ret: boolean = false;
  const state_ = new LogicalErrorCallbackState();
  // Push callback + info on the error context stack
  state_.ctx = ctx;
  state_.callback_name = $("filter_prepare");
  state_.report_location = InvalidXLogRecPtr;
  const errcallback = new ErrorContextCallback();
  errcallback.callback = output_plugin_error_callback;
  errcallback.arg = state_;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // set output state
  ctx.accept_writes = false;
  ctx.end_xact = false;
  // do the actual work: call callback
  ret = ctx.callbacks.filter_prepare_cb(ctx, xid, gid);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
  return ret;
}

export function filter_by_origin_cb_wrapper(ctx: LogicalDecodingContext, origin_id: ReplOriginId): boolean {
  let ret: boolean = false;
  const state_ = new LogicalErrorCallbackState();
  // Push callback + info on the error context stack
  state_.ctx = ctx;
  state_.callback_name = $("filter_by_origin");
  state_.report_location = InvalidXLogRecPtr;
  const errcallback = new ErrorContextCallback();
  errcallback.callback = output_plugin_error_callback;
  errcallback.arg = state_;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // set output state
  ctx.accept_writes = false;
  ctx.end_xact = false;
  // do the actual work: call callback
  ret = ctx.callbacks.filter_by_origin_cb(ctx, origin_id);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
  return ret;
}

export function message_cb_wrapper(cache: ReorderBuffer, txn: ReorderBufferTXN, message_lsn: XLogRecPtr, transactional: boolean, prefix: Ptr, message_size: number, message: Ptr): void {
  const ctx: LogicalDecodingContext = cache.private_data;
  if (ctx.callbacks.message_cb === null) {
    return;
  }
  const state_ = new LogicalErrorCallbackState();
  // Push callback + info on the error context stack
  state_.ctx = ctx;
  state_.callback_name = $("message");
  state_.report_location = message_lsn;
  const errcallback = new ErrorContextCallback();
  errcallback.callback = output_plugin_error_callback;
  errcallback.arg = state_;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // set output state
  ctx.accept_writes = true;
  ctx.write_xid = txn !== null ? txn.xid : InvalidTransactionId;
  ctx.write_location = message_lsn;
  ctx.end_xact = false;
  // do the actual work: call callback
  ctx.callbacks.message_cb(ctx, txn, message_lsn, transactional, prefix, message_size, message);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
}

export function stream_start_cb_wrapper(cache: ReorderBuffer, txn: ReorderBufferTXN, first_lsn: XLogRecPtr): void {
  const ctx: LogicalDecodingContext = cache.private_data;
  // We're only supposed to call this when streaming is supported.
  const state_ = new LogicalErrorCallbackState();
  // Push callback + info on the error context stack
  state_.ctx = ctx;
  state_.callback_name = $("stream_start");
  state_.report_location = first_lsn;
  const errcallback = new ErrorContextCallback();
  errcallback.callback = output_plugin_error_callback;
  errcallback.arg = state_;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // set output state
  ctx.accept_writes = true;
  ctx.write_xid = txn.xid;
  // Report this message's lsn so replies from clients can give an
  // up-to-date answer. This won't ever be enough (and shouldn't be!) to
  // confirm receipt of this transaction, but it might allow another
  // transaction's commit to be confirmed with one message.
  ctx.write_location = first_lsn;
  ctx.end_xact = false;
  // in streaming mode, stream_start_cb is required
  if (ctx.callbacks.stream_start_cb === null) {
    throw ereport(21, $c, 1412, 'stream_start_cb_wrapper')(errcode(325), errmsg("logical streaming requires a %s callback", "stream_start_cb"));
  }
  ctx.callbacks.stream_start_cb(ctx, txn);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
}

export function stream_stop_cb_wrapper(cache: ReorderBuffer, txn: ReorderBufferTXN, last_lsn: XLogRecPtr): void {
  const ctx: LogicalDecodingContext = cache.private_data;
  // We're only supposed to call this when streaming is supported.
  const state_ = new LogicalErrorCallbackState();
  // Push callback + info on the error context stack
  state_.ctx = ctx;
  state_.callback_name = $("stream_stop");
  state_.report_location = last_lsn;
  const errcallback = new ErrorContextCallback();
  errcallback.callback = output_plugin_error_callback;
  errcallback.arg = state_;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // set output state
  ctx.accept_writes = true;
  ctx.write_xid = txn.xid;
  // Report this message's lsn so replies from clients can give an
  // up-to-date answer. This won't ever be enough (and shouldn't be!) to
  // confirm receipt of this transaction, but it might allow another
  // transaction's commit to be confirmed with one message.
  ctx.write_location = last_lsn;
  ctx.end_xact = false;
  // in streaming mode, stream_stop_cb is required
  if (ctx.callbacks.stream_stop_cb === null) {
    throw ereport(21, $c, 1461, 'stream_stop_cb_wrapper')(errcode(325), errmsg("logical streaming requires a %s callback", "stream_stop_cb"));
  }
  ctx.callbacks.stream_stop_cb(ctx, txn);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
}

export function stream_abort_cb_wrapper(cache: ReorderBuffer, txn: ReorderBufferTXN, abort_lsn: XLogRecPtr): void {
  const ctx: LogicalDecodingContext = cache.private_data;
  // We're only supposed to call this when streaming is supported.
  const state_ = new LogicalErrorCallbackState();
  // Push callback + info on the error context stack
  state_.ctx = ctx;
  state_.callback_name = $("stream_abort");
  state_.report_location = abort_lsn;
  const errcallback = new ErrorContextCallback();
  errcallback.callback = output_plugin_error_callback;
  errcallback.arg = state_;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // set output state
  ctx.accept_writes = true;
  ctx.write_xid = txn.xid;
  ctx.write_location = abort_lsn;
  ctx.end_xact = true;
  // in streaming mode, stream_abort_cb is required
  if (ctx.callbacks.stream_abort_cb === null) {
    throw ereport(21, $c, 1502, 'stream_abort_cb_wrapper')(errcode(325), errmsg("logical streaming requires a %s callback", "stream_abort_cb"));
  }
  ctx.callbacks.stream_abort_cb(ctx, txn, abort_lsn);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
}

export function stream_prepare_cb_wrapper(cache: ReorderBuffer, txn: ReorderBufferTXN, prepare_lsn: XLogRecPtr): void {
  const ctx: LogicalDecodingContext = cache.private_data;
  // We're only supposed to call this when streaming and two-phase commits
  // are supported.
  const state_ = new LogicalErrorCallbackState();
  // Push callback + info on the error context stack
  state_.ctx = ctx;
  state_.callback_name = $("stream_prepare");
  state_.report_location = txn.final_lsn;
  const errcallback = new ErrorContextCallback();
  errcallback.callback = output_plugin_error_callback;
  errcallback.arg = state_;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // set output state
  ctx.accept_writes = true;
  ctx.write_xid = txn.xid;
  ctx.write_location = txn.end_lsn;
  ctx.end_xact = true;
  // in streaming mode with two-phase commits, stream_prepare_cb is required
  if (ctx.callbacks.stream_prepare_cb === null) {
    throw ereport(21, $c, 1547, 'stream_prepare_cb_wrapper')(errcode(325), errmsg("logical streaming at prepare time requires a %s callback", "stream_prepare_cb"));
  }
  ctx.callbacks.stream_prepare_cb(ctx, txn, prepare_lsn);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
}

export function stream_commit_cb_wrapper(cache: ReorderBuffer, txn: ReorderBufferTXN, commit_lsn: XLogRecPtr): void {
  const ctx: LogicalDecodingContext = cache.private_data;
  // We're only supposed to call this when streaming is supported.
  const state_ = new LogicalErrorCallbackState();
  // Push callback + info on the error context stack
  state_.ctx = ctx;
  state_.callback_name = $("stream_commit");
  state_.report_location = txn.final_lsn;
  const errcallback = new ErrorContextCallback();
  errcallback.callback = output_plugin_error_callback;
  errcallback.arg = state_;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // set output state
  ctx.accept_writes = true;
  ctx.write_xid = txn.xid;
  ctx.write_location = txn.end_lsn;
  ctx.end_xact = true;
  // in streaming mode, stream_commit_cb is required
  if (ctx.callbacks.stream_commit_cb === null) {
    throw ereport(21, $c, 1588, 'stream_commit_cb_wrapper')(errcode(325), errmsg("logical streaming requires a %s callback", "stream_commit_cb"));
  }
  ctx.callbacks.stream_commit_cb(ctx, txn, commit_lsn);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
}

export function stream_change_cb_wrapper(cache: ReorderBuffer, txn: ReorderBufferTXN, relation: RelationData, change: ReorderBufferChange): void {
  const ctx: LogicalDecodingContext = cache.private_data;
  // We're only supposed to call this when streaming is supported.
  const state_ = new LogicalErrorCallbackState();
  // Push callback + info on the error context stack
  state_.ctx = ctx;
  state_.callback_name = $("stream_change");
  state_.report_location = change.lsn;
  const errcallback = new ErrorContextCallback();
  errcallback.callback = output_plugin_error_callback;
  errcallback.arg = state_;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // set output state
  ctx.accept_writes = true;
  ctx.write_xid = txn.xid;
  // Report this change's lsn so replies from clients can give an up-to-date
  // answer. This won't ever be enough (and shouldn't be!) to confirm
  // receipt of this transaction, but it might allow another transaction's
  // commit to be confirmed with one message.
  ctx.write_location = change.lsn;
  ctx.end_xact = false;
  // in streaming mode, stream_change_cb is required
  if (ctx.callbacks.stream_change_cb === null) {
    throw ereport(21, $c, 1637, 'stream_change_cb_wrapper')(errcode(325), errmsg("logical streaming requires a %s callback", "stream_change_cb"));
  }
  ctx.callbacks.stream_change_cb(ctx, txn, relation, change);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
}

export function stream_message_cb_wrapper(cache: ReorderBuffer, txn: ReorderBufferTXN, message_lsn: XLogRecPtr, transactional: boolean, prefix: Ptr, message_size: number, message: Ptr): void {
  const ctx: LogicalDecodingContext = cache.private_data;
  // We're only supposed to call this when streaming is supported.
  // this callback is optional
  if (ctx.callbacks.stream_message_cb === null) {
    return;
  }
  const state_ = new LogicalErrorCallbackState();
  // Push callback + info on the error context stack
  state_.ctx = ctx;
  state_.callback_name = $("stream_message");
  state_.report_location = message_lsn;
  const errcallback = new ErrorContextCallback();
  errcallback.callback = output_plugin_error_callback;
  errcallback.arg = state_;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // set output state
  ctx.accept_writes = true;
  ctx.write_xid = txn !== null ? txn.xid : InvalidTransactionId;
  ctx.write_location = message_lsn;
  ctx.end_xact = false;
  // do the actual work: call callback
  ctx.callbacks.stream_message_cb(ctx, txn, message_lsn, transactional, prefix, message_size, message);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
}

export function stream_truncate_cb_wrapper(cache: ReorderBuffer, txn: ReorderBufferTXN, nrelations: number, relations: Arr<RelationData>, change: ReorderBufferChange): void {
  const ctx: LogicalDecodingContext = cache.private_data;
  // We're only supposed to call this when streaming is supported.
  // this callback is optional
  if (ctx.callbacks.stream_truncate_cb === null) {
    return;
  }
  const state_ = new LogicalErrorCallbackState();
  // Push callback + info on the error context stack
  state_.ctx = ctx;
  state_.callback_name = $("stream_truncate");
  state_.report_location = change.lsn;
  const errcallback = new ErrorContextCallback();
  errcallback.callback = output_plugin_error_callback;
  errcallback.arg = state_;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // set output state
  ctx.accept_writes = true;
  ctx.write_xid = txn.xid;
  // Report this change's lsn so replies from clients can give an up-to-date
  // answer. This won't ever be enough (and shouldn't be!) to confirm
  // receipt of this transaction, but it might allow another transaction's
  // commit to be confirmed with one message.
  ctx.write_location = change.lsn;
  ctx.end_xact = false;
  ctx.callbacks.stream_truncate_cb(ctx, txn, nrelations, relations, change);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
}

export function update_progress_txn_cb_wrapper(cache: ReorderBuffer, txn: ReorderBufferTXN, lsn: XLogRecPtr): void {
  const ctx: LogicalDecodingContext = cache.private_data;
  const state_ = new LogicalErrorCallbackState();
  // Push callback + info on the error context stack
  state_.ctx = ctx;
  state_.callback_name = $("update_progress_txn");
  state_.report_location = lsn;
  const errcallback = new ErrorContextCallback();
  errcallback.callback = output_plugin_error_callback;
  errcallback.arg = state_;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // set output state
  ctx.accept_writes = false;
  ctx.write_xid = txn.xid;
  // Report this change's lsn so replies from clients can give an up-to-date
  // answer. This won't ever be enough (and shouldn't be!) to confirm
  // receipt of this transaction, but it might allow another transaction's
  // commit to be confirmed with one message.
  ctx.write_location = lsn;
  ctx.end_xact = false;
  OutputPluginUpdateProgress(ctx, false);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
}

/**
 * Set the required catalog xmin horizon for historic snapshots in the current
 * replication slot.
 *
 * Note that in the most cases, we won't be able to immediately use the xmin
 * to increase the xmin horizon: we need to wait till the client has confirmed
 * receiving current_lsn with LogicalConfirmReceivedLocation().
 */
export function LogicalIncreaseXminForSlot(current_lsn: XLogRecPtr, xmin: TransactionId): void {
  let updated_xmin: boolean = false;
  let slot: ReplicationSlot = null;
  let got_new_xmin: boolean = false;
  slot = MyReplicationSlot;
  spinOn(slot.$m, slot.$o);
  // don't overwrite if we already have a newer xmin. This can happen if we
  // restart decoding in a slot.
  if (TransactionIdPrecedesOrEquals(xmin, slot.$m.getU32(slot.$o + 100 /* data.catalog_xmin */))) {
  // If the client has already confirmed up to this lsn, we directly can
  // mark this as accepted. This can happen if we restart decoding in a
  // slot.
  } else if (current_lsn <= slot.$m.getUn64(slot.$o + 120 /* data.confirmed_flush */)) {
    slot.candidate_catalog_xmin = xmin;
    slot.candidate_xmin_lsn = current_lsn;
    // our candidate can directly be used
    updated_xmin = true;
  // Only increase if the previous values have been applied, otherwise we
  // might never end up updating if the receiver acks too slowly.
  } else if (slot.candidate_xmin_lsn === 0) {
    slot.candidate_catalog_xmin = xmin;
    slot.candidate_xmin_lsn = current_lsn;
    // Log new xmin at an appropriate log level after releasing the
    // spinlock.
    got_new_xmin = true;
  }
  spinOff(slot.$m, slot.$o);
  if (got_new_xmin) {
    elog(14, $c, 1836, 'LogicalIncreaseXminForSlot')?.("got new catalog xmin %u at %X/%08X", xmin, shr64(current_lsn, 32) >>> 0, current_lsn >>> 0);
  }
  // candidate already valid with the current flush position, apply
  if (updated_xmin) {
    LogicalConfirmReceivedLocation(slot.$m.getUn64(slot.$o + 120 /* data.confirmed_flush */));
  }
}

/**
 * Mark the minimal LSN (restart_lsn) we need to read to replay all
 * transactions that have not yet committed at current_lsn.
 *
 * Just like LogicalIncreaseXminForSlot this only takes effect when the
 * client has confirmed to have received current_lsn.
 */
export function LogicalIncreaseRestartDecodingForSlot(current_lsn: XLogRecPtr, restart_lsn: XLogRecPtr): void {
  let updated_lsn: boolean = false;
  let slot: ReplicationSlot = null;
  slot = MyReplicationSlot;
  spinOn(slot.$m, slot.$o);
  // don't overwrite if have a newer restart lsn
  if (restart_lsn <= slot.$m.getUn64(slot.$o + 104 /* data.restart_lsn */)) {
    spinOff(slot.$m, slot.$o);
  // We might have already flushed far enough to directly accept this lsn,
  // in this case there is no need to check for existing candidate LSNs
  } else if (current_lsn <= slot.$m.getUn64(slot.$o + 120 /* data.confirmed_flush */)) {
    slot.candidate_restart_valid = current_lsn;
    slot.candidate_restart_lsn = restart_lsn;
    spinOff(slot.$m, slot.$o);
    // our candidate can directly be used
    updated_lsn = true;
  // Only increase if the previous values have been applied, otherwise we
  // might never end up updating if the receiver acks too slowly. A missed
  // value here will just cause some extra effort after reconnecting.
  } else if (slot.candidate_restart_valid === 0) {
    slot.candidate_restart_valid = current_lsn;
    slot.candidate_restart_lsn = restart_lsn;
    spinOff(slot.$m, slot.$o);
    elog(14, $c, 1896, 'LogicalIncreaseRestartDecodingForSlot')?.("got new restart lsn %X/%08X at %X/%08X", shr64(restart_lsn, 32) >>> 0, restart_lsn >>> 0, shr64(current_lsn, 32) >>> 0, current_lsn >>> 0);
  } else {
    let candidate_restart_lsn: XLogRecPtr = 0;
    let candidate_restart_valid: XLogRecPtr = 0;
    let confirmed_flush: XLogRecPtr = 0;
    candidate_restart_lsn = slot.candidate_restart_lsn;
    candidate_restart_valid = slot.candidate_restart_valid;
    confirmed_flush = slot.$m.getUn64(slot.$o + 120 /* data.confirmed_flush */);
    spinOff(slot.$m, slot.$o);
    elog(14, $c, 1911, 'LogicalIncreaseRestartDecodingForSlot')?.("failed to increase restart lsn: proposed %X/%08X, after %X/%08X, current candidate %X/%08X, current after %X/%08X, flushed up to %X/%08X", shr64(restart_lsn, 32) >>> 0, restart_lsn >>> 0, shr64(current_lsn, 32) >>> 0, current_lsn >>> 0, shr64(candidate_restart_lsn, 32) >>> 0, candidate_restart_lsn >>> 0, shr64(candidate_restart_valid, 32) >>> 0, candidate_restart_valid >>> 0, shr64(confirmed_flush, 32) >>> 0, confirmed_flush >>> 0);
  }
  // candidates are already valid with the current flush position, apply
  if (updated_lsn) {
    LogicalConfirmReceivedLocation(slot.$m.getUn64(slot.$o + 120 /* data.confirmed_flush */));
  }
}

/** Handle a consumer's confirmation having received all changes up to lsn. */
export function LogicalConfirmReceivedLocation(lsn: XLogRecPtr): void {
  // Do an unlocked check for candidate_lsn first.
  if (MyReplicationSlot.candidate_xmin_lsn !== 0 || MyReplicationSlot.candidate_restart_valid !== 0) {
    let updated_xmin: boolean = false;
    let updated_restart: boolean = false;
    let restart_lsn: XLogRecPtr = 0;
    spinOn(MyReplicationSlot.$m, MyReplicationSlot.$o);
    // remember the old restart lsn
    restart_lsn = MyReplicationSlot.$m.getUn64(MyReplicationSlot.$o + 104 /* data.restart_lsn */);
    // Prevent moving the confirmed_flush backwards, as this could lead to
    // data duplication issues caused by replicating already replicated
    // changes.
    //
    // This can happen when a client acknowledges an LSN it doesn't have
    // to do anything for, and thus didn't store persistently. After a
    // restart, the client can send the prior LSN that it stored
    // persistently as an acknowledgement, but we need to ignore such an
    // LSN. See similar case handling in CreateDecodingContext.
    if (lsn > MyReplicationSlot.$m.getUn64(MyReplicationSlot.$o + 120 /* data.confirmed_flush */)) {
      MyReplicationSlot.$m.setUn64(MyReplicationSlot.$o + 120 /* data.confirmed_flush */, lsn);
    }
    // if we're past the location required for bumping xmin, do so
    if (MyReplicationSlot.candidate_xmin_lsn !== 0 && MyReplicationSlot.candidate_xmin_lsn <= lsn) {
      // We have to write the changed xmin to disk *before* we change
      // the in-memory value, otherwise after a crash we wouldn't know
      // that some catalog tuples might have been removed already.
      //
      // Ensure that by first writing to ->xmin and only update
      // ->effective_xmin once the new state is synced to disk. After a
      // crash ->effective_xmin is set to ->xmin.
      if (MyReplicationSlot.candidate_catalog_xmin !== 0 && MyReplicationSlot.$m.getU32(MyReplicationSlot.$o + 100 /* data.catalog_xmin */) !== MyReplicationSlot.candidate_catalog_xmin) {
        MyReplicationSlot.$m.setU32(MyReplicationSlot.$o + 100 /* data.catalog_xmin */, MyReplicationSlot.candidate_catalog_xmin);
        MyReplicationSlot.candidate_catalog_xmin = InvalidTransactionId;
        MyReplicationSlot.candidate_xmin_lsn = InvalidXLogRecPtr;
        updated_xmin = true;
      }
    }
    if (MyReplicationSlot.candidate_restart_valid !== 0 && MyReplicationSlot.candidate_restart_valid <= lsn) {
      MyReplicationSlot.$m.setUn64(MyReplicationSlot.$o + 104 /* data.restart_lsn */, MyReplicationSlot.candidate_restart_lsn);
      MyReplicationSlot.candidate_restart_lsn = InvalidXLogRecPtr;
      MyReplicationSlot.candidate_restart_valid = InvalidXLogRecPtr;
      updated_restart = true;
    }
    spinOff(MyReplicationSlot.$m, MyReplicationSlot.$o);
    // first write new xmin to disk, so we know what's up after a crash
    if (updated_xmin || updated_restart) {
      let seg1: XLogSegNo = 0;
      let seg2: XLogSegNo = 0;
      seg1 = Math.trunc(restart_lsn / wal_segment_size);
      seg2 = Math.trunc(MyReplicationSlot.$m.getUn64(MyReplicationSlot.$o + 104 /* data.restart_lsn */) / wal_segment_size);
      // trigger injection point, but only if segment changes
      if (seg1 !== seg2) {
        if (testing) {
          InjectionPointRun($("logical-replication-slot-advance-segment"), null);
        }
      }
      ReplicationSlotMarkDirty();
      ReplicationSlotSave();
      elog(14, $c, 2012, 'LogicalConfirmReceivedLocation')?.("updated xmin: %u restart: %u", updated_xmin, updated_restart);
    }
    // Now the new xmin is safely on disk, we can let the global value
    // advance. We do not take ProcArrayLock or similar since we only
    // advance xmin here and there's not much harm done by a concurrent
    // computation missing that.
    if (updated_xmin) {
      spinOn(MyReplicationSlot.$m, MyReplicationSlot.$o);
      MyReplicationSlot.effective_catalog_xmin = MyReplicationSlot.$m.getU32(MyReplicationSlot.$o + 100 /* data.catalog_xmin */);
      spinOff(MyReplicationSlot.$m, MyReplicationSlot.$o);
      ReplicationSlotsComputeRequiredXmin(false);
    }
    // Now that the new restart_lsn is safely on disk, recompute the
    // global WAL retention requirement.
    if (updated_restart) {
      ReplicationSlotsComputeRequiredLSN();
    }
  } else {
    spinOn(MyReplicationSlot.$m, MyReplicationSlot.$o);
    // Prevent moving the confirmed_flush backwards. See comments above
    // for the details.
    if (lsn > MyReplicationSlot.$m.getUn64(MyReplicationSlot.$o + 120 /* data.confirmed_flush */)) {
      MyReplicationSlot.$m.setUn64(MyReplicationSlot.$o + 120 /* data.confirmed_flush */, lsn);
    }
    spinOff(MyReplicationSlot.$m, MyReplicationSlot.$o);
  }
}

/** Clear logical streaming state during (sub)transaction abort. */
export function ResetLogicalStreamingState(): void {
  set_CheckXidAlive(InvalidTransactionId);
  set_bsysscan(false);
}

/** Report stats for a slot. */
export function UpdateDecodingStats(ctx: LogicalDecodingContext): void {
  const rb: ReorderBuffer = ctx.reorder;
  // Nothing to do if we don't have any replication stats to be sent.
  if (rb.spillBytes <= 0n && rb.streamBytes <= 0n && rb.totalBytes <= 0n && rb.memExceededCount <= 0n) {
    return;
  }
  elog(13, $c, 2076, 'UpdateDecodingStats')?.("UpdateDecodingStats: updating stats %p %ld %ld %ld %ld %ld %ld %ld %ld %ld", rb, rb.spillTxns, rb.spillCount, rb.spillBytes, rb.streamTxns, rb.streamCount, rb.streamBytes, rb.memExceededCount, rb.totalTxns, rb.totalBytes);
  const repSlotStat = PgStat_StatReplSlotEntry.alloc();
  repSlotStat.spill_txns = Number(rb.spillTxns);
  repSlotStat.spill_count = Number(rb.spillCount);
  repSlotStat.spill_bytes = Number(rb.spillBytes);
  repSlotStat.stream_txns = Number(rb.streamTxns);
  repSlotStat.stream_count = Number(rb.streamCount);
  repSlotStat.stream_bytes = Number(rb.streamBytes);
  repSlotStat.mem_exceeded_count = Number(rb.memExceededCount);
  repSlotStat.total_txns = Number(rb.totalTxns);
  repSlotStat.total_bytes = Number(rb.totalBytes);
  pgstat_report_replslot(ctx.slot, repSlotStat);
  rb.spillTxns = 0n;
  rb.spillCount = 0n;
  rb.spillBytes = 0n;
  rb.streamTxns = 0n;
  rb.streamCount = 0n;
  rb.streamBytes = 0n;
  rb.memExceededCount = 0n;
  rb.totalTxns = 0n;
  rb.totalBytes = 0n;
}

/**
 * Read up to the end of WAL starting from the decoding slot's restart_lsn
 * to end_of_wal in order to check if any meaningful/decodable WAL records
 * are encountered. scan_cutoff_lsn is the LSN, where we can terminate the
 * WAL scan early if we find a decodable WAL record after this LSN.
 *
 * Returns the last LSN decodable WAL record's LSN if found, otherwise
 * returns InvalidXLogRecPtr.
 */
export function LogicalReplicationSlotCheckPendingWal(end_of_wal: XLogRecPtr, scan_cutoff_lsn: XLogRecPtr): XLogRecPtr {
  let last_pending_wal: XLogRecPtr = InvalidXLogRecPtr;
  const $ctx1 = tryStart();
  try {
    {
      let ctx: LogicalDecodingContext = null;
      // Create our decoding context in fast_forward mode, passing start_lsn
      // as InvalidXLogRecPtr, so that we start processing from the slot's
      // confirmed_flush.
      ctx = CreateDecodingContext(InvalidXLogRecPtr, null, true, struct(XLogReaderRoutine, { page_read: read_local_xlog_page, segment_open: wal_segment_open, segment_close: wal_segment_close }), null, null, null);
      // fast_forward
      // Start reading at the slot's restart_lsn, which we know points to a
      // valid record.
      XLogBeginRead(ctx.reader, MyReplicationSlot.$m.getUn64(MyReplicationSlot.$o + 104 /* data.restart_lsn */));
      // Invalidate non-timetravel entries
      InvalidateSystemCaches();
      while (ctx.reader.EndRecPtr < end_of_wal) {
        let record: XLogRecord = null;
        const errm = [null] as Arr<Ptr>;
        record = XLogReadRecord(ctx.reader, errm);
        if (errm[0]) {
          throw elog(21, $c, 2163, 'LogicalReplicationSlotCheckPendingWal')("could not find record for logical decoding: %s", errm[0]);
        }
        if (record !== null) {
          LogicalDecodingProcessRecord(ctx, ctx.reader);
        }
        if (ctx.processing_required) {
          last_pending_wal = ctx.reader.ReadRecPtr;
          // If we find a decodable WAL after the scan_cutoff_lsn point,
          // we can terminate the scan early.
          if (last_pending_wal >= scan_cutoff_lsn) {
            break;
          }
          // Reset the flag and continue checking
          ctx.processing_required = false;
        }
        CHECK_FOR_INTERRUPTS();
      }
      // Clean up
      FreeDecodingContext(ctx);
      InvalidateSystemCaches();
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      // clear all timetravel entries
      InvalidateSystemCaches();
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  return last_pending_wal;
}

/**
 * Helper function for advancing our logical replication slot forward.
 *
 * The slot's restart_lsn is used as start point for reading records, while
 * confirmed_flush is used as base point for the decoding context.
 *
 * We cannot just do LogicalConfirmReceivedLocation to update confirmed_flush,
 * because we need to digest WAL to advance restart_lsn allowing to recycle
 * WAL and removal of old catalog tuples.  As decoding is done in fast_forward
 * mode, no changes are generated anyway.
 *
 * *found_consistent_snapshot will be true if the initial decoding snapshot has
 * been built; Otherwise, it will be false.
 */
export function LogicalSlotAdvanceAndCheckSnapState(moveto: XLogRecPtr, found_consistent_snapshot: Arr<boolean>): XLogRecPtr {
  let ctx: LogicalDecodingContext = null;
  let retlsn: XLogRecPtr = 0;
  if (found_consistent_snapshot) {
    found_consistent_snapshot[0] = false;
  }
  const $ctx1 = tryStart();
  try {
    {
      // Create our decoding context in fast_forward mode, passing start_lsn
      // as InvalidXLogRecPtr, so that we start processing from my slot's
      // confirmed_flush.
      ctx = CreateDecodingContext(InvalidXLogRecPtr, null, true, struct(XLogReaderRoutine, { page_read: read_local_xlog_page, segment_open: wal_segment_open, segment_close: wal_segment_close }), null, null, null);
      // fast_forward
      // Wait for specified streaming replication standby servers (if any)
      // to confirm receipt of WAL up to moveto lsn.
      WaitForStandbyConfirmation(moveto);
      // Start reading at the slot's restart_lsn, which we know to point to
      // a valid record.
      XLogBeginRead(ctx.reader, MyReplicationSlot.$m.getUn64(MyReplicationSlot.$o + 104 /* data.restart_lsn */));
      // invalidate non-timetravel entries
      InvalidateSystemCaches();
      // Decode records until we reach the requested target
      while (ctx.reader.EndRecPtr < moveto) {
        const errm = [null] as Arr<Ptr>;
        let record: XLogRecord = null;
        // Read records.  No changes are generated in fast_forward mode,
        // but snapbuilder/slot statuses are updated properly.
        record = XLogReadRecord(ctx.reader, errm);
        if (errm[0]) {
          throw elog(21, $c, 2270, 'LogicalSlotAdvanceAndCheckSnapState')("could not find record while advancing replication slot: %s", errm[0]);
        }
        // Process the record.  Storage-level changes are ignored in
        // fast_forward mode, but other modules (such as snapbuilder)
        // might still have critical updates to do.
        if (record) {
          LogicalDecodingProcessRecord(ctx, ctx.reader);
        }
        CHECK_FOR_INTERRUPTS();
      }
      if (found_consistent_snapshot !== null && DecodingContextReady(ctx)) {
        found_consistent_snapshot[0] = true;
      }
      if (ctx.reader.EndRecPtr !== 0) {
        LogicalConfirmReceivedLocation(moveto);
        // If only the confirmed_flush LSN has changed the slot won't get
        // marked as dirty by the above. Callers on the walsender
        // interface are expected to keep track of their own progress and
        // don't need it written out. But SQL-interface users cannot
        // specify their own start positions and it's harder for them to
        // keep track of their progress, so we should make more of an
        // effort to save it for them.
        //
        // Dirty the slot so it is written out at the next checkpoint. The
        // LSN position advanced to may still be lost on a crash but this
        // makes the data consistent after a clean shutdown.
        ReplicationSlotMarkDirty();
      }
      retlsn = MyReplicationSlot.$m.getUn64(MyReplicationSlot.$o + 120 /* data.confirmed_flush */);
      // free context, call shutdown callback
      FreeDecodingContext(ctx);
      InvalidateSystemCaches();
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      // clear all timetravel entries
      InvalidateSystemCaches();
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  return retlsn;
}

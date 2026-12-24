// repack_worker.c
//    Implementation of the background worker for ad-hoc logical decoding
//    during REPACK (CONCURRENTLY).
//
//
// Copyright (c) 2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/commands/repack_worker.c
import { table_close, table_open } from '../access/table/table.ts';
import { CommitTransactionCommand, StartTransactionCommand, set_XactIsoLevel, set_XactReadOnly } from '../access/transam/xact.ts';
import { wal_segment_size } from '../access/transam/xlog.ts';
import { XLogReadRecord, XLogRecGetBlockTagExtended } from '../access/transam/xlogreader.ts';
import { read_local_xlog_page, read_local_xlog_page_no_wait, wal_segment_close, wal_segment_open } from '../access/transam/xlogutils.ts';
import { WaitForLSN } from '../access/transam/xlogwait.ts';
import { DecodingWorkerFileName } from './repack.ts';
import { ExecDropSingleTupleTableSlot } from '../executor/execTuples.ts';
import { PqCommMethods } from '../libpq/pqcomm.ts';
import { pq_redirect_to_shm_mq, pq_set_parallel_leader } from '../libpq/pqmq.ts';
import { BackgroundWorkerInitializeConnectionByOid, BackgroundWorkerUnblockSignals } from '../postmaster/bgworker.ts';
import { LogicalDecodingProcessRecord } from '../replication/logical/decode.ts';
import { CheckLogicalDecodingRequirements, CreateInitDecodingContext, DecodingContextFindStartpoint, FreeDecodingContext, LogicalConfirmReceivedLocation, LogicalIncreaseRestartDecodingForSlot } from '../replication/logical/logical.ts';
import { EnsureLogicalDecodingEnabled } from '../replication/logical/logicalctl.ts';
import { SnapBuildInitialSnapshot } from '../replication/logical/snapbuild.ts';
import { ReplicationSlotCreate, ReplicationSlotDropAcquired } from '../replication/slot.ts';
import { BufFileClose, BufFileCreateFileSet, BufFileWrite } from '../storage/file/buffile.ts';
import { SharedFileSetAttach } from '../storage/file/sharedfileset.ts';
import { dsm_attach, dsm_detach, dsm_segment_address } from '../storage/ipc/dsm.ts';
import { before_shmem_exit } from '../storage/ipc/ipc.ts';
import { SendProcSignal } from '../storage/ipc/procsignal.ts';
import { shm_mq, shm_mq_attach, shm_mq_set_sender } from '../storage/ipc/shm_mq.ts';
import { ConditionVariableSignal } from '../storage/lmgr/condition_variable.ts';
import { BecomeLockGroupMember, MyProc, ProcGlobal } from '../storage/lmgr/proc.ts';
import { errcode, errcode_for_file_access, errmsg } from '../utils/error/elog.ts';
import { MyProcPid } from '../utils/init/globals.ts';
import { SetConfigOption } from '../utils/misc/guc.ts';
import { CurrentMemoryContext } from '../utils/mmgr/mcxt.ts';
import { CurrentResourceOwner } from '../utils/resowner/resowner.ts';
import { EstimateSnapshotSpace, InvalidateCatalogSnapshot, SerializeSnapshot } from '../utils/time/snapmgr.ts';
import { XACT_REPEATABLE_READ } from '../../include/access/xact.ts';
import { InvalidXLogRecPtr } from '../../include/access/xlogdefs.ts';
import { XLogReaderRoutine } from '../../include/access/xlogreader.ts';
import { ReadLocalXLogPageNoWaitPrivate } from '../../include/access/xlogutils.ts';
import { WAIT_LSN_RESULT_SUCCESS, WAIT_LSN_RESULT_TIMEOUT, WAIT_LSN_TYPE_PRIMARY_FLUSH } from '../../include/access/xlogwait.ts';
import { DecodingWorkerShared } from '../../include/commands/repack_internal.ts';
import { NAMEDATALEN } from '../../include/pg_config_manual.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { BGWORKER_BYPASS_ALLOWCONN, BGWORKER_BYPASS_ROLELOGINCHECK } from '../../include/postmaster/bgworker.ts';
import { RS_TEMPORARY } from '../../include/replication/slot.ts';
import { AccessShareLock } from '../../include/storage/lockdefs.ts';
import { PGPROC } from '../../include/storage/proc.ts';
import { PROCSIG_REPACK_MESSAGE } from '../../include/storage/procsignal.ts';
import { RelFileLocator } from '../../include/storage/relfilelocator.ts';
import { PGC_SUSET, PGC_S_OVERRIDE } from '../../include/utils/guc.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, addrOf, alignDown, alignPtr, elemAt, newBytes, refAt, setPlain, shr64, struct, typed } from '../../runtime/c.ts';
import { DatumGetPointer, DatumGetUInt32 } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { palloc, pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, spinOff, spinOn } from '../../runtime/process.ts';
import type { BufFile } from '../storage/file/buffile.ts';
import type { dsm_segment } from '../storage/ipc/dsm.ts';
import type { shm_mq_handle } from '../storage/ipc/shm_mq.ts';
import type { XLogRecPtr, XLogSegNo } from '../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../include/access/xlogreader.ts';
import type { XLogRecord } from '../../include/access/xlogrecord.ts';
import type { WaitLSNResult } from '../../include/access/xlogwait.ts';
import type { RepackDecodingState } from '../../include/commands/repack_internal.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { XLogRecordBuffer } from '../../include/replication/decode.ts';
import type { LogicalDecodingContext } from '../../include/replication/logical.ts';
import type { ProcNumber } from '../../include/storage/procnumber.ts';
import type { SharedFileSet } from '../../include/storage/sharedfileset.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { SnapshotData } from '../../include/utils/snapshot.ts';

/** For error reports. */
const $c = 'repack_worker.c';

// Is this process a REPACK worker?
export let am_repack_worker: boolean = false;
export function set_am_repack_worker(v: boolean): boolean { return (am_repack_worker = v); }

// The WAL segment being decoded.
export let repack_current_segment: XLogSegNo = 0;
export function set_repack_current_segment(v: XLogSegNo): XLogSegNo { return (repack_current_segment = v); }

// Keep track of the table we're processing, to skip logical decoding of data
// from other relations.
export const repacked_rel_locator: RelFileLocator = struct(RelFileLocator, { relNumber: InvalidOid });
export const repacked_rel_toast_locator: RelFileLocator = struct(RelFileLocator, { relNumber: InvalidOid });

/** REPACK decoding worker entry point */
export function RepackWorkerMain(main_arg: Datum): void {
  let seg: dsm_segment = null;
  let shared: DecodingWorkerShared = null;
  let mq: shm_mq = null;
  let mqh: shm_mq_handle = null;
  let decoding_ctx: LogicalDecodingContext = null;
  let sfs: SharedFileSet = null;
  let snapshot: SnapshotData = null;
  am_repack_worker = true;
  BackgroundWorkerUnblockSignals();
  seg = dsm_attach(DatumGetUInt32(main_arg));
  if (seg === null) {
    throw ereport(21, $c, 76, 'RepackWorkerMain')(errcode(325), errmsg("could not map dynamic shared memory segment"));
  }
  shared = DecodingWorkerShared.of(dsm_segment_address(seg));
  // Arrange to signal the steering process if we exit.
  before_shmem_exit(RepackWorkerShutdown, seg ?? 0);
  // Join locking group - see the comments around the call of
  // start_repack_decoding_worker().
  if (!BecomeLockGroupMember(PGPROC.at(ProcGlobal.allProcs, shared.backend_proc_number), shared.backend_pid)) {
    return; // The leader is not running anymore.
  }
  // Setup a queue to send error messages to the backend that launched this
  // worker.
  mq = shm_mq.of(alignPtr(shared.error_queue, 32));
  shm_mq_set_sender(mq, MyProc);
  mqh = shm_mq_attach(mq, seg, null);
  pq_redirect_to_shm_mq(seg, mqh);
  pq_set_parallel_leader(shared.backend_pid, shared.backend_proc_number);
  // Connect to the database, skipping the connection authorization checks
  // as parallel workers do.  Note that we run as the owner of the table
  // being repacked, who need not be able to log in or connect; the leader
  // checked the invoking user's privileges before starting us.
  BackgroundWorkerInitializeConnectionByOid(shared.dbid, shared.roleid, BGWORKER_BYPASS_ALLOWCONN | BGWORKER_BYPASS_ROLELOGINCHECK);
  const buf = newBytes(32);
  // Adopt the steering backend's relevant settings.
  pg_snprintf(buf, 32, "%d", shared.lock_timeout);
  SetConfigOption($("lock_timeout"), buf, PGC_SUSET, PGC_S_OVERRIDE);
  pg_snprintf(buf, 32, "%d", shared.transaction_timeout);
  SetConfigOption($("transaction_timeout"), buf, PGC_SUSET, PGC_S_OVERRIDE);
  pg_snprintf(buf, 32, "%d", shared.temp_file_limit);
  SetConfigOption($("temp_file_limit"), buf, PGC_SUSET, PGC_S_OVERRIDE);
  // Transaction is needed to open relation, and it also provides us with a
  // resource owner.
  StartTransactionCommand();
  shared = DecodingWorkerShared.of(dsm_segment_address(seg));
  // Not sure the spinlock is needed here - the backend should not change
  // anything in the shared memory until we have serialized the snapshot.
  spinOn(shared.$m, shared.$o + 76);
  sfs = shared.sfs;
  spinOff(shared.$m, shared.$o + 76);
  SharedFileSetAttach(sfs, seg);
  // Prepare to capture the concurrent data changes ourselves.
  decoding_ctx = repack_setup_logical_decoding(shared.relid);
  // Announce that we're ready.
  spinOn(shared.$m, shared.$o + 76);
  shared.initialized = true;
  spinOff(shared.$m, shared.$o + 76);
  ConditionVariableSignal(shared.cv);
  // There doesn't seem to a nice API to set these
  set_XactIsoLevel(XACT_REPEATABLE_READ);
  set_XactReadOnly(true);
  // Build the initial snapshot and export it.
  snapshot = SnapBuildInitialSnapshot(decoding_ctx.snapshot_builder);
  export_initial_snapshot(snapshot, shared);
  // Only historic snapshots should be used now. Do not let us restrict the
  // progress of xmin horizon.
  InvalidateCatalogSnapshot();
  for (;;) {
    const stop: boolean = decode_concurrent_changes(decoding_ctx, shared);
    if (stop) {
      break;
    }
  }
  // Clean up and report termination to our steering process
  repack_cleanup_logical_decoding(decoding_ctx);
  CommitTransactionCommand();
  PqCommMethods.putmessage(88 /* 'X' */, null, 0);
}

/**
 * Make sure the repack steering process tries to read from our error queue one
 * more time.  This guards against the case where we exit uncleanly without
 * sending an ErrorResponse to the leader, for example because some code calls
 * proc_exit directly.
 */
export function RepackWorkerShutdown(code: number, arg: Datum): void {
  let seg: dsm_segment = null;
  let shared: DecodingWorkerShared = null;
  let pid: number = 0;
  let procno: ProcNumber = 0;
  seg = DatumGetPointer(arg);
  shared = DecodingWorkerShared.of(dsm_segment_address(seg));
  pid = shared.backend_pid;
  procno = shared.backend_proc_number;
  // Detach from the shared memory segment before we signal the backend.
  // Detaching also detaches the error message queue, and the backend learns
  // that we are gone by reading that queue when it handles our signal. If
  // we signaled first, the backend could read the queue while it still
  // looks attached, and nothing would make it read again.
  dsm_detach(seg);
  SendProcSignal(pid, PROCSIG_REPACK_MESSAGE, procno);
}

export function AmRepackWorker(): boolean {
  return am_repack_worker;
}

/**
 * This function is much like pg_create_logical_replication_slot() except that
 * the new slot is neither released (if anyone else could read changes from
 * our slot, we could miss changes other backends do while we copy the
 * existing data into temporary table), nor persisted (it's easier to handle
 * crash by restarting all the work from scratch).
 */
export function repack_setup_logical_decoding(relid: Oid): LogicalDecodingContext {
  let rel: RelationData = null;
  let toastrelid: Oid = 0;
  let ctx: LogicalDecodingContext = null;
  let dstate: RepackDecodingState = null;
  let oldcxt: MemoryContextData = null;
  // REPACK CONCURRENTLY is not allowed in a transaction block, so this
  // should never fire.
  // Make sure we can use logical decoding
  CheckLogicalDecodingRequirements(true);
  const slotname = newBytes(64);
  // Create the replication slot we'll use, and enable logical decoding in
  // case it isn't already on.
  //
  // Make the slot RS_TEMPORARY so that it's removed on ERROR.  A backend
  // cannot execute multiple REPACK commands at a time, so the PID is enough
  // to make the slot name unique.
  pg_snprintf(slotname, NAMEDATALEN, "pg_repack_%d", MyProcPid);
  ReplicationSlotCreate(slotname, true, RS_TEMPORARY, false, true, false, false);
  EnsureLogicalDecodingEnabled();
  // Set up repacked_rel_locator and repacked_rel_toast_locator, which we
  // use to skip decoding of unrelated relations.  The steering backend
  // already holds ShareUpdateExclusiveLock on both these tables, so we
  // don't need any locks here, other than to avoid relation_open()'s
  // assertion that we hold one.
  rel = table_open(relid, AccessShareLock);
  setPlain(repacked_rel_locator, rel.rd_locator, 12);
  toastrelid = rel.rd_rel.reltoastrelid;
  if (toastrelid !== 0) {
    let toastrel: RelationData = null;
    // Avoid logical decoding of other TOAST relations.
    toastrel = table_open(toastrelid, AccessShareLock);
    setPlain(repacked_rel_toast_locator, toastrel.rd_locator, 12);
    table_close(toastrel, AccessShareLock);
  }
  table_close(rel, AccessShareLock);
  // Set up our logical decoding context.  We initially use the blocking
  // read_local_xlog_page until we find the start point, and switch to the
  // non-blocking interface afterwards.
  ctx = CreateInitDecodingContext($("pgrepack"), null, true, true, InvalidXLogRecPtr, struct(XLogReaderRoutine, { page_read: read_local_xlog_page, segment_open: wal_segment_open, segment_close: wal_segment_close }), null, null, null);
  // Complete setup of output_writer_private
  dstate = ctx.output_writer_private;
  dstate.relid = relid;
  dstate.worker_cxt = CurrentMemoryContext;
  dstate.worker_resowner = CurrentResourceOwner;
  // We don't have control on fast_forward, but verify it's sane
  // Find our decoding starting point.
  DecodingContextFindStartpoint(ctx);
  // From this point on, we need non-blocking WAL reads
  ctx.reader.page_read = read_local_xlog_page_no_wait;
  // Initialize repack_current_segment so that we can notice WAL segment
  // boundaries.
  repack_current_segment = Math.trunc(ctx.reader.EndRecPtr / wal_segment_size);
  // Set up our reader private state to let the page-read callback notify
  // when end-of-WAL has been reached.  This lives in the same context as
  // the logical decoding itself.
  oldcxt = MemoryContextSwitchTo(ctx.context);
  ctx.reader.private_data = new ReadLocalXLogPageNoWaitPrivate();
  MemoryContextSwitchTo(oldcxt);
  return ctx;
}

export function repack_cleanup_logical_decoding(ctx: LogicalDecodingContext): void {
  let dstate: RepackDecodingState = null;
  dstate = ctx.output_writer_private;
  if (dstate.slot) {
    ExecDropSingleTupleTableSlot(dstate.slot);
  }
  FreeDecodingContext(ctx);
  ReplicationSlotDropAcquired(true);
}

/** Make snapshot available to the backend that launched the decoding worker. */
export function export_initial_snapshot(snapshot: SnapshotData, shared: DecodingWorkerShared): void {
  let file: BufFile = null;
  const snap_size = [0];
  let snap_space: Ptr = null;
  snap_size[0] = EstimateSnapshotSpace(snapshot);
  snap_space = palloc(snap_size[0]);
  SerializeSnapshot(snapshot, snap_space);
  const fname = newBytes(1024);
  DecodingWorkerFileName(fname, shared.relid, shared.last_exported + 1 >>> 0);
  file = BufFileCreateFileSet(shared.sfs, fname);
  // To make restoration easier, write the snapshot size first.
  BufFileWrite(file, typed(snap_size, "un64"), 8);
  BufFileWrite(file, snap_space, snap_size[0]);
  BufFileClose(file);
  pfree(snap_space);
  // Increase the counter to tell the backend that the file is available.
  spinOn(shared.$m, shared.$o + 76);
  shared.last_exported++;
  spinOff(shared.$m, shared.$o + 76);
  ConditionVariableSignal(shared.cv);
}

/**
 * Decode logical changes from the WAL sequence and store them to a file.
 *
 * If true is returned, there is no more work for the worker.
 */
export function decode_concurrent_changes(ctx: LogicalDecodingContext, shared: DecodingWorkerShared): boolean {
  let dstate: RepackDecodingState = null;
  let lsn_upto: XLogRecPtr = 0;
  let done: boolean = false;
  dstate = ctx.output_writer_private;
  const fname = newBytes(1024);
  // Open the output file.
  DecodingWorkerFileName(fname, shared.relid, shared.last_exported + 1 >>> 0);
  dstate.file = BufFileCreateFileSet(shared.sfs, fname);
  spinOn(shared.$m, shared.$o + 76);
  lsn_upto = shared.lsn_upto;
  done = shared.done;
  spinOff(shared.$m, shared.$o + 76);
  while (true) {
    let record: XLogRecord = null;
    let segno_new: XLogSegNo = 0;
    const errm = [null] as Arr<Ptr>;
    let end_lsn: XLogRecPtr = 0;
    CHECK_FOR_INTERRUPTS();
    record = XLogReadRecord(ctx.reader, errm);
    if (record) {
      LogicalDecodingProcessRecord(ctx, ctx.reader);
      // We want to allow WAL to be recycled while REPACK is running.
      //
      // In normal usage of a replication slot, we need to be very
      // careful not to advance the LSN until it's been confirmed as
      // received by the remote.  In REPACK's case, this is not needed:
      // REPACK will never try to replay the same WAL after a crash, and
      // if there _is_ a crash, the whole REPACK has to be started from
      // scratch anyway.
      //
      // So here we disregard the careful LSN tracking and just move the
      // LSN locations forward to what we've processed.  Note that it
      // would be bogus to move the xmin forward, though, so we don't
      // touch that.
      //
      // This can be done on whatever schedule is convenient, but in
      // order not to cause unnecessary load, we only do it as we cross
      // each WAL segment boundary.
      end_lsn = ctx.reader.EndRecPtr;
      segno_new = Math.trunc(end_lsn / wal_segment_size);
      if (segno_new !== repack_current_segment) {
        LogicalIncreaseRestartDecodingForSlot(end_lsn, end_lsn);
        LogicalConfirmReceivedLocation(end_lsn);
        elog(14, $c, 433, 'decode_concurrent_changes')?.("REPACK: confirmed receive location %X/%08X", shr64(end_lsn, 32) >>> 0, end_lsn >>> 0);
        repack_current_segment = segno_new;
      }
    } else {
      let priv: ReadLocalXLogPageNoWaitPrivate = null;
      if (errm[0]) {
        throw ereport(21, $c, 443, 'decode_concurrent_changes')(errcode_for_file_access(), errmsg("could not read WAL from timeline %u at %X/%08X: %s", ctx.reader.currTLI, shr64(ctx.reader.EndRecPtr, 32) >>> 0, ctx.reader.EndRecPtr >>> 0, errm[0]));
      }
      // In the decoding loop we do not want to get blocked when there
      // is no more WAL available, otherwise the loop would become
      // uninterruptible.
      priv = ctx.reader.private_data;
      if (priv.end_of_wal) {
        // Do not miss the end of WAL condition next time.
        priv.end_of_wal = false;
      } else {
        throw ereport(21, $c, 460, 'decode_concurrent_changes')(errcode(16779816), errmsg("could not read WAL record"));
      }
    }
    // Whether we could read new record or not, keep checking if
    // 'lsn_upto' was specified.
    if (lsn_upto === 0) {
      spinOn(shared.$m, shared.$o + 76);
      lsn_upto = shared.lsn_upto;
      // 'done' should be set at the same time as 'lsn_upto'
      done = shared.done;
      spinOff(shared.$m, shared.$o + 76);
    }
    if (lsn_upto !== 0 && ctx.reader.EndRecPtr >= lsn_upto) {
      break;
    }
    if (record === null) {
      let timeout: number = 0;
      let res: WaitLSNResult = 0;
      // Before we retry reading, wait until new WAL is flushed.
      //
      // There is a race condition such that the backend executing
      // REPACK determines 'lsn_upto', but before it sets the shared
      // variable, we reach the end of WAL. In that case we'd need to
      // wait until the next WAL flush (unrelated to REPACK). Although
      // that should not be a problem in a busy system, it might be
      // noticeable in other cases, including regression tests (which
      // are not necessarily executed in parallel). Therefore it makes
      // sense to use timeout.
      //
      // If lsn_upto is valid, WAL records having LSN lower than that
      // should already have been flushed to disk.
      if (lsn_upto === 0) {
        timeout = 100;
      }
      res = WaitForLSN(WAIT_LSN_TYPE_PRIMARY_FLUSH, ctx.reader.EndRecPtr + 1, timeout);
      if (res !== WAIT_LSN_RESULT_SUCCESS && res !== WAIT_LSN_RESULT_TIMEOUT) {
        throw ereport(21, $c, 508, 'decode_concurrent_changes')(errcode(2600), errmsg("waiting for WAL failed"));
      }
    }
  }
  // Close the file so we can make it available to the backend.
  BufFileClose(dstate.file);
  dstate.file = null;
  spinOn(shared.$m, shared.$o + 76);
  shared.lsn_upto = InvalidXLogRecPtr;
  shared.last_exported++;
  spinOff(shared.$m, shared.$o + 76);
  ConditionVariableSignal(shared.cv);
  return done;
}

/**
 * Does the WAL record contain a data change that this backend does not need
 * to decode on behalf of REPACK (CONCURRENTLY)?
 */
export function change_useless_for_repack(buf: XLogRecordBuffer): boolean {
  const r: XLogReaderState = buf.record;
  // TOAST locator should not be set unless the main is.
  // Backends not involved in REPACK (CONCURRENTLY) should not do the
  // filtering.
  if (repacked_rel_locator.relNumber === 0) {
    return false;
  }
  const locator = RelFileLocator.alloc();
  // If the record does not contain the block 0, it's probably not INSERT /
  // UPDATE / DELETE. In any case, we do not have enough information to
  // filter the change out.
  if (!XLogRecGetBlockTagExtended(r, 0, locator, null, null, null)) {
    return false;
  }
  // Decode the change if it belongs to the table we are repacking, or if it
  // belongs to its TOAST relation.
  if (locator.relNumber === repacked_rel_locator.relNumber && locator.dbOid === repacked_rel_locator.dbOid && locator.spcOid === repacked_rel_locator.spcOid) {
    return false;
  }
  if (repacked_rel_toast_locator.relNumber !== 0 && (locator.relNumber === repacked_rel_toast_locator.relNumber && locator.dbOid === repacked_rel_toast_locator.dbOid && locator.spcOid === repacked_rel_toast_locator.spcOid)) {
    return false;
  }
  // Filter out changes of other tables.
  return true;
}
